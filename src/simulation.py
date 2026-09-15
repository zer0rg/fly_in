"""Turn-based capacity-aware drone simulation engine."""

from __future__ import annotations

from collections import Counter

from src.errors import SimulationError
from src.models import (
    Drone,
    Graph,
    Movement,
    SimulationResult,
    Transit,
    ZoneType,
)
from src.pathfinding import RoutePlanner


class SimulationEngine:
    """Schedule drones greedily while preserving every safety invariant.

    Drones closer to the destination move first. Their departures
    immediately free capacity, allowing following drones to advance in
    the same simultaneous turn.
    """

    def __init__(
        self, graph: Graph, planner: RoutePlanner, max_turns: int = 10_000
    ) -> None:
        """Create an engine for a graph and route planner."""
        if max_turns <= 0:
            raise ValueError("max_turns must be positive")
        self.graph = graph
        self.planner = planner
        self.max_turns = max_turns
        self._drones = [
            Drone(identifier, graph.start)
            for identifier in range(1, graph.nb_drones + 1)
        ]
        self._occupancy: Counter[str] = Counter()

    def run(self) -> SimulationResult:
        """Run until all drones land or safe progress is impossible.

        Raises:
            SimulationError: On deadlock or when the safety limit for
                the number of turns is reached.
        """
        turns: list[tuple[Movement, ...]] = []
        while not all(drone.delivered for drone in self._drones):
            if len(turns) >= self.max_turns:
                raise SimulationError(
                    "simulation exceeded the "
                    f"{self.max_turns}-turn safety limit"
                )
            movements = self._run_turn()
            if not movements:
                raise SimulationError(
                    "scheduler reached a deadlock with "
                    "undelivered drones"
                )
            turns.append(
                tuple(sorted(movements, key=lambda item: item.drone_id))
            )
        return SimulationResult(
            turns=tuple(turns),
            drone_count=self.graph.nb_drones,
            total_movements=sum(len(turn) for turn in turns),
        )

    def _run_turn(self) -> list[Movement]:
        """Advance one simulation turn and return its movements.

        Pending transits land first so their arrivals are visible to the
        capacity checks made by the drones scheduled afterwards.
        """
        movements: list[Movement] = []
        link_usage: Counter[tuple[str, str]] = Counter()
        arrived = self._complete_transits(movements, link_usage)

        stationed = [
            drone
            for drone in self._drones
            if (
                not drone.delivered
                and drone.transit is None
                and drone.identifier not in arrived
            )
        ]
        stationed.sort(key=self._drone_order)
        reservations: Counter[str] = Counter()
        for drone in stationed:
            self._try_move(drone, movements, link_usage, reservations)
        return movements

    def _complete_transits(
        self,
        movements: list[Movement],
        link_usage: Counter[tuple[str, str]],
    ) -> set[int]:
        """Land every drone that was crossing an edge.

        Returns:
            The identifiers of the drones that arrived this turn and so
            may not move again before the next one.
        """
        arrived: set[int] = set()
        for drone in self._drones:
            transit = drone.transit
            if transit is None:
                continue
            arrived.add(drone.identifier)
            link_usage[transit.connection.key] += 1
            destination = transit.destination
            drone.transit = None
            if destination == self.graph.end:
                drone.delivered = True
                drone.zone = None
            else:
                drone.zone = destination
                self._occupancy[destination] += 1
            zone = self.graph.zones[destination]
            movements.append(
                Movement(drone.identifier, destination, zone.color)
            )
        return arrived

    def _drone_order(self, drone: Drone) -> tuple[float, int]:
        """Return a sort key placing drones nearest the goal first.

        Scheduling in this order lets a departure free capacity for the
        drone queued behind it within the same turn.
        """
        if drone.zone is None:
            return 0.0, drone.identifier
        return self.planner.distances[drone.zone], drone.identifier

    def _try_move(
        self,
        drone: Drone,
        movements: list[Movement],
        link_usage: Counter[tuple[str, str]],
        reservations: Counter[str],
    ) -> None:
        """Move one drone to its best legal next hop, if any exists.

        Entering a restricted zone starts a transit and reserves the
        destination so the mandatory arrival next turn always fits.
        """
        current = drone.zone
        if current is None:
            return
        for destination, connection in self.planner.candidates(current):
            if link_usage[connection.key] >= connection.max_link_capacity:
                continue
            if not self._has_zone_capacity(destination, reservations):
                continue
            self._leave(current)
            link_usage[connection.key] += 1
            zone = self.graph.zones[destination]
            if zone.zone_type is ZoneType.RESTRICTED:
                drone.zone = None
                drone.transit = Transit(current, destination, connection)
                reservations[destination] += 1
                movements.append(
                    Movement(
                        drone.identifier,
                        drone.transit.label,
                        zone.color,
                        in_transit=True,
                    )
                )
            elif destination == self.graph.end:
                drone.zone = None
                drone.delivered = True
                movements.append(
                    Movement(drone.identifier, destination, zone.color)
                )
            else:
                drone.zone = destination
                self._occupancy[destination] += 1
                movements.append(
                    Movement(drone.identifier, destination, zone.color)
                )
            return

    def _has_zone_capacity(
        self, destination: str, reservations: Counter[str]
    ) -> bool:
        """Report whether one more drone fits in ``destination``.

        The start and end hubs are unlimited, so their ``max_drones``
        metadata is deliberately ignored.
        """
        if destination in {self.graph.start, self.graph.end}:
            return True
        zone = self.graph.zones[destination]
        used = self._occupancy[destination] + reservations[destination]
        return used < zone.max_drones

    def _leave(self, current: str) -> None:
        """Release the occupancy a drone held in ``current``."""
        if current in {self.graph.start, self.graph.end}:
            return
        self._occupancy[current] -= 1
        if self._occupancy[current] <= 0:
            del self._occupancy[current]

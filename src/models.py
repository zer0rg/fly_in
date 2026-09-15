"""Domain models for zones, connections, drones, and simulation results."""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum


class ZoneType(str, Enum):
    """Supported zone kinds and their movement semantics."""

    NORMAL = "normal"
    BLOCKED = "blocked"
    RESTRICTED = "restricted"
    PRIORITY = "priority"

    @property
    def movement_cost(self) -> int:
        """Return the number of turns required to enter this zone."""
        return 2 if self is ZoneType.RESTRICTED else 1


@dataclass(frozen=True, slots=True)
class Zone:
    """A node in the drone network."""

    name: str
    x: int
    y: int
    zone_type: ZoneType = ZoneType.NORMAL
    color: str | None = None
    max_drones: int = 1


@dataclass(frozen=True, slots=True)
class Connection:
    """An undirected edge between two zones."""

    first: str
    second: str
    max_link_capacity: int = 1

    @property
    def key(self) -> tuple[str, str]:
        """Return a direction-independent identifier."""
        first, second = sorted((self.first, self.second))
        return first, second

    def other(self, zone_name: str) -> str:
        """Return the endpoint opposite ``zone_name``.

        Raises:
            ValueError: If the zone is not part of this connection.
        """
        if zone_name == self.first:
            return self.second
        if zone_name == self.second:
            return self.first
        raise ValueError(f"zone {zone_name!r} is not part of this connection")


class Graph:
    """Validated graph represented with an adjacency dictionary."""

    def __init__(
        self,
        nb_drones: int,
        zones: dict[str, Zone],
        connections: list[Connection],
        start: str,
        end: str,
    ) -> None:
        """Build a graph and its adjacency index."""
        self.nb_drones = nb_drones
        self.zones = dict(zones)
        self.connections = list(connections)
        self.start = start
        self.end = end
        self._adjacency: dict[str, list[Connection]] = {
            name: [] for name in zones
        }
        for connection in connections:
            self._adjacency[connection.first].append(connection)
            self._adjacency[connection.second].append(connection)

    def neighbours(self, zone_name: str) -> tuple[tuple[str, Connection], ...]:
        """Return adjacent, accessible zones and their connections."""
        neighbours: list[tuple[str, Connection]] = []
        for connection in self._adjacency[zone_name]:
            other = connection.other(zone_name)
            if self.zones[other].zone_type is not ZoneType.BLOCKED:
                neighbours.append((other, connection))
        return tuple(neighbours)


@dataclass(frozen=True, slots=True)
class Transit:
    """A drone currently crossing an edge toward a restricted zone."""

    source: str
    destination: str
    connection: Connection

    @property
    def label(self) -> str:
        """Return the connection label required by simulation output."""
        return f"{self.source}-{self.destination}"


@dataclass(slots=True)
class Drone:
    """Mutable runtime state for one drone."""

    identifier: int
    zone: str | None
    transit: Transit | None = None
    delivered: bool = False


@dataclass(frozen=True, slots=True)
class Movement:
    """One output event in a simulation turn."""

    drone_id: int
    destination: str
    color: str | None = None
    in_transit: bool = False

    def token(self) -> str:
        """Render the mandatory machine-readable movement token."""
        return f"D{self.drone_id}-{self.destination}"


@dataclass(frozen=True, slots=True)
class SimulationResult:
    """Complete result and basic performance metrics."""

    turns: tuple[tuple[Movement, ...], ...]
    drone_count: int
    total_movements: int

    @property
    def turn_count(self) -> int:
        """Return the total number of elapsed simulation turns."""
        return len(self.turns)

"""Weighted pathfinding implemented with the Python standard library."""

from __future__ import annotations

import heapq
import math

from src.errors import NoRouteError
from src.models import Connection, Graph, ZoneType


class RoutePlanner:
    """Cache weighted distances and rank safe next hops toward the goal."""

    def __init__(self, graph: Graph) -> None:
        """Compute one reverse Dijkstra distance map for the graph."""
        self.graph = graph
        self.distances = self._distances_to_end()
        if math.isinf(self.distances[graph.start]):
            raise NoRouteError(
                f"no accessible route from {graph.start!r} to {graph.end!r}"
            )

    def candidates(self, current: str) -> tuple[tuple[str, Connection], ...]:
        """Return progress-making next hops, best candidate first.

        Only neighbours with a strictly lower remaining distance are
        returned. This makes every drone acyclic and prevents it from
        entering dead ends or loops. Priority zones win ties between
        otherwise equal choices.
        """
        current_distance = self.distances[current]
        options = [
            (name, connection)
            for name, connection in self.graph.neighbours(current)
            if self.distances[name] < current_distance
        ]
        options.sort(key=self._candidate_key)
        return tuple(options)

    def _candidate_key(
        self, candidate: tuple[str, Connection]
    ) -> tuple[float, int, str]:
        """Rank a next hop by total remaining cost, then by priority."""
        name, _connection = candidate
        zone = self.graph.zones[name]
        total_cost = zone.zone_type.movement_cost + self.distances[name]
        priority_rank = 0 if zone.zone_type is ZoneType.PRIORITY else 1
        return total_cost, priority_rank, name

    def _distances_to_end(self) -> dict[str, float]:
        """Run one reverse Dijkstra pass from the end hub.

        Returns:
            The weighted turn cost from every zone to the end hub, or
            ``math.inf`` when the end hub cannot be reached.
        """
        distances = {name: math.inf for name in self.graph.zones}
        distances[self.graph.end] = 0.0
        queue: list[tuple[float, str]] = [(0.0, self.graph.end)]
        while queue:
            distance, current = heapq.heappop(queue)
            if distance != distances[current]:
                continue
            entry_cost = self.graph.zones[current].zone_type.movement_cost
            for neighbour, _connection in self.graph.neighbours(current):
                candidate = distance + entry_cost
                if candidate < distances[neighbour]:
                    distances[neighbour] = candidate
                    heapq.heappush(queue, (candidate, neighbour))
        return distances

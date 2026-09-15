"""Integration tests for route planning and turn scheduling."""

from pathlib import Path

import pytest

from src.errors import NoRouteError
from src.parser import MapParser
from src.pathfinding import RoutePlanner
from src.simulation import SimulationEngine


def simulate(path: str) -> tuple[int, tuple[tuple[str, ...], ...]]:
    """Run a map and return its turn count and plain movement tokens."""
    graph = MapParser().parse_file(Path(path))
    result = SimulationEngine(graph, RoutePlanner(graph)).run()
    tokens = tuple(
        tuple(movement.token() for movement in turn) for turn in result.turns
    )
    return result.turn_count, tokens


def test_linear_map_is_pipelined() -> None:
    """Two drones use a capacity-one linear path without collisions."""
    turns, output = simulate("maps/easy/01_linear_path.txt")

    assert turns == 4
    assert output[0] == ("D1-waypoint1",)
    assert output[-1] == ("D2-goal",)


def test_restricted_entry_takes_two_distinct_turns() -> None:
    """Transit is printed first and arrival occurs on the following turn."""
    graph = MapParser().parse(
        """nb_drones: 1
start_hub: start 0 0
hub: tunnel 1 0 [zone=restricted]
end_hub: goal 2 0
connection: start-tunnel
connection: tunnel-goal
"""
    )
    result = SimulationEngine(graph, RoutePlanner(graph)).run()
    output = [tuple(item.token() for item in turn) for turn in result.turns]

    assert output == [
        ("D1-start-tunnel",),
        ("D1-tunnel",),
        ("D1-goal",),
    ]


def test_blocked_zone_is_never_used() -> None:
    """The planner routes around an attractive but blocked shortcut."""
    graph = MapParser().parse(
        """nb_drones: 1
start_hub: start 0 0
hub: blocked 1 0 [zone=blocked]
hub: safe 1 1
end_hub: goal 2 0
connection: start-blocked
connection: blocked-goal
connection: start-safe
connection: safe-goal
"""
    )
    result = SimulationEngine(graph, RoutePlanner(graph)).run()

    assert all(
        movement.destination != "blocked"
        for turn in result.turns
        for movement in turn
    )


def test_disconnected_goal_is_reported() -> None:
    """An unreachable end produces an expected domain error."""
    graph = MapParser().parse(
        """nb_drones: 1
start_hub: start 0 0
end_hub: goal 2 0
"""
    )

    with pytest.raises(NoRouteError):
        RoutePlanner(graph)


@pytest.mark.parametrize(
    ("path", "target"),
    [
        ("maps/easy/01_linear_path.txt", 6),
        ("maps/easy/02_simple_fork.txt", 8),
        ("maps/easy/03_basic_capacity.txt", 6),
        ("maps/medium/01_dead_end_trap.txt", 12),
        ("maps/medium/02_circular_loop.txt", 15),
        ("maps/medium/03_priority_puzzle.txt", 12),
        ("maps/hard/01_maze_nightmare.txt", 30),
        ("maps/hard/02_capacity_hell.txt", 35),
        ("maps/hard/03_ultimate_challenge.txt", 45),
    ],
)
def test_reference_performance_targets(path: str, target: int) -> None:
    """The baseline scheduler meets mandatory reference targets."""
    turns, _output = simulate(path)

    assert turns <= target

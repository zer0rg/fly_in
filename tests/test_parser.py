"""Unit tests for the strict map parser."""

from pathlib import Path

import pytest

from src.errors import MapParseError
from src.models import ZoneType
from src.parser import MapParser


def test_parse_reference_map() -> None:
    """A provided map produces the expected domain model."""
    graph = MapParser().parse_file(Path("maps/easy/02_simple_fork.txt"))

    assert graph.nb_drones == 4
    assert graph.start == "start"
    assert graph.end == "goal"
    assert graph.zones["junction"].max_drones == 2
    assert len(graph.connections) == 5


def test_parse_metadata_in_any_order() -> None:
    """Zone metadata order does not affect its meaning."""
    graph = MapParser().parse(
        """nb_drones: 1
start_hub: start 0 0
hub: middle 1 -2 [max_drones=3 color=blue zone=restricted]
end_hub: goal 2 0
connection: start-middle
connection: middle-goal
"""
    )

    middle = graph.zones["middle"]
    assert middle.max_drones == 3
    assert middle.zone_type is ZoneType.RESTRICTED


@pytest.mark.parametrize(
    ("content", "message"),
    [
        ("hub: start 0 0", "first data line"),
        (
            "nb_drones: 1\nstart_hub: a 0 0\nend_hub: b 1 0\n"
            "connection: a-missing",
            "undefined zone",
        ),
        (
            "nb_drones: 1\nstart_hub: a 0 0\n"
            "hub: x 1 0 [zone=water]\nend_hub: b 2 0",
            "invalid zone type",
        ),
        (
            "nb_drones: 1\nstart_hub: a 0 0\nend_hub: b 2 0\n"
            "connection: a-b\nconnection: b-a",
            "duplicate bidirectional connection",
        ),
    ],
)
def test_invalid_maps_report_a_line(content: str, message: str) -> None:
    """Invalid input fails with its line number and a useful cause."""
    with pytest.raises(MapParseError, match=message) as captured:
        MapParser().parse(content)

    assert captured.value.line >= 1


def test_trailing_comments_are_ignored() -> None:
    """A "#" after whitespace ends the line, as the subject requires."""
    graph = MapParser().parse(
        """nb_drones: 2   # the fleet
start_hub: start 0 0 [color=green]  # the base
hub: middle 1 0   # a relay
end_hub: goal 2 0
connection: start-middle  # outbound
connection: middle-goal
"""
    )

    assert graph.nb_drones == 2
    assert graph.zones["start"].color == "green"
    assert len(graph.connections) == 2


def test_hash_inside_a_name_is_not_a_comment() -> None:
    """Only a "#" at line start or after whitespace opens a comment."""
    graph = MapParser().parse(
        """nb_drones: 1
start_hub: roof#2 0 0
end_hub: goal 1 0
connection: roof#2-goal
"""
    )

    assert "roof#2" in graph.zones


@pytest.mark.parametrize(
    "content, message",
    [
        (
            "nb_drones: ²\nstart_hub: a 0 0\nend_hub: b 1 0\n"
            "connection: a-b",
            "nb_drones must be a positive integer",
        ),
        (
            "nb_drones: 1\nstart_hub: a 0 0\n"
            "hub: m 1 0 [max_drones=²]\nend_hub: b 2 0\n"
            "connection: a-m\nconnection: m-b",
            "max_drones must be a positive integer",
        ),
        (
            "nb_drones: 1\nstart_hub: a 0 0\nend_hub: b 1 0\n"
            "connection: a-b [max_link_capacity=²]",
            "max_link_capacity must be a positive integer",
        ),
    ],
)
def test_non_ascii_digits_fail_with_a_line(content: str, message: str) -> None:
    """"²" passes ``str.isdigit`` but not ``int``; it must be rejected."""
    with pytest.raises(MapParseError, match=message) as captured:
        MapParser().parse(content)

    assert captured.value.line >= 1

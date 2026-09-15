"""Tests for terminal and browser visualization contracts."""

from io import StringIO
from pathlib import Path

import pytest

from src.models import Graph, SimulationResult
from src.parser import MapParser
from src.pathfinding import RoutePlanner
from src.simulation import SimulationEngine
from src.visualizer import TerminalVisualizer
from src.web_visualizer import WebVisualizer


def _restricted_simulation() -> tuple[Graph, SimulationResult]:
    """Create a tiny graph and result for visualizer tests."""
    graph = MapParser().parse(
        """nb_drones: 1
start_hub: start 0 0 [color=green]
hub: tunnel 1 0 [zone=restricted color=orange]
end_hub: goal 2 0 [color=red]
connection: start-tunnel
connection: tunnel-goal
"""
    )
    result = SimulationEngine(graph, RoutePlanner(graph)).run()
    return graph, result


def test_plain_output_remains_exact_protocol() -> None:
    """The mandatory renderer adds no web visualization decoration."""
    _graph, result = _restricted_simulation()
    stream = StringIO()

    TerminalVisualizer().render(result, stream)

    assert stream.getvalue() == (
        "D1-start-tunnel\n"
        "D1-tunnel\n"
        "D1-goal\n"
    )


def test_web_payload_contains_graph_and_transit() -> None:
    """The local API exposes topology and all movement semantics."""
    graph, result = _restricted_simulation()

    payload = WebVisualizer(
        graph, result, open_browser=False
    ).build_payload()

    graph_payload = payload["graph"]
    simulation = payload["simulation"]
    assert graph_payload["start"] == "start"
    assert graph_payload["end"] == "goal"
    assert graph_payload["droneCount"] == 1
    assert len(graph_payload["connections"]) == 2
    assert simulation["turnCount"] == 3
    assert simulation["turns"][0][0] == {
        "droneId": 1,
        "destination": "start-tunnel",
        "color": "orange",
        "inTransit": True,
    }


def test_web_assets_are_self_contained() -> None:
    """The browser UI ships locally without CDN dependencies."""
    root = Path("web")
    html = (root / "index.html").read_text(encoding="utf-8")
    script = (root / "app.js").read_text(encoding="utf-8")

    assert '<script src="/app.js"' in html
    assert "https://" not in html
    assert 'fetch("/api/simulation"' in script
    assert "createElementNS" in script


@pytest.mark.parametrize("port", [-1, 65_536])
def test_invalid_web_port_is_rejected(port: int) -> None:
    """The server never accepts an invalid TCP port."""
    graph, result = _restricted_simulation()

    with pytest.raises(ValueError, match="port"):
        WebVisualizer(graph, result, port=port)

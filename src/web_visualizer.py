"""Local HTTP server and serialization for the browser visualization."""

from __future__ import annotations

import json
import sys
import webbrowser
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

from src.models import Graph, SimulationResult


class VisualizationRequestHandler(BaseHTTPRequestHandler):
    """Serve only the known visualization assets and simulation endpoint."""

    assets: dict[str, tuple[str, bytes]] = {}

    def do_GET(self) -> None:
        """Respond to a safe, explicitly registered GET route."""
        path = self.path.split("?", 1)[0]
        asset = self.assets.get(path)
        if asset is None:
            self.send_error(HTTPStatus.NOT_FOUND, "resource not found")
            return
        content_type, body = asset
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header(
            "Content-Security-Policy", self._content_security_policy()
        )
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, _format: str, *args: object) -> None:
        """Suppress per-request logs to keep the CLI readable."""

    @staticmethod
    def _content_security_policy() -> str:
        """Return a policy restricting the page to local assets."""
        return (
            "default-src 'self'; script-src 'self'; style-src 'self'; "
            "img-src 'self' data:; connect-src 'self'; object-src 'none'; "
            "base-uri 'none'; frame-ancestors 'none'"
        )


class WebVisualizer:
    """Expose a completed simulation through a local interactive web page."""

    _ASSET_TYPES = {
        "/": ("index.html", "text/html; charset=utf-8"),
        "/index.html": ("index.html", "text/html; charset=utf-8"),
        "/styles.css": ("styles.css", "text/css; charset=utf-8"),
        "/app.js": ("app.js", "text/javascript; charset=utf-8"),
    }

    def __init__(
        self,
        graph: Graph,
        result: SimulationResult,
        port: int = 8000,
        open_browser: bool = True,
    ) -> None:
        """Configure a loopback-only visualization server."""
        if not 0 <= port <= 65_535:
            raise ValueError("web port must be between 0 and 65535")
        self.graph = graph
        self.result = result
        self.port = port
        self.open_browser = open_browser

    def serve(self) -> None:
        """Serve until interrupted, optionally opening the default browser."""
        handler = self._handler_class()
        with ThreadingHTTPServer(("127.0.0.1", self.port), handler) as server:
            actual_port = server.server_address[1]
            url = f"http://127.0.0.1:{actual_port}/"
            print(f"Fly-in web visualization: {url}", file=sys.stderr)
            print("Press Ctrl+C to stop the local server.", file=sys.stderr)
            if self.open_browser:
                webbrowser.open(url)
            server.serve_forever()

    def build_payload(self) -> dict[str, Any]:
        """Build the JSON-safe graph and simulation contract."""
        zones = [
            {
                "name": zone.name,
                "x": zone.x,
                "y": zone.y,
                "type": zone.zone_type.value,
                "color": zone.color,
                "capacity": zone.max_drones,
            }
            for zone in self.graph.zones.values()
        ]
        connections = [
            {
                "first": connection.first,
                "second": connection.second,
                "capacity": connection.max_link_capacity,
            }
            for connection in self.graph.connections
        ]
        turns = [
            [
                {
                    "droneId": movement.drone_id,
                    "destination": movement.destination,
                    "color": movement.color,
                    "inTransit": movement.in_transit,
                }
                for movement in turn
            ]
            for turn in self.result.turns
        ]
        return {
            "graph": {
                "droneCount": self.graph.nb_drones,
                "start": self.graph.start,
                "end": self.graph.end,
                "zones": zones,
                "connections": connections,
            },
            "simulation": {
                "turnCount": self.result.turn_count,
                "totalMovements": self.result.total_movements,
                "turns": turns,
            },
        }

    def _handler_class(self) -> type[VisualizationRequestHandler]:
        """Build a handler bound to this simulation's static assets.

        Returns:
            A subclass whose route table is frozen for this run, so no
            global state is shared between servers.
        """
        asset_root = Path(__file__).resolve().parent.parent / "web"
        assets: dict[str, tuple[str, bytes]] = {}
        for route, (filename, content_type) in self._ASSET_TYPES.items():
            body = (asset_root / filename).read_bytes()
            assets[route] = (content_type, body)
        payload = json.dumps(
            self.build_payload(), ensure_ascii=False, separators=(",", ":")
        ).encode("utf-8")
        assets["/api/simulation"] = (
            "application/json; charset=utf-8",
            payload,
        )

        class ConfiguredHandler(VisualizationRequestHandler):
            """Request handler bound to one immutable simulation payload."""

        ConfiguredHandler.assets = assets
        return ConfiguredHandler

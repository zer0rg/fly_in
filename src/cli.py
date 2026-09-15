"""Command-line interface for parsing and running Fly-in maps."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path
from typing import Sequence

from src.errors import FlyInError
from src.parser import MapParser
from src.pathfinding import RoutePlanner
from src.simulation import SimulationEngine
from src.visualizer import TerminalVisualizer
from src.web_visualizer import WebVisualizer


class FlyInApplication:
    """Compose parsing, planning, simulation, and presentation services."""

    def run(self, arguments: Sequence[str] | None = None) -> int:
        """Execute the application and return a process exit status."""
        parser = self._argument_parser()
        options = parser.parse_args(arguments)
        try:
            graph = MapParser().parse_file(options.map)
            planner = RoutePlanner(graph)
            if options.validate_only:
                print(
                    f"valid map: {len(graph.zones)} zones, "
                    f"{len(graph.connections)} connections, "
                    f"{graph.nb_drones} drones"
                )
                return 0
            result = SimulationEngine(
                graph, planner, max_turns=options.max_turns
            ).run()
            if options.stats:
                print(
                    f"turns={result.turn_count} "
                    f"drones={result.drone_count} "
                    f"movement_events={result.total_movements}",
                    file=sys.stderr,
                )
            if options.web:
                WebVisualizer(
                    graph,
                    result,
                    port=options.port,
                    open_browser=not options.no_browser,
                ).serve()
            else:
                TerminalVisualizer(use_color=options.color).render(result)
            return 0
        except (FlyInError, OSError, ValueError) as error:
            print(f"fly-in: error: {error}", file=sys.stderr)
            return 1
        except KeyboardInterrupt:
            print("\nfly-in: local web server stopped", file=sys.stderr)
            return 0

    @staticmethod
    def _argument_parser() -> argparse.ArgumentParser:
        """Build the command-line parser and its options."""
        parser = argparse.ArgumentParser(
            prog="fly-in",
            description=(
                "Route a fleet of drones through a "
                "capacity-limited map."
            ),
        )
        parser.add_argument("map", type=Path, help="path to a Fly-in map file")
        parser.add_argument(
            "--color",
            action="store_true",
            help="color movement tokens by zone",
        )
        parser.add_argument(
            "--web",
            action="store_true",
            help="serve the interactive graph visualization locally",
        )
        parser.add_argument(
            "--port",
            type=int,
            default=8000,
            help=(
                "local visualization port "
                "(default: 8000; use 0 for any free port)"
            ),
        )
        parser.add_argument(
            "--no-browser",
            action="store_true",
            help="do not open the web visualization automatically",
        )
        parser.add_argument(
            "--stats",
            action="store_true",
            help="write summary metrics to standard error",
        )
        parser.add_argument(
            "--validate-only",
            action="store_true",
            help="parse and validate without running the simulation",
        )
        parser.add_argument(
            "--max-turns",
            type=int,
            default=10_000,
            help="deadlock safety limit (default: 10000)",
        )
        return parser


def main(arguments: Sequence[str] | None = None) -> int:
    """Run the Fly-in command-line application."""
    return FlyInApplication().run(arguments)

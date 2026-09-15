"""Terminal renderer for the mandatory Fly-in movement protocol."""

from __future__ import annotations

import sys
from typing import TextIO

from src.models import Movement, SimulationResult


ANSI_COLORS = {
    "black": 30,
    "red": 31,
    "green": 32,
    "yellow": 33,
    "blue": 34,
    "magenta": 35,
    "purple": 35,
    "cyan": 36,
    "white": 37,
    "gray": 90,
    "grey": 90,
    "orange": 33,
    "brown": 33,
    "lime": 92,
    "gold": 93,
    "rainbow": 95,
    "violet": 95,
    "crimson": 91,
    "maroon": 31,
    "darkred": 31,
}


class TerminalVisualizer:
    """Render exact movement lines, optionally coloring individual tokens."""

    def __init__(self, use_color: bool = False) -> None:
        """Configure whether known map colors become ANSI sequences."""
        self.use_color = use_color

    def render(
        self, result: SimulationResult, stream: TextIO = sys.stdout
    ) -> None:
        """Write one standards-compliant line per simulation turn."""
        for turn in result.turns:
            line = " ".join(
                self._render_movement(item) for item in turn
            )
            print(line, file=stream)

    def _render_movement(self, movement: Movement) -> str:
        """Return one movement token, colored when the map defines it.

        Unknown color names fall back to the plain token so the
        mandatory output format is never altered.
        """
        token = movement.token()
        if not self.use_color or movement.color is None:
            return token
        code = ANSI_COLORS.get(movement.color.lower())
        if code is None:
            return token
        return f"\033[{code}m{token}\033[0m"

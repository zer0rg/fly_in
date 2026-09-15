"""Project-specific exceptions shown cleanly by the command-line interface."""


class FlyInError(Exception):
    """Base class for expected Fly-in errors."""


class MapParseError(FlyInError):
    """Raised when an input map violates the required grammar."""

    def __init__(self, line: int, cause: str) -> None:
        """Create an error carrying a source line and human-readable cause."""
        super().__init__(f"line {line}: {cause}")
        self.line = line
        self.cause = cause


class NoRouteError(FlyInError):
    """Raised when the end cannot be reached from the start."""


class SimulationError(FlyInError):
    """Raised when a safe schedule cannot be completed."""

"""Strict parser for the Fly-in text map format."""

from __future__ import annotations

import re
from pathlib import Path

from src.errors import MapParseError
from src.models import Connection, Graph, Zone, ZoneType


class MapParser:
    """Parse and validate maps without relying on graph libraries."""

    _NAME_PATTERN = re.compile(r"^[^\s-]+$")
    _COLOR_PATTERN = re.compile(r"^\w+$", re.UNICODE)
    _INTEGER_PATTERN = re.compile(r"^-?\d+$")
    _METADATA_PATTERN = re.compile(r"^(.*?)\s*(?:\[([^\[\]]*)\])?$")

    def parse_file(self, path: Path) -> Graph:
        """Read and parse a UTF-8 map file."""
        with path.open("r", encoding="utf-8") as source:
            return self.parse(source.read())

    def parse(self, content: str) -> Graph:
        """Parse map text and return its graph."""
        records = [
            (number, line.strip())
            for number, line in enumerate(content.splitlines(), start=1)
            if line.strip() and not line.lstrip().startswith("#")
        ]
        if not records:
            raise MapParseError(1, "empty map")

        drone_line, first = records[0]
        nb_drones = self._parse_drone_count(first, drone_line)
        zones: dict[str, Zone] = {}
        connections: list[Connection] = []
        connection_keys: set[tuple[str, str]] = set()
        start: str | None = None
        end: str | None = None

        for line_number, line in records[1:]:
            prefix, separator, value = line.partition(":")
            if not separator:
                raise MapParseError(line_number, "expected '<type>: <value>'")
            prefix = prefix.strip()
            value = value.strip()
            if prefix in {"start_hub", "end_hub", "hub"}:
                zone = self._parse_zone(value, line_number)
                if zone.name in zones:
                    raise MapParseError(
                        line_number, f"duplicate zone {zone.name!r}"
                    )
                zones[zone.name] = zone
                if prefix == "start_hub":
                    if start is not None:
                        raise MapParseError(line_number, "duplicate start_hub")
                    start = zone.name
                elif prefix == "end_hub":
                    if end is not None:
                        raise MapParseError(line_number, "duplicate end_hub")
                    end = zone.name
            elif prefix == "connection":
                connection = self._parse_connection(
                    value, line_number, zones
                )
                if connection.key in connection_keys:
                    raise MapParseError(
                        line_number, "duplicate bidirectional connection"
                    )
                connections.append(connection)
                connection_keys.add(connection.key)
            elif prefix == "nb_drones":
                raise MapParseError(
                    line_number, "nb_drones must appear once on the first line"
                )
            else:
                raise MapParseError(line_number, f"unknown directive {prefix!r}")

        final_line = records[-1][0]
        if start is None:
            raise MapParseError(final_line, "missing start_hub")
        if end is None:
            raise MapParseError(final_line, "missing end_hub")
        if start == end:
            raise MapParseError(final_line, "start and end must be different")
        return Graph(nb_drones, zones, connections, start, end)

    def _parse_drone_count(self, line: str, line_number: int) -> int:
        prefix, separator, value = line.partition(":")
        if not separator or prefix.strip() != "nb_drones":
            raise MapParseError(
                line_number, "first data line must define nb_drones"
            )
        raw_count = value.strip()
        if not raw_count.isdigit() or int(raw_count) <= 0:
            raise MapParseError(line_number, "nb_drones must be a positive integer")
        return int(raw_count)

    def _split_metadata(
        self, value: str, line_number: int
    ) -> tuple[str, dict[str, str]]:
        match = self._METADATA_PATTERN.fullmatch(value)
        if match is None:
            raise MapParseError(line_number, "malformed metadata block")
        body = match.group(1).strip()
        raw_metadata = match.group(2)
        if "[" in body or "]" in body:
            raise MapParseError(line_number, "malformed metadata block")
        metadata: dict[str, str] = {}
        if raw_metadata is not None:
            if not raw_metadata.strip():
                raise MapParseError(line_number, "empty metadata block")
            for token in raw_metadata.split():
                key, separator, item = token.partition("=")
                if not separator or not key or not item:
                    raise MapParseError(
                        line_number, f"invalid metadata token {token!r}"
                    )
                if key in metadata:
                    raise MapParseError(
                        line_number, f"duplicate metadata key {key!r}"
                    )
                metadata[key] = item
        return body, metadata

    def _parse_zone(self, value: str, line_number: int) -> Zone:
        body, metadata = self._split_metadata(value, line_number)
        fields = body.split()
        if len(fields) != 3:
            raise MapParseError(line_number, "zone requires: <name> <x> <y>")
        name, raw_x, raw_y = fields
        self._validate_name(name, line_number)
        if not self._INTEGER_PATTERN.fullmatch(raw_x):
            raise MapParseError(line_number, "x coordinate must be an integer")
        if not self._INTEGER_PATTERN.fullmatch(raw_y):
            raise MapParseError(line_number, "y coordinate must be an integer")
        allowed = {"zone", "color", "max_drones"}
        self._reject_unknown_metadata(metadata, allowed, line_number)
        try:
            zone_type = ZoneType(metadata.get("zone", "normal"))
        except ValueError as error:
            raise MapParseError(line_number, "invalid zone type") from error
        color = metadata.get("color")
        if color is not None and not self._COLOR_PATTERN.fullmatch(color):
            raise MapParseError(line_number, "color must be a single word")
        capacity = self._positive_capacity(
            metadata.get("max_drones", "1"), "max_drones", line_number
        )
        return Zone(name, int(raw_x), int(raw_y), zone_type, color, capacity)

    def _parse_connection(
        self, value: str, line_number: int, zones: dict[str, Zone]
    ) -> Connection:
        body, metadata = self._split_metadata(value, line_number)
        if body.count("-") != 1:
            raise MapParseError(
                line_number, "connection requires exactly '<zone1>-<zone2>'"
            )
        first, second = body.split("-")
        self._validate_name(first, line_number)
        self._validate_name(second, line_number)
        if first == second:
            raise MapParseError(line_number, "self-connections are not allowed")
        for endpoint in (first, second):
            if endpoint not in zones:
                raise MapParseError(
                    line_number,
                    f"connection references undefined zone {endpoint!r}",
                )
        self._reject_unknown_metadata(
            metadata, {"max_link_capacity"}, line_number
        )
        capacity = self._positive_capacity(
            metadata.get("max_link_capacity", "1"),
            "max_link_capacity",
            line_number,
        )
        return Connection(first, second, capacity)

    def _validate_name(self, name: str, line_number: int) -> None:
        if not self._NAME_PATTERN.fullmatch(name):
            raise MapParseError(
                line_number, "zone names cannot contain spaces or dashes"
            )

    @staticmethod
    def _positive_capacity(raw: str, label: str, line_number: int) -> int:
        if not raw.isdigit() or int(raw) <= 0:
            raise MapParseError(line_number, f"{label} must be a positive integer")
        return int(raw)

    @staticmethod
    def _reject_unknown_metadata(
        metadata: dict[str, str], allowed: set[str], line_number: int
    ) -> None:
        unknown = set(metadata) - allowed
        if unknown:
            label = sorted(unknown)[0]
            raise MapParseError(line_number, f"unknown metadata key {label!r}")

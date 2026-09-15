_This project has been created as part of the 42 curriculum by rgerman-._

# Fly-in

## Description

Fly-in is an object-oriented, type-safe Python simulator that routes a fleet of
drones from one start hub to one end hub. The network is an undirected weighted
graph with blocked, restricted, priority, and normal zones. Both zones and links
can limit throughput.

The implementation includes:

- a strict line-aware parser for the subject map format;
- an adjacency-list graph implemented without graph libraries;
- cached weighted shortest-distance calculation using Dijkstra's algorithm;
- a turn scheduler for zone capacity, connection capacity, simultaneous movement,
  restricted-zone transit, and deadlock prevention;
- mandatory terminal output plus an optional interactive SVG web visualization;
- automated parser, routing, regression, and benchmark tests.

The current scheduler meets every mandatory reference target on the bundled maps.
It also completes the optional challenger map in 43 turns on this version. This is
a measured result, not a proof that the greedy schedule is globally optimal.

## Instructions

Requirements: Python 3.10 or newer and
[uv](https://docs.astral.sh/uv/getting-started/installation/).

```sh
make install
make run MAP=maps/easy/01_linear_path.txt
make run MAP=maps/medium/02_circular_loop.txt ARGS="--web --stats"
make test
make lint
make lint-strict
make clean
```

Direct invocation is also supported:

```sh
uv run python -m src maps/easy/01_linear_path.txt
uv run python -m src maps/easy/01_linear_path.txt --validate-only
uv run python -m src --help
```

Movement lines are written to standard output. `--stats` writes metrics to standard
error, so the mandatory output remains easy to redirect or validate. Expected input
or simulation errors produce a concise message and exit status `1` rather than a
traceback.

## Input and output example

Input:

```text
nb_drones: 2
start_hub: start 0 0 [color=green]
hub: middle 1 0 [color=blue]
end_hub: goal 2 0 [color=red]
connection: start-middle
connection: middle-goal
```

Output:

```text
D1-middle
D1-goal D2-middle
D2-goal
```

When a drone enters a restricted destination, the first turn prints the connection
and the next turn prints the arrival, for example `D1-start-tunnel` followed by
`D1-tunnel`.

## Algorithm and implementation strategy

`MapParser` creates immutable `Zone` and `Connection` value objects and a `Graph`
with an adjacency list. Comments starting with `#`, whether on their own line or
trailing a directive, are stripped first; a `#` inside a zone name is kept. It then
rejects malformed directives, unknown metadata, duplicate zones or undirected edges,
non-positive capacities, and forward references. Numeric fields accept ASCII digits
only, so a character such as `²` fails with a line number instead of an
uncaught `ValueError`. Errors include the source line.

`RoutePlanner` runs reverse Dijkstra once from the end. Entering a zone costs one
turn, or two for a restricted zone. Blocked zones are excluded. At runtime it only
offers neighbours whose cached distance is strictly lower, preventing cycles and dead
ends. Priority zones break equal-cost ties.

`SimulationEngine` processes drones nearest the goal first on every turn. Departures
free zone capacity immediately, while counters prevent excessive arrivals or link
use. A restricted move creates a `Transit` state and reserves its destination so that
arrival on the following turn is guaranteed. Start and end remain unlimited.

With `V` zones and `E` connections, preprocessing costs `O((V + E) log V)` time and
`O(V + E)` memory. Scheduling a turn inspects up to every drone and its adjacent
connections; its practical cost is `O(D log D + D * degree)`. Distances are cached,
not recomputed for every drone.

The greedy scheduler does not prove a minimum-turn solution for every possible graph.
A future exact or flow-based optimizer can implement the same planner interface
without changing parsing, rendering, or CLI code.

## Visual representation

`--web` starts a loopback-only Python HTTP server and opens an interactive SVG graph in
the default browser. Zones are positioned from their map coordinates, connections are
visible, and drones move over the active edges. Restricted moves stop halfway during the
in-transit turn before completing their arrival. The interface includes play, pause,
step, rewind, timeline, speed, zone inspection, occupancy, capacity, and movement lists.

```sh
make run MAP=maps/hard/01_maze_nightmare.txt ARGS="--web"
make run MAP=maps/medium/02_circular_loop.txt ARGS="--web --port 8080"
make run MAP=maps/easy/01_linear_path.txt ARGS="--web --no-browser"
```

The server binds only to `127.0.0.1`, uses Python's standard library, and serves local
HTML, CSS, JavaScript, and `/api/simulation`. JavaScript only visualizes an immutable
result already calculated by Python; graph logic and scheduling remain in Python. Stop
the server with `Ctrl+C`. `--no-browser` prints the URL without opening it automatically.

The default mode still exactly follows the required output format. The lightweight
`--color` terminal mode remains available, and `--stats` writes to standard error.

## Project documentation

- [Documentation index](docs/README.md)
- [Technical decisions and their rationale](docs/decisions.md)
- [Subject checklist and delivery status](docs/requirements.md)
- [Design and architecture](docs/architecture.md)
- [Study and peer-evaluation guide](docs/study-guide.md)
- [Roadmap: how to continue and finish](docs/roadmap.md)

## Resources

- [Python data model](https://docs.python.org/3/reference/datamodel.html)
- [Python `heapq`](https://docs.python.org/3/library/heapq.html)
- [Dijkstra's shortest-path algorithm](https://en.wikipedia.org/wiki/Dijkstra%27s_algorithm)
- [PEP 8](https://peps.python.org/pep-0008/) and
  [PEP 257](https://peps.python.org/pep-0257/)
- [mypy documentation](https://mypy.readthedocs.io/)
- [pytest documentation](https://docs.pytest.org/)

AI was used to extract a requirements checklist from `SUBJECT.md`, scaffold the
object-oriented modules, propose edge-case tests, and draft the documentation. The
generated work was then exercised with all supplied maps, pytest, flake8, and mypy.
The project owner remains responsible for reviewing, understanding, and being able to
explain every part during evaluation.

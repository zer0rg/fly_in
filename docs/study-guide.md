# Guía de estudio rápido para la defensa

## Defensa en 30 segundos

> Fly-in lee un mapa como un grafo no dirigido, calcula una vez la distancia ponderada
> de cada zona hasta el destino mediante Dijkstra inverso y mueve los drones por turnos.
> El simulador controla ocupación de zonas, capacidad de conexiones y reservas de
> llegadas restringidas. Procesa primero al dron más cercano a la meta para liberar
> espacio y formar una tubería. La salida es determinista y cumple el formato exigido.
> Dijkstra optimiza la ruta individual; el reparto de la flota es una heurística greedy
> y no garantiza el óptimo global para cualquier mapa.

Si puedes explicar ese párrafo con tus propias palabras, ya tienes el mapa mental.

## Las seis ideas que debes recordar

1. **El grafo es propio.** Una lista de adyacencia guarda las conexiones de cada zona;
   no se usa NetworkX porque el enunciado lo prohíbe.
2. **El coste pertenece al destino.** Entrar en una zona normal o prioritaria cuesta 1;
   entrar en una restringida cuesta 2; una bloqueada nunca es candidata.
3. **Dijkstra se ejecuta al revés y una sola vez.** Todos los drones comparten meta, por
   eso una tabla `zona -> distancia restante` sirve para toda la flota.
4. **Cada movimiento reduce estrictamente la distancia.** Así ningún dron entra en un
   bucle o callejón sin salida.
5. **Los drones delanteros se mueven primero.** Al abandonar una zona liberan su hueco
   en ese mismo turno y el siguiente dron puede ocuparlo.
6. **Una zona restringida se reserva antes de despegar.** El dron no puede esperar en la
   conexión, así que solo inicia el tránsito si la llegada siguiente es segura.

## Plan de estudio según tu tiempo

### Si tienes 10 minutos

- Memoriza la defensa y las seis ideas anteriores.
- Aprende los cuatro estados: inicio, zona, tránsito restringido y entregado.
- Recuerda la frase honesta: «ruta individual óptima; planificación global greedy».
- Revisa las preguntas trampa del final.

### Si tienes 30 minutos

- Haz en papel los ejemplos paso a paso de esta guía.
- Lee las primeras doce decisiones de [decisions.md](decisions.md).
- Localiza `_run_turn`, `_complete_transits` y `_try_move` en `src/simulation.py`.
- Ejecuta un mapa normal y otro con zona restringida.

### Si tienes una hora

- Lee [architecture.md](architecture.md) y relaciona cada clase con una responsabilidad.
- Recorre `src/parser.py` desde `parse()` hasta `_parse_connection()`.
- Ejecuta `make test`, `make lint` y `make lint-strict`.
- Practica explicar una limitación y cómo mejorarla sin modificar el parser.

## Ejemplo 1: Dijkstra inverso a mano

```text
start -- normal -- goal
   \-- restricted --/
```

El coste se paga al **entrar** en el destino:

- `distancia(goal) = 0`.
- Desde `normal` se entra en `goal`: `distancia(normal) = 1`.
- Desde `restricted` también se entra en `goal`: `distancia(restricted) = 1`.
- Desde `start` por `normal`: entrar cuesta 1 y queda 1; total 2.
- Desde `start` por `restricted`: entrar cuesta 2 y queda 1; total 3.

Dijkstra elige la rama normal. Una zona restringida no cuesta 2 por salir de ella:
cuesta 2 al entrar.

## Ejemplo 2: dos drones en una tubería

Mapa lineal de capacidad 1:

```text
start -- A -- B -- goal
```

| Turno | Qué se libera primero | Movimientos | Estado final |
|---:|---|---|---|
| 1 | Nada | `D1-A` | D1 en A; D2 en start |
| 2 | D1 sale de A | `D1-B D2-A` | D1 en B; D2 en A |
| 3 | D1 sale de B y D2 de A | `D1-goal D2-B` | D1 entregado; D2 en B |
| 4 | D2 sale de B | `D2-goal` | Todos entregados |

El motor calcula en un orden determinista, pero el resultado representa un turno
simultáneo. Procesar primero al dron delantero aplica la regla de que una salida libera
capacidad durante ese mismo turno.

## Ejemplo 3: tránsito restringido

```text
start -- tunnel(restricted) -- goal
```

Salida para un dron:

```text
turno 1: D1-start-tunnel
turno 2: D1-tunnel
turno 3: D1-goal
```

En el turno 1 el dron ocupa la conexión y reserva `tunnel`. En el turno 2 llega
obligatoriamente y no puede volver a moverse: la llegada es su acción. En el turno 3
sale hacia `goal`.

## Recorrido completo del programa

1. `python -m src mapa.txt` entra por `src/__main__.py`.
2. `FlyInApplication` interpreta las opciones.
3. `MapParser` convierte texto en `Zone`, `Connection` y `Graph`.
4. `RoutePlanner` calcula y guarda distancias hasta el final.
5. `SimulationEngine` repite turnos hasta entregar todos los drones.
6. Cada turno produce objetos `Movement`.
7. `TerminalVisualizer` los convierte en `D<ID>-<destino>`.
8. Los movimientos van a stdout; `--stats` va a stderr para no romper el protocolo.

## Qué representa cada clase

| Clase | Responsabilidad | Motivo de separarla |
|---|---|---|
| `Zone` | Datos inmutables de una zona | Impide cambiar el mapa durante la ejecución |
| `Connection` | Arista y capacidad | Centraliza identidad bidireccional |
| `Graph` | Topología y vecinos | Oculta la lista de adyacencia |
| `MapParser` | Texto a dominio válido | El resto nunca recibe sintaxis rota |
| `RoutePlanner` | Distancias y candidatos | Permite cambiar el algoritmo aisladamente |
| `Drone` | Estado mutable individual | Cada dron evoluciona por turnos |
| `Transit` | Vuelo restringido pendiente | Expresa la llegada obligatoria siguiente |
| `SimulationEngine` | Reglas y calendario | No mezcla lógica con presentación |
| `Movement` | Evento de salida | Separa estado interno y protocolo |
| `TerminalVisualizer` | Texto y color ANSI | El modo visual no contamina la lógica |
| `WebVisualizer` | API y recursos locales | Separa servidor y simulación |
| `FlyInWebApp` | Grafo SVG y reproducción | JavaScript solo presenta datos calculados |

## Complejidad que debes saber explicar

Con `V` zonas, `E` conexiones y `D` drones:

- Lista de adyacencia: `O(V + E)` tiempo y memoria.
- Dijkstra inverso: `O((V + E) log V)` con `heapq`.
- Ordenar drones cada turno: `O(D log D)`.
- Revisar vecinos: aproximadamente `O(D * grado)` por turno.
- Memoria principal: `O(V + E + D + movimientos_generados)`.

No digas que «todo es O(n)»: el coste total también depende de los turnos ejecutados.

## Comandos para la demostración

```sh
make run MAP=maps/easy/01_linear_path.txt
make run MAP=maps/medium/02_circular_loop.txt ARGS="--web --stats"
make run MAP=maps/easy/01_linear_path.txt ARGS="--web --no-browser --port 8080"
uv run python -m src maps/hard/01_maze_nightmare.txt --validate-only
make test
make lint
make lint-strict
```

## Preguntas trampa y respuestas

**¿La solución siempre usa el mínimo número de turnos?**

No está demostrado. Dijkstra obtiene el menor coste restante para un dron aislado. El
motor greedy respeta capacidades y rinde bien en los mapas dados, pero varios drones
podrían beneficiarse de repartir rutas aunque alguna sea individualmente más larga.

**¿Por qué no basta BFS?**

BFS minimiza aristas cuando todas pesan igual. Entrar en una zona restringida cuesta 2,
por eso se necesita un algoritmo ponderado.

**¿Por qué no ejecutar Dijkstra por cada dron?**

Todos comparten destino y el mapa no cambia. La tabla inversa se reutiliza y evita
repetir el mismo trabajo.

**¿Puede un dron llegar de un tránsito y salir en el mismo turno?**

No. La llegada consume su movimiento. Existe una prueba de regresión específica.

**¿Cómo se evita reservar dos veces un hueco?**

Un `Counter` suma ocupación real y reservas. Solo se entra si el total queda por debajo
de `max_drones`.

**¿`a-b` y `b-a` son diferentes?**

No. `Connection.key` ordena nombres y crea la misma clave para duplicados y capacidad.

**¿Por qué no capturar `Exception`?**

La CLI captura fallos esperados. Capturarlo todo ocultaría errores de programación que
se deben ver y corregir.

**¿Qué pasa con un color desconocido?**

El mapa acepta cualquier palabra. Si no existe equivalente ANSI, se imprime sin color y
el token sigue siendo válido.

**¿Por qué `--web` no rompe el formato obligatorio?**

Porque es un modo explícito y separado. Sin opciones, `TerminalVisualizer` imprime
únicamente tokens válidos. Con `--web`, `WebVisualizer` entrega el resultado a una
interfaz gráfica. Nunca se mezclan ambos formatos accidentalmente.

**¿La animación cambia las decisiones del algoritmo?**

No. Primero se calcula el mismo `SimulationResult` y después se reproduce. Cambiar
la velocidad en el navegador solo modifica la duración visual, no los turnos.

**¿Usar JavaScript contradice que el proyecto sea Python?**

El núcleo completo —parser, grafo, Dijkstra, planificación y simulación— está en Python.
JavaScript es únicamente una capa de representación que consume datos inmutables. El
subject permite expresamente una interfaz gráfica y no se usa JavaScript para lógica de
grafos.

## Frases que no debes decir

- «Dijkstra optimiza toda la flota». Optimiza distancias individuales.
- «Las conexiones son dirigidas». Son bidireccionales; el coste de entrada puede ser
  asimétrico.
- «Una zona restringida espera hasta tener hueco». El hueco se reserva antes.
- «La simulación es secuencial». El cálculo está ordenado, pero representa movimientos
  simultáneos válidos.
- «El color forma parte del protocolo». Es una visualización opcional.

## Modificaciones cortas para practicar

- Añadir otro color conocido a `TerminalVisualizer`.
- Añadir una métrica a `SimulationResult` y mostrarla con `--stats`.
- Crear un caso inválido por capacidad cero y su prueba.
- Cambiar el desempate de candidatos de igual coste.
- Añadir un validador independiente que reproduzca los turnos.

Antes de modificar, explica qué clase debe cambiar y qué invariante no debe romperse.

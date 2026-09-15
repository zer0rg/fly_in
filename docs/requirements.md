# Requisitos del enunciado y estado actual

## Lista de comprobación

| Requisito | Implementación | Verificación | Estado |
|---|---|---|---|
| Python 3.10+ | `pyproject.toml` declara `>=3.10` | mypy analiza para 3.10 | Hecho |
| Orientación a objetos | Parser, grafo, planificador, motor, visualizador y aplicación | Revisión de arquitectura | Hecho |
| Sin librerías de grafos | Adyacencia y Dijkstra propios | Sin dependencias runtime | Hecho |
| Tipos y docstrings | Funciones y clases de producción | `make lint` | Hecho |
| Errores controlados | Excepciones de dominio capturadas por CLI | Pruebas de errores | Hecho |
| Reglas de Makefile | install, run, debug, clean y lint | `make help` | Hecho |
| Parser estricto | `MapParser` | `tests/test_parser.py` | Hecho |
| Zonas bloqueadas | Excluidas de vecinos accesibles | Prueba de simulación | Hecho |
| Zona restringida: coste 2 | Estado explícito `Transit` | Prueba de regresión | Hecho |
| Capacidad de zona | Contadores de ocupación y reserva | Mapas de referencia | Hecho |
| Capacidad de enlace | Contador por turno y arista | Mapas de referencia | Hecho |
| Inicio/final ilimitados | Excepciones explícitas del motor | Mapas de referencia | Hecho |
| Formato de salida | `Movement.token()` y visualizador | Pruebas de salida | Hecho |
| Representación visual | Grafo SVG web animado | Pruebas y ejecución con `--web` | Hecho |
| README raíz en inglés | `README.md` | Revisión manual | Hecho |
| Objetivos de rendimiento | Planificación greedy en tubería | Prueba parametrizada | Hecho |
| Challenger bajo 45 | Medición actual: 43 turnos | Ejecución completa | Candidato a bonus |

## Cómo se cumple cada grupo de reglas

### Lenguaje, calidad y orientación a objetos

El proyecto declara Python 3.10 o posterior y no tiene dependencias de ejecución. Los
tipos se verifican con mypy y el estilo con flake8. Las responsabilidades se distribuyen
entre objetos; no hay un bloque procedural que mezcle entrada, algoritmo y salida.

**Por qué:** el subject exige type safety, PEP 257, flake8, mypy y orientación a objetos.
La separación también facilita explicar y modificar el proyecto.

### Parser

- Los comentarios empiezan en `#` (a principio de línea o tras un espacio) y se
  descartan antes de analizar; un `#` dentro de un nombre no abre comentario.
- El primer dato es `nb_drones: N` con `N > 0`.
- Solo existen `start_hub`, `end_hub`, `hub` y `connection`.
- Las coordenadas son enteros ASCII con signo, y las capacidades enteros ASCII
  positivos (`str.isdigit` aceptaría `"²"`, que `int` luego rechaza).
- Los nombres no contienen espacios ni guiones.
- La metadata es un bloque final con tokens `clave=valor` únicos.
- Solo se aceptan claves reconocidas para cada directiva.
- Las conexiones usan zonas previamente definidas, no se enlazan consigo mismas y no
  se repiten en sentido contrario.
- Debe existir exactamente un inicio y un final.

**Por qué se valida pronto:** así el grafo que reciben el planificador y el motor siempre
es estructuralmente válido. Cada fallo conserva su línea original.

La metadata `max_drones` de inicio/final se analiza, pero el motor la ignora porque el
subject declara esas zonas ilimitadas.

### Rutas

Dijkstra inverso calcula el coste ponderado desde cualquier zona hasta el final. Las
zonas bloqueadas no aparecen como vecinos accesibles. Las prioritarias desempatan entre
opciones de igual coste. Una distancia estrictamente decreciente evita ciclos y
callejones.

**Límite importante:** esto demuestra progreso individual, no la planificación global
óptima de todos los drones.

### Turnos y capacidades

El motor procesa primero llegadas obligatorias y después drones estacionados desde la
meta hacia atrás. Mantiene tres datos distintos: ocupación real, reservas de destinos
restringidos y uso de enlaces durante el turno.

**Por qué se separan:** cada uno tiene una duración diferente. La ocupación persiste;
las reservas protegen el turno siguiente; el uso normal de enlace se reinicia.

### Salida y visualización

Cada `Movement` genera `D<ID>-<destino>` o `D<ID>-<conexión>`. Los drones que esperan no
se imprimen. `--web` abre un grafo SVG animado con conexiones, drones, capacidades,
tránsitos, línea temporal y controles. `--color` sigue disponible para terminal y las
estadísticas van a stderr.

**Por qué:** el modo predeterminado permanece compatible con el protocolo obligatorio.
La web solo aparece al solicitarla y reproduce un resultado ya calculado; no modifica el
algoritmo.

## Rendimiento medido

| Mapa | Turnos | Objetivo |
|---|---:|---:|
| easy/01_linear_path | 4 | <= 6 |
| easy/02_simple_fork | 4 | <= 8 |
| easy/03_basic_capacity | 4 | <= 6 |
| medium/01_dead_end_trap | 8 | <= 12 |
| medium/02_circular_loop | 15 | <= 15 |
| medium/03_priority_puzzle | 7 | <= 12 |
| hard/01_maze_nightmare | 13 | <= 30 |
| hard/02_capacity_hell | 16 | <= 35 |
| hard/03_ultimate_challenge | 26 | <= 45 |
| challenger/01_the_impossible_dream | 43 | Referencia 45 |

Son mediciones reproducibles sobre los mapas incluidos, no una garantía sobre cualquier
mapa oculto ni una prueba matemática del óptimo.

## Comprobaciones humanas antes de entregar

- Sustituir `zer0rg` en el README si no es el login oficial de 42.
- Ejecutar todos los objetivos del Makefile desde un clon limpio.
- Confirmar si las pruebas se pueden entregar según las reglas del campus.
- Pedir a un compañero que valide manualmente varios turnos.
- Comprobar que no se versionan cachés ni el entorno virtual.
- Poder justificar cada fila de esta tabla señalando el archivo correspondiente.

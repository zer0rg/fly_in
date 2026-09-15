# Diseño y arquitectura

Lee primero la [guía de estudio](study-guide.md) si tienes poco tiempo. Este documento
explica el funcionamiento interno; [decisions.md](decisions.md) explica por qué se tomó
cada decisión.

## Vista general

```text
Argumentos de CLI
        |
        v
FlyInApplication
        |-- MapParser ------> Graph + Zone + Connection
        |                         |
        |-- RoutePlanner <--------+  caché de Dijkstra inverso
        |                         |
        |-- SimulationEngine <----+  estados Drone y Transit
        |                         |
        |-- TerminalVisualizer <--+  SimulationResult
        `-- WebVisualizer <--------+  HTTP local + grafo SVG
```

Las dependencias apuntan hacia el modelo de dominio. El parser no conoce la salida; el
visualizador no puede mutar el grafo; el motor consulta al planificador en lugar de
implementar caminos mínimos. Así se puede sustituir una estrategia sin reescribir todo.

## Archivos y responsabilidades

| Archivo | Responsabilidad | Entrada | Salida |
|---|---|---|---|
| `src/models.py` | Vocabulario del dominio | Valores ya validados | Objetos tipados |
| `src/errors.py` | Errores esperados | Línea y causa | Excepciones de dominio |
| `src/parser.py` | Validar el mapa | Texto o archivo | `Graph` válido |
| `src/pathfinding.py` | Calcular progreso | `Graph` | Distancias y candidatos |
| `src/simulation.py` | Aplicar reglas | Grafo y planificador | `SimulationResult` |
| `src/visualizer.py` | Presentar protocolo | Resultado | Líneas obligatorias/ANSI |
| `src/web_visualizer.py` | Servir interfaz local | Grafo y resultado | HTTP y JSON local |
| `web/` | Dibujar y animar | JSON inmutable | Grafo SVG interactivo |
| `src/cli.py` | Coordinar servicios | Argumentos | Código de salida |
| `src/__main__.py` | Punto de entrada | `python -m src` | Llamada a la CLI |

## Modelo de dominio

- `Zone` es un nodo inmutable: nombre, coordenadas, tipo, color y capacidad.
- `Connection` es una arista no dirigida. Su `key` ordenada iguala `a-b` y `b-a`.
- `Graph` conserva zonas, conexiones, inicio/final y la lista de adyacencia.
- `Drone` es estado mutable: está en zona, en tránsito o entregado.
- `Transit` representa la conexión ocupada hacia una zona restringida.
- `Movement` es un evento de salida, no el estado del dron.
- `SimulationResult` contiene historial y métricas.

La topología es inmutable porque el mapa no cambia; `Drone` es mutable porque su
posición sí cambia. Separar `Movement` permite renderizar sin contaminar la lógica.

## Dos representaciones, una misma simulación

`TerminalVisualizer` recorre movimientos y genera únicamente el protocolo obligatorio.
`WebVisualizer` serializa el grafo y esos mismos eventos. El navegador reconstruye las
posiciones y anima un SVG. No vuelve a decidir rutas ni modifica la simulación.

```text
SimulationResult
      |-- TerminalVisualizer -> D1-A D2-B
      `-- WebVisualizer      -> /api/simulation -> SVG animado
```

El servidor usa `ThreadingHTTPServer`, escucha exclusivamente en `127.0.0.1` y reconoce
una lista cerrada de rutas; no permite recorrer el sistema de archivos. La API contiene
zonas, conexiones y movimientos. HTML/CSS/JS son locales, sin CDN ni framework. SVG
coloca zonas según coordenadas y las transiciones CSS desplazan drones. Un tránsito
restringido se representa en dos etapas: conexión hasta el punto medio y llegada.

## Flujo del parser

```text
texto
  -> numerar líneas
  -> ignorar vacías y comentarios
  -> validar nb_drones como primer dato
  -> leer zonas y conexiones en orden
  -> validar metadata y referencias al instante
  -> comprobar un inicio y un final
  -> construir Graph y su adyacencia
```

Las conexiones se validan al encontrarlas. Por eso una referencia a una zona que aparece
más tarde falla, como exige el subject. `MapParseError` guarda línea y causa. La CLI
captura ese fallo y devuelve estado 1 sin traceback.

### Ejemplo de error

```text
1  nb_drones: 2
2  start_hub: start 0 0
3  connection: start-missing
```

En la línea 3, `missing` aún no existe. Resultado conceptual:

```text
fly-in: error: line 3: connection references undefined zone 'missing'
```

El resto del programa nunca recibe un grafo parcialmente válido.

## Dijkstra inverso

Las conexiones son bidireccionales, pero el coste depende de la zona de destino. Entrar
de `a` normal a `b` restringida cuesta 2; volver de `b` a `a` cuesta 1.

Dijkstra empieza en el final. Si ha calculado la distancia de `u` y estudia su vecino
`v`, la relajación es:

```text
candidata(v) = distancia(u) + coste_de_entrar_en(u)
```

Esto parece invertido porque la búsqueda va hacia atrás. En la dirección real, el dron
viajaría `v -> u`, por lo que paga el coste de `u`.

El resultado es una tabla:

```text
goal -> 0
B    -> 1
A    -> 2
start-> 3
```

Todos los drones consultan esa misma tabla. Un candidato solo es válido si tiene una
distancia estrictamente menor que la zona actual.

## Anatomía exacta de un turno

Cada turno tiene dos fases.

### Fase 1: llegadas obligatorias

Los drones que estaban en `Transit` llegan a su destino. La llegada:

- usa la conexión durante ese turno;
- convierte la reserva en ocupación real;
- genera `D<ID>-<zona>`;
- consume la acción del dron, por lo que no puede salir inmediatamente.

### Fase 2: drones estacionados

Se ordenan por distancia restante ascendente. Para cada dron se prueban candidatos:

1. la conexión debe tener capacidad;
2. el destino debe tener capacidad real más reservas;
3. se libera el origen;
4. se consume la conexión;
5. se ocupa, reserva o entrega según el destino;
6. se registra un único `Movement`.

Si ningún candidato es posible, el dron espera y no aparece en la línea.

### Pseudocódigo

```text
movimientos = []
uso_conexiones = contador vacío

completar llegadas pendientes
marcar esos drones como ya movidos

ordenar estacionados desde la meta hacia atrás
para cada dron:
    para cada candidato por coste, prioridad y nombre:
        si enlace lleno: continuar
        si destino lleno o reservado: continuar
        liberar origen y consumir enlace
        si restringido: crear Transit y reservar
        si final: marcar entregado
        si normal: ocupar destino
        añadir Movement y dejar de buscar
```

## Cómo se representa cada estado

| Estado lógico | `zone` | `transit` | `delivered` |
|---|---|---|---|
| En inicio o zona | nombre | `None` | `False` |
| Volando a restringida | `None` | objeto `Transit` | `False` |
| Entregado | `None` | `None` | `True` |

Un dron no debe encajar nunca en dos filas a la vez. Esta es una invariante central.

## Capacidades

### Capacidad de zona

`_occupancy` cuenta drones físicamente presentes. `reservations` cuenta llegadas
restringidas comprometidas. Para una zona ordinaria:

```text
ocupación + reservas < max_drones
```

Inicio y final son excepciones ilimitadas.

### Capacidad de conexión

`link_usage` se crea de nuevo cada turno. La clave ordenada hace que tráfico `a -> b` y
`b -> a` comparta el mismo límite. Las llegadas restringidas también consumen la
conexión durante su segundo turno.

## Invariantes de seguridad

Al terminar cada turno:

- todo dron no entregado está en exactamente una zona o un tránsito;
- ninguna zona bloqueada contiene drones;
- ocupación más reservas no supera `max_drones`;
- el uso de una arista no supera `max_link_capacity`;
- un dron produce como máximo un movimiento por turno;
- cada paso de ruta reduce la distancia al final;
- un tránsito nuevo llega obligatoriamente en el siguiente turno;
- inicio y final nunca bloquean por capacidad.

Para demostrar corrección en una evaluación, explica cómo cada método conserva estas
invariantes, no solo que «los tests pasan».

## Determinismo

Los empates se resuelven con prioridad, nombre de zona e ID del dron. Por ello la misma
entrada genera la misma salida. Esto facilita reproducir errores y escribir pruebas.

## Complejidad

- Construcción del grafo: `O(V + E)`.
- Dijkstra: `O((V + E) log V)`.
- Un turno: `O(D log D + D * grado)` aproximadamente.
- Total de simulación: coste por turno multiplicado por `T` turnos.
- Memoria: `O(V + E + D + salida)`, porque se conserva el historial.

## Limitación de diseño

El motor es greedy: usa la mejor progresión local que cabe en ese momento. Dijkstra
garantiza la ruta ponderada mínima de un dron aislado, no el menor tiempo total para una
flota. Un camino individualmente más largo puede aumentar el rendimiento al repartir
drones. La arquitectura permite cambiar `RoutePlanner` o `SimulationEngine` sin alterar
parser, modelos ni visualizador.

## Qué archivo tocar ante una modificación

| Cambio | Archivo principal | Invariante a proteger |
|---|---|---|
| Nueva sintaxis | `src/parser.py` | Error con línea y causa |
| Nuevo tipo de zona | `src/models.py`, `src/pathfinding.py` | Coste y acceso coherentes |
| Mejor reparto | `src/pathfinding.py` | Candidatos válidos y deterministas |
| Nueva regla de turno | `src/simulation.py` | Capacidades y una acción por dron |
| Nueva representación | `src/visualizer.py` | stdout obligatorio por defecto |
| Nueva opción | `src/cli.py` | Composición y errores limpios |

En una modificación de evaluación, identifica primero la responsabilidad y cambia la
menor superficie posible.

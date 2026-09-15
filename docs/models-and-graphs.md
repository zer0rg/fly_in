# Modelos, grafos y proceso de parsing

Este documento explica las clases de `src/models.py`, cómo `MapParser` convierte el
texto de entrada en un `Graph`, cómo se representa ese grafo en memoria y qué partes del
programa usan cada modelo.

La idea principal es separar tres tipos de información:

```text
MAPA ESTÁTICO                ESTADO DE EJECUCIÓN          HISTORIAL DE SALIDA
Zone                         Drone                        Movement
Connection                   Transit                      SimulationResult
Graph
ZoneType
```

El mapa no cambia durante una simulación. Los drones sí cambian de posición. Los
movimientos son eventos inmutables que registran lo que ya ocurrió.

## 1. Flujo completo de los datos

El recorrido de la información por el programa es:

```text
archivo .txt
    |
    v
MapParser.parse_file()
    |
    v
MapParser.parse(texto)
    |
    |-- crea Zone y Connection
    |-- guarda zonas en un diccionario
    |-- guarda conexiones en una lista
    `-- valida inicio, final, nombres, tipos y capacidades
    |
    v
Graph(...)
    |
    `-- construye el índice privado _adjacency
    |
    +----------------------+-----------------------+
    |                      |                       |
    v                      v                       v
RoutePlanner         SimulationEngine        WebVisualizer
calcula rutas        mueve Drone             serializa el mapa
                     y crea Movement          y el resultado
                            |
                            v
                    SimulationResult
                            |
                            v
                  TerminalVisualizer / web
```

El parser solo crea una estructura válida. No decide rutas ni mueve drones. El grafo
solo representa la red y permite consultar vecinos. El estado dinámico pertenece al
motor de simulación.

## 2. Por qué se usan `dataclass`, `frozen` y `slots`

La mayoría de modelos se declaran con `@dataclass`. Python genera automáticamente su
constructor, comparación y representación, evitando escribir código repetitivo.

Por ejemplo, esta definición:

```python
@dataclass(frozen=True, slots=True)
class Zone:
    name: str
    x: int
    y: int
    zone_type: ZoneType = ZoneType.NORMAL
    color: str | None = None
    max_drones: int = 1
```

permite crear una zona así:

```python
zone = Zone("pasillo", 2, -1, ZoneType.PRIORITY, "blue", 3)
```

Los modificadores significan:

- `frozen=True`: después de construir el objeto no se pueden reasignar sus campos;
- `slots=True`: los atributos permitidos quedan definidos explícitamente y el objeto
  ocupa menos memoria;
- los valores después de `=` son valores predeterminados.

`Zone`, `Connection`, `Transit`, `Movement` y `SimulationResult` son inmutables porque
describen datos que no deberían alterarse accidentalmente. `Drone` no usa `frozen=True`
porque su posición y estado deben cambiar durante la simulación.

## 3. `ZoneType`: tipos de zona y coste

`ZoneType` es una enumeración de cadenas:

```python
class ZoneType(str, Enum):
    NORMAL = "normal"
    BLOCKED = "blocked"
    RESTRICTED = "restricted"
    PRIORITY = "priority"
```

Ser a la vez `str` y `Enum` proporciona un conjunto cerrado de valores válidos que
también puede serializarse fácilmente. El parser convierte el texto mediante:

```python
zone_type = ZoneType(valor)
```

Si `valor` no es uno de los cuatro admitidos, Python lanza `ValueError` y el parser lo
transforma en un `MapParseError` con el número de línea.

La propiedad `movement_cost` centraliza el coste de entrar en la zona:

```text
restricted -> 2
cualquier otro tipo -> 1
```

Que una zona bloqueada devuelva 1 no significa que sea accesible. El acceso se impide
en `Graph.neighbours()`; el coste solo se consulta para candidatos accesibles.

## 4. `Zone`: un nodo del grafo

Cada `Zone` representa un nodo y contiene:

| Campo | Tipo | Significado |
|---|---|---|
| `name` | `str` | Identificador único de la zona |
| `x`, `y` | `int` | Coordenadas usadas por la visualización |
| `zone_type` | `ZoneType` | Regla de movimiento de la zona |
| `color` | `str` o `None` | Color opcional para la salida visual |
| `max_drones` | `int` | Capacidad simultánea de la zona |

El nombre es la identidad usada en todo el grafo. Las conexiones y los drones guardan
el nombre de la zona, no una copia de `Zone`.

Una línea como:

```text
hub: junction 1 -2 [max_drones=3 color=blue zone=priority]
```

se convierte conceptualmente en:

```python
Zone(
    name="junction",
    x=1,
    y=-2,
    zone_type=ZoneType.PRIORITY,
    color="blue",
    max_drones=3,
)
```

## 5. `Connection`: una arista no dirigida

Una `Connection` conecta dos nombres de zona:

| Campo | Tipo | Significado |
|---|---|---|
| `first` | `str` | Un extremo de la arista |
| `second` | `str` | El otro extremo |
| `max_link_capacity` | `int` | Drones que pueden usarla en un turno |

La entrada:

```text
connection: junction-goal [max_link_capacity=2]
```

produce:

```python
Connection("junction", "goal", 2)
```

### Identidad bidireccional con `key`

Las conexiones son bidireccionales. Para tratar `A-B` y `B-A` como la misma arista,
la propiedad `key` ordena sus extremos:

```text
Connection("A", "B").key -> ("A", "B")
Connection("B", "A").key -> ("A", "B")
```

El parser usa esa clave para rechazar conexiones duplicadas. La simulación usa la misma
clave para que ambos sentidos compartan `max_link_capacity`.

### Obtener el extremo contrario con `other()`

`other(zone_name)` recibe uno de los extremos y devuelve el otro:

```text
conexión A-B
other("A") -> "B"
other("B") -> "A"
```

Si el nombre no pertenece a la conexión, lanza `ValueError`. En el funcionamiento
normal no ocurre porque `Graph` solo llama al método desde la lista de adyacencia de uno
de sus extremos.

## 6. `Graph`: contenedor e índice de adyacencia

`Graph` reúne toda la información estática validada:

| Atributo | Representación | Uso |
|---|---|---|
| `nb_drones` | `int` | Cantidad de drones que creará el motor |
| `zones` | `dict[str, Zone]` | Buscar una zona por nombre en tiempo constante promedio |
| `connections` | `list[Connection]` | Recorrer o serializar todas las aristas |
| `start` | `str` | Nombre de la zona inicial |
| `end` | `str` | Nombre de la zona final |
| `_adjacency` | `dict[str, list[Connection]]` | Consultar las aristas de cada zona |

El constructor copia el diccionario de zonas y la lista de conexiones recibidos. Así,
una modificación posterior de las colecciones temporales del parser no cambia las
colecciones guardadas por el grafo.

`Graph` presupone que esos datos ya fueron validados por `MapParser`: su constructor no
repite las comprobaciones sintácticas ni busca referencias inexistentes. Además, aunque
el programa trata el grafo como información de solo lectura, `Graph` no es una
`dataclass` congelada y sus colecciones son técnicamente mutables. Ningún componente de
la aplicación las modifica después de construirlas.

### Cómo se rellena `_adjacency`

Primero se crea una lista vacía para cada nombre:

```python
self._adjacency = {name: [] for name in zones}
```

Después cada conexión se añade a las listas de sus dos extremos:

```python
for connection in connections:
    self._adjacency[connection.first].append(connection)
    self._adjacency[connection.second].append(connection)
```

La misma instancia de `Connection` aparece en ambas listas. No son dos conexiones
distintas: son dos referencias a la misma arista bidireccional.

### Ejemplo en memoria

Para este mapa:

```text
nb_drones: 2
start_hub: start 0 0
hub: A 1 0
end_hub: goal 2 0
connection: start-A
connection: A-goal [max_link_capacity=2]
```

la representación conceptual es:

```text
zones = {
    "start": Zone("start", 0, 0, ...),
    "A":     Zone("A", 1, 0, ...),
    "goal":  Zone("goal", 2, 0, ...),
}

connections = [
    Connection("start", "A", 1),
    Connection("A", "goal", 2),
]

_adjacency = {
    "start": [Connection("start", "A", 1)],
    "A":     [Connection("start", "A", 1), Connection("A", "goal", 2)],
    "goal":  [Connection("A", "goal", 2)],
}
```

Visualmente es el mismo grafo:

```text
start --- A === goal
  cap. 1   cap. 2
```

### Por qué existen las dos representaciones de conexiones

`connections` conserva cada arista exactamente una vez, algo útil para dibujar y
serializar el grafo. `_adjacency` permite encontrar directamente las conexiones de una
zona sin recorrer todas las aristas.

Consultar los vecinos cuesta `O(grado de la zona)` con la lista de adyacencia. Si solo
existiera `connections`, costaría `O(E)` porque habría que inspeccionar el grafo entero.

### `neighbours()`

`graph.neighbours("A")` recorre `_adjacency["A"]`, usa `Connection.other("A")` para
obtener cada destino y descarta los destinos cuyo tipo sea `BLOCKED`.

Devuelve una tupla de pares:

```python
(
    (nombre_del_vecino, objeto_connection),
    ...,
)
```

Se devuelve también la conexión porque el planificador necesita conocer el vecino y el
simulador necesita consultar la capacidad de la arista utilizada.

## 7. Cómo trabaja `MapParser`

`MapParser` transforma texto no fiable en modelos ya validados. Sus dos entradas son:

- `parse_file(path)`: abre el archivo como UTF-8 y pasa su contenido a `parse()`;
- `parse(content)`: analiza una cadena y devuelve un `Graph`.

### Paso 1: limpiar y numerar

El parser divide el contenido en líneas, conserva su número original y descarta líneas
vacías o cuyo primer carácter no blanco sea `#`:

```python
records = [(numero_de_línea, línea_limpia), ...]
```

Conservar el número permite producir errores como `line 4: invalid zone type` aunque
haya comentarios o líneas vacías.

Los comentarios son de línea completa. Un `#` al final de una directiva no se elimina
como comentario en línea.

### Paso 2: leer `nb_drones`

El primer registro de datos debe ser:

```text
nb_drones: <entero positivo>
```

`_parse_drone_count()` comprueba la directiva, que solo haya dígitos y que el valor sea
mayor que cero.

### Paso 3: crear acumuladores temporales

Mientras recorre el resto de líneas, `parse()` rellena:

```python
zones: dict[str, Zone] = {}
connections: list[Connection] = []
connection_keys: set[tuple[str, str]] = set()
start: str | None = None
end: str | None = None
```

Cada estructura tiene una responsabilidad:

- `zones` guarda los nodos y permite detectar nombres repetidos;
- `connections` conserva las aristas en orden de aparición;
- `connection_keys` detecta rápidamente duplicados bidireccionales;
- `start` y `end` comprueban que exista exactamente un punto de cada tipo.

### Paso 4: separar directiva y valor

Cada línea se divide en el primer `:`:

```text
prefijo: contenido
```

Los prefijos aceptados son `start_hub`, `end_hub`, `hub` y `connection`. Una segunda
aparición de `nb_drones`, una directiva desconocida o una línea sin `:` produce un
error inmediato.

### Paso 5: separar cuerpo y metadatos

`_split_metadata()` divide una entrada como:

```text
junction 1 -2 [max_drones=3 color=blue zone=priority]
```

en:

```text
cuerpo = "junction 1 -2"
metadatos = {
    "max_drones": "3",
    "color": "blue",
    "zone": "priority",
}
```

Los metadatos todavía son cadenas. Cada método específico decide qué claves admite y
convierte los valores necesarios. Se rechazan corchetes mal formados, bloques vacíos,
tokens sin `=`, claves repetidas y claves desconocidas.

### Paso 6: construir una zona

`_parse_zone()` exige tres campos en el cuerpo:

```text
<nombre> <x> <y>
```

Después:

1. valida que el nombre no contenga espacios ni guiones;
2. valida y convierte `x` e `y` a `int`, permitiendo coordenadas negativas;
3. acepta solo `zone`, `color` y `max_drones` como metadatos;
4. convierte el tipo textual a `ZoneType`;
5. valida que el color sea una palabra;
6. convierte la capacidad a entero positivo;
7. devuelve un `Zone` inmutable.

Si faltan metadatos se aplican los valores predeterminados: zona normal, sin color y
capacidad 1.

### Paso 7: construir una conexión

`_parse_connection()` exige exactamente:

```text
<zona1>-<zona2>
```

Después:

1. valida ambos nombres;
2. impide una conexión de una zona consigo misma;
3. comprueba que ambos extremos ya estén en `zones`;
4. acepta únicamente el metadato `max_link_capacity`;
5. valida que la capacidad sea un entero positivo;
6. devuelve una `Connection` inmutable.

Las zonas deben aparecer antes que las conexiones que las mencionan. Por eso no puede
haber referencias hacia una zona definida más adelante.

Al volver a `parse()`, `connection.key` se compara con `connection_keys`. Esto detecta
tanto una repetición exacta como la repetición en orden inverso.

### Paso 8: validación final y creación del grafo

Una vez leídas todas las líneas, se comprueba que:

- existe un `start_hub`;
- existe un `end_hub`;
- sus nombres son distintos.

Solo entonces se construye:

```python
Graph(nb_drones, zones, connections, start, end)
```

Por tanto, el resto del programa recibe un grafo completo o una excepción; nunca un
grafo parcialmente parseado.

## 8. Modelos del estado de simulación

Los siguientes modelos no vienen directamente del archivo. El motor los crea mientras
usa el grafo.

### `Drone`

Representa el estado actual de un dron:

| Campo | Significado |
|---|---|
| `identifier` | Número único usado en tokens como `D1` |
| `zone` | Zona actual o `None` si está en tránsito/entregado |
| `transit` | Información del vuelo restringido o `None` |
| `delivered` | Indica si alcanzó el final |

El motor crea la flota con identificadores desde 1 hasta `graph.nb_drones`, todos en
`graph.start`:

```python
Drone(1, graph.start)
Drone(2, graph.start)
...
```

Es la única `dataclass` mutable de `models.py`. Al moverse, el motor modifica `zone`,
`transit` y `delivered`.

### `Transit`

Existe cuando un dron tarda un turno adicional en entrar a una zona restringida:

```python
Transit(
    source="A",
    destination="tunnel",
    connection=connection_a_tunnel,
)
```

Guardar el objeto `Connection` permite contabilizar su capacidad también durante el
turno de llegada. La propiedad `label` devuelve `"A-tunnel"`, que se utiliza en el
token de tránsito.

## 9. Modelos del resultado

### `Movement`

Un `Movement` es un evento ya ocurrido, no la posición viva del dron:

| Campo | Significado |
|---|---|
| `drone_id` | Dron que se movió |
| `destination` | Zona o etiqueta de conexión mostrada |
| `color` | Color opcional del destino |
| `in_transit` | Distingue un vuelo restringido de una llegada |

`token()` genera el protocolo obligatorio:

```text
Movement(1, "A").token()          -> D1-A
Movement(1, "A-tunnel").token()   -> D1-A-tunnel
```

`in_transit` no cambia el token. Es información adicional que el visualizador web usa
para animar al dron sobre la conexión.

### `SimulationResult`

Al terminar, el motor convierte su historial temporal en un resultado inmutable:

```python
SimulationResult(
    turns=(
        (Movement(...), Movement(...)),  # turno 1
        (Movement(...),),                # turno 2
    ),
    drone_count=2,
    total_movements=3,
)
```

`turns` es una tupla de turnos y cada turno es una tupla de movimientos. La propiedad
`turn_count` devuelve `len(turns)`.

Esta estructura separa el resultado del motor que lo produjo. Los visualizadores pueden
leerla, pero no necesitan acceso a la lista mutable de drones.

## 10. Cómo usa cada componente los modelos

| Componente | Modelos que consume | Qué hace con ellos |
|---|---|---|
| `MapParser` | Crea `Zone`, `Connection`, `Graph` y `ZoneType` | Convierte y valida la entrada |
| `RoutePlanner` | `Graph`, `Connection`, `ZoneType` | Calcula distancias y devuelve candidatos |
| `SimulationEngine` | Todos los modelos | Mantiene drones, capacidades y movimientos |
| `TerminalVisualizer` | `Movement`, `SimulationResult` | Imprime un turno por línea |
| `WebVisualizer` | `Graph`, `SimulationResult` | Construye el JSON del grafo y la animación |

### Uso desde `RoutePlanner`

El planificador consulta:

- `graph.zones[name]` para conocer el tipo y coste de una zona;
- `graph.neighbours(name)` para recorrer solo destinos accesibles;
- `graph.start` y `graph.end` para validar y calcular distancias.

No cambia ningún modelo.

### Uso desde `SimulationEngine`

El motor consulta el mapa estático y mantiene por separado:

- una lista privada de `Drone`;
- `_occupancy`, un contador por nombre de zona;
- `link_usage`, un contador por `Connection.key` que se reinicia cada turno;
- `reservations`, plazas comprometidas para zonas restringidas;
- una lista de `Movement` por turno.

La ocupación no se guarda dentro de `Zone`. Hacerlo mezclaría la definición permanente
del mapa con el estado temporal de una ejecución.

### Uso desde los visualizadores

El visualizador de terminal recorre `SimulationResult.turns` y llama a `token()` para
cada movimiento.

El visualizador web serializa dos bloques:

```text
graph:
    droneCount, start, end, zones, connections

simulation:
    turnCount, totalMovements, turns
```

El navegador recibe una copia JSON. Solo reconstruye y anima lo que Python ya calculó;
no modifica el `Graph` ni vuelve a ejecutar el algoritmo.

## 11. Ejemplo completo: del texto a la salida

Entrada:

```text
nb_drones: 1
start_hub: start 0 0 [color=green]
hub: tunnel 1 0 [zone=restricted color=blue]
end_hub: goal 2 0 [color=red]
connection: start-tunnel
connection: tunnel-goal
```

### Objetos creados por el parser

```text
Zone("start", 0, 0, NORMAL, "green", 1)
Zone("tunnel", 1, 0, RESTRICTED, "blue", 1)
Zone("goal", 2, 0, NORMAL, "red", 1)

Connection("start", "tunnel", 1)
Connection("tunnel", "goal", 1)

Graph(
    nb_drones=1,
    zones={"start": ..., "tunnel": ..., "goal": ...},
    connections=[...],
    start="start",
    end="goal",
)
```

### Evolución de los modelos dinámicos

```text
Inicial:
Drone(identifier=1, zone="start", transit=None, delivered=False)

Tras iniciar el movimiento restringido:
Drone(identifier=1, zone=None, transit=Transit("start", "tunnel", ...),
      delivered=False)
Movement(drone_id=1, destination="start-tunnel", in_transit=True)

Tras completar la llegada:
Drone(identifier=1, zone="tunnel", transit=None, delivered=False)
Movement(drone_id=1, destination="tunnel", in_transit=False)

Tras llegar a la meta:
Drone(identifier=1, zone=None, transit=None, delivered=True)
Movement(drone_id=1, destination="goal", in_transit=False)
```

Salida final:

```text
D1-start-tunnel
D1-tunnel
D1-goal
```

## 12. Ideas que conviene recordar

1. `Zone` es un nodo y `Connection` es una arista bidireccional.
2. El diccionario `zones` permite buscar datos por nombre.
3. La lista `connections` conserva cada arista una vez.
4. `_adjacency` guarda cada arista bajo sus dos extremos para consultar vecinos rápido.
5. El parser construye y valida; `Graph` indexa; `RoutePlanner` decide; el motor mueve.
6. El grafo es estático. `Drone` y los contadores representan el estado mutable.
7. `Movement` registra un evento y `SimulationResult` agrupa el historial completo.
8. Los visualizadores leen los modelos, pero no toman decisiones de ruta.

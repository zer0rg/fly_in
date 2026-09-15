# Funcionamiento del algoritmo

Este documento explica cómo `Fly-in` decide las rutas y organiza el movimiento de los
drones. La solución tiene dos etapas separadas:

1. `RoutePlanner` calcula cuánto cuesta llegar desde cada zona hasta la meta.
2. `SimulationEngine` usa esa información para decidir, turno a turno, qué drones
   pueden avanzar sin superar la capacidad de zonas ni conexiones.

La primera etapa se ejecuta una sola vez. La segunda reutiliza sus resultados hasta que
todos los drones llegan al destino.

## 1. Representación del mapa

El parser transforma el archivo de entrada en un grafo no dirigido:

- cada `Zone` es un nodo;
- cada `Connection` es una arista bidireccional;
- `Graph` mantiene una lista de adyacencia para consultar los vecinos de una zona;
- las zonas `blocked` se excluyen al consultar vecinos, así que nunca pueden formar
  parte de una ruta;
- inicio y final no tienen límite de ocupación;
- el resto de zonas tiene `max_drones`, con valor predeterminado 1;
- cada conexión tiene `max_link_capacity`, también con valor predeterminado 1.

El coste de un movimiento depende de la **zona a la que se entra**:

| Tipo de destino | Coste | Comportamiento |
|---|---:|---|
| `normal` | 1 turno | Llegada en el mismo turno |
| `priority` | 1 turno | Como una normal, pero gana los empates de ruta |
| `restricted` | 2 turnos | Un turno en tránsito y otro para completar la llegada |
| `blocked` | Infinito | No se puede entrar ni atravesar |

Las coordenadas y el color sirven para la visualización; no influyen en la selección de
la ruta.

## 2. Cálculo de distancias: Dijkstra inverso

`RoutePlanner` ejecuta Dijkstra una sola vez, empezando en la zona final y recorriendo
el grafo hacia atrás. El resultado es un diccionario:

```text
distances[zona] = coste mínimo desde esa zona hasta el final
```

Se usa una cola de prioridad (`heapq`). Inicialmente la meta tiene distancia 0 y el
resto de zonas, infinito.

### Relajación de una arista

Supongamos que Dijkstra ha extraído la zona `u` y examina una zona vecina `v`. Como la
búsqueda va en sentido inverso, el movimiento real que representa es `v -> u`. Por eso
se suma el coste de entrar en `u`, no el de entrar en `v`:

```text
candidata(v) = distancia(u) + coste_entrada(u)
```

Si esa distancia candidata mejora la conocida para `v`, se guarda y `v` vuelve a
insertarse en la cola de prioridad.

### Ejemplo

Para este camino:

```text
start -- A -- tunnel(restricted) -- goal
```

las distancias quedan así:

```text
goal   = 0
tunnel = 1   # entrar en goal cuesta 1
A      = 3   # entrar en tunnel cuesta 2, más 1 restante
start  = 4   # entrar en A cuesta 1, más 3 restantes
```

La tabla sirve para todos los drones. No se vuelve a ejecutar Dijkstra para cada uno ni
en cada turno.

Si la distancia del inicio sigue siendo infinita al terminar, no existe una ruta
accesible hasta la meta y se lanza `NoRouteError` antes de comenzar la simulación.

## 3. Selección de los siguientes pasos

Cuando un dron está en una zona, `RoutePlanner.candidates()` obtiene sus vecinos
accesibles y conserva únicamente los que cumplen:

```text
distancia(vecino) < distancia(zona_actual)
```

Exigir una disminución estricta tiene dos efectos:

- cada movimiento acerca al dron a la meta según la métrica precalculada;
- un dron no puede entrar en ciclos ni desviarse hacia un callejón sin salida.

Los candidatos se ordenan por la siguiente clave:

```text
(
    coste_entrada(vecino) + distancia(vecino),
    prioridad_de_la_zona,
    nombre_de_la_zona,
)
```

Por tanto, primero se intenta la continuación de menor coste total. Si varias opciones
cuestan lo mismo, una zona `priority` se prueba antes que las demás. El nombre resuelve
el último empate y hace que el resultado sea reproducible.

La prioridad no reduce el coste numérico de la ruta: solo actúa como desempate entre
alternativas de igual coste.

## 4. Estado de un dron

Durante la simulación, un dron se encuentra exactamente en uno de estos estados:

| Estado | `zone` | `transit` | `delivered` |
|---|---|---|---|
| Situado en una zona | nombre de zona | `None` | `False` |
| En camino a una restringida | `None` | objeto `Transit` | `False` |
| Entregado | `None` | `None` | `True` |

Todos empiezan en `start`. La ocupación del inicio no se incluye en el contador porque
su capacidad es ilimitada. Cuando un dron alcanza `end`, queda entregado y deja de
participar en turnos posteriores.

## 5. Planificación de un turno

Cada turno se divide en dos fases. Aunque el motor procesa eventos en un orden concreto
para resolver conflictos, todos los movimientos generados pertenecen al mismo turno
simulado.

### Fase 1: completar tránsitos obligatorios

Primero llegan los drones que entraron en una conexión hacia una zona `restricted` en
el turno anterior. Para cada uno:

1. se consume capacidad de esa conexión durante el turno actual;
2. se elimina su estado `Transit`;
3. se ocupa el destino, o se marca como entregado si es la meta;
4. se genera el movimiento `D<ID>-<destino>`.

Esos drones no pueden volver a salir en el mismo turno. La llegada no puede posponerse:
la plaza fue reservada cuando comenzó el tránsito.

### Fase 2: mover drones estacionados

Después se consideran los drones que están en una zona y que no acaban de completar un
tránsito. Se ordenan por:

1. menor distancia restante a la meta;
2. menor identificador en caso de empate.

Mover primero los drones más cercanos a la meta ayuda a liberar las zonas delanteras y
permite que los que están detrás ocupen ese espacio dentro del mismo turno.

Para cada dron se recorren sus candidatos ya ordenados. Un movimiento solo es posible
si se cumplen las dos condiciones siguientes:

```text
uso_actual_de_la_conexión < max_link_capacity

ocupación_del_destino + reservas_del_destino < max_drones
```

La segunda condición no se aplica a `start` ni a `end`, que son ilimitados. Si un
candidato está lleno, se prueba el siguiente. Si ninguno está disponible, el dron
espera y no aparece en la salida del turno.

Cuando encuentra un movimiento válido, el motor:

1. libera inmediatamente la capacidad de la zona de origen;
2. incrementa el uso de la conexión;
3. actualiza el estado del dron;
4. registra un único evento `Movement`;
5. deja de buscar más movimientos para ese dron.

Esta actualización inmediata es la que permite representar correctamente que una zona
abandonada puede ser ocupada por otro dron durante el mismo turno.

## 6. Zonas restringidas y reservas

Entrar en una zona `restricted` necesita dos turnos:

```text
turno N:     D1-origen-destino   # el dron queda en Transit
turno N + 1: D1-destino          # llegada obligatoria
```

Al iniciar el tránsito, el dron deja su origen, pero todavía no incrementa la ocupación
del destino. En su lugar incrementa `reservations[destino]`. De esta forma, ningún otro
movimiento del mismo turno puede utilizar la plaza que necesitará al llegar.

La reserva garantiza que en el turno siguiente la llegada se pueda completar sin
esperar sobre la conexión, algo prohibido por las reglas del proyecto.

El uso de una conexión se cuenta por una clave independiente de la dirección. Por
ejemplo, `A -> B` y `B -> A` comparten la misma capacidad de `A-B`. Un tránsito
restringido consume esa conexión tanto al comenzar el viaje como al completar la
llegada en el turno siguiente.

## 7. Pseudocódigo completo

### Preprocesamiento

```text
función calcular_distancias(grafo, final):
    distancia[zona] = infinito para toda zona
    distancia[final] = 0
    cola = [(0, final)]

    mientras cola no esté vacía:
        distancia_actual, u = extraer_mínimo(cola)
        si la entrada está obsoleta:
            continuar

        para cada vecino accesible v de u:
            candidata = distancia_actual + coste_entrada(u)
            si candidata < distancia[v]:
                distancia[v] = candidata
                insertar(candidata, v)

    devolver distancia
```

### Simulación

```text
mientras quede algún dron sin entregar:
    movimientos = []
    uso_conexiones = contador vacío
    reservas = contador vacío

    completar todos los tránsitos del turno anterior

    estacionados = drones que están en una zona y no acaban de llegar
    ordenar estacionados por (distancia restante, identificador)

    para cada dron estacionado:
        candidatos = vecinos que reducen estrictamente la distancia
        ordenar candidatos por (coste total, prioridad, nombre)

        para cada destino candidato:
            si la conexión está llena:
                continuar
            si el destino está lleno contando sus reservas:
                continuar

            liberar origen
            consumir conexión

            si destino es restricted:
                crear Transit y reservar destino
            si destino es end:
                marcar dron como entregado
            en otro caso:
                ocupar destino

            registrar movimiento
            dejar de probar candidatos para este dron

    si no se produjo ningún movimiento:
        informar de interbloqueo
```

El motor también impone un límite de seguridad de 10 000 turnos. Alcanzarlo genera un
`SimulationError` en lugar de ejecutar indefinidamente.

## 8. Ejemplo de planificación

En el mapa lineal `start -> A -> B -> goal`, con capacidad 1 en cada zona y conexión,
dos drones se canalizan de esta forma:

| Turno | Movimientos | Estado relevante al terminar |
|---:|---|---|
| 1 | `D1-A` | D1 ocupa A; D2 espera en start |
| 2 | `D1-B D2-A` | D1 libera A antes de que D2 entre |
| 3 | `D1-goal D2-B` | D1 entregado; D2 ocupa B |
| 4 | `D2-goal` | Todos entregados |

Este *pipeline* aparece porque los drones cercanos a la meta se procesan primero y sus
salidas liberan capacidad inmediatamente.

## 9. Invariantes de seguridad

Las decisiones del motor mantienen estas propiedades:

- un dron no entregado está en una zona o en tránsito, nunca en ambos;
- ningún dron entra en una zona bloqueada;
- un dron realiza como máximo una acción por turno;
- la ocupación y las reservas nunca superan `max_drones`;
- el uso bidireccional de una conexión nunca supera `max_link_capacity`;
- toda entrada en una zona restringida tiene una plaza de llegada reservada;
- cada paso elegido reduce estrictamente la distancia restante;
- inicio y final admiten cualquier número de drones;
- los desempates producen siempre el mismo resultado para la misma entrada.

Si todavía quedan drones pero un turno no produce movimientos, el motor considera que
ha alcanzado un interbloqueo y lanza `SimulationError`.

## 10. Complejidad

Sean:

- `V`: número de zonas;
- `E`: número de conexiones;
- `D`: número de drones;
- `T`: número de turnos simulados;
- `grado`: número medio de vecinos examinados por dron.

Los costes principales son:

| Operación | Tiempo | Memoria adicional |
|---|---:|---:|
| Construir grafo y adyacencia | `O(V + E)` | `O(V + E)` |
| Dijkstra inverso | `O((V + E) log V)` | `O(V + E)` en el peor caso |
| Ordenar drones en un turno | `O(D log D)` | `O(D)` |
| Ordenar y probar candidatos de un turno | `O(D * grado * log grado)` | `O(D + V + E)` |
| Simulación completa | `O((V + E) log V + T * (D log D + D * grado * log grado))` | `O(V + E + D + salida)` |

El historial de movimientos se conserva para generar la salida y alimentar la
visualización web; por eso su memoria crece con el número total de movimientos.

## 11. Alcance de la optimización

Dijkstra sí obtiene el camino ponderado mínimo para un dron aislado. Sin embargo, el
planificador de la flota es **voraz**: en cada turno toma la mejor opción disponible
según las distancias y capacidades actuales.

Esto evita ciclos, callejones sin salida y muchos bloqueos, además de cumplir los
objetivos de los mapas de referencia. No obstante, no demuestra que el número total de
turnos sea el mínimo posible para cualquier grafo. En ciertos mapas, repartir drones por
una ruta individualmente más larga podría mejorar el rendimiento global, pero el filtro
de distancia estrictamente decreciente puede impedir ese desvío.

Una futura optimización global podría usar flujo con coste, rutas alternativas o
búsqueda sobre estados. La separación actual entre `RoutePlanner` y
`SimulationEngine` permite sustituir la estrategia sin modificar el parser ni los
visualizadores.

## 12. Correspondencia con el código

| Concepto | Implementación |
|---|---|
| Coste por tipo de zona | `ZoneType.movement_cost` en `src/models.py` |
| Vecinos accesibles | `Graph.neighbours()` en `src/models.py` |
| Dijkstra inverso | `RoutePlanner._distances_to_end()` en `src/pathfinding.py` |
| Orden de candidatos | `RoutePlanner._candidate_key()` en `src/pathfinding.py` |
| Bucle de simulación | `SimulationEngine.run()` en `src/simulation.py` |
| Fases de un turno | `SimulationEngine._run_turn()` en `src/simulation.py` |
| Llegadas restringidas | `SimulationEngine._complete_transits()` |
| Validación de capacidades | `SimulationEngine._has_zone_capacity()` |
| Aplicación de un movimiento | `SimulationEngine._try_move()` |

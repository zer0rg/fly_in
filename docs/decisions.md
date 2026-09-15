# Decisiones técnicas explicadas

Este documento explica **por qué** se eligió cada solución, qué alternativa existía y
qué coste tiene. Es el documento principal para defender el diseño.

## 1. Separar responsabilidades

**Problema:** parser, algoritmo, simulación y salida cambian por motivos distintos.

**Decisión:** separar `MapParser`, `Graph`, `RoutePlanner`, `SimulationEngine` y
`TerminalVisualizer`, coordinados por `FlyInApplication`.

**Por qué:** cada clase tiene un único motivo de cambio. El parser se prueba sin simular
y el planificador se puede sustituir sin tocar la entrada.

**Alternativa descartada:** un script procedural con diccionarios globales. Es más corto
al principio, pero mezcla estados, dificulta pruebas e incumple el diseño orientado a
objetos exigido.

**Consecuencia:** existen más archivos, pero las fronteras son claras y una modificación
en vivo afecta a menos código.

## 2. `dataclass` y `Enum` estándar

**Problema:** hacen falta tipos claros, igualdad consistente y poca lógica repetitiva.

**Decisión:** usar `dataclass` para los datos y `ZoneType` como `Enum`.

**Por qué:** generan constructores tipados sin dependencia de ejecución. El enum evita
cadenas mágicas mal escritas.

**Alternativas descartadas:** diccionarios, que permiten claves ausentes; Pydantic, que
añadiría una dependencia y duplicaría validaciones que necesitan números de línea.

**Consecuencia:** el parser controla el formato y el programa solo usa la librería
estándar al ejecutarse.

## 3. Topología inmutable y drones mutables

**Problema:** el mapa no cambia durante la simulación, pero los drones sí.

**Decisión:** zonas, conexiones, tránsitos, movimientos y resultados son `frozen`; cada
`Drone` es mutable.

**Por qué:** un cambio accidental del mapa falla pronto, mientras que el estado del dron
puede actualizarse sin crear un objeto nuevo en cada turno.

**Alternativa descartada:** hacer todo mutable debilita invariantes; hacer todo inmutable
complica el bucle principal.

**Consecuencia:** el tipo expresa el ciclo de vida real de cada dato.

## 4. Lista de adyacencia

**Problema:** hay que obtener rápidamente los vecinos de una zona.

**Decisión:** `Graph` usa `dict[str, list[Connection]]`.

**Por qué:** los mapas son dispersos; ocupa `O(V + E)` y recorrer vecinos cuesta lo
proporcional al grado de la zona.

**Alternativa descartada:** una matriz `V x V` ocuparía `O(V²)` aunque casi todos los
pares no estén conectados.

**Consecuencia:** consultar una arista arbitraria no es constante, pero recorrer vecinos,
que es la operación importante, resulta eficiente.

## 5. Clave canónica para conexiones

**Problema:** `a-b` y `b-a` representan la misma arista.

**Decisión:** `Connection.key` ordena ambos nombres.

**Por qué:** una sola representación permite detectar duplicados y compartir el contador
de capacidad en los dos sentidos.

**Alternativa descartada:** comprobar manualmente ambas orientaciones cada vez, lo que
duplica lógica.

**Consecuencia:** se aprovecha la regla del subject que prohíbe guiones en nombres.

## 6. Parser manual, secuencial y estricto

**Problema:** cualquier error debe detener el programa indicando línea y causa.

**Decisión:** recorrer las líneas en orden, analizar cada directiva y validar de
inmediato.

**Por qué:** conserva el número de línea y aplica naturalmente la regla de que las
conexiones solo usan zonas ya definidas.

**Alternativas descartadas:** una expresión regular gigante sería difícil de mantener;
validar todo al final perdería contexto preciso.

**Consecuencia:** el código es más explícito y largo, pero cada error corresponde a una
regla concreta.

## 7. Dijkstra y no BFS

**Problema:** entrar en una zona restringida tarda 2 turnos; no todas las transiciones
pesan igual.

**Decisión:** usar Dijkstra con `heapq`.

**Por qué:** garantiza la menor distancia ponderada con pesos no negativos.

**Alternativas descartadas:** BFS minimiza cantidad de aristas, no turnos. Bellman-Ford
admite pesos negativos inexistentes aquí y es más lento.

**Consecuencia:** el preprocesamiento cuesta `O((V + E) log V)`.

## 8. Dijkstra inverso y cacheado

**Problema:** todos los drones comparten un destino.

**Decisión:** empezar Dijkstra en el final y guardar una distancia restante por zona.

**Por qué:** una única ejecución sirve a toda la flota y permite valorar cada siguiente
paso en tiempo constante tras consultar vecinos.

**Alternativa descartada:** una búsqueda por dron repetiría el mismo trabajo `D` veces.

**Consecuencia:** al relajar hacia atrás desde `u`, debe sumarse el coste de entrar en
`u` en la dirección original.

## 9. Reducir estrictamente la distancia

**Problema:** los mapas contienen ciclos y callejones.

**Decisión:** solo aceptar vecinos cuya distancia restante sea menor.

**Por qué:** demuestra que un dron nunca cicla y descarta ramas sin salida.

**Alternativa descartada:** permitir cualquier vecino y guardar visitados evita algunos
ciclos, pero no define cómo recuperar un desvío.

**Consecuencia:** un desvío hacia una distancia mayor podría aliviar congestión, pero el
greedy actual no puede usarlo. Es una limitación consciente.

## 10. Prioridad como desempate

**Problema:** una zona `priority` cuesta 1, pero debe preferirse.

**Decisión:** ante el mismo coste total, ordenar primero la zona prioritaria.

**Por qué:** expresa preferencia sin cambiar la duración oficial.

**Alternativa descartada:** darle coste 0 haría que el planificador y la simulación
midieran cosas diferentes.

**Consecuencia:** una zona prioritaria gana empates, no vence a una ruta realmente más
corta.

## 11. Greedy desde la meta hacia atrás

**Problema:** una salida libera capacidad durante el mismo turno.

**Decisión:** mover primero los drones con menor distancia restante.

**Por qué:** el delantero libera su hueco antes de evaluar al siguiente, formando una
tubería compatible con el estado simultáneo final.

**Alternativas descartadas:** ordenar solo por ID puede bloquear artificialmente al de
detrás; explorar todas las combinaciones crece exponencialmente.

**Consecuencia:** es rápido y cumple los benchmarks, pero una decisión local puede
concentrar drones en un cuello de botella. No prueba optimalidad global.

## 12. Contadores de ocupación y de enlaces

**Problema:** las zonas mantienen ocupación entre turnos; las conexiones limitan uso en
un único turno.

**Decisión:** un `Counter` persistente para zonas y otro nuevo cada turno para aristas.

**Por qué:** la vida temporal de cada restricción se refleja directamente en los datos.

**Alternativa descartada:** recorrer todos los drones para recalcular cada consulta
repetiría trabajo y complicaría tránsitos.

**Consecuencia:** toda entrada y salida debe actualizar los contadores correctamente.

## 13. Tránsito restringido explícito

**Problema:** durante el primer turno de un movimiento restringido el dron no está en
ninguna zona.

**Decisión:** crear `Transit(source, destination, connection)`.

**Por qué:** representa exactamente que ocupa una conexión y que debe llegar después.

**Alternativa descartada:** ponerlo inmediatamente en destino y añadir una espera
contaría ocupación y salida de forma incorrecta.

**Consecuencia:** el primer turno imprime la conexión; el segundo, la llegada. Llegar
consume la acción de ese turno.

## 14. Reservar el destino restringido

**Problema:** un dron no puede esperar en una conexión si el destino está lleno.

**Decisión:** comprobar `ocupación + reservas < capacidad` antes de iniciar el tránsito.

**Por qué:** convierte la llegada futura obligatoria en un recurso ya comprometido.

**Alternativa descartada:** comprobar solo al llegar podría dejar al dron sin estado
legal.

**Consecuencia:** es seguro pero conservador; no confía en una salida futura que aún no
ha sido planificada.

## 15. Inicio y final ilimitados

**Problema:** el subject los exceptúa de `max_drones`.

**Decisión:** no contarlos como zonas ordinarias y aceptar siempre capacidad en ellos.

**Por qué:** expresa directamente la regla sin números artificialmente grandes.

**Alternativa descartada:** asignarles capacidad `nb_drones` mezcla la excepción con un
valor normal.

**Consecuencia:** su metadata se analiza, pero el motor ignora su capacidad.

## 16. Separar estado y presentación

**Problema:** el motor necesita datos ricos; el protocolo necesita strings exactos.

**Decisión:** producir objetos `Movement` y renderizarlos después.

**Por qué:** permite probar sin capturar stdout y añadir otra interfaz sin tocar reglas.

**Alternativa descartada:** imprimir dentro de `_try_move()` acoplaría simulación y UI.

**Consecuencia:** se guarda el historial. Para millones de turnos podría usarse un
iterador, sacrificando métricas retrospectivas fáciles.

## 17. Visualización web separada y protocolo intacto

**Problema:** una lista terminal no muestra espacialmente nodos, conexiones y drones. Una
interfaz rica rompería el formato si se mezclara con stdout.

**Decisión:** el modo predeterminado usa `TerminalVisualizer`; `--web` inicia un servidor
local y entrega el mismo resultado a una interfaz SVG. `--stats` sigue usando stderr.

**Por qué:** los correctores reciben tokens exactos. Las personas ven el grafo, caminos,
drones, ocupación, tránsitos y progreso en una representación espacial.

**Alternativas descartadas:** un dashboard ANSI seguía siendo una lista difícil de leer;
Tkinter mantendría todo en Python, pero su disponibilidad varía y su UI es menos flexible;
Flask/FastAPI añadirían una dependencia innecesaria para cuatro rutas locales.

**Consecuencia:** Python conserva toda la lógica del proyecto. JavaScript solo reproduce
datos inmutables y controla la UI. El servidor bloquea hasta `Ctrl+C`, se limita a
localhost y no requiere Internet.

## 18. Capturar únicamente errores esperados

**Problema:** un mapa malo no debe mostrar traceback, pero un bug real no debe ocultarse.

**Decisión:** capturar `FlyInError`, `OSError` y `ValueError` conocidos.

**Por qué:** los fallos normales son limpios y los defectos inesperados siguen siendo
depurables.

**Alternativa descartada:** `except Exception` convertiría bugs en falsos errores de
usuario.

**Consecuencia:** un nuevo error esperado debe pertenecer a `FlyInError` o añadirse de
forma consciente.

## 19. Salida determinista

**Problema:** resultados variables dificultan pruebas y depuración.

**Decisión:** desempatar por prioridad, nombre de zona e ID de dron.

**Por qué:** misma entrada significa misma salida.

**Alternativa descartada:** conjuntos sin orden o selección aleatoria.

**Consecuencia:** otro desempate podría mejorar un mapa concreto; debe medirse contra
todos antes de cambiarlo.

## 20. Pruebas por reglas y rendimiento

**Problema:** una salida plausible puede violar una regla sutil.

**Decisión:** combinar pruebas unitarias con benchmarks de integración.

**Por qué:** las unitarias localizan fallos y las completas detectan regresiones. La
prueba «llegar y salir en el mismo turno» protege un fallo real hallado al desarrollar.

**Alternativa descartada:** comprobar solo que el programa termina no demuestra un
calendario válido.

**Consecuencia pendiente:** falta un `ScheduleValidator` independiente que reproduzca
los turnos sin reutilizar la lógica del motor.

## Resumen de compromisos

| Se prioriza | A cambio de |
|---|---|
| Corrección fácil de razonar | No demostrar el óptimo global |
| Cero dependencias de ejecución | Parser más explícito y largo |
| Distancias cacheadas | Memoria `O(V)` adicional |
| Determinismo | No explorar empates aleatoriamente |
| Historial fácil de probar | Memoria proporcional a la salida |
| Reservas seguras | Planificación algo conservadora |

En una defensa no conviene negar los compromisos. Conviene explicar por qué son
apropiados para este subject y qué módulo permite cambiar cada uno.

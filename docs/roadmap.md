# Hoja de ruta: cómo continuar y terminar

El repositorio ya es una base obligatoria funcional. Esta hoja de ruta ordena el trabajo
restante por riesgo y explica por qué merece la pena hacerlo.

## Fase 1: demostrar la corrección de forma independiente

### Trabajo

- Crear `ScheduleValidator`, capaz de reproducir un `SimulationResult` sin reutilizar la
  lógica interna del motor.
- Validar una acción por dron, adyacencia, duración de tránsito, zonas bloqueadas,
  capacidades y entrega final.
- Añadir casos inválidos para corchetes, metadata duplicada, coordenadas malas, extremos
  ausentes, autoenlaces, capacidades cero y segundo `nb_drones`.
- Probar saltos de línea Windows, Unicode, archivos ilegibles y muchos drones.

### Por qué es prioritario

Las pruebas actuales comprueban reglas concretas y resultados, pero el mismo motor que
crea el calendario mantiene sus contadores. Un validador independiente puede descubrir
un error conceptual compartido por varias funciones.

### Criterio de finalización

Todo calendario de la suite debe pasar por un segundo modelo de reglas independiente.

## Fase 2: mejorar la distribución de rutas

### Riesgo actual

El greedy puede concentrar todos los drones en la ruta individual más corta aunque dos
rutas paralelas terminen antes la flota completa.

### Progresión recomendada

1. Enumerar un conjunto limitado de caminos simples mediante DFS propio con poda.
2. Calcular latencia y cuello de botella estimado de cada camino.
3. Asignar drones para minimizar el último turno de llegada, no solo el coste individual.
4. Mantener las comprobaciones dinámicas de capacidad como última capa de seguridad.
5. Comparar primero turnos y después movimientos/coste total.

### Por qué no implementar directamente una búsqueda exhaustiva

El número de rutas y calendarios crece muy rápido. Una solución difícil de explicar puede
ser peor para una defensa de 42 aunque gane algún turno. Conviene avanzar con mapas
adversarios pequeños y medir cada mejora.

### Opción avanzada

Representar `(zona, turno)` como grafo expandido en el tiempo y resolver flujo con
aristas residuales propias. Puede acercarse o demostrar un makespan mínimo para un
horizonte fijo, pero la memoria crece con dicho horizonte.

### Criterio de finalización

Crear mapas donde una ruta corta pierda frente a dos rutas paralelas y mejorar el número
de turnos sin empeorar los benchmarks actuales.

## Fase 3: visualización y métricas

### Ya implementado

- Grafo SVG dinámico con zonas y conexiones visibles.
- Drones animados, incluido tránsito restringido en dos etapas.
- Ocupación/capacidad, entregas, rutas activas y movimientos.
- Play, pausa, pasos, reinicio, línea temporal y velocidad.
- Servidor Python local sin framework ni acceso externo.

### Mejoras opcionales

- Añadir zoom y desplazamiento para mapas extremadamente grandes.
- Detectar y separar visualmente zonas con coordenadas coincidentes.
- Calcular turno medio de entrega, coste ponderado, movimientos por turno y uso de
  cuellos de botella.
- Mantener una GUI, si se hace, como adaptador separado.

### Por qué

Ayuda a explicar el calendario y localizar esperas, pero no debe contaminar el protocolo
obligatorio ni el motor.

### Criterio de finalización

La salida predeterminada debe seguir siendo exactamente compatible; toda vista ampliada
será opcional.

## Fase 4: preparar la entrega

1. Confirmar el login oficial en la primera línea de `README.md`.
2. Ejecutar `make clean`, `make install`, `make test`, `make lint` y
   `make lint-strict`.
3. Ejecutar todos los mapas y volver a registrar los benchmarks.
4. Revisar `git status` y excluir archivos generados.
5. Clonar en un directorio temporal y repetir instalación y ejecución.
6. Simular una evaluación usando [study-guide.md](study-guide.md), sin leer respuestas.
7. Practicar una modificación pequeña y sus pruebas.
8. Etiquetar el commit de entrega solo cuando la rama sea reproducible.

## Definición de terminado

- Cada requisito obligatorio señala código y verificación.
- Un clon limpio instala y ejecuta los comandos documentados.
- Las entradas inválidas producen errores controlados.
- Un validador independiente acepta todos los calendarios.
- Los benchmarks pasan en la versión exacta entregada.
- El propietario explica Dijkstra, coste de entrada, reservas, contadores, complejidad y
  limitación greedy sin ayuda.

## Orden recomendado realista

Si falta tiempo, hazlo en este orden:

1. Comprender y defender el código existente.
2. Validador independiente.
3. Más casos inválidos.
4. Clon limpio y revisión por un compañero.
5. Optimización de varias rutas.
6. Visualización adicional.

La corrección y la capacidad de explicación pesan más que una optimización compleja que
no se pueda justificar durante la evaluación.

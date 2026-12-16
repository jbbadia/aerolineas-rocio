# Fase 3 — Diseño (UX/UI)

**Responsable:** Agente 2, UX/UI Designer.

## Principio

Encontrar el día más barato debe costar **un vistazo y un clic**. El calendario ocupa la columna principal. El resto (vuelta, resumen y vuelos) aparece de forma progresiva cuando hace falta.

## Flujo

1. La página abre con **VLC → IBZ, ida y vuelta, estancia de 2-3 días**, en el mes actual.
2. **Calendario de círculos:** un círculo por día con el precio total de ida y vuelta más bajo que sale ese día. La estrella ★ marca el día más barato del mes.
3. Al pulsar un círculo, el mismo calendario pasa a **"Elige la vuelta"**. Cada día muestra el precio de la VUELTA y sus noches, coloreado respecto a las otras vueltas, y la más barata lleva una estrella. No se preselecciona ninguna vuelta: la elige el usuario, que es el flujo que pidió (ida → precios de vuelta → total). El resumen muestra ida + vuelta = total.
4. El **resumen** muestra ida, vuelta, noches, pasajeros y el precio total con su tipo (en vivo, orientativo o DEMO). Debajo está el botón **"Ver vuelos"**. Las búsquedas en vivo gastan cuota, así que solo se lanzan cuando el usuario lo pide.
5. **Resultados:**
   - Comparativa por aerolínea (o por combinación de aerolíneas).
   - Pestañas para ordenar: más barato, más rápido, mejor calidad-precio y menos escalas.
   - Panel de filtros y tarjetas con ida y vuelta, horarios, duración, escalas, equipaje, fuente y enlace de reserva.

El botón ⇄ invierte la ruta (IBZ → VLC). La URL guarda toda la búsqueda, así que se puede compartir o recargar.

## Colores de los círculos

| Tramo | Color | Significado |
|---|---|---|
| 0 | `#0e7a45`, verde oscuro | Excepcional (el 15 % más barato) |
| 1 | `#4cb86b`, verde claro | Barato |
| 2 | `#f2c12e`, amarillo (texto oscuro, por contraste) | Normal |
| 3 | `#f08a2c`, naranja | Caro |
| 4 | `#dc3f36`, rojo | Muy caro (el 15 % más caro) |
| — | `#d7dce4`, gris | Sin disponibilidad o sin datos (no se puede pulsar) |

La leyenda muestra los rangos en euros **calculados para ese mes**.

## Responsive y accesibilidad

| Pantalla | Distribución |
|---|---|
| Más de 1020 px | Calendario y panel lateral en 2 columnas |
| 820–1020 px | Una sola columna |
| Menos de 820 px | Filtros plegables y tarjetas apiladas |
| Menos de 560 px | Buscador compacto |

- Los círculos se adaptan al ancho (rejilla de 7 columnas `1fr`).
- Botones con `aria-label` descriptivo (fecha, precio y tramo), `aria-pressed` y foco visible.
- Se respeta `prefers-reduced-motion`.
- El color nunca es la única señal: cada círculo muestra el precio en texto.

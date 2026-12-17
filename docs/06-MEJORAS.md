# Fase 7: mejoras propuestas por el equipo de agentes

**Fecha:** 16-12-2026.

**Quién participó:** 4 agentes reales (subagentes de Claude), cada uno con un papel:

- **UX:** Producto y UX
- **D:** Datos de vuelos
- **S:** Seguridad y QA
- **A:** Arquitectura y rendimiento

**Cómo se hizo:**

1. **Ronda 1:** cada agente revisó el código por separado y propuso mejoras, sin modificar nada.
2. **Ronda 2:** cada agente leyó las propuestas de los otros tres, dijo con cuáles estaba de acuerdo y qué riesgos veía, y votó su top 6.

El debate se hizo a través de la sesión principal: los agentes no se escriben directamente, sino que la sesión les pasa las propuestas de los demás.

**Restricciones comunes a todas las propuestas:** todo gratis, nada de scraping y no inventar precios.

## Prioridades acordadas

Los votos son cuántos de los 4 agentes pusieron cada propuesta en su top 6.

| # | Propuesta | Qué resuelve | Votos | Esfuerzo |
|---|---|---|---|---|
| 1 | **S1. Plazos de espera coherentes** | El servicio corta a los 30 s, pero SerpApi espera hasta 45 s. Si Google tarda entre 30 y 45 s, la búsqueda se cobra y el resultado se pierde, y además el usuario suele volver a pulsar. | 4/4 (los 4 la ponen 1.ª) | S |
| 2 | **D1 + S5. Caché por tramo** | Reutilizar el tramo guardado si es reciente y quitar `adults` de la clave de caché. Usar `Promise.allSettled` para no tirar un tramo ya pagado cuando el otro falla. Así no se vuelve a pagar la ida al cambiar solo la vuelta. Ahorra un 30-50 % del cupo de vuelos. | 4/4 (los 4 la ponen 2.ª) | M |
| 3 | **S3. Bloquear peticiones de otras webs** | Hoy cualquier página abierta en el navegador puede gastar el cupo (`<img src="http://127.0.0.1:8787/api/offers…">`), y también es posible el DNS rebinding. Solución: comprobar `Sec-Fetch-Site`, `Origin` y `Host`. Es requisito antes de abrir la app al móvil. | 3/4 | S |
| 4 | **UX1 + D4 (+ A6). Cupo visible y fiable** | Mostrar bajo "Ver vuelos" algo como "Gasta 2 de tus 6 de hoy" o "Gratis, ya buscado". El contador se ajusta con `account.json` y solo puede bajar, nunca subir. El cupo llega dentro de `meta`. | 3/4 | S |
| 5 | **UX2. Marcar los precios guardados u orientativos** | Mostrar `≈` o un borde discontinuo en el círculo, en la leyenda y en el texto para lectores de pantalla. Así no se presenta como actual un precio que no lo es. | 3/4 | S |
| 6 | **A1 + S7. Arranque con un clic y actualizar** | Un solo proceso en el puerto 8787. `actualizar.cmd` con `git pull --ff-only`, `npm ci` y `build`, y salvaguardas: rama main, sin cambios locales, sin tocar `.env` ni `data/`. Además, LICENSE, SECURITY.md y `engines.node`. | 3/4 | S |
| 7 | **A2a + UX3. Móvil fuera de casa con Tailscale** | Tailscale es gratis y privado, y las claves no salen del PC. Añadir manifest (PWA) y que en el móvil se vea el total al elegir la vuelta. Requiere S3, con el nombre `*.ts.net` en la lista de hosts permitidos. | 3/4 | S |
| 8 | **S2. CI en GitHub** | Typecheck y tests en Windows y Ubuntu, dependabot y secret scanning. Requisito antes de las refactorizaciones (A3 y A5) y de `actualizar.cmd`. | 1/4 (en la 2.ª lista de 2 más) | S |
| 9 | **D3. Calendario guardado día a día** | Fusionar día a día en vez de sobrescribir, y usar el mínimo de cada búsqueda de vuelos para actualizar el calendario. Es la base para un futuro historial. | 1/4 | S |
| 10 | **A3 + A4 + UX5. Un solo componente de calendario** | Unificar los dos componentes de calendario. Los colores de la vuelta los calcula el servidor, se muestran las noches bajo cada círculo y la vuelta más barata viene preseleccionada. | 1/4 | M |

## Acuerdos y condiciones del debate

- **D1 y S5 son la misma mejora.** Se hacen en un solo cambio y deben pasar la prueba de coherencia entre calendario y vuelos.
- **Acceso desde el móvil:**
  - Tailscale: sí.
  - Cloudflare Tunnel: solo con Cloudflare Access obligatorio.
  - Render: descartado, porque su disco es efímero y se perderían el contador de cupo y los precios guardados.
- **D5 (refresco programado del calendario):** no se ejecuta con el PC apagado y, con el PC encendido, gastaría cupo aunque nadie use la app. Se cambia por refrescar al arrancar, solo si lo guardado está caducado y queda cupo. Sí se acepta quitar el reintento inmediato con `no_cache`.
- **D2 (Travelpayouts solo ida):** antes hay que comprobar cuántos datos devuelve de verdad. Si se hace, siempre marcado como orientativo (UX2) y con el aviso de UX4.
- **D6 (`price_insights`):** sí. En cambio, `deep_search` y `show_hidden` hay que medirlos antes, porque podrían gastar más cupo o alargar la espera, lo que choca con S1.
- **UX7 ("ayer 62 € → hoy 57 €"):** necesita guardar historial (D3) y solo puede comparar precios en vivo de la misma fuente y del mismo itinerario. La parte de no perder la ida y la vuelta al cambiar pasajeros es barata y se puede hacer ya.
- **A5 (unificar cachés):** solo si se conserva la unificación de peticiones simultáneas, porque si no se pagaría dos veces la misma búsqueda.
- **A6 (escritura asíncrona del almacén):** con una cola en serie, y el guardado al cerrar sigue siendo síncrono.

## Descartado

- Scraping o APIs privadas de aerolíneas.
- Varias cuentas gratuitas de SerpApi.
- Duffel, Amadeus y Kiwi como fuentes principales: no incluyen Ryanair, se cierran o solo admiten socios.

## Estado: implementado el 16-12-2026

| # | Propuesta | Estado |
|---|---|---|
| 1 | S1. Plazos de espera | ✅ Cada proveedor declara `maxDurationMs` y el servicio nunca corta antes. Test con un proveedor lento. |
| 2 | D1 + S5. Caché por tramo | ✅ Un tramo buscado hace menos de 30 min se reutiliza gratis, también con otro número de adultos. Dos peticiones a la vez del mismo tramo pagan una sola búsqueda. Cada tramo se guarda en cuanto llega. |
| 3 | S3. Bloquear otras webs | ✅ Se comprueban `Host`, `Origin` y `Sec-Fetch-Site`, y se aceptan `*.ts.net` y `ALLOWED_HOSTS`. Comprobado en real: las otras webs y el DNS rebinding reciben 403. |
| 4 | UX1 + D4 + A6. Cupo visible | ✅ `GET /api/offers/cost` y el aviso "Gasta N de tus M de hoy" / "Gratis: ya buscado". El cupo viaja en `meta` y se ajusta con `account.json` tras cada búsqueda. Comprobado en real: coste anunciado 1, coste real 1. |
| 5 | UX2. Precios guardados marcados | ✅ `≈` y borde discontinuo en el círculo, en la leyenda y en el texto para lectores de pantalla. |
| 6 | A1 + S7. Arranque y actualizar | ✅ `arrancar.cmd` (un proceso en :8787, comprueba Node y abre el navegador cuando la app responde), `actualizar.cmd` con salvaguardas, LICENSE MIT, SECURITY.md y `engines.node`. |
| 7 | A2a + UX3. Móvil | ✅ Manifest para instalar la app, guía de Tailscale en el README y desplazamiento al total en el móvil. Instalar Tailscale lo tiene que hacer el usuario. |
| 8 | S2. CI | ✅ GitHub Actions (typecheck, tests y build en Ubuntu y Windows) y dependabot. |
| 9 | D3. Calendario día a día | ✅ `serp:days` se fusiona por día con la fecha de cada precio y lo alimentan también las búsquedas de vuelos. Se quitó el reintento inmediato con `no_cache` (D5). |
| 10 | A3 + A4 + UX5 | ✅ `MonthCalendar` común a los dos calendarios. Colores de la vuelta calculados en el servidor y noches bajo cada círculo. La vuelta **no** se preselecciona, para respetar el flujo pedido por el usuario. |
| extra | S4 | ✅ El almacén reintenta el renombrado en Windows (EPERM/EBUSY), escribe el contador de cupo al momento y guarda al cerrar la ventana. |
| extra | S6 | ✅ La web usa el "hoy" del servidor (`/api/providers` → `today`). |
| extra | UX4 | ✅ Si un mes no tiene precios, se muestra un aviso con enlaces a Google Flights y Skyscanner para ese mes. |
| extra | UX7 (parte) | ✅ Cambiar pasajeros, clase o estancia ya no borra la ida y la vuelta elegidas. |

**Hallazgo nuevo en la prueba real:** `google_flights` también responde "sin resultados" de forma intermitente. VLC→IBZ del 15-ene dio 8 vuelos y una hora después 0. Por eso un tramo vacío se trata como fallo reintentable: no se guarda y se usan los últimos vuelos buenos si los hay.

**Pendiente (no acordado o requiere datos):** D2 (Travelpayouts solo ida, hay que medir antes cuántos datos da), D6 (`price_insights`), UX6 (lenguaje técnico en algunos mensajes), UX7 (historial "ayer → hoy").

## Reunión 3: la web pública (diciembre de 2026)

Cuatro agentes (producto, datos, seguridad y arquitectura) revisaron https://jbbadia.github.io/aerolineas-rocio/ en dos rondas. Informes completos fuera del repositorio.

| Propuesta | Estado |
|---|---|
| Fecha real del precio y aviso si está desfasado (36 h avisa, 7 días oculta) | ✅ |
| Sin bajadas falsas: solo las vistas en el calendario de Google | ✅ |
| Sin precio para hoy; clase distinta de turista, rutas y días fuera de la copia explicados | ✅ |
| Google Flights primero en los enlaces; «¿Por qué no coincide con el precio de Ryanair?» | ✅ |
| Vuelos de la combinación más barata y marca ✈ en los días con vuelos | ✅ |
| Carga robusta: valida la copia, reintenta si falla la red, recarga tras 30 min | ✅ |
| Workflow: tests antes de gastar, secretos solo al actualizar, permisos mínimos, acciones por SHA, `--prev` estricto, artifact de la copia | ✅ |
| Copia validada con Zod (`@rocio/shared/snapshot`) y reducida (67 KB → 25 KB) | ✅ |
| Tope mensual de la copia (100) | ✅ |
| CSP en la web compilada, icono 512 y colores del manifest | ✅ |
| Fechas completas para lectores de pantalla | ✅ |
| Rama `data`, service worker, modo sin conexión, separar `App.tsx` | ❌ Descartado en la reunión |
| Precio del último día de la ventana en «Cualquier día» | ⏸️ No hecho: poco valor |
| Fecha «encontrado el» de Aviasales | ⏸️ No hecho: la API no la da; se usa la fecha de descarga |
| Proteger la rama `main` | 👤 Lo tiene que hacer el usuario en GitHub |

**Después (17 dic):** a petición del usuario, la copia dedica hasta 200 búsquedas al mes a ir rellenando los vuelos de todos los días, para mostrar la aerolínea de cada fecha. Ninguna fuente gratis lo da: Travelpayouts (`prices_for_dates` solo ida, `prices/calendar`, `prices/latest`) solo tiene 1-11 días sueltos por mes y sentido en VLC⇄IBZ.

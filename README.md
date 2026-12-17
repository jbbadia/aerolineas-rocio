# ✈️ Aerolíneas Rocío

Comparador de vuelos **de ida y vuelta** con un **calendario visual de precios**. Cada día es un círculo cuyo color va del verde oscuro (precio excepcional) al rojo (muy caro), según los precios encontrados ese mes. La ruta principal es **Valencia (VLC) ↔ Ibiza (IBZ)**, pero sirve para cualquier ruta.

## Puesta en marcha

**En Windows, sin consola:**

- `configurar.cmd`: asistente para poner tus claves gratuitas (solo la primera vez).
- `arrancar.cmd`: prepara la web, arranca la app y abre el navegador en http://localhost:8787 cuando está lista.
- `actualizar.cmd`: descarga la última versión de GitHub. Antes comprueba que estás en `main` y que no hay cambios locales, y nunca toca tus claves ni tus precios guardados.

**Desde la consola.** Requisitos: **Node.js 22.9 o superior** (probado con Node 26) y npm.

```bash
npm install
cp server/.env.example server/.env      # y rellena tus claves (ver abajo)

# Desarrollo: API en :8787 + web en :5173 con recarga en caliente
npm run dev
# → abre http://localhost:5173

# Producción: compila la web y la sirve el propio backend en :8787
npm run build
npm start
# → abre http://localhost:8787
```

Sin claves, la aplicación arranca en **MODO DEMO**: un aviso fijo, la etiqueta DEMO en cada precio, aerolíneas ficticias y ningún enlace de reserva. Sirve para probar la interfaz, **no son precios reales**.

## Configurar las fuentes de datos reales (gratis)

La forma más fácil es el asistente:

```bash
npm run setup
```

1. Abre las páginas de alta gratuita.
2. Te pide las claves.
3. Las comprueba contra las APIs reales sin gastar cuota.
4. Las guarda en `server/.env`.

Todas las claves van en `server/.env` y **nunca llegan al navegador**.

| Variable | Para qué | Cómo conseguirla | Coste |
|---|---|---|---|
| `TRAVELPAYOUTS_TOKEN` (+ `TRAVELPAYOUTS_MARKER`) | **Calendario de precios** y ofertas orientativas con enlace a Aviasales | Alta en [travelpayouts.com](https://www.travelpayouts.com) → unirse al programa *Aviasales* → *Perfil → API token*. El *marker* es tu ID de afiliado. | Gratis |
| `SERPAPI_KEY` | **Calendario y vuelos en vivo** de Google Flights (Ryanair, Vueling, Iberia/Air Nostrum, Air Europa…) | [serpapi.com](https://serpapi.com) → *Dashboard → API Key* | Plan Free: 250 búsquedas al mes, **sin tarjeta, nunca cobra**. No hay límite diario: el único tope son las 250 del mes; al acabarse se muestran los precios guardados. El calendario gasta 2 (uno por sentido) y sirve para los próximos ~2 meses durante 12 h; cada "Ver vuelos" gasta 2, y repetir la misma búsqueda en 30 min es gratis. |
| `DUFFEL_TOKEN` + `DUFFEL_ENABLED=true` | Opcional: vuelos en vivo NDC (Iberia, Vueling…; **sin Ryanair**) | [app.duffel.com](https://app.duffel.com) → *Developers → Access tokens* | Búsquedas gratis hasta cierta proporción respecto a las reservas. Pensado para vender billetes. |

**Configuración recomendada:** las dos. En rutas cortas como VLC-IBZ Aviasales casi no tiene datos (3 precios en enero de 2027), así que el calendario sale sobre todo de Google Flights. Aviasales cubre los meses que Google no da.

**Cómo funciona con Google Flights:** se combinan **dos billetes solo ida** (ida + vuelta), que es como se suele volar con Ryanair y Vueling. Cada oferta muestra dos botones de reserva: "Reservar ida" y "Reservar vuelta". El calendario de Google solo responde de forma fiable para los próximos ~59 días (comprobado con la API real); los meses posteriores salen de Aviasales o en gris. Al arrancar, el servidor indica en el log qué proveedores están activos. También se ven en la cabecera de la web.

## Usarla desde el móvil fuera de casa (gratis y privado)

Se usa **Tailscale**, una red privada gratuita entre tus dispositivos. Tus claves no salen del PC y nadie más puede gastar tu cupo.

1. Instala Tailscale en el PC ([tailscale.com/download](https://tailscale.com/download)) y en el móvil (App Store o Google Play). Entra con la misma cuenta en los dos.
2. Arranca la app con `arrancar.cmd`.
3. En el PC, abre una consola y ejecuta una sola vez:
   ```
   tailscale serve --bg 8787
   ```
   Te dará una dirección del tipo `https://tu-pc.tu-red.ts.net`.
4. En el móvil, con Tailscale activado, abre esa dirección. En el menú del navegador, "Añadir a pantalla de inicio" la instala como una app, con el icono de la perrita.

El PC tiene que estar encendido y con la app abierta. La app acepta las direcciones `*.ts.net`; si usas otro nombre, añádelo en `ALLOWED_HOSTS` (en `server/.env`). **No abras el puerto 8787 a Internet**: cualquiera podría gastar tu cupo.


### Si se acaba el cupo gratuito

1. **Precios guardados.** Cada precio que llega de Google Flights se guarda en `server/data/precios-guardados.json` (fuera de git). Si se agota el cupo o Google falla, la app muestra los últimos precios guardados, marcados como guardados, con un aviso y la fecha. Un reinicio tampoco gasta búsquedas: el calendario guardado se reutiliza durante 12 h.
2. **Cupo visible.** La cabecera muestra cuántas búsquedas quedan este mes y hoy. El dato se pide a SerpApi con `account.json`, que no gasta cupo. Al llegar a 0, la app deja de llamar a SerpApi.
3. **Buscar en Ryanair, Google Flights o Skyscanner.** Al elegir fechas aparecen tres botones que abren esa búsqueda en la web oficial. Son solo enlaces: no se lee nada de esas webs, así que funcionan siempre.

Otras variables, todas con valores por defecto (en `server/.env.example`):

- `PORT`
- `DEMO_MODE`: `auto`, `on` u `off`
- `SERPAPI_DAILY_BUDGET`: límite diario opcional. Vacío = sin límite diario; el único tope es el cupo mensual de SerpApi (250 en el plan gratis)
- `SERPAPI_MAX_PER_LEG`: vuelos por sentido que se combinan; 8 por defecto
- `RATE_LIMIT_PER_MINUTE`
- `OFFERS_RATE_LIMIT_PER_MINUTE`
- `APP_TIMEZONE`
- `TRUST_PROXY`: solo si hay un proxy delante
- `CACHE_TTL_CALENDAR_MIN`
- `CACHE_TTL_OFFERS_MIN`
- `PROVIDER_TIMEOUT_MS`
- `CORS_ORIGIN`
- `ALLOWED_HOSTS`: nombres de host extra desde los que se puede usar la app, separados por comas (los `*.ts.net` de Tailscale ya se aceptan)
- `DATA_FILE`: dónde se guardan los últimos precios; por defecto `server/data/precios-guardados.json`

## Ofertas

La app marca como oferta solo lo que puede comprobar con datos reales:

- **Ha bajado** (flecha morada ↓ en el círculo): el precio es más bajo que la última vez que se consultó ese día (al menos un 5 % y 2 €, en los últimos 7 días). Se muestra el precio de antes. El historial empieza a contar desde que se guardan precios: al principio no habrá bajadas.
- **Precio excepcional**: el día está en el tramo más barato del mes (verde oscuro).
- **Valoración de Google Flights** (en la lista de vuelos): si Google considera el precio de ese día bajo, normal o alto para la ruta y su rango habitual, cuando Google lo da.

El panel «Ofertas» del lateral reúne esos días; al pulsar uno se elige como ida. No son descuentos anunciados por las aerolíneas ni códigos promocionales: la app no los recibe de ninguna fuente.

## Versión web (GitHub Pages)

Hay una versión pública en **https://jbbadia.github.io/aerolineas-rocio/** que no necesita tener el ordenador encendido.

- No tiene servidor: la publica el workflow [`pages.yml`](.github/workflows/pages.yml). Una vez al día (y al lanzarlo a mano desde *Actions*) genera una **copia de precios** (`data/snapshot.json`) con las claves guardadas como *secretos* del repositorio (`SERPAPI_KEY`, `TRAVELPAYOUTS_TOKEN`, `TRAVELPAYOUTS_MARKER`); las claves nunca llegan a la web.
- Al subir cambios de código se reutiliza la copia ya publicada: no gasta cupo.
- Los visitantes **no gastan búsquedas**: todos los precios salen de esa copia, llevan «≈» y la fecha en que se obtuvieron. Pueden haber cambiado; para el precio exacto están los botones de Ryanair, Google Flights y Skyscanner.
- Solo incluye la ruta **VLC ⇄ IBZ** (variable `SNAPSHOT_ROUTES`). Fuera de esa ruta, de la clase turista o de los días que cubre la copia, la web lo explica y no inventa precios.
- Vuelos concretos: solo los de la **combinación ida + vuelta más barata** (1 a 14 noches). Los días que tienen vuelos guardados llevan **✈** en el círculo; en el resto se ofrece buscar en Google Flights, Ryanair o Skyscanner. Si esos vuelos tienen menos de 72 h y su precio coincide con el calendario, no se vuelven a pagar.
- **Fecha real del precio:** el aviso de arriba dice cuándo se consultaron los precios. Con más de **36 h** avisa de que pueden estar desfasados; con más de **7 días** deja de mostrarlos.
- Las bajadas de precio («Antes X €») solo se anuncian si se vieron en el calendario de Google, nunca comparando precios de fuentes distintas. No se muestra precio para el día de hoy.
- **Aerolínea de cada día:** además, cada día busca los vuelos de los días que aún no los tienen (hasta `SNAPSHOT_FILL_MAX`, 8 por actualización), alternando ida y vuelta y empezando por los más próximos. Los horarios se guardan 35 días; sus precios solo se enseñan 7. Desde *Actions → Run workflow* se puede marcar «relleno completo» para buscar de una vez todos los días que falten (con los mismos topes). Si el precio del calendario ya no coincide, la web dice qué vuelo **era** el más barato, cuándo se consultó y cuánto costaba entonces.
- Gasto: hasta **200 búsquedas al mes** para la copia (`SNAPSHOT_MONTHLY_MAX`), repartidas por igual entre los días que quedan del mes, del mismo cupo que la app local (250 al mes en el plan gratis). Si en la cuenta quedan menos de 40 (`SNAPSHOT_MIN_QUOTA`), no consulta SerpApi y conserva los últimos datos.
- Si la descarga de la copia anterior falla, el workflow se detiene en vez de publicar una copia vacía. Cada copia queda guardada 30 días como *artifact* para poder volver atrás.

## Qué funciona de verdad y qué necesita credenciales

| Funcionalidad | Estado |
|---|---|
| Calendario de círculos con colores dinámicos, leyenda y día más barato | ✅ Operativo. Con **datos reales** solo si hay `TRAVELPAYOUTS_TOKEN`; si no, DEMO. |
| Selección de ida → fechas de vuelta con precio → precio total → vuelos | ✅ Operativo |
| Fechas flexibles: cualquier día, fin de semana, 2-3, 4-5, 6-7 días, personalizado | ✅ Operativo |
| Origen y destino libres, botón para invertir la ruta, pasajeros (1-9), clase | ✅ Operativo. El calendario de Aviasales solo tiene precios de turista; la clase se aplica a los vuelos en vivo. |
| Vuelos concretos de ida y vuelta (horarios, escalas, duración, aerolíneas mixtas) | ✅ Con `SERPAPI_KEY` (en vivo) y/o Travelpayouts (orientativo, con detalle limitado) |
| Ordenar por más barato, más rápido, calidad-precio y menos escalas | ✅ Operativo |
| Filtros: precio, aerolíneas, horas de salida y llegada, directos o con escalas, duración, equipaje | ✅ Operativo, sin recargar la búsqueda |
| Equipaje incluido | ⚠️ Solo cuando la fuente lo informa (Duffel siempre; Google Flights a veces; Aviasales nunca). Si no, aparece "sin datos". |
| Enlaces de reserva | ✅ Aviasales (con tu marker) y Google Flights. Duffel no ofrece enlace externo. |
| Eliminación de duplicados entre proveedores, caché, límite de peticiones, timeouts | ✅ Operativo |

### Limitaciones honestas

- **Ninguna fuente garantiza "todas las aerolíneas".** Google Flights (vía SerpApi) es la que más cubre en VLC-IBZ, pero no hay ninguna API pública oficial de Ryanair ni de Vueling.
  - No se usa scraping de las webs de las aerolíneas.
  - SerpApi extrae datos de Google Flights mediante un servicio de pago. Revisa sus condiciones antes de un uso comercial.
- Los precios del calendario de Aviasales son **orientativos**: los encontraron otros usuarios en los últimos días. Puede haber días sin datos (en gris) y el precio puede cambiar. La web lo indica con la etiqueta "Orientativo".
- Con varios pasajeros, los precios orientativos se calculan como N × precio por persona y se avisa de ello.
- **Amadeus Self-Service** (cerrado en julio de 2026) y **Kiwi Tequila** (solo por invitación) no están disponibles. Ver [docs/01-INVESTIGACION.md](docs/01-INVESTIGACION.md).

## Pruebas

```bash
npm test            # servidor (unitarias + integración API) y web (lógica + componentes)
npm run typecheck
```

## Estructura

```
shared/   contratos Zod, colores dinámicos, utilidades de fechas/estancias
server/   API Fastify: providers/ (adaptadores), services/search.ts, lib/ (caché, http)
web/      React: calendario, selector de vuelta, resultados, filtros
docs/     investigación, arquitectura, diseño, QA y equipo
```

## Documentación

- [01 · Investigación de proveedores](docs/01-INVESTIGACION.md)
- [02 · Arquitectura y API](docs/02-ARQUITECTURA.md)
- [03 · Diseño](docs/03-DISENO.md)
- [04 · QA, seguridad y revisión](docs/04-QA.md)
- [05 · Equipo](docs/05-EQUIPO.md)

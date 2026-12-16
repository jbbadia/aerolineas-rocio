# Fase 2 — Arquitectura

**Responsable:** Agente 1, PM/Arquitecto. **Implementación:** Agente 4 (backend) y Agente 3 (frontend).

## Tecnologías

| Capa | Elección | Motivo |
|---|---|---|
| Contratos | `shared/` (TypeScript + Zod 4) | Un único origen de verdad para tipos y validación, que usan tanto el frontend como el backend. |
| Backend | Node 26 + Fastify 5 + `tsx` | Rápido y maduro. Incluye plugins oficiales de límite de peticiones (rate limit), cabeceras de seguridad (helmet) y ficheros estáticos. |
| Frontend | React 19 + Vite 8, CSS propio | Sin frameworks de UI pesados. Bundle de unos 100 kB comprimido. |
| Pruebas | Vitest 5, Testing Library, jsdom | Unitarias e integración (`fastify.inject`), sin red. |
| Base de datos | **Ninguna** (de momento) | No hay usuarios ni reservas. La caché vive en memoria tras una interfaz (`TTLCache`) que se puede cambiar por Redis. |

## Diagrama

```
Navegador (React) ──/api──▶ Fastify ──▶ SearchService ──▶ ProviderRegistry
   calendario                 │ validación Zod     │ caché TTL + dedupe en vuelo
   vuelta                     │ límite peticiones  │ timeout por proveedor
   resultados/filtros         │ helmet/CSP         │ agregación, dedupe, orden
                              ▼                    ▼
                         web/dist (prod)    ┌──────────────┬───────────┬─────────┬──────┐
                                            │ Travelpayouts│  SerpApi  │ Duffel  │ DEMO │
                                            │  (caché, cal)│ (en vivo) │(en vivo)│      │
                                            └──────────────┴───────────┴─────────┴──────┘
```

## Añadir un proveedor nuevo

1. Crear `server/src/providers/<nombre>.ts` que implemente `FlightProvider`. Tiene dos métodos opcionales:
   - `getDatePairs`: precios por par de fechas, para el calendario.
   - `searchOffers`: itinerarios concretos.
2. Registrarlo en `providers/registry.ts`.
3. No hay que tocar nada más: el servicio agrega, deduplica, cachea y muestra la fuente automáticamente.

## API (contratos en `shared/src/contracts.ts`)

Todas las respuestas de búsqueda incluyen `sources[]`, `warnings[]`, `demo` y `generatedAt`. **Todo precio es el total de ida y vuelta para todos los pasajeros.**

| Endpoint | Parámetros | Respuesta |
|---|---|---|
| `GET /api/calendar` | `origin`, `destination`, `month=YYYY-MM`, `flex`, `stayMin?`, `stayMax?`, `adults`, `cabin`, `currency` | `days[]`: `{date, price, bestReturnDate, tier 0-4 \| null, priceKind, provider}` y `thresholds[4]` |
| `GET /api/returns` | igual que `/api/calendar`, pero con `departDate` en lugar de `month` | `options[]`: `{returnDate, nights, price, tier, priceKind}` |
| `GET /api/offers` | `origin`, `destination`, `departDate`, `returnDate`, `adults`, `cabin` | `offers[]`: `RoundTripOffer`, con ida, vuelta, precio, equipaje, `bookingUrl`, `mixedCarriers` y `alsoFoundIn` |
| `GET /api/providers` | — | Estado de cada proveedor: solo booleanos, **nunca claves** |
| `GET /api/airports?q=` | — | Autocompletado |
| `GET /api/health` | — | Estado y estadísticas de caché |

Valores de `flex`:

| Valor | Noches |
|---|---|
| `any` | 1-14 |
| `weekend` | ida de jueves a sábado y vuelta de sábado a lunes, como máximo 3 noches |
| `stay_2_3` | 2-3 |
| `stay_4_5` | 4-5 |
| `stay_6_7` | 6-7 |
| `custom` | lo que indiquen `stayMin` y `stayMax` |

Los errores de validación devuelven `400 {error, details[]}` y el límite de peticiones devuelve `429`.

## Decisiones clave

- **Colores dinámicos:** se usan percentiles 15/40/65/85 de los precios del mes (`shared/src/pricing.ts`). Con menos de 5 precios se aplica una escala lineal entre el mínimo y el máximo.
- **Tipo de precio:** cada precio lleva `priceKind` (`live`, `cached` o `demo`) y la interfaz lo muestra siempre.
- **DEMO aislado:** si DEMO está activo, es el *único* proveedor (`registry.active()`). Nunca se mezcla con datos reales.
- **Deduplicación:** clave = números de vuelo + hora de salida de ida y de vuelta. Gana el precio más bajo; a igualdad, gana el precio en vivo. El equipaje y el enlace se conservan solo del ganador.
- **Datos ausentes = `null`:** el contrato permite `null` en llegada, número de vuelo, duración y equipaje. Ningún adaptador rellena huecos con suposiciones.
- **Caché:**
  - Calendario: 3 h. Las respuestas vacías solo se guardan 5 min.
  - Ofertas: 30 min.
  - Peticiones idénticas simultáneas se unifican en una sola llamada al proveedor.

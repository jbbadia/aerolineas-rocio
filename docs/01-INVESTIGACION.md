# Fase 1 — Investigación de fuentes de datos

**Responsable:** Agente 5, Flight Data Specialist. **Revisado por:** Agente 1, PM/Arquitecto.
**Fecha:** 16-12-2026.

> El Agente 5 se ejecutó como un subagente real de investigación, con búsqueda web. El resto de roles se simularon en una única sesión. Más detalle en [`05-EQUIPO.md`](05-EQUIPO.md).

## 1. Aerolíneas en Valencia (VLC) ↔ Ibiza (IBZ)

| Aerolínea | Código | Estado de la ruta (diciembre de 2026) | Fuente |
|---|---|---|---|
| Air Nostrum (vende como Iberia Regional) | YW / IB | Todo el año. Es el operador histórico y amplió capacidad en verano y Navidad. | airnostrum.es (notas de prensa) |
| Vueling | VY | Tiene página de la ruta con tarifas de 2026. Probablemente opera todo el año (sin confirmar). | vueling.com |
| Ryanair | FR | Tiene página de la ruta y aparece en metabuscadores (desde unos 30 €). La frecuencia es baja y no está confirmada. | ryanair.com, Kayak |
| Air Europa | UX | Tiene páginas de oferta. No se ha confirmado si opera el vuelo directamente o en código compartido. | aireuropa.com |
| Binter | NT | No hay evidencia de que opere esta ruta. | — |

Las frecuencias exactas del invierno 2026-27 no se han podido confirmar. **La aplicación no presupone qué aerolíneas vuelan:** muestra las que devuelven los proveedores.

## 2. Comparativa de proveedores

| Proveedor | Alta pública | Coste | Datos | Ida y vuelta | Calendario | Cobertura de la ruta VLC-IBZ | Uso en un comparador | Decisión |
|---|---|---|---|---|---|---|---|---|
| **Amadeus Self-Service** | ❌ Cerrado: anunciado en febrero de 2026, claves desactivadas el 17-07-2026 | — | — | — | — | — | — | **Descartado** |
| **Kiwi Tequila** | ❌ Solo por invitación desde mayo de 2024 | — | — | — | — | — | — | **Descartado** |
| **Travelpayouts / Aviasales Data API** | ✅ Afiliado gratuito | Gratis | Caché de búsquedas reales de usuarios (48 h, guardada de 2 a 7 días) | ✅ | ✅ | Parcial: puede haber huecos en rutas cortas y la cobertura de Ryanair es dudosa | ✅ Es su caso de uso, con enlace de afiliado | **Integrado: calendario + ofertas en caché** |
| **SerpApi (Google Flights)** | ✅ | 250 búsquedas al mes gratis; 25 $ por 1.000 | En vivo | ✅ (2 billetes solo ida) | ✅ `google_flights_calendar`, 1 búsqueda por sentido, solo ~59 días vista | Muy buena (Google Flights: FR, VY, IB/YW, UX) | ⚠️ Zona gris: SerpApi extrae datos de Google y Google no autoriza explícitamente mostrarlos | **Integrado: calendario (próximos ~2 meses) + ofertas en vivo** |
| **Duffel** | ✅ | Búsquedas gratis hasta 1.500 por reserva; después 0,005 $ cada una | En vivo (NDC/GDS) | ✅ | ❌ | Iberia y Vueling sí; **Ryanair no**; Air Nostrum sin confirmar | ⚠️ Pensado para vender billetes, no para metabuscar; no tiene enlace de reserva externo | **Integrado como opcional** (desactivado por defecto) |
| Skyscanner Partners | Por solicitud | — | En vivo | ✅ | ✅ | Buena | Exige más de 100.000 visitas | Inviable ahora; se puede añadir más adelante |
| Sky-Scrapper (RapidAPI) | ✅ | Variable | Origen no oficial | — | — | — | Dudoso | **No recomendado** |
| AirLabs | ✅ | Freemium | Horarios, **sin precios** | — | — | — | — | Posible extra: saber qué aerolíneas operan |

**Excluido expresamente:** los endpoints privados de Ryanair o Vueling y cualquier scraping que vulnere las condiciones de las aerolíneas.

## 3. Limitaciones que se muestran al usuario

1. **Ninguna fuente garantiza "todas las aerolíneas".** La aplicación indica qué proveedor aportó cada precio.
2. Los precios de Travelpayouts son **orientativos**: los encontraron otros usuarios en los últimos días. Se marcan como `cached` y la interfaz lo advierte.
3. Los precios de SerpApi y Duffel son **en vivo** (`live`) en el momento de la búsqueda, pero pueden cambiar antes de reservar.
4. Si una fecha no tiene datos se pinta **gris**: no se rellena con estimaciones.
5. Con más de un pasajero, los precios en caché (que son por persona) se multiplican por el número de pasajeros, y la interfaz lo indica como **estimación**.
6. El modo **DEMO** genera precios ficticios y solo se activa sin credenciales o con `DEMO_MODE=true`. En ese caso aparece un aviso fijo y cada precio lleva la etiqueta DEMO.

## 4. Recomendación aprobada por el PM

- **Calendario:** Google Flights vía SerpApi (`google_flights_calendar`, solo ida, una búsqueda por sentido para los próximos ~59 días, combinadas en cualquier estancia) + Travelpayouts (`prices_for_dates`, ida y vuelta) para el resto. Caché de 12 horas.
  - *Revisión tras probar con claves reales (16-12-2026):* Travelpayouts apenas tiene datos de VLC-IBZ (0 precios en diciembre y 3 en enero), por eso se añadió el calendario de Google. `month-matrix` se eliminó (fallo #9 de la revisión).
- **Itinerarios exactos:** SerpApi bajo demanda, al pulsar "Ver vuelos": dos búsquedas solo ida combinadas, caché de 30 minutos y presupuesto diario para no gastar la cuota. Si no está configurado, se muestran las ofertas en caché de Travelpayouts.
- **Ryanair:** no tiene API pública. Se muestra a través de Google Flights (SerpApi), nunca con scraping ni con su API privada.
- **Duffel:** adaptador listo para quien quiera reservar dentro de la aplicación en el futuro.

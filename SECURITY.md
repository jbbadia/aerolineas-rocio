# Seguridad

## Avisar de un problema

Si encuentras un fallo de seguridad, **no abras un issue público**. Usa
[*Report a vulnerability*](https://github.com/jbbadia/aerolineas-rocio/security/advisories/new)
(aviso privado de GitHub). Responderemos lo antes posible.

## Claves y datos

- Las claves de API (`SERPAPI_KEY`, `TRAVELPAYOUTS_TOKEN`…) viven **solo** en
  `server/.env`, que está en `.gitignore`. Nunca deben subirse al repositorio ni
  enviarse al navegador.
- `server/data/` (precios guardados y contador de cupo) también está fuera de git.
- Si una clave se sube por error: revócala en el panel del proveedor y genera otra.
  Borrarla del historial no basta.

## Medidas de la aplicación

- La API solo acepta peticiones de la propia app: comprueba `Host`, `Origin` y
  `Sec-Fetch-Site`, de modo que otras webs no pueden gastar el cupo ni hacer DNS rebinding.
- Límite de peticiones por minuto, cabeceras de seguridad (CSP) y validación de
  todos los parámetros.
- Por defecto el servidor solo escucha en `127.0.0.1`. Para usarla desde el móvil,
  usa Tailscale (red privada), no abras el puerto a Internet.

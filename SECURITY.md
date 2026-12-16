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

## Versión web (GitHub Pages)

- Las claves están guardadas como *secretos* del repositorio y solo se entregan al
  paso que actualiza la copia de precios (ejecución diaria o «Run workflow»). Al subir
  código, la copia se genera **sin** claves.
- Antes de gastar ninguna búsqueda se comprueban los tipos y se pasan los tests.
- Solo el trabajo de despliegue tiene permisos de escritura (`pages`, `id-token`); el
  resto del workflow solo puede leer. Las acciones externas van fijadas por su SHA.
- La copia (`data/snapshot.json`) se valida con un esquema antes de publicarse y al
  cargarla en el navegador, y se comprueba que no contiene ninguna clave. Cada copia
  publicada se guarda 30 días como *artifact* del workflow por si hay que volver atrás.
- La web compilada lleva una política de seguridad (CSP) que solo permite scripts,
  estilos y conexiones del propio sitio.
- Recomendado: proteger la rama `main` en *Settings → Branches* para que nadie pueda
  forzar cambios en el workflow.

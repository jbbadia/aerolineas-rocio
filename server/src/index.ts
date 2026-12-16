import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';
import { JsonStore } from './lib/store.ts';
import { buildRegistry } from './providers/registry.ts';
import { SerpApiProvider } from './providers/serpapi.ts';

const cfg = loadConfig();
// Últimos precios conocidos: respaldo si se agota el cupo gratuito (fichero local, fuera de git).
const dataFile = process.env.DATA_FILE?.trim() || resolve(dirname(fileURLToPath(import.meta.url)), '../data/precios-guardados.json');
const store = new JsonStore(dataFile);
const registry = buildRegistry(cfg, { store });
const app = await buildApp(cfg, { registry, logger: true });

// Cupo mensual de SerpApi: se consulta al arrancar y cada 30 min (esta consulta no gasta cupo).
const serp = registry.all.find((p): p is SerpApiProvider => p instanceof SerpApiProvider);
if (serp?.isConfigured() && !registry.demoActive) {
  const check = async () => {
    const left = await serp.refreshQuota();
    if (left !== null) app.log.info(`SerpApi: quedan ${left} búsquedas gratuitas este mes`);
  };
  void check();
  setInterval(() => void check(), 30 * 60_000).unref();
}

const active = registry.active().map((p) => p.label);
app.log.info(`Proveedores activos: ${active.join(', ') || 'ninguno'}`);
if (registry.demoActive) {
  app.log.warn('⚠️  MODO DEMO ACTIVO: los precios son FICTICIOS. Configura TRAVELPAYOUTS_TOKEN y/o SERPAPI_KEY en server/.env');
}

try {
  await app.listen({ port: cfg.port, host: cfg.host });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}

// Al cerrar (Ctrl+C, cerrar la ventana en Windows = SIGHUP/SIGBREAK) se guarda lo pendiente.
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK'] as const) {
  process.on(sig, () => {
    store.safeFlush();
    void app.close().then(() => process.exit(0));
  });
}
process.on('exit', () => store.safeFlush());

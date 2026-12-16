/**
 * Genera la copia diaria de precios para la web pública (GitHub Pages).
 *
 *   npx tsx scripts/snapshot.ts --out ../web/public/data/snapshot.json [--prev URL] [--refresh]
 *
 * Sin --refresh solo descarga la copia publicada (--prev) y la vuelve a escribir:
 * no gasta cupo (se usa al publicar cambios de código). Con --refresh consulta
 * SerpApi y Aviasales con las claves de las variables de entorno (en GitHub,
 * secretos del repositorio; nunca se escriben en la copia).
 *
 * Variables opcionales: SNAPSHOT_ROUTES (VLC-IBZ), SNAPSHOT_LEGS_PER_DIR (1),
 * SNAPSHOT_MIN_QUOTA (40), SNAPSHOT_TP_MONTHS (12).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { loadConfig } from '../src/config.ts';
import { SerpApiProvider } from '../src/providers/serpapi.ts';
import { TravelpayoutsProvider } from '../src/providers/travelpayouts.ts';
import { refreshSnapshot } from '../src/snapshot/build.ts';
import type { Snapshot } from '../src/snapshot/format.ts';

const args = process.argv.slice(2);
const arg = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const out = resolve(arg('--out') ?? '../web/public/data/snapshot.json');
const prevUrl = arg('--prev');
const refresh = args.includes('--refresh');
const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) ? Number(v) : d);

let prev: Snapshot | null = null;
if (prevUrl) {
  try {
    const res = await fetch(prevUrl, { signal: AbortSignal.timeout(30_000) });
    if (res.ok) prev = (await res.json()) as Snapshot;
    console.log(prev ? `Copia anterior: ${prev.generatedAt}` : `Sin copia anterior (${res.status})`);
  } catch (err) {
    console.log(`Sin copia anterior (${(err as Error).message})`);
  }
}

// Primera publicación: si aún no hay web, se parte de la copia incluida en el repositorio.
if (!prev && existsSync(out)) {
  try {
    prev = JSON.parse(readFileSync(out, 'utf8')) as Snapshot;
    console.log(`Copia del repositorio: ${prev.generatedAt}`);
  } catch {
    prev = null;
  }
}

let snap: Snapshot | null = prev;
if (refresh) {
  const cfg = loadConfig();
  const routes = (process.env.SNAPSHOT_ROUTES ?? 'VLC-IBZ')
    .split(',')
    .map((r) => r.trim().toUpperCase())
    .filter((r) => /^[A-Z]{3}-[A-Z]{3}$/.test(r));
  // Sin límite diario aquí: el gasto lo fija SNAPSHOT_LEGS_PER_DIR; el cupo mensual se respeta con SNAPSHOT_MIN_QUOTA.
  const serp = cfg.serpapi.key ? new SerpApiProvider({ ...cfg.serpapi, dailyBudget: null }, cfg.providerTimeoutMs) : null;
  const tp = cfg.travelpayouts.token ? new TravelpayoutsProvider(cfg.travelpayouts, cfg.providerTimeoutMs) : null;
  snap = await refreshSnapshot(
    prev,
    { serp, tp },
    {
      routes,
      timeZone: cfg.timeZone,
      legsPerDir: num(process.env.SNAPSHOT_LEGS_PER_DIR, 1),
      minQuotaLeft: num(process.env.SNAPSHOT_MIN_QUOTA, 40),
      tpMonths: num(process.env.SNAPSHOT_TP_MONTHS, 12),
      log: (m) => console.log(m),
    },
  );
}

if (!snap) {
  console.log('No hay copia que publicar (la web mostrará el calendario sin precios).');
  process.exit(0);
}
const json = JSON.stringify(snap);
// Defensa: la copia nunca debe contener una clave.
for (const secret of [process.env.SERPAPI_KEY, process.env.TRAVELPAYOUTS_TOKEN]) {
  if (secret && secret.length > 6 && json.includes(secret)) {
    console.error('La copia contiene una clave: no se publica.');
    process.exit(1);
  }
}
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, json);
console.log(`Copia escrita en ${out} (${Math.round(json.length / 1024)} KB)`);

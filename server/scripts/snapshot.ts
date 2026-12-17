/**
 * Genera la copia diaria de precios para la web pública (GitHub Pages).
 *
 *   npx tsx scripts/snapshot.ts --out ../web/public/data/snapshot.json [--prev URL] [--refresh]
 *
 * Sin --refresh solo descarga la copia publicada (--prev), la PODA (quita días
 * pasados y datos de más de 7 días) y la vuelve a escribir: no gasta cupo (se usa
 * al publicar cambios de código). Con --refresh consulta SerpApi y Aviasales con
 * las claves de las variables de entorno (en GitHub, secretos del repositorio;
 * nunca se escriben en la copia).
 *
 * Si la web publicada existe pero no se puede descargar, el script FALLA (así no
 * se publica encima una copia más vieja). Solo si aún no existe (404) se parte de
 * la copia incluida en el repositorio.
 *
 * Variables opcionales: SNAPSHOT_ROUTES (VLC-IBZ), SNAPSHOT_MIN_QUOTA (40),
 * SNAPSHOT_MONTHLY_MAX (200), SNAPSHOT_FILL_MAX (8), SNAPSHOT_FILL_SPREAD (1; 0 = relleno
 * completo de una vez), SNAPSHOT_TP_MONTHS (12).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { todayISO } from '@rocio/shared';
import { loadConfig } from '../src/config.ts';
import { SerpApiProvider } from '../src/providers/serpapi.ts';
import { TravelpayoutsProvider } from '../src/providers/travelpayouts.ts';
import { pruneSnapshot, refreshSnapshot } from '../src/snapshot/build.ts';
import { parseSnapshot, SnapshotSchema, type Snapshot } from '../src/snapshot/format.ts';

const args = process.argv.slice(2);
const arg = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const out = resolve(arg('--out') ?? '../web/public/data/snapshot.json');
const prevUrl = arg('--prev');
const refresh = args.includes('--refresh');
const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) ? Number(v) : d);
const fail = (msg: string): never => {
  console.error(msg);
  process.exit(1);
};

let prev: Snapshot | null = null;
let firstPublish = !prevUrl;
if (prevUrl) {
  // Sin caché (Pages sirve con max-age=600): siempre la última publicada.
  const url = `${prevUrl}${prevUrl.includes('?') ? '&' : '?'}t=${Date.now()}`;
  let res: Response;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(30_000), headers: { 'Cache-Control': 'no-cache' } });
  } catch (err) {
    fail(`No se pudo descargar la copia publicada (${(err as Error).message}): no se publica nada para no perder datos.`);
  }
  if (res!.status === 404) {
    firstPublish = true;
    console.log('Aún no hay copia publicada (404).');
  } else if (!res!.ok) {
    fail(`La copia publicada respondió ${res!.status}: no se publica nada para no perder datos.`);
  } else {
    prev = parseSnapshot(await res!.json().catch(() => null));
    if (!prev) fail('La copia publicada no tiene un formato válido: no se publica nada.');
    console.log(`Copia anterior: ${prev!.generatedAt}`);
  }
}

// Primera publicación: se parte de la copia incluida en el repositorio.
if (!prev && firstPublish && existsSync(out)) {
  prev = parseSnapshot(JSON.parse(readFileSync(out, 'utf8')));
  if (prev) console.log(`Copia del repositorio: ${prev.generatedAt}`);
}

const SERP_KEY_VARS = ['SERPAPI_KEY', 'SERPAPI1_KEY', 'SERPAPI2_KEY', 'SERPAPI_KEY_2'];
const cfg = loadConfig();
const routes = (process.env.SNAPSHOT_ROUTES ?? 'VLC-IBZ')
  .split(',')
  .map((r) => r.trim().toUpperCase())
  .filter((r) => /^[A-Z]{3}-[A-Z]{3}$/.test(r));

let snap: Snapshot | null = prev
  ? pruneSnapshot(prev, todayISO(new Date(), cfg.timeZone), Date.now(), { currency: prev.currency, routes: prev.routes })
  : null;
if (refresh) {
  // Sin límite diario aquí: el gasto lo fijan el tope mensual de la copia y SNAPSHOT_MIN_QUOTA.
  // Varias claves de SerpApi: se usa la primera que tenga cupo; si no, la siguiente.
  const keys = [...new Set(SERP_KEY_VARS.map((v) => process.env[v]?.trim()).filter((k): k is string => Boolean(k)))];
  const minQuota = num(process.env.SNAPSHOT_MIN_QUOTA, 40);
  let serp: SerpApiProvider | null = null;
  for (const [i, key] of keys.entries()) {
    const candidate = new SerpApiProvider({ ...cfg.serpapi, key, dailyBudget: null }, cfg.providerTimeoutMs);
    serp ??= candidate; // si ninguna tiene cupo, queda la primera y refreshSnapshot lo explica en el registro
    const left = await candidate.refreshQuota();
    console.log(`Clave SerpApi ${i + 1}: ${left === null ? 'cupo desconocido' : `${left} búsquedas`}`);
    if (left !== null && left > minQuota) {
      serp = candidate;
      break;
    }
  }
  const tp = cfg.travelpayouts.token ? new TravelpayoutsProvider(cfg.travelpayouts, cfg.providerTimeoutMs) : null;
  snap = await refreshSnapshot(
    prev,
    { serp, tp },
    {
      routes,
      timeZone: cfg.timeZone,
      minQuotaLeft: minQuota,
      // El tope mensual se aplica al conjunto: con dos claves, el doble.
      monthlyMax: num(process.env.SNAPSHOT_MONTHLY_MAX, 200) * Math.max(1, keys.length),
      fillMaxPerRun: num(process.env.SNAPSHOT_FILL_MAX, 8),
      spread: process.env.SNAPSHOT_FILL_SPREAD !== '0',
      tpMonths: num(process.env.SNAPSHOT_TP_MONTHS, 12),
      log: (m) => console.log(m),
    },
  );
}

if (!snap) {
  console.log('No hay copia que publicar (la web mostrará el calendario sin precios).');
  process.exit(0);
}
const json = JSON.stringify(SnapshotSchema.parse(snap));
// Defensa: la copia nunca debe contener una clave.
for (const secret of [...SERP_KEY_VARS.map((v) => process.env[v]), process.env.TRAVELPAYOUTS_TOKEN]) {
  if (secret && secret.length > 6 && json.includes(secret)) {
    console.error('La copia contiene una clave: no se publica.');
    process.exit(1);
  }
}
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, json);
console.log(`Copia escrita en ${out} (${Math.round(json.length / 1024)} KB)`);

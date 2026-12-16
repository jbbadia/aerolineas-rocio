/**
 * Asistente de configuración: `npm run setup`
 *
 * 1. Abre las páginas de alta gratuita (Travelpayouts y SerpApi).
 * 2. Pide las claves (pegar y Enter; Enter vacío = saltar).
 * 3. Las VALIDA contra las APIs reales sin gastar cuota
 *    (SerpApi: /account.json no consume búsquedas).
 * 4. Las guarda en server/.env (ignorado por git), manteniendo el resto.
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const envPath = resolve(root, '.env');
const examplePath = resolve(root, '.env.example');

const rl = createInterface({ input: process.stdin });
// Cola de líneas: funciona igual en terminal interactiva que con entrada canalizada,
// y si la entrada se cierra (EOF) las preguntas pendientes se responden con "".
const pending: string[] = [];
let waiter: ((l: string) => void) | null = null;
let closed = false;
rl.on('line', (l) => (waiter ? (waiter(l), (waiter = null)) : pending.push(l)));
rl.on('close', () => {
  closed = true;
  waiter?.('');
  waiter = null;
});
function prompt(q: string): Promise<string> {
  process.stdout.write(q);
  if (pending.length) return Promise.resolve(pending.shift()!);
  if (closed) return Promise.resolve('');
  return new Promise((r) => (waiter = r));
}

function open(url: string) {
  const cmd = process.platform === 'win32' ? 'cmd' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
  try {
    spawn(cmd, args, { stdio: 'ignore', detached: true }).unref();
  } catch {
    /* si no se puede abrir, el enlace se muestra igualmente */
  }
}

async function checkTravelpayouts(token: string): Promise<string | null> {
  const month = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 7);
  const qs = new URLSearchParams({ origin: 'VLC', destination: 'IBZ', departure_at: month, return_at: month, one_way: 'false', currency: 'eur', limit: '5' });
  try {
    const res = await fetch(`https://api.travelpayouts.com/aviasales/v3/prices_for_dates?${qs}`, {
      headers: { 'X-Access-Token': token },
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status === 401 || res.status === 403) return 'token rechazado';
    const json = (await res.json()) as { success?: boolean; data?: Array<{ price: number }>; error?: string };
    if (!json.success) return json.error ?? `HTTP ${res.status}`;
    const n = json.data?.length ?? 0;
    console.log(`   ✔ Travelpayouts OK — ${n} precios de ida y vuelta VLC→IBZ para ${month}${n ? ` (desde ${Math.min(...json.data!.map((d) => d.price))} €)` : ''}`);
    return null;
  } catch (e) {
    return `sin conexión (${(e as Error).message})`;
  }
}

async function checkSerpApi(key: string): Promise<string | null> {
  try {
    // account.json NO consume búsquedas de la cuota.
    const res = await fetch(`https://serpapi.com/account.json?api_key=${encodeURIComponent(key)}`, { signal: AbortSignal.timeout(15_000) });
    const json = (await res.json()) as { error?: string; plan_name?: string; plan_searches_left?: number; searches_per_month?: number };
    if (json.error || !res.ok) return json.error ?? `HTTP ${res.status}`;
    console.log(`   ✔ SerpApi OK — plan "${json.plan_name ?? '?'}", quedan ${json.plan_searches_left ?? '?'} de ${json.searches_per_month ?? '?'} búsquedas este mes`);
    return null;
  } catch (e) {
    return `sin conexión (${(e as Error).message})`;
  }
}

function setVar(content: string, name: string, value: string): string {
  const re = new RegExp(`^${name}=.*$`, 'm');
  return re.test(content) ? content.replace(re, `${name}=${value}`) : `${content.trimEnd()}\n${name}=${value}\n`;
}

async function ask(question: string, validate?: (v: string) => Promise<string | null>): Promise<string | null> {
  for (;;) {
    const v = (await prompt(question)).trim();
    if (!v) return null;
    if (!validate) return v;
    const err = await validate(v);
    if (!err) return v;
    console.log(`   ✘ No válida: ${err}. Vuelve a pegarla (o Enter para saltar).`);
  }
}

console.log(`
✈  Aerolíneas Rocío — configuración (todo GRATIS, sin tarjeta)
──────────────────────────────────────────────────────────────
Voy a abrir 2 páginas de registro en tu navegador:

 1) Travelpayouts  → regístrate, entra en "Programs", únete a "Aviasales",
                     y copia el token en "Profile → API token".
 2) SerpApi (Free) → regístrate y copia la "Private API Key" del Dashboard.
`);
await prompt('Pulsa Enter para abrir las páginas… ');
if (!process.argv.includes('--no-open')) {
  open('https://www.travelpayouts.com/');
  open('https://serpapi.com/users/sign_up');
} else {
  console.log('https://www.travelpayouts.com/\nhttps://serpapi.com/users/sign_up');
}

let env = existsSync(envPath) ? readFileSync(envPath, 'utf8') : readFileSync(examplePath, 'utf8');

console.log('\n— Travelpayouts (calendario de precios) —');
const tp = await ask('Pega tu API token de Travelpayouts: ', checkTravelpayouts);
if (tp) {
  env = setVar(env, 'TRAVELPAYOUTS_TOKEN', tp);
  const marker = await ask('Pega tu "marker" (ID de afiliado, opcional, Enter para saltar): ');
  if (marker) env = setVar(env, 'TRAVELPAYOUTS_MARKER', marker.replace(/\D/g, ''));
}

console.log('\n— SerpApi (vuelos en vivo de Google Flights) —');
const serp = await ask('Pega tu Private API Key de SerpApi: ', checkSerpApi);
if (serp) env = setVar(env, 'SERPAPI_KEY', serp);

// Garantías de gratuidad
env = setVar(env, 'DUFFEL_ENABLED', 'false');
env = setVar(env, 'DEMO_MODE', 'auto');

writeFileSync(envPath, env);
rl.close();

console.log(`
✔ Guardado en server/.env (no se sube a git).
  Calendario:  ${tp ? 'precios REALES de Aviasales' : 'DEMO (sin token)'}
  Ver vuelos:  ${serp ? 'Google Flights en vivo (máx. 8 búsquedas/día = gratis)' : tp ? 'solo precios orientativos de Aviasales' : 'DEMO'}

Arranca la app con:  npm run dev   →  http://localhost:5173
`);

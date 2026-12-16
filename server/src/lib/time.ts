/**
 * Utilidades de hora. Los proveedores devuelven horas en formatos distintos:
 *  - Travelpayouts: "2026-06-10T07:35:00+02:00" (con offset)
 *  - SerpApi:       "2026-06-10 07:35" (local del aeropuerto)
 *  - Duffel:        "2026-06-10T07:35:00" (local del aeropuerto)
 * Internamente se normaliza a hora LOCAL del aeropuerto "YYYY-MM-DDTHH:mm".
 */

/** Convierte cualquiera de los formatos anteriores a "YYYY-MM-DDTHH:mm" local. */
export function toLocalMinute(s: string): string {
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})/.exec(s);
  if (!m) throw new Error(`Hora no reconocida: ${s}`);
  return `${m[1]}T${m[2]}:${m[3]}`;
}

/**
 * Hora local en la zona `tz` del instante `isoWithOffset + minutes`.
 * Devuelve null si falta información (no se inventa la hora de llegada).
 */
export function arrivalLocal(isoWithOffset: string, minutes: number | null | undefined, tz: string | undefined): string | null {
  if (minutes == null || !Number.isFinite(minutes) || !tz) return null;
  const t = Date.parse(isoWithOffset);
  if (!Number.isFinite(t) || !/[+-]\d{2}:?\d{2}$|Z$/.test(isoWithOffset)) return null;
  return formatInTz(new Date(t + minutes * 60_000), tz);
}

export function formatInTz(d: Date, tz: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`;
}

/** "PT1H5M" / "P1DT2H" (ISO-8601) → minutos. */
export function isoDurationToMinutes(d: string | null | undefined): number | null {
  if (!d) return null;
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/.exec(d);
  if (!m) return null;
  return Number(m[1] ?? 0) * 1440 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
}

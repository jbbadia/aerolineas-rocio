/**
 * Utilidades de fechas en formato ISO (YYYY-MM-DD) independientes de zona
 * horaria: se opera siempre en UTC para evitar desfases por horario de verano.
 */
export function parseISODate(d: string): Date {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, day));
}

export function toISODate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function addDays(iso: string, n: number): string {
  const d = parseISODate(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return toISODate(d);
}

export function diffDays(fromIso: string, toIso: string): number {
  return Math.round((parseISODate(toIso).getTime() - parseISODate(fromIso).getTime()) / 86_400_000);
}

export function daysInMonth(month: string): string[] {
  const [y, m] = month.split('-').map(Number);
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
}

/** 0 = lunes … 6 = domingo */
export function weekdayMon0(iso: string): number {
  return (parseISODate(iso).getUTCDay() + 6) % 7;
}

/**
 * ¿La combinación ida/vuelta encaja con un "fin de semana"?
 * Ida jueves, viernes o sábado y vuelta sábado, domingo o lunes, máximo 3 noches.
 */
export function isWeekendTrip(depart: string, ret: string): boolean {
  const n = diffDays(depart, ret);
  if (n < 1 || n > 3) return false;
  const wd = weekdayMon0(depart);
  const wr = weekdayMon0(ret);
  return [3, 4, 5].includes(wd) && [5, 6, 0].includes(wr);
}

/**
 * Fecha de hoy. Con `timeZone` (p.ej. "Europe/Madrid") se calcula en esa zona,
 * independientemente de la zona del servidor; sin ella, en la zona local
 * (en el navegador, la del usuario).
 */
export function todayISO(now = new Date(), timeZone?: string): string {
  if (timeZone) {
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  }
  return toISODate(new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())));
}

/** Minutos entre dos horas locales "YYYY-MM-DDTHH:mm" (misma zona). */
export function minutesBetweenLocal(a: string, b: string): number {
  const pa = Date.parse(a.slice(0, 16) + ':00Z');
  const pb = Date.parse(b.slice(0, 16) + ':00Z');
  return Math.round((pb - pa) / 60_000);
}

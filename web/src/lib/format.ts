import type { FlightHint, Money } from '@rocio/shared';
import { parseISODate } from '@rocio/shared';

const moneyFmt = new Map<string, Intl.NumberFormat>();

export function money(m: Money | null | undefined, opts: { compact?: boolean } = {}): string {
  if (!m) return '—';
  // Céntimos: o ninguno (compacto o importe entero) o siempre dos ("94,20 €", nunca "94,2 €").
  const decimals = opts.compact || Number.isInteger(m.amount) ? 0 : 2;
  const key = `${m.currency}${decimals}`;
  let f = moneyFmt.get(key);
  if (!f) {
    f = new Intl.NumberFormat('es-ES', {
      style: 'currency',
      currency: m.currency,
      maximumFractionDigits: decimals,
      minimumFractionDigits: decimals,
    });
    moneyFmt.set(key, f);
  }
  return f.format(opts.compact ? Math.round(m.amount) : m.amount);
}

export function dateLong(iso: string): string {
  return parseISODate(iso).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
}

export function monthTitle(month: string): string {
  const s = parseISODate(`${month}-01`).toLocaleDateString('es-ES', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function time(localIso: string | null): string {
  return localIso ? localIso.slice(11, 16) : '--:--';
}

export function duration(min: number | null): string {
  if (min == null) return 'Duración no disponible';
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? `${h} h ${m ? `${String(m).padStart(2, '0')} min` : ''}`.trim() : `${m} min`;
}

export function stopsLabel(n: number): string {
  return n === 0 ? 'Directo' : n === 1 ? '1 escala' : `${n} escalas`;
}

export function nightsLabel(n: number): string {
  return n === 1 ? '1 noche' : `${n} noches`;
}

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

export function relativeTime(iso: string): string {
  const diff = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (diff < 1) return 'ahora mismo';
  if (diff < 60) return `hace ${diff} min`;
  return `hace ${Math.round(diff / 60)} h`;
}

/** "Vueling VY3566 · 17:00" (solo lo que se sabe). */
export function flightLabel(h: FlightHint | null | undefined): string | null {
  if (!h) return null;
  const base = [h.flightNumber ? `${h.airline} ${h.flightNumber}` : h.airline, h.departTime].filter(Boolean).join(' · ');
  if (!h.seenAt) return base;
  const d = new Date(h.seenAt);
  const when = Number.isNaN(d.getTime())
    ? ''
    : ` el ${new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'short' }).format(d)}`;
  const price = h.seenPrice != null ? `, ${Math.round(h.seenPrice)} €` : '';
  return `${base} (el más barato${when}${price})`;
}

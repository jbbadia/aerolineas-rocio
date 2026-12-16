import type { CalendarDay } from '@rocio/shared';
import { dateLong, money, monthTitle } from '../lib/format';

/** Máximo de ofertas que se listan. */
const MAX = 6;

export interface Deal {
  day: CalendarDay;
  kind: 'drop' | 'exceptional';
  /** Ahorro respecto al precio visto antes (solo bajadas). */
  saving: number | null;
}

/**
 * Ofertas del mes, solo con criterios comprobables:
 *  - BAJADA: el precio es más bajo que la última vez que lo vimos (se dice cuánto costaba).
 *  - PRECIO EXCEPCIONAL: está en el tramo más barato del mes (verde oscuro).
 * No son descuentos anunciados por las aerolíneas.
 */
export function findDeals(days: CalendarDay[]): Deal[] {
  const drops: Deal[] = days
    .filter((d) => d.price && d.was && d.was.amount > d.price.amount)
    .map((d) => ({ day: d, kind: 'drop' as const, saving: d.was!.amount - d.price!.amount }))
    .sort((a, b) => b.saving! - a.saving!);
  const seen = new Set(drops.map((d) => d.day.date));
  const exceptional: Deal[] = days
    .filter((d) => d.price && d.tier === 0 && !seen.has(d.date))
    .sort((a, b) => a.price!.amount - b.price!.amount)
    .map((d) => ({ day: d, kind: 'exceptional' as const, saving: null }));
  return [...drops, ...exceptional].slice(0, MAX);
}

export function DealsPanel({ month, days, onSelect }: { month: string; days: CalendarDay[]; onSelect: (date: string) => void }) {
  const deals = findDeals(days);
  if (!days.some((d) => d.price)) return null;
  return (
    <section className="card deals" aria-labelledby="deals-title">
      <h3 id="deals-title">🏷️ Ofertas de {monthTitle(month).toLowerCase()}</h3>
      {deals.length === 0 ? (
        <p className="muted small">Este mes no hay bajadas de precio recientes ni días especialmente baratos.</p>
      ) : (
        <ul className="deals-list">
          {deals.map(({ day, kind, saving }) => (
            <li key={day.date}>
              <button type="button" className="deal" onClick={() => onSelect(day.date)}>
                <span className="deal-date">{dateLong(day.date)}</span>
                <span className="deal-price">
                  {day.priceKind === 'cached' && <span aria-hidden>≈</span>}
                  {money(day.price!)}
                </span>
                {kind === 'drop' ? (
                  <span className="deal-tag deal-drop">
                    ↓ Ha bajado {money({ amount: saving!, currency: day.price!.currency })} <s className="muted">antes {money(day.was!)}</s>
                  </span>
                ) : (
                  <span className="deal-tag deal-exc">Precio excepcional del mes</span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="muted small">
        «Ha bajado»: cuesta menos que la última vez que lo consultamos (últimos 7 días). «Excepcional»: entre los más baratos del mes. No
        son descuentos anunciados por las aerolíneas; el precio final se confirma al reservar.
      </p>
    </section>
  );
}

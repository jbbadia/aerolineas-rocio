import { daysInMonth, weekdayMon0 } from '@rocio/shared';
import { Fragment, type ReactNode } from 'react';
import { Legend } from './Legend';

const WEEKDAYS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

interface Props {
  id: string;
  month: string;
  title: ReactNode;
  subtitle: ReactNode;
  /** Bloque opcional encima de la cabecera (p. ej. la ida elegida). */
  top?: ReactNode;
  error: string | null;
  /** true = aún no hay datos para este mes (se pintan esqueletos). */
  skeleton: boolean;
  /** true = recargando con datos viejos en pantalla. */
  refreshing: boolean;
  canGoPrev: boolean;
  canGoNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  onRetry: () => void;
  thresholds: number[];
  currency: string;
  /** Pinta un día del mes. */
  renderDay: (date: string) => ReactNode;
  /** Qué días se pintan como esqueleto mientras carga (por defecto, todos). */
  skeletonDay?: (date: string) => boolean;
  footer?: ReactNode;
}

/** Rejilla mensual común al calendario de idas y al de vueltas. */
export function MonthCalendar(p: Props) {
  return (
    <section className="card calendar" aria-labelledby={p.id}>
      {p.top}
      <header className="calendar-head">
        <button type="button" className="icon-btn" onClick={p.onPrev} disabled={!p.canGoPrev} aria-label="Mes anterior">
          ‹
        </button>
        <div className="calendar-title">
          <h2 id={p.id}>{p.title}</h2>
          <p className="muted small">{p.subtitle}</p>
        </div>
        <button type="button" className="icon-btn" onClick={p.onNext} disabled={!p.canGoNext} aria-label="Mes siguiente">
          ›
        </button>
      </header>

      {p.error ? (
        <div className="state state-error" role="alert">
          <p>{p.error}</p>
          <button type="button" className="btn btn-ghost" onClick={p.onRetry}>
            Reintentar
          </button>
        </div>
      ) : (
        <>
          <div className="cal-grid" role="grid" aria-busy={p.skeleton || p.refreshing}>
            {WEEKDAYS.map((w) => (
              <div key={w} className="cal-weekday" role="columnheader">
                {w}
              </div>
            ))}
            {Array.from({ length: weekdayMon0(`${p.month}-01`) }, (_, i) => (
              <div key={`b${i}`} />
            ))}
            {daysInMonth(p.month).map((date) =>
              p.skeleton && (p.skeletonDay?.(date) ?? true) ? (
                <div key={date} className="pc pc-lg skeleton" aria-hidden>
                  <span className="pc-top">{Number(date.slice(8))}</span>
                  <span className="pc-dot" />
                </div>
              ) : (
                <Fragment key={date}>{p.renderDay(date)}</Fragment>
              ),
            )}
          </div>
          {p.refreshing && <div className="loading-bar" aria-hidden />}
          <Legend thresholds={p.thresholds} currency={p.currency} />
          {p.footer}
        </>
      )}
    </section>
  );
}

/** Elemento con el precio más bajo según `price` (null si ninguno tiene precio). */
export function cheapestBy<T>(items: readonly T[], price: (x: T) => number | null | undefined): T | null {
  let best: T | null = null;
  let bestPrice = Infinity;
  for (const x of items) {
    const v = price(x);
    if (v != null && v < bestPrice) {
      best = x;
      bestPrice = v;
    }
  }
  return best;
}

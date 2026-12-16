import type { CalendarResponse } from '@rocio/shared';
import { weekdayMon0 } from '@rocio/shared';
import { monthTitle } from '../lib/format';
import { Legend } from './Legend';
import { PriceCircle } from './PriceCircle';

const WEEKDAYS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

interface Props {
  month: string;
  data: CalendarResponse | null;
  loading: boolean;
  error: string | null;
  selectedDate: string | null;
  canGoPrev: boolean;
  canGoNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  onSelect: (date: string) => void;
  onRetry: () => void;
}

export function PriceCalendar({ month, data, loading, error, selectedDate, canGoPrev, canGoNext, onPrev, onNext, onSelect, onRetry }: Props) {
  const days = data && data.query.month === month ? data.days : null;
  const firstWeekday = weekdayMon0(`${month}-01`);
  const cheapest = days
    ?.filter((d) => d.price)
    .reduce<typeof days[number] | null>((best, d) => (!best || d.price!.amount < best.price!.amount ? d : best), null);

  return (
    <section className="card calendar" aria-labelledby="cal-title">
      <header className="calendar-head">
        <button type="button" className="icon-btn" onClick={onPrev} disabled={!canGoPrev} aria-label="Mes anterior">
          ‹
        </button>
        <div className="calendar-title">
          <h2 id="cal-title">{monthTitle(month)}</h2>
          <p className="muted small">
            {data?.stay ? `Precio total ida y vuelta · estancias de ${data.stay.min}–${data.stay.max} noches` : 'Precio total ida y vuelta'}
          </p>
        </div>
        <button type="button" className="icon-btn" onClick={onNext} disabled={!canGoNext} aria-label="Mes siguiente">
          ›
        </button>
      </header>

      {error ? (
        <div className="state state-error" role="alert">
          <p>{error}</p>
          <button type="button" className="btn btn-ghost" onClick={onRetry}>
            Reintentar
          </button>
        </div>
      ) : (
        <>
          <div className="cal-grid" role="grid" aria-busy={loading}>
            {WEEKDAYS.map((w) => (
              <div key={w} className="cal-weekday" role="columnheader">
                {w}
              </div>
            ))}
            {Array.from({ length: firstWeekday }, (_, i) => (
              <div key={`b${i}`} />
            ))}
            {loading && !days
              ? Array.from({ length: 30 }, (_, i) => (
                  <div key={i} className="pc pc-lg skeleton" aria-hidden>
                    <span className="pc-top">{i + 1}</span>
                    <span className="pc-dot" />
                  </div>
                ))
              : (days ?? []).map((d) => (
                  <PriceCircle
                    key={d.date}
                    top={String(Number(d.date.slice(8)))}
                    price={d.price}
                    tier={d.tier}
                    priceKind={d.priceKind}
                    selected={d.date === selectedDate}
                    highlighted={cheapest?.date === d.date}
                    ariaLabel={`Salida el ${d.date}`}
                    onClick={() => onSelect(d.date)}
                  />
                ))}
          </div>
          {loading && days && <div className="loading-bar" aria-hidden />}
          <Legend thresholds={data?.thresholds ?? []} currency={data?.query.currency ?? 'EUR'} />
          {cheapest && (
            <p className="cheapest-hint">
              ★ Día más barato del mes: <strong>{Number(cheapest.date.slice(8))}</strong>
            </p>
          )}
        </>
      )}
    </section>
  );
}

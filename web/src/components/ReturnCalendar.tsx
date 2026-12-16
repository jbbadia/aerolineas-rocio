import type { Money, ReturnOption, ReturnsResponse } from '@rocio/shared';
import { computeThresholds, daysInMonth, tierFor, weekdayMon0 } from '@rocio/shared';
import { dateLong, money, monthTitle } from '../lib/format';
import { Legend } from './Legend';
import { PriceCircle } from './PriceCircle';

const WEEKDAYS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

/** Precio que se pinta en el círculo de cada vuelta: el de la VUELTA si hay desglose; si no, el total ida+vuelta. */
export function returnCirclePrice(o: ReturnOption): { price: Money | null; isLeg: boolean } {
  if (o.inbound) return { price: o.inbound, isLeg: true };
  return { price: o.price, isLeg: false };
}

interface Props {
  month: string;
  departDate: string;
  /** Precio de la ida elegida (si la fuente da el desglose). */
  departPrice: Money | null;
  data: ReturnsResponse | null;
  loading: boolean;
  error: string | null;
  selected: string | null;
  canGoPrev: boolean;
  canGoNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  onSelect: (date: string) => void;
  onChangeDepart: () => void;
  onRetry: () => void;
}

/**
 * Segundo paso: con la ida ya elegida, el calendario muestra el precio de la
 * VUELTA de cada día. Los colores se recalculan con esos precios.
 */
export function ReturnCalendar(props: Props) {
  const { month, departDate, departPrice, data, loading, error, selected } = props;
  const options = data?.query.departDate === departDate ? data.options : null;
  const byDate = new Map((options ?? []).map((o) => [o.returnDate, o]));
  const shown = (options ?? []).map(returnCirclePrice).filter((x) => x.price);
  const thresholds = computeThresholds(shown.map((x) => x.price!.amount));
  const allLegs = shown.length > 0 && shown.every((x) => x.isLeg);
  const cheapest = (options ?? [])
    .filter((o) => returnCirclePrice(o).price)
    .reduce<ReturnOption | null>((b, o) => (!b || returnCirclePrice(o).price!.amount < returnCirclePrice(b).price!.amount ? o : b), null);

  return (
    <section className="card calendar calendar-return" aria-labelledby="ret-cal-title">
      <div className="return-step">
        <span>
          <strong>Ida:</strong> {dateLong(departDate)}
          {departPrice && <> · {money(departPrice)}</>}
        </span>
        <button type="button" className="btn btn-ghost btn-sm" onClick={props.onChangeDepart}>
          Cambiar ida
        </button>
      </div>
      <header className="calendar-head">
        <button type="button" className="icon-btn" onClick={props.onPrev} disabled={!props.canGoPrev} aria-label="Mes anterior">
          ‹
        </button>
        <div className="calendar-title">
          <h2 id="ret-cal-title">Elige la vuelta · {monthTitle(month)}</h2>
          <p className="muted small">{allLegs || !options ? 'Precio de la vuelta de cada día' : 'Precio de la vuelta (o total ida y vuelta si la fuente no lo separa)'}</p>
        </div>
        <button type="button" className="icon-btn" onClick={props.onNext} disabled={!props.canGoNext} aria-label="Mes siguiente">
          ›
        </button>
      </header>

      {error ? (
        <div className="state state-error" role="alert">
          <p>{error}</p>
          <button type="button" className="btn btn-ghost" onClick={props.onRetry}>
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
            {Array.from({ length: weekdayMon0(`${month}-01`) }, (_, i) => (
              <div key={`b${i}`} />
            ))}
            {daysInMonth(month).map((date) => {
              const day = String(Number(date.slice(8)));
              if (date === departDate) {
                return (
                  <div key={date} className="pc pc-lg pc-depart" aria-label={`Ida el ${date}`}>
                    <span className="pc-top">{day}</span>
                    <span className="pc-dot">
                      <span className="pc-price">IDA</span>
                    </span>
                  </div>
                );
              }
              const o = byDate.get(date);
              const { price } = o ? returnCirclePrice(o) : { price: null };
              if (loading && !options && date > departDate) {
                return (
                  <div key={date} className="pc pc-lg skeleton" aria-hidden>
                    <span className="pc-top">{day}</span>
                    <span className="pc-dot" />
                  </div>
                );
              }
              return (
                <PriceCircle
                  key={date}
                  top={day}
                  price={price}
                  tier={price ? tierFor(price.amount, thresholds) : null}
                  priceKind={o?.priceKind ?? null}
                  selected={date === selected}
                  highlighted={cheapest?.returnDate === date}
                  disabled={date < departDate}
                  ariaLabel={`Vuelta el ${date}`}
                  onClick={() => props.onSelect(date)}
                />
              );
            })}
          </div>
          {loading && options && <div className="loading-bar" aria-hidden />}
          <Legend thresholds={thresholds} currency={data?.query.currency ?? 'EUR'} />
          {options && options.every((o) => !o.price) && <p className="muted small">No hay precios de vuelta para esta ida en las fuentes.</p>}
        </>
      )}
    </section>
  );
}

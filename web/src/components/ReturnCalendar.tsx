import type { Money, ReturnOption, ReturnsResponse } from '@rocio/shared';
import { dateLong, flightLabel, money, monthTitle } from '../lib/format';
import { cheapestBy, MonthCalendar } from './MonthCalendar';
import { PriceCircle } from './PriceCircle';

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
 * Paso 2: con la ida ya elegida, el calendario muestra el precio de la VUELTA
 * de cada día. Los colores los calcula el servidor sobre ese mismo precio.
 */
export function ReturnCalendar({ month, departDate, departPrice, data, loading, error, selected, onSelect, onChangeDepart, ...nav }: Props) {
  const options = data?.query.departDate === departDate ? data.options : null;
  const byDate = new Map((options ?? []).map((o) => [o.returnDate, o]));
  const shown = (options ?? []).map(returnCirclePrice).filter((x) => x.price);
  const allLegs = shown.length > 0 && shown.every((x) => x.isLeg);
  const cheapest = cheapestBy(options ?? [], (o) => returnCirclePrice(o).price?.amount);

  return (
    <MonthCalendar
      id="ret-cal-title"
      month={month}
      top={
        <div className="return-step">
          <span>
            <strong>Ida:</strong> {dateLong(departDate)}
            {departPrice && <> · {money(departPrice)}</>}
          </span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onChangeDepart}>
            Cambiar ida
          </button>
        </div>
      }
      title={<>Elige la vuelta · {monthTitle(month)}</>}
      subtitle={allLegs || !options ? 'Precio de la vuelta de cada día' : 'Precio de la vuelta (o total ida y vuelta si la fuente no lo separa)'}
      error={error}
      skeleton={loading && !options}
      skeletonDay={(date) => date > departDate}
      refreshing={loading && Boolean(options)}
      thresholds={data?.query.departDate === departDate ? data.thresholds : []}
      currency={data?.query.currency ?? 'EUR'}
      {...nav}
      renderDay={(date) => {
        const day = String(Number(date.slice(8)));
        if (date === departDate) {
          return (
            <div className="pc pc-lg pc-depart" aria-label={`Ida el ${date}`}>
              <span className="pc-top">{day}</span>
              <span className="pc-dot">
                <span className="pc-price">IDA</span>
              </span>
            </div>
          );
        }
        const o = byDate.get(date);
        const price = o ? returnCirclePrice(o).price : null;
        return (
          <PriceCircle
            top={day}
            bottom={o?.price ? `${o.nights} n` : undefined}
            price={price}
            was={o?.was ?? null}
            wasTotal={o?.inbound ? o.price : null}
            tier={o?.tier ?? null}
            priceKind={o?.priceKind ?? null}
            selected={date === selected}
            highlighted={cheapest?.returnDate === date}
            disabled={date < departDate}
            ariaLabel={`Vuelta el ${date}${o ? `, ${o.nights} noches` : ''}`}
            note={o?.inboundFlight ? `vuelta: ${flightLabel(o.inboundFlight)}` : null}
            onClick={() => onSelect(date)}
          />
        );
      }}
      footer={options && options.every((o) => !o.price) && <p className="muted small">No hay precios de vuelta para esta ida en las fuentes.</p>}
    />
  );
}

import type { Money, ReturnOption, ReturnsResponse } from '@rocio/shared';
import { dateLong, flightLabel, money, monthTitle, nightsLabel } from '../lib/format';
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
  /**
   * Lo que mostraba el círculo de la ida en el paso 1: el total más barato y con qué
   * vuelta, para que se entienda de dónde salía ese precio.
   */
  fromCalendar?: { total: Money; returnDate: string } | null;
  /** Estancia elegida en el buscador: las vueltas fuera de ella se atenúan. */
  stay?: { min: number; max: number } | null;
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
export function ReturnCalendar({ month, departDate, departPrice, fromCalendar, stay, data, loading, error, selected, onSelect, onChangeDepart, ...nav }: Props) {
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
          {fromCalendar && (
            <p className="return-origin small">
              Los <strong>{money(fromCalendar.total)}</strong> del calendario eran el total volviendo el{' '}
              <button type="button" className="linkish" onClick={() => onSelect(fromCalendar.returnDate)}>
                {dateLong(fromCalendar.returnDate)} ({nightsLabel(diffNights(departDate, fromCalendar.returnDate))})
              </button>
              . Ahora cada círculo muestra solo el precio de la <strong>vuelta</strong>: el total es ida + vuelta.
            </p>
          )}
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
        // Antes de la ida no se puede volver: sin círculo, para que no parezca que falta el precio.
        if (date < departDate) {
          return (
            <div className="pc pc-lg pc-before" aria-hidden="true">
              <span className="pc-top">{day}</span>
              <span className="pc-dot" />
            </div>
          );
        }
        const o = byDate.get(date);
        const price = o ? returnCirclePrice(o).price : null;
        const outOfStay = Boolean(o && stay && (o.nights < stay.min || o.nights > stay.max));
        return (
          <PriceCircle
            dim={outOfStay}
            top={day}
            bottom={o?.price ? `${o.nights} n` : undefined}
            price={price}
            was={o?.was ?? null}
            wasTotal={o?.inbound ? o.price : null}
            tier={o?.tier ?? null}
            priceKind={o?.priceKind ?? null}
            selected={date === selected}
            highlighted={cheapest?.returnDate === date}
            ariaLabel={`Vuelta el ${dateLong(date)}${o ? `, ${nightsLabel(o.nights)}` : ''}`}
            flights={o?.hasFlights === true}
            note={o?.inboundFlight ? `vuelta: ${flightLabel(o.inboundFlight)}` : null}
            onClick={() => onSelect(date)}
          />
        );
      }}
      footer={options && options.every((o) => !o.price) && <p className="muted small">No hay precios de vuelta para esta ida en las fuentes.</p>}
    />
  );
}

function diffNights(a: string, b: string) {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
}

import type { CalendarResponse } from '@rocio/shared';
import { dateLong, flightLabel, money, monthTitle } from '../lib/format';
import { cheapestBy, MonthCalendar } from './MonthCalendar';
import { PriceCircle } from './PriceCircle';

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
  /** Enlaces para buscar el mes fuera cuando las fuentes gratuitas no tienen precios. */
  emptyHint?: React.ReactNode;
}

/** Paso 1: calendario de idas con el precio total ida y vuelta más bajo de cada día. */
export function PriceCalendar({ month, data, loading, error, selectedDate, onSelect, emptyHint, ...nav }: Props) {
  const days = data && data.query.month === month ? data.days : null;
  const byDate = new Map((days ?? []).map((d) => [d.date, d]));
  const cheapest = cheapestBy(days ?? [], (d) => d.price?.amount);
  const withPrice = (days ?? []).filter((d) => d.price).length;
  const idaMode = (days ?? []).some((d) => d.shows === 'outbound');
  const mixed = idaMode && (days ?? []).some((d) => d.price && d.shows !== 'outbound');

  return (
    <MonthCalendar
      id="cal-title"
      month={month}
      title={monthTitle(month)}
      subtitle={
        idaMode
          ? `Precio de la ida más barata de cada día${mixed ? ' (o total ida y vuelta si la fuente no lo separa)' : ''}`
          : data?.stay
            ? `Precio total ida y vuelta · estancias de ${data.stay.min}–${data.stay.max} noches`
            : 'Precio total ida y vuelta'
      }
      error={error}
      skeleton={loading && !days}
      refreshing={loading && Boolean(days)}
      thresholds={data?.thresholds ?? []}
      currency={data?.query.currency ?? 'EUR'}
      {...nav}
      renderDay={(date) => {
        const d = byDate.get(date);
        return (
          <PriceCircle
            top={String(Number(date.slice(8)))}
            price={d?.price ?? null}
            was={d?.was ?? null}
            tier={d?.tier ?? null}
            priceKind={d?.priceKind ?? null}
            selected={date === selectedDate}
            highlighted={cheapest?.date === date}
            ariaLabel={`Salida el ${dateLong(date)}`}
            flights={d?.hasFlights}
            note={
              [
                d?.shows === 'outbound'
                  ? `solo la ida${d.total && d.bestReturnDate ? `; total desde ${money(d.total)} volviendo el ${dateLong(d.bestReturnDate)}` : ''}`
                  : d?.bestReturnDate && `total volviendo el ${dateLong(d.bestReturnDate)}`,
                d?.outboundFlight && `ida: ${flightLabel(d.outboundFlight)}`,
              ]
                .filter(Boolean)
                .join(' · ') || null
            }
            onClick={() => onSelect(date)}
          />
        );
      }}
      footer={
        <>
          {cheapest && (
            <p className="cheapest-hint">
              ★ Día más barato del mes: <strong>{Number(cheapest.date.slice(8))}</strong>
            </p>
          )}
          {days && !loading && withPrice < 3 && emptyHint}
        </>
      }
    />
  );
}

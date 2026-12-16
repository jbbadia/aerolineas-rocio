import type { Leg, RoundTripOffer } from '@rocio/shared';
import { dateLong, duration, money, relativeTime, stopsLabel, time } from '../lib/format';
import { KindBadge } from './KindBadge';

const PROVIDER_LABEL: Record<string, string> = {
  serpapi: 'Google Flights',
  travelpayouts: 'Aviasales',
  duffel: 'Duffel',
  demo: 'DEMO',
};

function LegRow({ label, leg }: { label: string; leg: Leg }) {
  const names = [...new Set(leg.segments.map((s) => s.carrierName))].join(' + ');
  const flights = leg.segments.map((s) => s.flightNumber).filter(Boolean).join(' · ');
  const via = leg.segments.slice(0, -1).map((s) => s.to);
  return (
    <div className="leg">
      <div className="leg-label">
        <span className="leg-tag">{label}</span>
        <span className="muted small">{dateLong(leg.departAt.slice(0, 10))}</span>
      </div>
      <div className="leg-times">
        <div className="leg-point">
          <strong>{time(leg.departAt)}</strong>
          <span className="muted small">{leg.from}</span>
        </div>
        <div className="leg-line">
          <span className="small">{duration(leg.durationMin)}</span>
          <span className={`line${leg.stops ? ' has-stops' : ''}`} />
          <span className={`small ${leg.stops ? 'warn' : 'ok'}`}>
            {stopsLabel(leg.stops)}
            {via.length ? ` (${via.join(', ')})` : ''}
          </span>
        </div>
        <div className="leg-point">
          <strong>{leg.arriveAt ? time(leg.arriveAt) : '—'}</strong>
          <span className="muted small">{leg.to}</span>
        </div>
      </div>
      <div className="leg-carrier small">
        <strong>{names || 'Aerolínea no indicada'}</strong>
        {flights && <span className="muted"> · {flights}</span>}
        {leg.detail === 'summary' && <span className="muted"> · detalle limitado por la fuente</span>}
      </div>
    </div>
  );
}

export function OfferCard({ offer, rank }: { offer: RoundTripOffer; rank?: string }) {
  const perPax = offer.passengers > 1 ? { amount: offer.price.amount / offer.passengers, currency: offer.price.currency } : null;
  const bags = offer.baggage;
  return (
    <article className="offer card">
      {rank && <span className="offer-rank">{rank}</span>}
      <div className="offer-legs">
        <LegRow label="Ida" leg={offer.outbound} />
        <LegRow label="Vuelta" leg={offer.inbound} />
      </div>
      <aside className="offer-side">
        <div className="offer-price">{money(offer.price)}</div>
        <div className="muted small">
          ida y vuelta{offer.passengers > 1 ? ` · ${offer.passengers} pasajeros (${money(perPax)}/persona)` : ''}
        </div>
        <div className="badges">
          <KindBadge kind={offer.priceKind} />
          {offer.mixedCarriers && <span className="badge badge-info">Combina aerolíneas</span>}
          {bags == null ? (
            <span className="badge badge-muted" title="La fuente no indica el equipaje incluido">Equipaje: sin datos</span>
          ) : (
            <span className={`badge ${bags.checkedBags ? 'badge-ok' : 'badge-muted'}`}>
              {bags.checkedBags ? `${bags.checkedBags} maleta facturada` : 'Sin maleta facturada'}
              {bags.cabinBags ? ' · mano incluida' : ''}
            </span>
          )}
        </div>
        {offer.separateTickets && (
          <span className="badge badge-info" title="Se compran dos billetes solo ida por separado; el precio es la suma de ambos.">
            2 billetes solo ida
          </span>
        )}
        {offer.separateTickets && offer.bookingUrl ? (
          <div className="book-split">
            <a className="btn btn-primary" href={offer.bookingUrl} target="_blank" rel="noopener noreferrer nofollow">
              Reservar ida ↗
            </a>
            {offer.inboundBookingUrl && (
              <a className="btn btn-primary" href={offer.inboundBookingUrl} target="_blank" rel="noopener noreferrer nofollow">
                Reservar vuelta ↗
              </a>
            )}
          </div>
        ) : offer.bookingUrl ? (
          <a className="btn btn-primary" href={offer.bookingUrl} target="_blank" rel="noopener noreferrer nofollow">
            Reservar en {PROVIDER_LABEL[offer.provider] ?? offer.provider} ↗
          </a>
        ) : (
          <span className="btn btn-disabled" aria-disabled>
            {offer.priceKind === 'demo' ? 'Sin reserva (DEMO)' : 'Sin enlace de reserva'}
          </span>
        )}
        <div className="muted xsmall">
          Fuente: {PROVIDER_LABEL[offer.provider] ?? offer.provider}
          {offer.alsoFoundIn.length > 0 && ` · también en ${offer.alsoFoundIn.map((p) => PROVIDER_LABEL[p] ?? p).join(', ')}`} ·{' '}
          {relativeTime(offer.fetchedAt)}
        </div>
      </aside>
    </article>
  );
}

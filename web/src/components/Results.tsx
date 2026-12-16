import type { OffersResponse, PriceInsight, RoundTripOffer } from '@rocio/shared';
import { useMemo, useState } from 'react';
import { airlinesIn, applyFilters, DEFAULT_FILTERS, sortOffers, type OfferFilters, type SortKey } from '../lib/filters';
import { money } from '../lib/format';
import { FiltersPanel } from './FiltersPanel';
import { OfferCard } from './OfferCard';
import { Sources } from './Sources';

const SORTS: Array<{ key: SortKey; label: string }> = [
  { key: 'cheapest', label: 'Más barato' },
  { key: 'fastest', label: 'Más rápido' },
  { key: 'best', label: 'Mejor calidad-precio' },
  { key: 'fewest_stops', label: 'Menos escalas' },
];

const PAGE = 20;

interface Props {
  data: OffersResponse | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}

export function Results({ data, loading, error, onRetry }: Props) {
  const [sort, setSort] = useState<SortKey>('cheapest');
  const [filters, setFilters] = useState<OfferFilters>(DEFAULT_FILTERS);
  const [showFilters, setShowFilters] = useState(false);
  const [limit, setLimit] = useState(PAGE);

  const offers = data?.offers ?? [];
  const airlines = useMemo(() => airlinesIn(offers), [offers]);
  const filtered = useMemo(() => sortOffers(applyFilters(offers, filters), sort), [offers, filters, sort]);
  const priceRange = useMemo<[number, number] | null>(
    () => (offers.length ? [Math.min(...offers.map((o) => o.price.amount)), Math.max(...offers.map((o) => o.price.amount))] : null),
    [offers],
  );
  const currency = data?.query.currency ?? 'EUR';

  // Comparativa: mejor precio por aerolínea (o combinación de aerolíneas).
  const byAirline = useMemo(() => {
    const m = new Map<string, { label: string; codes: string[]; price: number }>();
    for (const o of offers) {
      const names = [...new Set([...o.outbound.segments, ...o.inbound.segments].map((s) => s.carrierName))];
      const label = names.join(' + ');
      const cur = m.get(label);
      if (!cur || o.price.amount < cur.price) m.set(label, { label, codes: o.carriers, price: o.price.amount });
    }
    return [...m.values()].sort((a, b) => a.price - b.price).slice(0, 8);
  }, [offers]);

  // Insignias de los mejores en cada criterio.
  const ranks = useMemo(() => {
    const r = new Map<string, string>();
    if (filtered.length < 2) return r;
    const fastest = sortOffers(filtered, 'fastest')[0];
    const cheapest = sortOffers(filtered, 'cheapest')[0];
    const best = sortOffers(filtered, 'best')[0];
    r.set(best.id, 'Mejor calidad-precio');
    r.set(fastest.id, 'Más rápido');
    r.set(cheapest.id, 'Más barato');
    return r;
  }, [filtered]);

  if (error) {
    return (
      <section className="card state state-error" role="alert">
        <p>{error}</p>
        <button type="button" className="btn btn-ghost" onClick={onRetry}>
          Reintentar
        </button>
      </section>
    );
  }

  return (
    <section className="results" aria-labelledby="res-title" aria-busy={loading}>
      <header className="results-head">
        <h3 id="res-title">
          {loading ? 'Buscando vuelos…' : `${filtered.length} de ${offers.length} combinaciones de ida y vuelta`}
        </h3>
        <div className="sort-tabs" role="tablist" aria-label="Ordenar por">
          {SORTS.map((s) => (
            <button
              key={s.key}
              role="tab"
              type="button"
              aria-selected={sort === s.key}
              className={`tab${sort === s.key ? ' active' : ''}`}
              onClick={() => setSort(s.key)}
            >
              {s.label}
            </button>
          ))}
        </div>
      </header>

      <GoogleInsights offers={offers} />

      {byAirline.length > 1 && (
        <div className="compare" aria-label="Comparativa por aerolínea">
          {byAirline.map((a) => (
            <button
              key={a.label}
              type="button"
              className={`compare-item${filters.airlines.length && a.codes.every((c) => filters.airlines.includes(c)) ? ' active' : ''}`}
              onClick={() => setFilters({ ...filters, airlines: a.codes })}
              title="Ver solo esta aerolínea"
            >
              <span className="small">{a.label}</span>
              <strong>{money({ amount: a.price, currency }, { compact: true })}</strong>
            </button>
          ))}
        </div>
      )}

      <div className="results-body">
        <button type="button" className="btn btn-ghost filters-toggle" onClick={() => setShowFilters((s) => !s)} aria-expanded={showFilters}>
          {showFilters ? 'Ocultar filtros' : 'Mostrar filtros'}
        </button>
        <div className={`filters-wrap${showFilters ? ' open' : ''}`}>
          <FiltersPanel filters={filters} onChange={setFilters} airlines={airlines} priceRange={priceRange} currency={currency} />
        </div>
        <div className="offers">
          {loading && offers.length === 0 && [0, 1, 2].map((i) => <div key={i} className="card offer skeleton-card" aria-hidden />)}
          {!loading && offers.length === 0 && (
            <EmptyState data={data} />
          )}
          {!loading && offers.length > 0 && filtered.length === 0 && (
            <div className="card state">
              <p>Ningún vuelo cumple los filtros.</p>
              <button type="button" className="btn btn-ghost" onClick={() => setFilters(DEFAULT_FILTERS)}>
                Quitar filtros
              </button>
            </div>
          )}
          {filtered.slice(0, limit).map((o) => (
            <OfferCard key={o.id} offer={o} rank={ranks.get(o.id)} />
          ))}
          {filtered.length > limit && (
            <button type="button" className="btn btn-ghost" onClick={() => setLimit((l) => l + PAGE)}>
              Ver más ({filtered.length - limit})
            </button>
          )}
          <Sources meta={data} />
        </div>
      </div>
    </section>
  );
}

/**
 * Sin vuelos: se explica el MOTIVO real. No es lo mismo "no hay vuelos" que
 * "hoy no quedan búsquedas gratis" o "Google no ha respondido".
 */
function EmptyState({ data }: { data: OffersResponse | null }) {
  const errors = (data?.sources ?? []).filter((s) => !s.ok).map((s) => s.error ?? '');
  const noQuota = errors.some((e) => /no quedan búsquedas|Cupo mensual/i.test(e));
  const googleFlaky = errors.some((e) => /no devolvió/i.test(e));
  const staticSite = errors.find((e) => /versión web/i.test(e));
  if (staticSite) {
    return (
      <div className="card state">
        <p>
          <strong>En la versión web solo hay vuelos concretos de los días más baratos</strong> (se actualizan una vez al día).
        </p>
        <p className="muted small">
          Para estas fechas pulsa <strong>Ryanair</strong>, <strong>Google Flights</strong> o <strong>Skyscanner</strong> (arriba, junto al
          total): se abren con tus fechas y el precio actual.
        </p>
      </div>
    );
  }
  if (noQuota) {
    return (
      <div className="card state">
        <p>
          <strong>Hoy no quedan búsquedas gratis</strong> y estas fechas no se habían buscado antes, así que no hay vuelos guardados que
          enseñar.
        </p>
        <p className="muted small">
          Las búsquedas se renuevan en 24 h. Mientras, pulsa <strong>Ryanair</strong>, <strong>Google Flights</strong> o{' '}
          <strong>Skyscanner</strong> (arriba, junto al total) para ver los vuelos y el precio actual de estas fechas.
        </p>
      </div>
    );
  }
  if (googleFlaky) {
    return (
      <div className="card state">
        <p>
          <strong>Google Flights no ha respondido ahora</strong> (le pasa a veces aunque haya vuelos).
        </p>
        <p className="muted small">Prueba "Actualizar vuelos" en un minuto, o usa los botones de Ryanair, Google Flights o Skyscanner.</p>
      </div>
    );
  }
  return (
    <div className="card state">
      <p>No se han encontrado vuelos disponibles para estas fechas en las fuentes consultadas.</p>
      <p className="muted small">No mostramos precios que no podamos verificar. Prueba con otras fechas.</p>
    </div>
  );
}

const LEVEL: Record<PriceInsight['level'], { text: string; cls: string }> = {
  low: { text: 'precio BAJO', cls: 'ins-low' },
  typical: { text: 'precio normal', cls: 'ins-typical' },
  high: { text: 'precio ALTO', cls: 'ins-high' },
};

/**
 * Valoración de Google Flights de cada sentido (viene con la búsqueda de vuelos):
 * si el precio de ese día es bajo, normal o alto para la ruta. Es la opinión de
 * Google con su histórico, no un descuento de la aerolínea.
 */
export function GoogleInsights({ offers }: { offers: RoundTripOffer[] }) {
  const ins = offers.find((o) => o.insights)?.insights;
  if (!ins || (!ins.outbound && !ins.inbound)) return null;
  const row = (label: string, i: PriceInsight | null) => {
    if (!i) return null;
    const l = LEVEL[i.level];
    const range =
      i.typicalLow != null && i.typicalHigh != null
        ? ` · lo normal: ${money({ amount: i.typicalLow, currency: i.currency }, { compact: true })}–${money({ amount: i.typicalHigh, currency: i.currency }, { compact: true })} por persona`
        : '';
    return (
      <li className={l.cls}>
        {i.level === 'low' && <span aria-hidden>🏷️ </span>}
        <strong>{label}:</strong> Google lo considera <strong>{l.text}</strong> para esta ruta{range}
      </li>
    );
  };
  return (
    <ul className="insights" aria-label="Valoración de precio de Google Flights">
      {row('Ida', ins.outbound)}
      {row('Vuelta', ins.inbound)}
    </ul>
  );
}

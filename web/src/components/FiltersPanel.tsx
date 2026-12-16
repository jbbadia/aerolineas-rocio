import { DEFAULT_FILTERS, type OfferFilters, type StopsFilter } from '../lib/filters';
import { money } from '../lib/format';

interface Props {
  filters: OfferFilters;
  onChange: (f: OfferFilters) => void;
  airlines: Array<{ code: string; name: string; count: number }>;
  priceRange: [number, number] | null;
  currency: string;
}

export function FiltersPanel({ filters, onChange, airlines, priceRange, currency }: Props) {
  const set = (patch: Partial<OfferFilters>) => onChange({ ...filters, ...patch });
  const toggleAirline = (code: string) => {
    const has = filters.airlines.includes(code);
    set({ airlines: has ? filters.airlines.filter((c) => c !== code) : [...filters.airlines, code] });
  };
  const pMin = priceRange ? Math.floor(priceRange[0]) : 0;
  const pMax = priceRange ? Math.ceil(priceRange[1]) : 0;

  return (
    <div className="filters" aria-label="Filtros">
      <div className="filters-head">
        <h4>Filtros</h4>
        <button type="button" className="link-btn" onClick={() => onChange(DEFAULT_FILTERS)}>
          Restablecer
        </button>
      </div>

      {priceRange && pMax > pMin && (
        <fieldset>
          <legend>
            Precio máximo: <strong>{money({ amount: filters.maxPrice ?? pMax, currency }, { compact: true })}</strong>
          </legend>
          <input
            type="range"
            min={pMin}
            max={pMax}
            step={1}
            value={filters.maxPrice ?? pMax}
            onChange={(e) => {
              const v = Number(e.target.value);
              set({ maxPrice: v >= pMax ? null : v });
            }}
          />
        </fieldset>
      )}

      <fieldset>
        <legend>Escalas</legend>
        {(
          [
            ['any', 'Todos los vuelos'],
            ['direct', 'Solo directos'],
            ['with_stops', 'Con escalas'],
          ] as Array<[StopsFilter, string]>
        ).map(([v, l]) => (
          <label key={v} className="radio">
            <input type="radio" name="stops" checked={filters.stops === v} onChange={() => set({ stops: v })} /> {l}
          </label>
        ))}
      </fieldset>

      {airlines.length > 0 && (
        <fieldset>
          <legend>Aerolíneas</legend>
          {airlines.map((a) => (
            <label key={a.code} className="check">
              <input
                type="checkbox"
                checked={filters.airlines.length === 0 || filters.airlines.includes(a.code)}
                onChange={() =>
                  filters.airlines.length === 0
                    ? set({ airlines: airlines.map((x) => x.code).filter((c) => c !== a.code) })
                    : toggleAirline(a.code)
                }
              />{' '}
              {a.name} <span className="muted small">({a.code})</span>
            </label>
          ))}
        </fieldset>
      )}

      <TimeWindow label="Hora de salida" value={filters.departWindow} onChange={(departWindow) => set({ departWindow })} />
      <TimeWindow label="Hora de llegada" value={filters.arriveWindow} onChange={(arriveWindow) => set({ arriveWindow })} />

      <fieldset>
        <legend>Duración máxima por trayecto</legend>
        <select
          value={filters.maxLegDuration ?? ''}
          onChange={(e) => set({ maxLegDuration: e.target.value ? Number(e.target.value) : null })}
        >
          <option value="">Sin límite</option>
          {[60, 90, 120, 180, 240, 360].map((m) => (
            <option key={m} value={m}>
              {m < 120 ? `${m} min` : `${m / 60} h`}
            </option>
          ))}
        </select>
      </fieldset>

      <fieldset>
        <label className="check">
          <input type="checkbox" checked={filters.baggageIncluded} onChange={(e) => set({ baggageIncluded: e.target.checked })} /> Con maleta
          facturada incluida
        </label>
        <p className="muted xsmall">Solo cuando la fuente informa del equipaje.</p>
      </fieldset>
    </div>
  );
}

const SLOTS: Array<{ label: string; range: [number, number] }> = [
  { label: 'Todo el día', range: [0, 24] },
  { label: 'Mañana (6-12)', range: [6, 12] },
  { label: 'Tarde (12-18)', range: [12, 18] },
  { label: 'Noche (18-24)', range: [18, 24] },
  { label: 'Madrugada (0-6)', range: [0, 6] },
];

function TimeWindow({ label, value, onChange }: { label: string; value: [number, number]; onChange: (v: [number, number]) => void }) {
  const current = SLOTS.findIndex((s) => s.range[0] === value[0] && s.range[1] === value[1]);
  return (
    <fieldset>
      <legend>{label} (ida y vuelta)</legend>
      <select value={current} onChange={(e) => onChange(SLOTS[Number(e.target.value)].range)}>
        {SLOTS.map((s, i) => (
          <option key={s.label} value={i}>
            {s.label}
          </option>
        ))}
      </select>
    </fieldset>
  );
}

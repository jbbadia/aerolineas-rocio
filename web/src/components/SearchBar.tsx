import type { CabinClass, FlexMode } from '@rocio/shared';
import { STAY_PRESETS } from '@rocio/shared';
import type { SearchParams } from '../lib/api';
import { AirportInput } from './AirportInput';

const CABINS: Record<CabinClass, string> = {
  economy: 'Turista',
  premium_economy: 'Turista Premium',
  business: 'Business',
  first: 'Primera',
};

const FLEX_ORDER: FlexMode[] = ['any', 'weekend', 'stay_2_3', 'stay_4_5', 'stay_6_7', 'custom'];
const FLEX_SHORT: Record<FlexMode, string> = {
  any: 'Cualquier día',
  weekend: 'Fin de semana',
  stay_2_3: '2-3 días',
  stay_4_5: '4-5 días',
  stay_6_7: '6-7 días',
  custom: 'Personalizado',
};

interface Props {
  value: SearchParams;
  onChange: (next: SearchParams) => void;
}

export function SearchBar({ value, onChange }: Props) {
  const set = (patch: Partial<SearchParams>) => onChange({ ...value, ...patch });
  return (
    <section className="card search" aria-label="Buscador">
      <div className="search-route">
        <AirportInput label="Origen" value={value.origin} onChange={(origin) => set({ origin })} />
        <button
          type="button"
          className="swap-btn"
          aria-label="Invertir ruta"
          title="Invertir ruta"
          onClick={() => set({ origin: value.destination, destination: value.origin })}
        >
          ⇄
        </button>
        <AirportInput label="Destino" value={value.destination} onChange={(destination) => set({ destination })} />
        <div className="field">
          <label htmlFor="pax">Pasajeros</label>
          <select id="pax" value={value.adults} onChange={(e) => set({ adults: Number(e.target.value) })}>
            {Array.from({ length: 9 }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {n} {n === 1 ? 'adulto' : 'adultos'}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="cabin">Clase</label>
          <select id="cabin" value={value.cabin} onChange={(e) => set({ cabin: e.target.value as CabinClass })}>
            {Object.entries(CABINS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="search-flex" role="radiogroup" aria-label="Fechas flexibles">
        <span className="tag-label">Ida y vuelta ·</span>
        {FLEX_ORDER.map((f) => (
          <button
            key={f}
            type="button"
            role="radio"
            aria-checked={value.flex === f}
            className={`chip${value.flex === f ? ' active' : ''}`}
            title={f === 'custom' ? 'Elige el número de noches' : STAY_PRESETS[f].label}
            onClick={() =>
              set(f === 'custom' ? { flex: f, stayMin: value.stayMin ?? 3, stayMax: value.stayMax ?? 4 } : { flex: f })
            }
          >
            {FLEX_SHORT[f]}
          </button>
        ))}
        {value.flex === 'custom' && (
          <span className="custom-stay">
            <input
              type="number"
              min={0}
              max={30}
              aria-label="Mínimo de noches"
              value={value.stayMin ?? 3}
              onChange={(e) => {
                const min = clamp(Number(e.target.value), 0, 30);
                set({ stayMin: min, stayMax: Math.max(min, value.stayMax ?? min) });
              }}
            />
            –
            <input
              type="number"
              min={0}
              max={30}
              aria-label="Máximo de noches"
              value={value.stayMax ?? 4}
              onChange={(e) => {
                const max = clamp(Number(e.target.value), 0, 30);
                set({ stayMax: max, stayMin: Math.min(max, value.stayMin ?? max) });
              }}
            />
            noches
          </span>
        )}
      </div>
    </section>
  );
}

function clamp(n: number, a: number, b: number) {
  return Number.isFinite(n) ? Math.min(b, Math.max(a, Math.round(n))) : a;
}

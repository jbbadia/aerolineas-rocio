import type { ReturnOption, ReturnsResponse } from '@rocio/shared';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ReturnCalendar } from '../components/ReturnCalendar';

const eur = (amount: number) => ({ amount, currency: 'EUR' });

function opt(returnDate: string, out: number | null, back: number | null, total?: number, tier: ReturnOption['tier'] = null): ReturnOption {
  const t = total ?? (out != null && back != null ? out + back : null);
  return {
    returnDate,
    nights: Number(returnDate.slice(8)) - 10,
    price: t == null ? null : eur(t),
    outbound: out == null ? null : eur(out),
    inbound: back == null ? null : eur(back),
    priceKind: t == null ? null : 'live',
    provider: t == null ? null : 'serpapi',
    tier,
  };
}

function data(options: ReturnOption[]): ReturnsResponse {
  return {
    query: { origin: 'VLC', destination: 'IBZ', departDate: '2027-01-10', adults: 1, cabin: 'economy', currency: 'EUR', flex: 'custom', stayMin: 1, stayMax: 30 },
    options,
    thresholds: [],
    sources: [],
    warnings: [],
    demo: false,
    generatedAt: '2026-12-16T00:00:00Z',
  };
}

const base = {
  month: '2027-01',
  departDate: '2027-01-10',
  departPrice: eur(14),
  loading: false,
  error: null,
  selected: null,
  canGoPrev: false,
  canGoNext: true,
  onPrev: () => {},
  onNext: () => {},
  onChangeDepart: () => {},
  onRetry: () => {},
};

describe('Calendario de vuelta', () => {
  it('marca a la vista los precios guardados u orientativos (≈)', () => {
    const o = { ...opt('2027-01-12', 14, 13, undefined, 0), priceKind: 'cached' as const };
    render(<ReturnCalendar {...base} data={data([o])} onSelect={() => {}} />);
    const b = screen.getByRole('button', { name: /Vuelta el [^,]+, 12 ene\b/ });
    expect(b.className).toContain('is-approx');
    expect(b).toHaveTextContent('≈');
    expect(b.getAttribute('aria-label')).toMatch(/guardado u orientativo/);
  });

  it('cada día muestra el precio de la VUELTA, marca la ida y deja elegir', () => {
    const onSelect = vi.fn();
    render(<ReturnCalendar {...base} data={data([opt('2027-01-12', 14, 13, undefined, 0), opt('2027-01-13', 14, 40, undefined, 4)])} onSelect={onSelect} />);
    expect(screen.getByLabelText('Ida el 2027-01-10')).toHaveTextContent('IDA');
    const d12 = screen.getByRole('button', { name: /Vuelta el [^,]+, 12 ene\b/ });
    expect(d12).toHaveTextContent('13'); // solo la vuelta, no el total (27)
    expect(d12).toHaveTextContent('2 n'); // noches bajo el círculo
    expect(d12.className).toContain('tier-0');
    expect(screen.getByRole('button', { name: /Vuelta el [^,]+, 13 ene\b/ }).className).toContain('tier-4');
    fireEvent.click(d12);
    expect(onSelect).toHaveBeenCalledWith('2027-01-12');
    // Antes de la ida no se puede volver: no hay botón ni círculo de precio.
    expect(screen.queryByRole('button', { name: /Vuelta el [^,]+, 5 ene\b/ })).not.toBeInTheDocument();
  });

  it('si la fuente no separa ida y vuelta, muestra el total y lo indica', () => {
    render(<ReturnCalendar {...base} departPrice={null} data={data([opt('2027-01-12', null, null, 60)])} onSelect={() => {}} />);
    expect(screen.getByRole('button', { name: /Vuelta el [^,]+, 12 ene\b/ })).toHaveTextContent('60');
    expect(screen.getByText(/o total ida y vuelta/)).toBeInTheDocument();
  });

  it('botón para cambiar la ida', () => {
    const onChangeDepart = vi.fn();
    render(<ReturnCalendar {...base} data={data([])} onSelect={() => {}} onChangeDepart={onChangeDepart} />);
    fireEvent.click(screen.getByRole('button', { name: 'Cambiar ida' }));
    expect(onChangeDepart).toHaveBeenCalled();
  });
});

describe('ReturnCalendar: de dónde sale el precio del calendario', () => {
  it('explica que el total del paso 1 era con una vuelta concreta y permite elegirla', () => {
    const onSelect = vi.fn();
    const data = {
      query: { origin: 'VLC', destination: 'IBZ', departDate: '2027-01-14', adults: 1, cabin: 'economy', currency: 'EUR', flex: 'custom' },
      options: [opt('2027-01-15', 15, 16), opt('2027-01-17', 15, 13)],
      thresholds: [],
      sources: [],
      warnings: [],
      demo: false,
      generatedAt: '',
    } as unknown as ReturnsResponse;
    render(
      <ReturnCalendar
        month="2027-01"
        departDate="2027-01-14"
        departPrice={eur(15)}
        fromCalendar={{ total: eur(28), returnDate: '2027-01-17' }}
        stay={{ min: 6, max: 7 }} // el ayudante opt() da 5 y 7 noches
        data={data}
        loading={false}
        error={null}
        selected={null}
        canGoPrev={false}
        canGoNext={false}
        onPrev={() => {}}
        onNext={() => {}}
        onSelect={onSelect}
        onChangeDepart={() => {}}
        onRetry={() => {}}
      />,
    );
    expect(screen.getByText(/del calendario eran el total volviendo el/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /3 noches/ }));
    expect(onSelect).toHaveBeenCalledWith('2027-01-17');
    // 5 noches queda fuera de la estancia 6–7: atenuado pero pulsable.
    expect(screen.getByRole('button', { name: /Vuelta el [^,]+, 15 ene\b/ })).toHaveClass('is-dim');
    expect(screen.getByRole('button', { name: /Vuelta el [^,]+, 17 ene\b/ })).not.toHaveClass('is-dim');
  });
});

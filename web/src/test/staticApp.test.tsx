import type { ReturnOption, ReturnsResponse } from '@rocio/shared';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// La web pública (sin servidor): solo puede enseñar los vuelos guardados (✈).
const api = vi.hoisted(() => ({
  providers: vi.fn(() => new Promise(() => {})),
  airports: vi.fn(() => new Promise(() => {})),
  calendar: vi.fn(() => new Promise(() => {})),
  returns: vi.fn(),
  offersCost: vi.fn(() => new Promise(() => {})),
  offers: vi.fn(() => new Promise(() => {})),
}));
vi.mock('../lib/api', () => ({ STATIC_SITE: true, api, ApiError: class extends Error {} }));

import App from '../App';

const eur = (amount: number) => ({ amount, currency: 'EUR' });

function opt(returnDate: string, total: number, hasFlights: boolean): ReturnOption {
  return {
    returnDate,
    nights: Number(returnDate.slice(8)) - 11,
    price: eur(total),
    outbound: eur(14),
    inbound: eur(total - 14),
    priceKind: 'cached',
    provider: 'serpapi',
    tier: null,
    hasFlights,
  };
}

function returns(options: ReturnOption[]): ReturnsResponse {
  return {
    query: { origin: 'VLC', destination: 'IBZ', departDate: '2027-01-11', adults: 1, cabin: 'economy', currency: 'EUR', flex: 'custom', stayMin: 1, stayMax: 14 },
    options,
    thresholds: [],
    sources: [],
    warnings: [],
    demo: false,
    generatedAt: '2026-12-16T00:00:00Z',
  };
}

describe('web pública: vuelos solo de las fechas guardadas', () => {
  beforeEach(() => {
    // Como al volver a abrir la página con las fechas en la dirección (en el móvil).
    window.history.replaceState(null, '', '/?from=VLC&to=IBZ&month=2027-01&depart=2027-01-11&return=2027-01-20');
    api.offers.mockClear();
    api.returns.mockResolvedValue(returns([opt('2027-01-20', 40, false), opt('2027-01-17', 33, true), opt('2027-01-14', 30, false)]));
  });
  afterEach(() => cleanup());

  it('sin vuelos guardados no los busca ni enseña «0 combinaciones», y ofrece la vuelta que sí los tiene', async () => {
    render(<App />);
    expect(await screen.findByText(/Esta web no puede buscar vuelos al momento/)).toBeInTheDocument();
    expect(api.offers).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /^(Ver|Actualizar) vuelos$/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/combinaciones/)).not.toBeInTheDocument();

    // La más barata con ✈ (17 ene, 33 €), no la más barata sin vuelos (14 ene).
    fireEvent.click(screen.getByRole('button', { name: /17 ene.*33/ }));
    const ver = await screen.findByRole('button', { name: 'Ver vuelos' });
    fireEvent.click(ver);
    await waitFor(() => expect(api.offers).toHaveBeenCalledTimes(1));
    expect(api.offers.mock.calls[0]?.slice(1, 3)).toEqual(['2027-01-11', '2027-01-17']);
  });

  it('mientras no se sabe si hay vuelos guardados, tampoco los busca', async () => {
    api.returns.mockReturnValue(new Promise(() => {}));
    render(<App />);
    expect(await screen.findByText(/Comprobando si hay vuelos guardados/)).toBeInTheDocument();
    expect(api.offers).not.toHaveBeenCalled();
  });
});

import type { OffersResponse } from '@rocio/shared';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Results } from '../components/Results';

function empty(error?: string): OffersResponse {
  return {
    query: { origin: 'VLC', destination: 'IBZ', departDate: '2027-01-11', returnDate: '2027-01-15', adults: 1, cabin: 'economy', currency: 'EUR' },
    offers: [],
    sources: [
      { provider: 'travelpayouts', label: 'Aviasales', ok: true, count: 0, ms: 1 },
      ...(error ? [{ provider: 'serpapi', label: 'Google Flights (SerpApi)', ok: false, count: 0, ms: 1, error }] : []),
    ],
    warnings: [],
    demo: false,
    generatedAt: '2026-12-16T00:00:00Z',
  };
}

describe('Resultados vacíos: dicen el motivo real', () => {
  it('sin cupo: no dice "no hay vuelos", explica que no quedan búsquedas y remite a las webs externas', () => {
    render(<Results data={empty('Hoy ya no quedan búsquedas gratis (se renuevan en 24 h).')} loading={false} error={null} onRetry={() => {}} />);
    expect(screen.getByText(/Hoy no quedan búsquedas gratis/)).toBeInTheDocument();
    expect(screen.queryByText(/No se han encontrado vuelos/)).toBeNull();
  });

  it('Google no responde: invita a reintentar', () => {
    render(<Results data={empty('Google Flights no devolvió vuelos VLC→IBZ del 2027-01-11 ahora mismo.')} loading={false} error={null} onRetry={() => {}} />);
    expect(screen.getByText(/Google Flights no ha respondido ahora/)).toBeInTheDocument();
  });

  it('sin errores: "no se han encontrado vuelos"', () => {
    render(<Results data={empty()} loading={false} error={null} onRetry={() => {}} />);
    expect(screen.getByText(/No se han encontrado vuelos/)).toBeInTheDocument();
  });
});

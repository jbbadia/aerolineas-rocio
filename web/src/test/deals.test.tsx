import type { CalendarDay, RoundTripOffer } from '@rocio/shared';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DealsPanel, findDeals } from '../components/DealsPanel';
import { PriceCircle } from '../components/PriceCircle';
import { GoogleInsights } from '../components/Results';

const eur = (amount: number) => ({ amount, currency: 'EUR' });

function day(date: string, price: number | null, tier: CalendarDay['tier'], was?: number): CalendarDay {
  return {
    date,
    price: price == null ? null : eur(price),
    bestReturnDate: null,
    priceKind: price == null ? null : 'live',
    provider: price == null ? null : 'serpapi',
    tier,
    was: was == null ? null : eur(was),
  };
}

describe('Ofertas', () => {
  const days = [
    day('2027-01-10', 40, 1, 52), // bajó 12
    day('2027-01-11', 30, 0), // excepcional
    day('2027-01-12', 60, 2, 90), // bajó 30
    day('2027-01-13', 70, 3, 60), // "was" más bajo: no es bajada
    day('2027-01-14', null, null),
  ];

  it('primero las bajadas (de mayor a menor ahorro) y luego los días excepcionales; nada más', () => {
    const deals = findDeals(days);
    expect(deals.map((d) => [d.day.date, d.kind, d.saving])).toEqual([
      ['2027-01-12', 'drop', 30],
      ['2027-01-10', 'drop', 12],
      ['2027-01-11', 'exceptional', null],
    ]);
  });

  it('el panel muestra el precio de antes y al pulsar elige ese día de ida', () => {
    const onSelect = vi.fn();
    render(<DealsPanel month="2027-01" days={days} onSelect={onSelect} />);
    expect(screen.getByText(/antes 90/)).toBeInTheDocument();
    expect(screen.getByText('Precio excepcional del mes')).toBeInTheDocument();
    fireEvent.click(screen.getByText(/antes 90/).closest('button')!);
    expect(onSelect).toHaveBeenCalledWith('2027-01-12');
    // Explica qué es una oferta: no son descuentos de las aerolíneas.
    expect(screen.getByText(/No son descuentos anunciados por las aerolíneas/)).toBeInTheDocument();
  });

  it('sin precios no muestra el panel', () => {
    const { container } = render(<DealsPanel month="2027-01" days={[day('2027-01-14', null, null)]} onSelect={() => {}} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('el círculo marca la bajada (y la explica) solo si de verdad bajó', () => {
    const { rerender } = render(<PriceCircle top="10" price={eur(40)} was={eur(52)} tier={1} priceKind="live" ariaLabel="Salida" />);
    const b = screen.getByRole('button');
    expect(b).toHaveClass('is-drop');
    expect(b.getAttribute('aria-label')).toMatch(/ha bajado: antes 52/);
    rerender(<PriceCircle top="10" price={eur(40)} was={eur(30)} tier={1} priceKind="live" ariaLabel="Salida" />);
    expect(screen.getByRole('button')).not.toHaveClass('is-drop');
    // En la vuelta el círculo pinta solo la vuelta: se compara el TOTAL.
    rerender(<PriceCircle top="13" price={eur(13)} was={eur(80)} wasTotal={eur(27)} tier={0} priceKind="live" ariaLabel="Vuelta" />);
    expect(screen.getByRole('button').getAttribute('aria-label')).toMatch(/el total ha bajado: antes 80/);
  });

  it('valoración de Google: dice si es bajo y el rango habitual, sin inventar lo que no dio', () => {
    const offer = {
      insights: { outbound: { level: 'low', typicalLow: 25, typicalHigh: 60, currency: 'EUR' }, inbound: null },
    } as unknown as RoundTripOffer;
    render(<GoogleInsights offers={[offer]} />);
    expect(screen.getByText(/precio BAJO/)).toBeInTheDocument();
    expect(screen.getByText(/lo normal: 25\s?€–60\s?€ por persona/)).toBeInTheDocument();
    expect(screen.queryByText('Vuelta:')).toBeNull();
  });
});

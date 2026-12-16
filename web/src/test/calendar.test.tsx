import type { CalendarDay, CalendarResponse } from '@rocio/shared';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PriceCalendar } from '../components/PriceCalendar';

function day(date: string, amount: number | null, tier: CalendarDay['tier']): CalendarDay {
  return {
    date,
    price: amount == null ? null : { amount, currency: 'EUR' },
    bestReturnDate: amount == null ? null : '2027-06-13',
    priceKind: amount == null ? null : 'cached',
    provider: amount == null ? null : 'travelpayouts',
    tier,
  };
}

const data: CalendarResponse = {
  query: { origin: 'VLC', destination: 'IBZ', month: '2027-06', adults: 1, cabin: 'economy', currency: 'EUR', flex: 'stay_2_3' },
  stay: { min: 2, max: 3 },
  days: Array.from({ length: 30 }, (_, i) => {
    const d = `2027-06-${String(i + 1).padStart(2, '0')}`;
    if (i === 9) return day(d, 35, 0);
    if (i === 13) return day(d, 175, 4);
    if (i === 11) return day(d, 85, 2);
    return day(d, null, null);
  }),
  thresholds: [40, 60, 90, 130],
  sources: [],
  warnings: [],
  demo: false,
  generatedAt: '',
};

const noop = () => {};

describe('PriceCalendar', () => {
  it('pinta un círculo por día con el color de su tramo y gris si no hay datos', () => {
    const { container } = render(
      <PriceCalendar month="2027-06" data={data} loading={false} error={null} selectedDate={null} canGoPrev canGoNext onPrev={noop} onNext={noop} onSelect={noop} onRetry={noop} />,
    );
    const circles = container.querySelectorAll('button.pc');
    expect(circles).toHaveLength(30);
    expect(circles[9]).toHaveClass('tier-0');
    expect(circles[13]).toHaveClass('tier-4');
    expect(circles[11]).toHaveClass('tier-2');
    expect(circles[0]).toHaveClass('tier-none');
    expect(circles[0]).toBeDisabled();
    expect(circles[9]).toHaveTextContent('35');
  });

  it('al pulsar un círculo selecciona la fecha de ida', () => {
    const onSelect = vi.fn();
    render(
      <PriceCalendar month="2027-06" data={data} loading={false} error={null} selectedDate={null} canGoPrev canGoNext onPrev={noop} onNext={noop} onSelect={onSelect} onRetry={noop} />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Salida el [^,]+, 10 jun\b/ }));
    expect(onSelect).toHaveBeenCalledWith('2027-06-10');
  });

  it('marca el día más barato y muestra la leyenda con umbrales dinámicos', () => {
    render(
      <PriceCalendar month="2027-06" data={data} loading={false} error={null} selectedDate="2027-06-12" canGoPrev canGoNext onPrev={noop} onNext={noop} onSelect={noop} onRetry={noop} />,
    );
    expect(screen.getByText(/Día más barato del mes/)).toHaveTextContent('10');
    expect(screen.getByText('Excepcional')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Salida el [^,]+, 12 jun\b/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('muestra error con opción de reintentar', () => {
    const onRetry = vi.fn();
    render(
      <PriceCalendar month="2027-06" data={null} loading={false} error="Sin conexión" selectedDate={null} canGoPrev canGoNext onPrev={noop} onNext={noop} onSelect={noop} onRetry={onRetry} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(onRetry).toHaveBeenCalled();
  });
});

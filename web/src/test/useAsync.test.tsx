import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useAsync } from '../lib/useAsync';

describe('useAsync', () => {
  it('mientras carga una consulta nueva, `current` no expone los datos de la anterior', async () => {
    const resolvers = new Map<string, (v: string) => void>();
    const fn = (q: string) => () => new Promise<string>((r) => resolvers.set(q, r));
    const { result, rerender } = renderHook(({ q }) => useAsync(fn(q), [q]), { initialProps: { q: 'ida-10' } });

    await act(async () => resolvers.get('ida-10')!('precio del 10'));
    await waitFor(() => expect(result.current.current).toBe('precio del 10'));

    rerender({ q: 'ida-11' });
    expect(result.current.current).toBeNull(); // nunca "precio del 10" para la ida del 11
    expect(result.current.data).toBe('precio del 10');
    expect(result.current.loading).toBe(true);

    await act(async () => resolvers.get('ida-11')!('precio del 11'));
    await waitFor(() => expect(result.current.current).toBe('precio del 11'));
  });

  it('una respuesta antigua que llega tarde no pisa a la nueva', async () => {
    const resolvers = new Map<string, (v: string) => void>();
    const fn = (q: string) => () => new Promise<string>((r) => resolvers.set(q, r));
    const { result, rerender } = renderHook(({ q }) => useAsync(fn(q), [q]), { initialProps: { q: 'a' } });
    rerender({ q: 'b' });
    await act(async () => resolvers.get('b')!('B'));
    await act(async () => resolvers.get('a')!('A'));
    expect(result.current.current).toBe('B');
  });
});

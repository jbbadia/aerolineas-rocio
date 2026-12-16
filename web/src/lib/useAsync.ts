import { useEffect, useRef, useState } from 'react';

export interface AsyncState<T> {
  /** Últimos datos recibidos (pueden ser de una consulta ANTERIOR mientras carga la nueva). */
  data: T | null;
  /** Datos solo si corresponden a la consulta actual; null mientras tanto. Úsalo para todo lo interactivo. */
  current: T | null;
  error: string | null;
  loading: boolean;
}

/**
 * Ejecuta `fn` cuando cambian las dependencias, cancelando la petición
 * anterior (AbortController) para que una respuesta antigua nunca pise a una
 * nueva. Cada resultado se guarda junto a la clave de la consulta que lo
 * produjo, para no mostrar precios de otra búsqueda como si fueran de esta.
 */
export function useAsync<T>(fn: (signal: AbortSignal) => Promise<T>, deps: unknown[], enabled = true): AsyncState<T> & { reload: () => void } {
  const key = JSON.stringify(deps);
  const [state, setState] = useState<{ data: T | null; forKey: string | null; error: string | null; loading: boolean }>({
    data: null,
    forKey: null,
    error: null,
    loading: enabled,
  });
  const [nonce, setNonce] = useState(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;

  useEffect(() => {
    if (!enabled) {
      setState({ data: null, forKey: null, error: null, loading: false });
      return;
    }
    const ctrl = new AbortController();
    setState((s) => ({ ...s, error: null, loading: true }));
    fnRef
      .current(ctrl.signal)
      .then((data) => {
        if (!ctrl.signal.aborted) setState({ data, forKey: key, error: null, loading: false });
      })
      .catch((e: Error) => {
        if (ctrl.signal.aborted || e.name === 'AbortError') return;
        setState({ data: null, forKey: null, error: e.message || 'Error inesperado', loading: false });
      });
    return () => ctrl.abort();
  }, [key, enabled, nonce]);

  const isCurrent = state.forKey === key && enabled;
  return {
    data: state.data,
    current: isCurrent ? state.data : null,
    error: state.error,
    loading: state.loading || (enabled && !isCurrent && state.error == null),
    reload: () => setNonce((n) => n + 1),
  };
}

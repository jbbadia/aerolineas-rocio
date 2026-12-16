import { useEffect, useState } from 'react';

export type Theme = 'light' | 'dark';
const KEY = 'rocio-theme';

/** Tema actual: el elegido (guardado) o, si no se eligió, el del sistema. */
export function currentTheme(): Theme {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    /* almacenamiento no disponible */
  }
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function apply(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#0f1520' : '#0b5cad');
}

/** Botón modo claro / oscuro. Recuerda la elección en este navegador. */
export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(currentTheme);

  useEffect(() => apply(theme), [theme]);

  // Si nunca se eligió, sigue los cambios del sistema.
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      let saved: string | null = null;
      try {
        saved = localStorage.getItem(KEY);
      } catch {
        /* nada */
      }
      if (!saved) setTheme(mq.matches ? 'dark' : 'light');
    };
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  const next: Theme = theme === 'dark' ? 'light' : 'dark';
  return (
    <button
      type="button"
      className="theme-toggle"
      onClick={() => {
        try {
          localStorage.setItem(KEY, next);
        } catch {
          /* nada */
        }
        setTheme(next);
      }}
      aria-label={next === 'dark' ? 'Activar modo oscuro' : 'Activar modo claro'}
      title={next === 'dark' ? 'Modo oscuro' : 'Modo claro'}
    >
      <span aria-hidden>{theme === 'dark' ? '☀️' : '🌙'}</span>
    </button>
  );
}

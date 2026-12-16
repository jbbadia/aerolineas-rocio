import type { Airport } from '@rocio/shared';
import { useEffect, useId, useRef, useState } from 'react';
import { api } from '../lib/api';

interface Props {
  label: string;
  value: string;
  onChange: (iata: string) => void;
}

/** Selector de aeropuerto con autocompletado (ciudad, nombre o código IATA). */
export function AirportInput({ label, value, onChange }: Props) {
  const id = useId();
  const [text, setText] = useState(value);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Airport[]>([]);
  const [active, setActive] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => setText(value), [value]);

  useEffect(() => {
    if (!open) return;
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      api
        .airports(text === value ? '' : text, ctrl.signal)
        .then((r) => {
          setItems(r.airports);
          setActive(0);
        })
        .catch(() => {});
    }, 120);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [text, open, value]);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const commit = (iata: string) => {
    onChange(iata);
    setText(iata);
    setOpen(false);
  };

  const commitText = () => {
    const t = text.trim().toUpperCase();
    if (/^[A-Z]{3}$/.test(t)) commit(t);
    else setText(value);
  };

  return (
    <div className="field airport" ref={boxRef}>
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        value={text}
        autoComplete="off"
        spellCheck={false}
        role="combobox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        onFocus={(e) => {
          setOpen(true);
          e.currentTarget.select();
        }}
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
        }}
        onBlur={() => setTimeout(commitText, 150)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, items.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            if (open && items[active]) commit(items[active].iata);
            else commitText();
          } else if (e.key === 'Escape') {
            setOpen(false);
            setText(value);
          }
        }}
      />
      {open && items.length > 0 && (
        <ul id={`${id}-list`} className="dropdown" role="listbox">
          {items.map((a, i) => (
            <li
              key={a.iata}
              role="option"
              aria-selected={i === active}
              className={i === active ? 'active' : ''}
              onMouseDown={(e) => {
                e.preventDefault();
                commit(a.iata);
              }}
            >
              <strong>{a.iata}</strong> <span>{a.city}</span> <span className="muted small">{a.name}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

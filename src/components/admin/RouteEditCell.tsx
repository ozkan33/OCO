'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { RenderEditCellProps } from 'react-data-grid';
import { suggestDistributors } from '../../../lib/distributors';
import { loadDistributors, useDistributors } from './distributorStore';

const MENU_WIDTH = 300;

// Free text with distributor suggestions. Portalled, because the grid clips
// anything drawn outside its cells.
export default function RouteEditCell({ row, column, onRowChange }: RenderEditCellProps<any>) {
  const initial = row[column.key] === undefined || row[column.key] === null ? '' : String(row[column.key]);
  const [value, setValue] = useState(initial);
  const [active, setActive] = useState(-1);
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<{ left: number; top?: number; bottom?: number } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const distributors = useDistributors();
  useEffect(loadDistributors, []);

  // In "Lipari/Royal", only the name being typed is completed.
  const cut = Math.max(value.lastIndexOf('/'), value.lastIndexOf(',')) + 1;
  const wholeMatches = suggestDistributors(value, distributors);
  const prefix = wholeMatches.length ? '' : value.slice(0, cut);
  const matches = open ? (wholeMatches.length ? wholeMatches : suggestDistributors(value.slice(cut), distributors)) : [];

  useLayoutEffect(() => {
    const r = input.current?.getBoundingClientRect();
    if (!r) return;
    const left = Math.max(8, Math.min(r.left, window.innerWidth - MENU_WIDTH - 8));
    setPlace(window.innerHeight - r.bottom < 260 && r.top > 260 ? { left, bottom: window.innerHeight - r.top + 4 } : { left, top: r.bottom + 4 });
  }, [matches.length]);

  const pick = (name: string) => onRowChange({ ...row, [column.key]: prefix + name }, true);

  return (
    <>
      <input
        ref={input}
        type="text"
        role="combobox"
        aria-label="Route to market"
        aria-expanded={matches.length > 0}
        aria-controls="route-suggestions"
        aria-activedescendant={active >= 0 ? `route-option-${active}` : undefined}
        autoComplete="off"
        autoFocus
        value={value}
        placeholder="Start typing a distributor"
        className="h-full w-full px-2 py-1"
        onChange={e => {
          setValue(e.target.value);
          setOpen(true);
          setActive(-1);
          onRowChange({ ...row, [column.key]: e.target.value });
        }}
        onKeyDown={e => {
          if (!matches.length) return;
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            e.stopPropagation();
            setActive(i => (e.key === 'ArrowDown' ? (i + 1) % matches.length : (i <= 0 ? matches.length : i) - 1));
          } else if (e.key === 'Enter' && active >= 0) {
            e.preventDefault();
            e.stopPropagation();
            pick(matches[active].name);
          }
        }}
      />
      {matches.length > 0 && place && createPortal(
        <ul id="route-suggestions" role="listbox" aria-label="Distributors" style={{ position: 'fixed', width: MENU_WIDTH, zIndex: 99999, ...place }}
          className="max-h-[250px] overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-xl">
          {matches.map((d, i) => (
            <li
              key={d.id}
              id={`route-option-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={e => { e.preventDefault(); pick(d.name); }}
              onMouseEnter={() => setActive(i)}
              className={`cursor-pointer rounded-lg px-3 py-2 text-sm ${i === active ? 'bg-blue-50 text-blue-900' : 'text-slate-800'}`}
            >
              <span className="block truncate font-medium">{d.name}</span>
              {(d.headOffice || d.region) && <span className="block truncate text-xs text-slate-500">{[d.headOffice, d.region].filter(Boolean).join(' · ')}</span>}
            </li>
          ))}
        </ul>,
        document.body,
      )}
    </>
  );
}

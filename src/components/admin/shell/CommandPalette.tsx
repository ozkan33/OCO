'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { FiSearch, FiGrid, FiCornerDownLeft, FiArrowRight } from 'react-icons/fi';
import { NAV_BY_ROLE } from './nav';

type Entry = { id: string; label: string; hint: string; href: string; kind: 'page' | 'scorecard' };

export default function CommandPalette({ open, onClose, role }: { open: boolean; onClose: () => void; role: string | null }) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const [scorecards, setScorecards] = useState<{ id: string; title: string; rows: number }[] | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const canSeeScorecards = role === 'ADMIN' || role === 'KEY_ACCOUNT_MANAGER';

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setCursor(0);
    requestAnimationFrame(() => inputRef.current?.focus());
    if (canSeeScorecards && scorecards === null) {
      fetch('/api/scorecards', { credentials: 'include' })
        .then(r => (r.ok ? r.json() : []))
        .then((list: any[]) =>
          setScorecards(
            (Array.isArray(list) ? list : []).map(sc => ({ id: sc.id, title: sc.title || 'Untitled', rows: sc.data?.rows?.length ?? 0 })),
          ),
        )
        .catch(() => setScorecards([]));
    }
  }, [open, canSeeScorecards, scorecards]);

  const entries = useMemo<Entry[]>(() => {
    const pages: Entry[] = (role ? NAV_BY_ROLE[role] ?? [] : []).flatMap(s =>
      s.href
        ? [{ id: s.href, label: s.label, hint: 'Page', href: s.href, kind: 'page' as const }]
        : (s.items ?? []).map(i => ({ id: i.href, label: i.label, hint: s.label, href: i.href, kind: 'page' as const })),
    );
    const cards: Entry[] = (scorecards ?? []).map(sc => ({
      id: sc.id,
      label: sc.title,
      hint: `Scorecard · ${sc.rows} chains`,
      href: `/admin/dashboard?scorecard=${encodeURIComponent(sc.id)}`,
      kind: 'scorecard' as const,
    }));
    const q = query.trim().toLowerCase();
    const all = [...cards, ...pages];
    return q ? all.filter(e => e.label.toLowerCase().includes(q)) : all;
  }, [role, scorecards, query]);

  useEffect(() => { setCursor(0); }, [query]);

  if (!open || typeof document === 'undefined') return null;

  const go = (e: Entry | undefined) => {
    if (!e) return;
    onClose();
    router.push(e.href);
    window.dispatchEvent(new CustomEvent('admin:deeplink', { detail: e.href }));
  };

  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-start justify-center px-4 pt-[12vh]" onClick={onClose}>
      <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search"
        className="relative w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b border-slate-100 px-4">
          <FiSearch className="h-4 w-4 text-slate-400" />
          <input
            ref={inputRef}
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Escape') onClose();
              else if (e.key === 'ArrowDown') { e.preventDefault(); setCursor(c => Math.min(c + 1, entries.length - 1)); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setCursor(c => Math.max(c - 1, 0)); }
              else if (e.key === 'Enter') go(entries[cursor]);
            }}
            placeholder="Jump to a brand scorecard or page…"
            className="h-14 flex-1 bg-transparent text-[15px] text-slate-900 outline-none focus-visible:outline-none placeholder:text-slate-400"
          />
          <kbd className="rounded-md border border-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-400">ESC</kbd>
        </div>
        <ul className="max-h-[50vh] overflow-y-auto p-2" role="listbox">
          {entries.length === 0 && (
            <li className="px-3 py-8 text-center text-sm text-slate-500">{scorecards === null && canSeeScorecards ? 'Loading…' : 'No matches'}</li>
          )}
          {entries.map((e, i) => (
            <li key={e.id} role="option" aria-selected={i === cursor}>
              <button
                type="button"
                onMouseEnter={() => setCursor(i)}
                onClick={() => go(e)}
                className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left ${i === cursor ? 'bg-slate-100' : ''}`}
              >
                <span className={`grid h-8 w-8 place-items-center rounded-lg ${e.kind === 'scorecard' ? 'bg-blue-50 text-blue-600' : 'bg-slate-100 text-slate-500'}`}>
                  {e.kind === 'scorecard' ? <FiGrid className="h-4 w-4" /> : <FiArrowRight className="h-4 w-4" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-slate-900">{e.label}</span>
                  <span className="block text-xs text-slate-500">{e.hint}</span>
                </span>
                {i === cursor && <FiCornerDownLeft className="h-3.5 w-3.5 text-slate-400" />}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>,
    document.body,
  );
}

'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { format, parseISO } from 'date-fns';
import { toast } from 'sonner';
import { FiArrowRight, FiCalendar } from 'react-icons/fi';
import { btn } from '@/components/ui/kit';
import { sendJson, FIELD } from './ProductForm';
import { STATUS_COLOR } from '../../../lib/chainKey';
import { parseVisitComment } from '../../../lib/visitComments';
import type { PlacementEntry } from '../../../lib/distributors';

type Note = { id: string; row_id: string | number; parent_row_id: string | null; text: string; author_name: string | null; created_at: string; market_visit_id: string | null };

const post = (url: string, method: string, body: unknown) => sendJson(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const isoOf = (raw: string) => { const d = new Date(raw); return raw && !isNaN(d.getTime()) ? format(d, 'yyyy-MM-dd') : ''; };

export default function PlacementDrawer({ entry, kind, brandId, canEdit, onChanged }: { entry: PlacementEntry; kind: 'retailer' | 'distributor'; brandId: string; canEdit: boolean; onChanged: () => void }) {
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [rowId, setRowId] = useState(entry.rows[0].id);
  const [text, setText] = useState('');
  const row = entry.rows.find(r => r.id === rowId) ?? entry.rows[0];
  const [date, setDate] = useState(isoOf(row.review));
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setNotes(await sendJson(`/api/comments?scorecard_id=${encodeURIComponent(brandId)}`, {}));
      setFailed(false);
    } catch { setFailed(true); }
  }, [brandId]);
  useEffect(() => { load(); }, [load]);

  const rowName = new Map(entry.rows.map(r => [r.id, r.name]));
  const shown = (notes ?? [])
    .filter(n => rowName.has(String(n.parent_row_id ?? n.row_id)) && !n.market_visit_id && !parseVisitComment(n.text))
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));

  const run = async (fn: () => Promise<unknown>, message: string) => {
    setBusy(true);
    try { await fn(); toast.success(message); return true; } catch (e) { toast.error((e as Error).message); return false; } finally { setBusy(false); }
  };
  const addNote = async () => {
    if (await run(() => post('/api/comments', 'POST', { scorecard_id: brandId, user_id: rowId, text: text.trim() }), 'Note added')) { setText(''); load(); }
  };
  const saveReview = async (iso: string) => {
    const value = iso ? format(parseISO(iso), 'MM/dd/yyyy') : '';
    if (await run(() => post(`/api/scorecards/${brandId}/cells`, 'PATCH', { changes: [{ rowId, columnKey: 'category_review_date', value }] }), iso ? 'Category review saved' : 'Category review removed')) onChanged();
  };

  const byItem = new Map<string, PlacementEntry['items']>();
  for (const i of entry.items) byItem.set(i.item, [...(byItem.get(i.item) ?? []), i]);
  const reviews = entry.rows.filter(r => r.review);

  return (
    <div className="space-y-6">
      <section>
        <h3 className="text-sm font-semibold text-slate-900">What they carry</h3>
        {byItem.size === 0 ? <p className="mt-2 text-sm text-slate-500">No item statuses on the scorecard yet.</p> : (
          <ul className="mt-2 divide-y divide-slate-100 rounded-2xl border border-slate-200">
            {[...byItem].map(([item, at]) => (
              <li key={item} className="px-4 py-3">
                <p className="text-sm font-medium text-slate-900">{item}</p>
                <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                  {at.map((p, i) => (
                    <span key={i} className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: STATUS_COLOR[p.status] ?? '#94a3b8' }} />
                      {kind === 'distributor' && <b className="font-medium text-slate-800">{p.own ? 'At the distributor' : p.at}</b>}{p.status}
                    </span>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}
        <Link href={entry.href} className={`${btn.ghost} -ml-2.5 mt-1`}>All brands at {entry.name}<FiArrowRight className="h-3.5 w-3.5" /></Link>
      </section>

      {canEdit && entry.rows.length > 1 && (
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-slate-500">Add notes and reviews to</span>
          <select value={rowId} onChange={e => { setRowId(e.target.value); setDate(isoOf(entry.rows.find(r => r.id === e.target.value)?.review ?? '')); }} className={FIELD}>
            {entry.rows.map(r => <option key={r.id} value={r.id}>{r.name}{kind === 'distributor' && r.own ? ' (the distributor)' : ''}</option>)}
          </select>
        </label>
      )}

      <section>
        <h3 className="text-sm font-semibold text-slate-900">Category review</h3>
        {reviews.map(r => (
          <p key={r.id} className="mt-1.5 flex items-center gap-2 text-sm text-slate-700"><FiCalendar className="h-4 w-4 text-slate-400" />{isoOf(r.review) ? format(new Date(r.review), 'MMM d, yyyy') : r.review}{entry.rows.length > 1 && ` · ${r.name}`}{r.buyer && ` · Buyer: ${r.buyer}`}</p>
        ))}
        {!canEdit && reviews.length === 0 && <p className="mt-2 text-sm text-slate-500">No date set.</p>}
        {canEdit && <><div className="mt-2 flex gap-2">
          <input type="date" aria-label={`Category review date for ${row.name}`} value={date} onChange={e => setDate(e.target.value)} className={FIELD} />
          <button type="button" disabled={busy || !date || date === isoOf(row.review)} onClick={() => saveReview(date)} className={`${btn.secondary} shrink-0`}>{row.review ? 'Change date' : 'Add review'}</button>
          {row.review && <button type="button" disabled={busy} onClick={() => { setDate(''); saveReview(''); }} className={`${btn.ghost} shrink-0`}>Remove</button>}
        </div>
        <p className="mt-1.5 text-xs text-slate-500">Saved to the Category Review date on the scorecard, one per row.</p></>}
      </section>

      <section>
        <h3 className="text-sm font-semibold text-slate-900">Notes</h3>
        {canEdit && <><textarea aria-label="New note" rows={3} maxLength={5000} value={text} onChange={e => setText(e.target.value)} placeholder={`Note about ${row.name}`} className={`${FIELD} mt-2 !h-auto py-2`} />
        <div className="mt-2 flex items-center justify-between gap-3">
          <p className="text-xs text-slate-500">This brand&apos;s client login can read notes.</p>
          <button type="button" disabled={busy || !text.trim()} onClick={addNote} className={`${btn.primary} shrink-0`}>Add note</button>
        </div></>}
        {failed ? <p className="mt-3 text-sm text-rose-700">Couldn&apos;t load notes. Close this panel and open it again.</p>
          : !notes ? <div className="mt-3 h-16 animate-pulse rounded-xl bg-slate-100" />
          : shown.length === 0 ? <p className="mt-3 text-sm text-slate-500">No notes yet.</p> : (
            <ul className="mt-3 divide-y divide-slate-100">
              {shown.map(n => (
                <li key={n.id} className="py-3">
                  <p className="text-xs text-slate-500"><b className="font-semibold text-slate-900">{n.author_name ?? 'Unknown'}</b> · {format(parseISO(n.created_at), 'MMM d, yyyy')}{entry.rows.length > 1 && ` · ${rowName.get(String(n.parent_row_id ?? n.row_id))}`}</p>
                  <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-700">{n.text}</p>
                </li>
              ))}
            </ul>
          )}
      </section>
    </div>
  );
}

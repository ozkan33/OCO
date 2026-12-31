'use client';

import { useCallback, useEffect, useState } from 'react';
import { differenceInCalendarDays, format, parseISO } from 'date-fns';
import { toast } from 'sonner';
import type { IconType } from 'react-icons';
import { FiCamera, FiDollarSign, FiFile, FiMessageSquare, FiPackage, FiPlus, FiShoppingCart, FiTrash2, FiVolume2 } from 'react-icons/fi';
import { Card, btn } from '@/components/ui/kit';
import { FIELD, sendJson } from './ProductForm';
import { STATUS_COLOR } from '../../../lib/chainKey';
import type { NewsItem, NewsKind } from '../../../lib/brandNews';

const SHOWN = 6;
const ICON: Record<Exclude<NewsKind, 'status'>, IconType> = {
  update: FiVolume2, item: FiPackage, retailer: FiShoppingCart, note: FiMessageSquare, file: FiFile, visit: FiCamera, product: FiPackage, promotion: FiDollarSign,
};
function when(iso: string): string {
  const d = parseISO(iso), days = differenceInCalendarDays(new Date(), d);
  return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : format(d, 'MMM d');
}

export default function BrandNews({ id, name, canPost }: { id: string; name: string; canPost: boolean }) {
  const [items, setItems] = useState<NewsItem[] | null>(null);
  const [days, setDays] = useState(30);
  const [failed, setFailed] = useState(false);
  const [all, setAll] = useState(false);
  const [writing, setWriting] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const url = `/api/admin/brands/${id}/news`;

  const load = useCallback(async () => {
    try { const d = await sendJson(url, {}); setItems(d.items); setDays(d.days); setFailed(false); } catch { setFailed(true); }
  }, [url]);
  useEffect(() => { load(); }, [load]);

  const post = async () => {
    setBusy(true);
    try {
      await sendJson(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) });
      setText(''); setWriting(false); toast.success('Update posted'); load();
    } catch (e) { toast.error((e as Error).message); }
    setBusy(false);
  };
  const remove = async (updateId: string) => {
    setConfirming(null);
    try { await sendJson(`${url}/${updateId}`, { method: 'DELETE' }); toast.success('Update deleted'); load(); } catch (e) { toast.error((e as Error).message); }
  };

  return (
    <section className="space-y-3">
      <div className="flex min-h-[38px] flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold tracking-tight text-slate-900">What&apos;s new<span className="ml-2 text-sm font-normal text-slate-400">Last {days} days</span></h2>
        {canPost && !writing && <button type="button" onClick={() => setWriting(true)} className={btn.secondary}><FiPlus className="h-4 w-4" />Post update</button>}
      </div>
      {writing && (
        <Card className="p-4">
          <textarea autoFocus rows={3} maxLength={2000} aria-label={`Update about ${name}`} placeholder="New flavor, packaging change, launch date…" value={text} onChange={e => setText(e.target.value)} className={`${FIELD} !h-auto py-2`} />
          <div className="mt-2 flex justify-end gap-2">
            <button type="button" onClick={() => setWriting(false)} className={btn.ghost}>Cancel</button>
            <button type="button" disabled={busy || !text.trim()} onClick={post} className={btn.primary}>{busy ? 'Posting…' : 'Post update'}</button>
          </div>
        </Card>
      )}
      <Card>
        {failed ? <p className="p-5 text-sm text-slate-500">Couldn&apos;t load what&apos;s new. Reload the page to try again.</p>
          : !items ? <div className="m-5 h-24 animate-pulse rounded-xl bg-slate-100" />
          : items.length === 0 ? <p className="p-5 text-sm text-slate-500">Nothing has changed in the last {days} days.</p> : (
            <ul className="divide-y divide-slate-100">
              {(all ? items : items.slice(0, SHOWN)).map(n => {
                const Icon = n.kind === 'status' ? null : ICON[n.kind];
                return (
                  <li key={n.id} className="flex items-start gap-3 px-5 py-3">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-500">
                      {Icon ? <Icon className="h-4 w-4" /> : <span className="h-2.5 w-2.5 rounded-full" style={{ background: STATUS_COLOR[n.status ?? ''] ?? '#94a3b8' }} />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="whitespace-pre-wrap break-words text-sm font-medium text-slate-900">{n.title}</p>
                      {n.detail && <p className="line-clamp-2 break-words text-sm text-slate-600">{n.detail}</p>}
                      {n.by && <p className="mt-0.5 text-xs text-slate-500">{n.by}</p>}
                    </div>
                    {confirming === n.id ? (
                      <span className="flex shrink-0 items-center text-sm"><button type="button" onClick={() => setConfirming(null)} className={btn.ghost}>Keep it</button><button type="button" onClick={() => remove(n.id)} className={`${btn.ghost} text-rose-600`}>Delete</button></span>
                    ) : (
                      <span className="flex shrink-0 items-center gap-1 pt-1.5 text-xs text-slate-500">{when(n.at)}
                        {n.canDelete && <button type="button" aria-label="Delete this update" onClick={() => setConfirming(n.id)} className="grid h-7 w-7 place-items-center rounded-lg text-slate-400 hover:bg-slate-100"><FiTrash2 className="h-3.5 w-3.5" /></button>}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        {items && items.length > SHOWN && <div className="border-t border-slate-100 px-3 py-2"><button type="button" onClick={() => setAll(v => !v)} className={btn.ghost}>{all ? 'Show fewer' : `Show all ${items.length}`}</button></div>}
      </Card>
    </section>
  );
}

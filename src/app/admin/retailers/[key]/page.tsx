'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { format, parseISO } from 'date-fns';
import { toast } from 'sonner';
import { FiArrowLeft, FiCalendar, FiCamera, FiCheckSquare, FiMapPin, FiMessageSquare, FiShoppingCart } from 'react-icons/fi';
import AdminHeader from '@/components/admin/AdminHeader';
import BrandAvatar from '@/components/admin/BrandAvatar';
import { Card, EmptyState, FilterChip, btn } from '@/components/ui/kit';
import type { RetailerHub } from '../../../../../lib/retailerHub';
import { STATUS_COLOR } from '../../../../../lib/chainKey';

type Tab = 'listings' | 'notes' | 'reviews' | 'visits' | 'stores';

function reviewDate(raw: string): Date | null {
  const d = new Date(raw);
  return isNaN(d.getTime()) ? null : d;
}

function Fact({ label, values }: { label: string; values: string[] }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-sm font-medium text-slate-900">{values.length ? values.join(', ') : <span className="font-normal text-slate-400">Not on file</span>}</dd>
    </div>
  );
}

export default function RetailerPage() {
  const { key } = useParams<{ key: string }>();
  const [hub, setHub] = useState<(RetailerHub & { canEdit: boolean }) | null>(null);
  const [error, setError] = useState<'missing' | 'failed' | null>(null);
  const [tab, setTab] = useState<Tab>('listings');
  const [brand, setBrand] = useState('');
  const [draft, setDraft] = useState('');
  const [draftBrand, setDraftBrand] = useState('');
  const [posting, setPosting] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/admin/retailers/${encodeURIComponent(key)}`, { credentials: 'include' });
      if (!res.ok) { setError(res.status === 404 ? 'missing' : 'failed'); return; }
      setHub(await res.json());
    } catch {
      setError('failed');
    }
  }, [key]);
  useEffect(() => { load(); }, [load]);

  const postNote = async () => {
    const target = hub?.brands.find(b => `${b.scorecardId}:${b.rowId}` === draftBrand);
    if (!target || !draft.trim()) return;
    setPosting(true);
    try {
      const res = await fetch('/api/comments', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scorecard_id: target.scorecardId, user_id: target.rowId, text: draft.trim() }),
      });
      if (!res.ok) throw new Error();
      setDraft('');
      await load();
      toast.success('Note added');
    } catch {
      toast.error("Couldn't add the note. Your text is still here, so try again.");
    } finally {
      setPosting(false);
    }
  };

  if (error || !hub) {
    return (
      <div className="min-h-screen bg-slate-50">
        <AdminHeader />
        <main className="mx-auto max-w-[1400px] space-y-4 px-4 py-6 sm:px-8 sm:py-8">
          {error ? (
            <Card>
              <EmptyState
                icon={<FiShoppingCart className="h-5 w-5" />}
                title={error === 'missing' ? 'Retailer not found' : "Couldn't load this retailer"}
                description={error === 'missing' ? 'It may have been renamed or removed from the scorecards.' : 'Reload the page to try again.'}
                action={<Link href="/admin/retailers" className={btn.secondary}>All retailers</Link>}
              />
            </Card>
          ) : (
            <>
              <div className="h-40 animate-pulse rounded-2xl bg-slate-100" />
              <div className="h-80 animate-pulse rounded-2xl bg-slate-100" />
            </>
          )}
        </main>
      </div>
    );
  }

  const rowHref = (scorecardId: string, rowId: string) => (hub.canEdit
    ? `/admin/dashboard?scorecard=${encodeURIComponent(scorecardId)}&row=${encodeURIComponent(rowId)}`
    : `/admin/brands/${encodeURIComponent(scorecardId)}`);
  const inBrand = (b: string) => !brand || b === brand;
  const listings = hub.listings.filter(l => inBrand(l.brand));
  const notes = hub.notes.filter(n => inBrand(n.brand));
  const reviews = hub.reviews.filter(r => inBrand(r.brand))
    .sort((a, b) => (reviewDate(a.date)?.getTime() ?? Infinity) - (reviewDate(b.date)?.getTime() ?? Infinity));
  const visits = hub.visits.filter(v => !brand || v.brands.includes(brand));
  const authorized = listings.filter(l => l.status.toLowerCase() === 'authorized').length;
  const brandNames = [...new Set(hub.brands.map(b => b.brand))];
  const tabs: { value: Tab; label: string; count: number; capped?: boolean }[] = [
    { value: 'listings', label: 'Product listings', count: listings.length },
    { value: 'notes', label: 'Notes', count: notes.length, capped: hub.notes.length >= 200 },
    { value: 'reviews', label: 'Category reviews', count: reviews.length },
    { value: 'visits', label: 'Visits', count: visits.length, capped: hub.visits.length >= 60 },
    { value: 'stores', label: 'Stores', count: hub.facts.storeCount },
  ];

  return (
    <div className="min-h-screen bg-slate-50">
      <AdminHeader />
      <main className="mx-auto max-w-[1400px] space-y-5 px-4 py-6 sm:px-8 sm:py-8">
        <Link href="/admin/retailers" className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-800"><FiArrowLeft className="h-4 w-4" />All retailers</Link>

        <Card className="p-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            <BrandAvatar name={hub.name} size={72} />
            <div className="min-w-0 flex-1">
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{hub.name}</h1>
              <p className="mt-1 text-sm text-slate-500">
                {authorized} of {listings.length} products authorized across {brand ? brand : `${brandNames.length} ${brandNames.length === 1 ? 'brand' : 'brands'}`}
              </p>
            </div>
            <Link href={`/admin/tasks?new=1&customer=${encodeURIComponent(hub.key)}`} className={btn.primary}><FiCheckSquare className="h-4 w-4" />Add task</Link>
          </div>
          <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-slate-100 pt-4 lg:grid-cols-5">
            <Fact label="Head office" values={hub.facts.hq} />
            <Fact label="Stores in directory" values={hub.facts.storeCount ? [hub.facts.storeCount.toLocaleString()] : []} />
            <Fact label="Buyers" values={hub.facts.buyers} />
            <Fact label="3B contact" values={hub.facts.contacts} />
            <Fact label="Route to market" values={hub.facts.routes} />
          </dl>
        </Card>

        <div className="flex flex-col gap-3 border-b border-slate-200 lg:flex-row lg:items-end lg:justify-between">
          <div role="tablist" aria-label="Retailer sections" className="flex gap-5 overflow-x-auto">
            {tabs.map(t => (
              <button key={t.value} role="tab" type="button" aria-selected={tab === t.value} onClick={() => setTab(t.value)}
                className={`shrink-0 border-b-2 pb-2.5 pt-1 text-sm font-medium ${tab === t.value ? 'border-slate-900 text-slate-900' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>
                {t.label} <span className="tabular-nums text-slate-400">{t.count.toLocaleString()}{t.capped ? '+' : ''}</span>
              </button>
            ))}
          </div>
          {tab !== 'stores' && (
            <div className="flex items-center gap-2 pb-2.5">
              {brand && <FilterChip label={brand} onClear={() => setBrand('')} />}
              <select aria-label="Brand" value={brand} onChange={e => setBrand(e.target.value)} className="h-9 w-44 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 shadow-sm">
                <option value="">All brands</option>
                {brandNames.map(b => <option key={b} value={b}>{b}</option>)}
              </select>
            </div>
          )}
        </div>

        {tab === 'listings' && (
          <Card className="overflow-hidden">
            {listings.length === 0 ? <EmptyState title="No product listings" description="Set a product status for this chain on a scorecard." /> : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead className="border-b border-slate-100 text-xs text-slate-500">
                    <tr>{['Product', 'Brand', 'Retail price', 'Route to market', 'Buyer', 'Status'].map(h => <th key={h} className="px-5 py-3 font-medium">{h}</th>)}</tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {listings.map((l, i) => (
                      <tr key={`${l.scorecardId}-${l.rowId}-${i}`} className="hover:bg-slate-50">
                        <td className="px-5 py-3"><Link href={rowHref(l.scorecardId, l.rowId)} className="font-medium text-slate-900 hover:underline">{l.product}</Link></td>
                        <td className="px-5 py-3"><span className="flex items-center gap-2 text-slate-700"><BrandAvatar name={l.brand} size={26} />{l.brand}</span></td>
                        <td className="px-5 py-3 tabular-nums text-slate-600">{l.retailPrice || '—'}</td>
                        <td className="px-5 py-3 text-slate-600">{l.route || '—'}</td>
                        <td className="px-5 py-3 text-slate-600">{l.buyer || '—'}</td>
                        <td className="px-5 py-3"><span className="inline-flex items-center gap-1.5 whitespace-nowrap font-medium text-slate-700"><span className="h-2 w-2 rounded-full" style={{ background: STATUS_COLOR[l.status] ?? '#cbd5e1' }} />{l.status}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        )}

        {tab === 'notes' && (
          <div className="grid items-start gap-4 lg:grid-cols-3">
            {hub.canEdit && <Card className="p-5 lg:order-2">
              <h2 className="text-sm font-semibold text-slate-900">Add a note</h2>
              <p className="mt-0.5 text-xs text-slate-500">Saved to the brand&apos;s scorecard. That brand&apos;s client login can read it.</p>
              <select aria-label="Brand for this note" value={draftBrand} onChange={e => setDraftBrand(e.target.value)} className="mt-3 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm">
                <option value="">Choose a brand</option>
                {hub.brands.map(b => <option key={`${b.scorecardId}:${b.rowId}`} value={`${b.scorecardId}:${b.rowId}`}>{b.brand}</option>)}
              </select>
              <textarea aria-label="Note" value={draft} onChange={e => setDraft(e.target.value)} rows={4} maxLength={5000} className="mt-2 w-full rounded-xl border border-slate-200 p-3 text-sm focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100" />
              <button type="button" onClick={postNote} disabled={posting || !draftBrand || !draft.trim()} className={`${btn.primary} mt-2 w-full justify-center`}>{posting ? 'Adding…' : 'Add note'}</button>
            </Card>}
            <Card className={hub.canEdit ? 'lg:col-span-2' : 'lg:col-span-3'}>
              {notes.length === 0 ? <EmptyState icon={<FiMessageSquare className="h-5 w-5" />} title="No notes yet" description="Notes left on this chain's scorecard rows appear here." /> : (
                <ul className="divide-y divide-slate-100">
                  {notes.map(n => (
                    <li key={n.id} className="flex gap-3 px-5 py-4">
                      <BrandAvatar name={n.brand} size={34} />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs text-slate-500"><span className="font-semibold text-slate-900">{n.author}</span> · {n.brand}{n.store ? ` · ${n.store}` : ''} · {format(parseISO(n.at), 'MMM d, yyyy')}</p>
                        <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-700">{n.text}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        )}

        {tab === 'reviews' && (
          <Card>
            {reviews.length === 0 ? <EmptyState icon={<FiCalendar className="h-5 w-5" />} title="No category reviews" description="Set a Category Review date for this chain on a scorecard." /> : (
              <ul className="divide-y divide-slate-100">
                {reviews.map(r => {
                  const d = reviewDate(r.date);
                  return (
                    <li key={`${r.scorecardId}-${r.rowId}`}>
                      <Link href={rowHref(r.scorecardId, r.rowId)} className="flex items-center gap-3 px-5 py-3.5 hover:bg-slate-50">
                        <BrandAvatar name={r.brand} size={34} />
                        <span className="min-w-0 flex-1"><span className="block text-sm font-medium text-slate-900">{r.brand}</span><span className="block text-xs text-slate-500">{r.buyer ? `Buyer: ${r.buyer}` : 'No buyer on file'}</span></span>
                        <span className={`text-sm font-medium ${d && d < new Date() ? 'text-slate-400' : 'text-slate-900'}`}>{d ? format(d, 'MMM d, yyyy') : r.date}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        )}

        {tab === 'visits' && (visits.length === 0 ? (
          <Card><EmptyState icon={<FiCamera className="h-5 w-5" />} title="No visits yet" description="Shelf photos from this chain's stores appear here." /></Card>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {visits.map(v => (
              <a key={v.id} href={v.photoUrl ?? undefined} target="_blank" rel="noreferrer" className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white hover:shadow-md">
                {/* eslint-disable-next-line @next/next/no-img-element -- signed storage URLs, not optimizable by next/image */}
                <img src={v.photoUrl ?? ''} alt={v.store ?? 'Shelf photo'} loading="lazy" className="aspect-[4/3] w-full bg-slate-100 object-cover" />
                <span className="block p-3">
                  <span className="block truncate text-sm font-semibold text-slate-900">{v.store || 'Unknown store'}</span>
                  <span className="block truncate text-xs text-slate-500">{format(parseISO(v.date.slice(0, 10)), 'MMM d, yyyy')}{v.author ? ` · ${v.author}` : ''}</span>
                  {v.note && <span className="mt-1.5 line-clamp-2 text-xs text-slate-600">{v.note}</span>}
                </span>
              </a>
            ))}
          </div>
        ))}

        {tab === 'stores' && (
          <Card>
            {hub.stores.length === 0 ? <EmptyState icon={<FiMapPin className="h-5 w-5" />} title="No stores in the directory" description="The store directory has no chain with exactly this name." /> : (
              <ul className="grid sm:grid-cols-2 lg:grid-cols-3">
                {hub.stores.map(s => (
                  <li key={s.id} className="border-b border-slate-100 px-5 py-3">
                    <p className="truncate text-sm font-medium text-slate-900">{s.name}</p>
                    <p className="truncate text-xs text-slate-500">{[s.address, s.city, s.state].filter(Boolean).join(', ')}</p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}
      </main>
    </div>
  );
}

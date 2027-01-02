'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { FiImage, FiList, FiSearch } from 'react-icons/fi';
import AdminHeader from '@/components/admin/AdminHeader';
import BrandAvatar from '@/components/admin/BrandAvatar';
import { FIELD, sendJson } from '@/components/admin/ProductForm';
import { Card, EmptyState, PageHeader, btn } from '@/components/ui/kit';
import { STATUS_COLOR } from '../../../../lib/chainKey';
import { marginOf } from '../../../../lib/productSheet';
import type { Listing } from '../../../../lib/sales';

type Data = { listings: Listing[]; photoUrls: Record<string, string>; isAdmin: boolean; canEdit: boolean; setupRequired: boolean };
const STEP = 100;
const NONE = '(none)';
const money = (n: number | null) => (n === null ? '–' : `$${n.toFixed(2)}`);
const keyOf = (l: Listing) => `${l.scorecardId}|${l.rowId}|${l.itemKey}`;

function CodeCell({ listing, field, label, disabled, onSaved }: { listing: Listing; field: 'distCode' | 'retailerCode'; label: string; disabled: boolean; onSaved: (l: Listing) => void }) {
  const [value, setValue] = useState(listing[field]);
  useEffect(() => { setValue(listing[field]); }, [listing, field]);
  const save = async () => {
    const next = { ...listing, [field]: value.trim() };
    if (next[field] === listing[field]) return;
    try {
      await sendJson('/api/admin/listings', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scorecardId: next.scorecardId, rowId: next.rowId, itemKey: next.itemKey, distCode: next.distCode, retailerCode: next.retailerCode }),
      });
      onSaved(next);
      toast.success('Item code saved');
    } catch (e) { toast.error((e as Error).message); }
  };
  return (
    <input aria-label={`${label} for ${listing.item} at ${listing.retailer}`} value={value} maxLength={60} disabled={disabled} placeholder="–" onChange={e => setValue(e.target.value)} onBlur={save}
      onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setValue(listing[field]); }}
      className="h-9 w-28 rounded-lg border border-transparent bg-transparent px-2 text-sm text-slate-700 enabled:hover:border-slate-200 focus:border-blue-400 focus:bg-white focus:outline-none" />
  );
}

export default function ListingsPage() {
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState({ brand: '', retailer: '', route: '', status: '' });
  const [limit, setLimit] = useState(STEP);

  useEffect(() => { sendJson('/api/admin/listings', {}).then(setData).catch(() => setFailed(true)); }, []);
  useEffect(() => { setLimit(STEP); }, [query, filters]);

  const options = useMemo(() => {
    const uniq = (list: string[]) => [...new Set(list)].sort((a, b) => a.localeCompare(b));
    const all = data?.listings ?? [];
    return {
      brand: uniq(all.map(l => l.brand)), retailer: uniq(all.map(l => l.retailer)), status: uniq(all.map(l => l.status)),
      route: [...uniq(all.flatMap(l => l.route.map(r => r.name))), ...(all.some(l => !l.route.length) ? [NONE] : [])],
    };
  }, [data]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data?.listings ?? []).filter(l =>
      (!filters.brand || l.brand === filters.brand) && (!filters.retailer || l.retailer === filters.retailer) && (!filters.status || l.status === filters.status) &&
      (!filters.route || (filters.route === NONE ? !l.route.length : l.route.some(r => r.name === filters.route))) &&
      (!q || [l.item, l.brand, l.retailer, l.upc, l.distCode, l.retailerCode].join(' ').toLowerCase().includes(q)));
  }, [data, query, filters]);
  const onSaved = useCallback((next: Listing) => setData(d => d && { ...d, listings: d.listings.map(l => (keyOf(l) === keyOf(next) ? next : l)) }), []);
  const heads = ['Retailer', 'Product', 'Status', 'SRP', 'Route to market', ...(data?.isAdmin ? ['Cost', 'Margin'] : []), 'Dist. item code', 'Retailer item code'];

  return (
    <div className="min-h-screen bg-slate-50">
      <AdminHeader />
      <main className="mx-auto max-w-[1600px] space-y-5 px-4 py-6 sm:px-8 sm:py-8">
        <PageHeader title="Listings" description="Every item with a status at every retailer, straight from the scorecards." />
        {failed ? <Card><EmptyState icon={<FiList className="h-5 w-5" />} title="Couldn't load listings" description="Reload the page to try again." /></Card>
          : !data ? <div className="h-96 animate-pulse rounded-2xl bg-slate-100" /> : (
            <>
              <div className="grid grid-cols-2 gap-2 lg:grid-cols-5">
                <label className="relative col-span-2 block lg:col-span-1">
                  <FiSearch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input aria-label="Search listings" placeholder="Item, UPC or code" value={query} onChange={e => setQuery(e.target.value)} className={`${FIELD} !pl-9`} />
                </label>
                {([['brand', 'All brands'], ['retailer', 'All retailers'], ['route', 'All routes'], ['status', 'All statuses']] as const).map(([k, label]) => (
                  <select key={k} aria-label={label} value={filters[k]} onChange={e => setFilters(f => ({ ...f, [k]: e.target.value }))} className={FIELD}>
                    <option value="">{label}</option>
                    {options[k].map(o => <option key={o} value={o}>{o === NONE ? 'No route set' : o}</option>)}
                  </select>
                ))}
              </div>
              <p className="text-sm text-slate-500">{shown.length.toLocaleString()} {shown.length === 1 ? 'listing' : 'listings'}, {shown.filter(l => l.status.toLowerCase() === 'authorized').length.toLocaleString()} authorized</p>
              {shown.length === 0 ? <Card><EmptyState icon={<FiList className="h-5 w-5" />} title="No listings match" description="Try a different search or filter." /></Card> : (
                <Card className="overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[1100px] text-left text-sm">
                      <thead><tr className="border-b border-slate-100 bg-slate-50/60 text-xs text-slate-500">{heads.map(h => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr></thead>
                      <tbody className="divide-y divide-slate-100">
                        {shown.slice(0, limit).map(l => {
                          const src = l.photoPath ? data.photoUrls[l.photoPath] : undefined;
                          const margin = marginOf({ unitCost: l.cost, srp: l.srp });
                          return (
                            <tr key={keyOf(l)} className="hover:bg-slate-50">
                              <td className="px-4 py-2.5"><Link href={`/admin/retailers/${l.retailerKey}`} className="flex items-center gap-2.5 font-medium text-slate-900 hover:text-blue-700"><BrandAvatar name={l.retailer} size={32} />{l.retailer}</Link></td>
                              <td className="px-4 py-2.5">
                                <Link href={`/admin/brands/${l.scorecardId}`} className="group flex items-center gap-2.5">
                                  <span className="relative grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-lg border border-slate-200 bg-white">
                                    {/* eslint-disable-next-line @next/next/no-img-element -- signed storage URL */}
                                    {src ? <img src={src} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-contain" /> : <FiImage className="h-4 w-4 text-slate-300" />}
                                  </span>
                                  <span><span className="block font-medium text-slate-900 group-hover:text-blue-700">{[l.item, l.size].filter(Boolean).join(' · ')}</span><span className="block text-xs text-slate-500">{l.brand}{l.upc && ` · UPC ${l.upc}`}</span></span>
                                </Link>
                              </td>
                              <td className="whitespace-nowrap px-4 py-2.5"><span className="inline-flex items-center gap-1.5 text-slate-700"><span className="h-2 w-2 rounded-full" style={{ background: STATUS_COLOR[l.status] ?? '#94a3b8' }} />{l.status}</span></td>
                              <td className="px-4 py-2.5 tabular-nums text-slate-700">{money(l.srp)}</td>
                              <td className="px-4 py-2.5">{l.route.length ? l.route.map((r, i) => <span key={r.name}>{i > 0 && ', '}{r.id ? <Link href={`/admin/distributors/${r.id}`} className="text-slate-700 hover:text-blue-700 hover:underline">{r.name}</Link> : r.name}</span>) : <span className="text-slate-400">Not set</span>}</td>
                              {data.isAdmin && <><td className="px-4 py-2.5 tabular-nums text-slate-700">{money(l.cost)}</td><td className="px-4 py-2.5 tabular-nums text-slate-700">{margin === null ? '–' : `${Math.round(margin * 100)}%`}</td></>}
                              <td className="px-2 py-1"><CodeCell listing={l} field="distCode" label="Distributor item code" disabled={data.setupRequired || !data.canEdit} onSaved={onSaved} /></td>
                              <td className="px-2 py-1"><CodeCell listing={l} field="retailerCode" label="Retailer item code" disabled={data.setupRequired || !data.canEdit} onSaved={onSaved} /></td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  {shown.length > limit && <div className="border-t border-slate-100 p-3 text-center"><button type="button" onClick={() => setLimit(n => n + STEP)} className={btn.secondary}>Show {Math.min(STEP, shown.length - limit)} more</button></div>}
                </Card>
              )}
            </>
          )}
      </main>
    </div>
  );
}

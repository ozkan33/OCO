'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { FiSearch, FiShoppingCart } from 'react-icons/fi';
import AdminHeader from '@/components/admin/AdminHeader';
import BrandAvatar from '@/components/admin/BrandAvatar';
import { Card, EmptyState, PageHeader, Segmented } from '@/components/ui/kit';
import { chainKey, SCORECARD_SYSTEM_KEYS } from '../../../../lib/chainKey';

type Retailer = { key: string; name: string; hq: string; brands: Set<string>; authorized: number; placements: number };
type Filter = 'all' | 'listed' | 'open';

function buildRetailers(scorecards: any[]): Retailer[] {
  const map = new Map<string, Retailer>();
  for (const sc of scorecards) {
    const products = (sc.data?.columns ?? []).filter((c: any) => c.key && !SCORECARD_SYSTEM_KEYS.has(c.key));
    for (const row of sc.data?.rows ?? []) {
      const key = row?.name ? chainKey(String(row.name)) : '';
      if (!key) continue;
      const r = map.get(key) ?? { key, name: String(row.name).trim(), hq: '', brands: new Set<string>(), authorized: 0, placements: 0 };
      map.set(key, r);
      r.hq ||= String(row.hq_location ?? '').trim();
      r.brands.add(sc.title || 'Untitled');
      for (const c of products) {
        const v = row[c.key];
        if (!v || typeof v !== 'string') continue;
        r.placements++;
        if (v.toLowerCase() === 'authorized') r.authorized++;
      }
    }
  }
  return [...map.values()].sort((a, b) => b.authorized - a.authorized || a.name.localeCompare(b.name));
}

export default function RetailersPage() {
  const [retailers, setRetailers] = useState<Retailer[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');

  useEffect(() => {
    fetch('/api/scorecards', { credentials: 'include' })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then(d => setRetailers(buildRetailers(Array.isArray(d) ? d : [])))
      .catch(() => setFailed(true));
  }, []);

  const shown = useMemo(() => {
    const q = chainKey(query);
    return (retailers ?? []).filter(r =>
      (!q || r.key.includes(q)) && (filter === 'all' || (filter === 'listed' ? r.authorized > 0 : r.authorized === 0)));
  }, [retailers, query, filter]);
  const listed = retailers?.filter(r => r.authorized > 0).length ?? 0;

  return (
    <div className="min-h-screen bg-slate-50">
      <AdminHeader />
      <main className="mx-auto max-w-[1400px] space-y-5 px-4 py-6 sm:px-8 sm:py-8">
        <PageHeader title="Retailers" description="Every chain on your scorecards. Open one to see its listings, notes, reviews and visits together." />
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <label className="relative block sm:w-80">
            <FiSearch className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search retailers" aria-label="Search retailers"
              className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-3 text-sm shadow-sm focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100" />
          </label>
          {retailers && (
            <div className="overflow-x-auto">
              <Segmented<Filter> value={filter} onChange={setFilter} options={[
                { value: 'all', label: 'All', count: retailers.length },
                { value: 'listed', label: 'Listed', count: listed },
                { value: 'open', label: 'Not listed', count: retailers.length - listed },
              ]} />
            </div>
          )}
        </div>

        {failed ? (
          <Card><EmptyState title="Couldn't load retailers" description="Reload the page to try again." /></Card>
        ) : !retailers ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{Array.from({ length: 9 }).map((_, i) => <div key={i} className="h-[132px] animate-pulse rounded-2xl bg-slate-100" />)}</div>
        ) : shown.length === 0 ? (
          <Card><EmptyState icon={<FiShoppingCart className="h-5 w-5" />} title="No retailers match" description="Try a different search or filter." /></Card>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {shown.map(r => (
              <Link key={r.key} href={`/admin/retailers/${r.key}`} className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-shadow hover:shadow-md">
                <span className="flex items-center gap-3">
                  <BrandAvatar name={r.name} size={48} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-base font-semibold text-slate-900">{r.name}</span>
                    <span className="block truncate text-xs text-slate-500">{r.hq || 'No HQ on file'}</span>
                  </span>
                </span>
                <span className="mt-4 flex items-center justify-between text-xs text-slate-500">
                  <span>{r.brands.size} {r.brands.size === 1 ? 'brand' : 'brands'}</span>
                  <span><span className="font-semibold tabular-nums text-slate-900">{r.authorized}</span> of {r.placements} authorized</span>
                </span>
                <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-slate-100">
                  <span className="block h-full rounded-full bg-emerald-500" style={{ width: `${r.placements ? (r.authorized / r.placements) * 100 : 0}%` }} />
                </span>
              </Link>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { FiAlertTriangle, FiPlus, FiSearch, FiTruck } from 'react-icons/fi';
import AdminHeader from '@/components/admin/AdminHeader';
import BrandAvatar from '@/components/admin/BrandAvatar';
import DistributorForm from '@/components/admin/DistributorForm';
import { Card, Drawer, EmptyState, PageHeader, Segmented, btn } from '@/components/ui/kit';
import { buildDistribution, isCarried, REGIONS, type Distributor } from '../../../../lib/distributors';

type Filter = 'ours' | 'all';
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export default function DistributorsPage() {
  const [list, setList] = useState<Distributor[] | null>(null);
  const [scorecards, setScorecards] = useState<any[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [problem, setProblem] = useState<'setup' | 'failed' | null>(null);
  const [filter, setFilter] = useState<Filter>('ours');
  const [region, setRegion] = useState('');
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [res, cards] = await Promise.all([fetch('/api/distributors', { credentials: 'include' }), fetch('/api/scorecards', { credentials: 'include' })]);
      const body = await res.json();
      if (!res.ok || !cards.ok) { setProblem(body?.setupRequired ? 'setup' : 'failed'); return; }
      const sc = await cards.json();
      setScorecards(Array.isArray(sc) ? sc : []);
      setList(body.distributors);
      setCanManage(body.canManage);
      setProblem(null);
    } catch {
      setProblem('failed');
    }
  }, []);
  useEffect(() => { load(); }, [load]);
  const closeForm = useCallback(() => setAdding(null), []);

  const { byDistributor, unmatched } = useMemo(() => buildDistribution(scorecards, list ?? []), [scorecards, list]);
  const ours = (list ?? []).filter(d => byDistributor.has(d.id)).length;
  const q = query.trim().toLowerCase();
  // A search looks through the whole list, so a match is never hidden by the filter.
  const shown = (list ?? [])
    .filter(d => (q ? `${d.name} ${d.headOffice}`.toLowerCase().includes(q) : filter === 'all' || byDistributor.has(d.id)) && (!region || d.region === region))
    .sort((a, b) => (byDistributor.get(b.id)?.length ?? 0) - (byDistributor.get(a.id)?.length ?? 0) || a.name.localeCompare(b.name));

  return (
    <div className="min-h-screen bg-slate-50">
      <AdminHeader />
      <main className="mx-auto max-w-[1400px] space-y-5 px-4 py-6 sm:px-8 sm:py-8">
        <PageHeader
          title="Distributors"
          description="Open one to see the brands and items it carries, and the retailers it serves."
          actions={canManage && !problem ? <button type="button" onClick={() => setAdding('')} className={btn.primary}><FiPlus className="h-4 w-4" />Add distributor</button> : undefined}
        />
        {problem ? (
          <Card><EmptyState icon={<FiTruck className="h-5 w-5" />} title={problem === 'setup' ? "Distributors isn't switched on yet" : "Couldn't load distributors"} description={problem === 'setup' ? 'The distributors table still has to be added to the database.' : 'Reload the page to try again.'} /></Card>
        ) : !list ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{Array.from({ length: 9 }).map((_, i) => <div key={i} className="h-28 animate-pulse rounded-2xl bg-slate-100" />)}</div>
        ) : (
          <>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <label className="relative block sm:w-80">
                <FiSearch className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search all distributors" aria-label="Search all distributors"
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-3 text-sm shadow-sm focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100" />
              </label>
              <select aria-label="Region" value={region} onChange={e => setRegion(e.target.value)} className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 shadow-sm">
                <option value="">All regions</option>
                {REGIONS.filter(r => list.some(d => d.region === r)).map(r => <option key={r}>{r}</option>)}
              </select>
              <div className="overflow-x-auto sm:ml-auto">
                <Segmented<Filter> value={filter} onChange={f => { setFilter(f); setQuery(''); }} options={[
                  { value: 'ours', label: 'On our scorecards', count: ours },
                  { value: 'all', label: 'All', count: list.length },
                ]} />
              </div>
            </div>

            {unmatched.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                <FiAlertTriangle className="h-4 w-4 shrink-0" />
                <span>Route to market names on scorecards that aren&apos;t on this list:</span>
                {unmatched.map(u => canManage
                  ? <button key={u} type="button" onClick={() => setAdding(u)} className="rounded-full border border-amber-300 bg-white px-3 py-1 text-xs font-medium hover:bg-amber-100">Add {u}</button>
                  : <span key={u} className="font-medium">{u}</span>)}
              </div>
            )}

            {shown.length === 0 ? (
              <Card><EmptyState icon={<FiTruck className="h-5 w-5" />} title="No distributors match" description="Try a different search or region." /></Card>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {shown.map(d => {
                  const placements = byDistributor.get(d.id) ?? [];
                  const brands = [...new Set(placements.map(p => p.brand))];
                  const carried = new Set(placements.filter(isCarried).map(p => `${p.brand}|${p.item}`)).size;
                  return (
                    <Link key={d.id} href={`/admin/distributors/${d.id}`} className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-shadow hover:shadow-md">
                      <span className="flex items-start justify-between gap-3">
                        <span className="min-w-0">
                          <span className="block truncate text-base font-semibold text-slate-900">{d.name}</span>
                          <span className="block truncate text-xs text-slate-500">{[d.headOffice, d.region].filter(Boolean).join(' · ') || 'No head office on file'}</span>
                        </span>
                        <span className="flex shrink-0 -space-x-2">{brands.slice(0, 4).map(b => <BrandAvatar key={b} name={b} size={32} />)}</span>
                      </span>
                      <span className="mt-4 block text-xs text-slate-500">
                        {placements.length
                          ? `${plural(brands.length, 'brand')} · ${plural(carried, 'item')} carried · ${plural(new Set(placements.filter(p => !p.own).map(p => p.retailerKey)).size, 'retailer')}`
                          : 'Not on any scorecard yet'}
                      </span>
                    </Link>
                  );
                })}
              </div>
            )}
          </>
        )}
      </main>
      <Drawer open={adding !== null} onClose={closeForm} title="Add distributor">
        {adding !== null && <DistributorForm initial={{ name: adding, region: '', headOffice: '' }} onSaved={() => { setAdding(null); toast.success('Distributor added'); load(); }} />}
      </Drawer>
    </div>
  );
}

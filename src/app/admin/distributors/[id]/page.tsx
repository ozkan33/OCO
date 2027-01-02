'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { FiArrowLeft, FiEdit2, FiTruck } from 'react-icons/fi';
import AdminHeader from '@/components/admin/AdminHeader';
import BrandAvatar from '@/components/admin/BrandAvatar';
import DistributorForm from '@/components/admin/DistributorForm';
import { Card, Drawer, EmptyState, Segmented, btn } from '@/components/ui/kit';
import { buildDistribution, isCarried, type Distributor, type Placement } from '../../../../../lib/distributors';
import { STATUS_COLOR } from '../../../../../lib/chainKey';

type View = 'brand' | 'retailer';

function groupBy<T>(list: T[], key: (t: T) => string): [string, T[]][] {
  const map = new Map<string, T[]>();
  for (const t of list) map.set(key(t), [...(map.get(key(t)) ?? []), t]);
  return [...map];
}
const carriedFirst = (a: Placement, b: Placement) => Number(isCarried(b)) - Number(isCarried(a));

function StatusChip({ label, status, href, own = false }: { label: string; status: string; href: string; own?: boolean }) {
  return (
    <Link href={href} title={status} className={`inline-flex min-h-[30px] items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs text-slate-700 hover:border-blue-300 ${own ? 'border-slate-300 bg-slate-100 font-medium' : 'border-slate-200 bg-white'}`}>
      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: STATUS_COLOR[status] ?? '#94a3b8' }} />
      {label}{status.toLowerCase() !== 'authorized' && <span className="text-slate-400">{status}</span>}
    </Link>
  );
}

export default function DistributorPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [list, setList] = useState<Distributor[] | null>(null);
  const [scorecards, setScorecards] = useState<any[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [canOpenScorecards, setCanOpenScorecards] = useState(false);
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState<View>('brand');
  const [editing, setEditing] = useState(false);

  const load = useCallback(async () => {
    try {
      const get = async (url: string) => {
        const res = await fetch(url, { credentials: 'include' });
        if (!res.ok) throw new Error(String(res.status));
        return res.json();
      };
      const [d, sc] = await Promise.all([get('/api/distributors'), get('/api/scorecards')]);
      setScorecards(Array.isArray(sc) ? sc : []);
      setCanManage(d.canManage);
      setCanOpenScorecards(d.canOpenScorecards);
      setList(d.distributors);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => { load(); }, [load]);
  const closeEdit = useCallback(() => setEditing(false), []);

  const distributor = list?.find(d => d.id === id);
  const placements = useMemo(() => buildDistribution(scorecards, list ?? []).byDistributor.get(id) ?? [], [scorecards, list, id]);
  const brands = groupBy(placements, p => p.brand).sort((a, b) => b[1].filter(isCarried).length - a[1].filter(isCarried).length);
  const retailers = groupBy(placements.filter(p => !p.own), p => p.retailerKey).sort((a, b) => b[1].filter(isCarried).length - a[1].filter(isCarried).length);
  const carriedItems = new Set(placements.filter(isCarried).map(p => `${p.brand}|${p.item}`)).size;
  const rowHref = (p: Placement) => (canOpenScorecards
    ? `/admin/dashboard?scorecard=${encodeURIComponent(p.scorecardId)}&row=${encodeURIComponent(p.rowId)}`
    : `/admin/brands/${encodeURIComponent(p.scorecardId)}`);

  return (
    <div className="min-h-screen bg-slate-50">
      <AdminHeader />
      <main className="mx-auto max-w-[1100px] space-y-5 px-4 py-6 sm:px-8 sm:py-8">
        <Link href="/admin/distributors" className={btn.ghost}><FiArrowLeft className="h-4 w-4" />All distributors</Link>
        {failed || (list && !distributor) ? (
          <Card><EmptyState icon={<FiTruck className="h-5 w-5" />} title={failed ? "Couldn't load this distributor" : 'Distributor not found'} description={failed ? 'Reload the page to try again.' : 'It may have been removed from the list.'} /></Card>
        ) : !distributor ? (
          <div className="h-48 animate-pulse rounded-2xl bg-slate-100" />
        ) : (
          <>
            <Card className="p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{distributor.name}</h1>
                  <p className="mt-1 text-sm text-slate-500">{[distributor.headOffice, distributor.region].filter(Boolean).join(' · ') || 'No head office or region on file'}</p>
                </div>
                {canManage && <button type="button" onClick={() => setEditing(true)} className={btn.secondary}><FiEdit2 className="h-4 w-4" />Edit</button>}
              </div>
              <dl className="mt-5 grid grid-cols-3 gap-3 border-t border-slate-100 pt-4">
                {([['Brands', brands.length], ['Items carried', carriedItems], ['Retailers served', retailers.length]] as const).map(([label, n]) => (
                  <div key={label}><dt className="text-xs text-slate-500">{label}</dt><dd className="text-xl font-semibold tabular-nums text-slate-900">{n}</dd></div>
                ))}
              </dl>
            </Card>

            {placements.length === 0 ? (
              <Card><EmptyState icon={<FiTruck className="h-5 w-5" />} title="Nothing here yet" description={`Set Route To Market to ${distributor.name} on a scorecard, or add it as a row, and its brands and items will show up here.`} /></Card>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <Segmented<View> value={view} onChange={setView} options={[{ value: 'brand', label: 'By brand', count: brands.length }, { value: 'retailer', label: 'By retailer', count: retailers.length }]} />
                  <p className="text-xs text-slate-500">Green means authorized. Other statuses are written out.</p>
                </div>
                {view === 'brand' ? brands.map(([brand, list]) => (
                  <Card key={brand} className="p-5">
                    <h2 className="flex items-center gap-3 text-base font-semibold text-slate-900"><BrandAvatar name={brand} size={40} />{brand}</h2>
                    <div className="mt-3 divide-y divide-slate-100">
                      {groupBy(list.filter(p => p.item), p => p.item!).map(([item, all]) => {
                        const at = all.filter(p => !p.own);
                        return (
                          <div key={item} className="grid gap-2 py-3 sm:grid-cols-[200px_1fr]">
                            <div>
                              <p className="text-sm font-medium text-slate-800">{item}</p>
                              <p className="text-xs text-slate-500">{at.length ? `${at.filter(isCarried).length} of ${at.length} retailers authorized` : 'No retailers yet'}</p>
                            </div>
                            <div className="flex flex-wrap items-start gap-1.5">
                              {all.filter(p => p.own).map(p => <StatusChip key={`own-${p.rowId}`} own label="At the distributor" status={p.status} href={rowHref(p)} />)}
                              {[...at].sort(carriedFirst).map(p => <StatusChip key={p.rowId} label={p.retailer} status={p.status} href={`/admin/retailers/${p.retailerKey}`} />)}
                            </div>
                          </div>
                        );
                      })}
                      {list.some(p => !p.item) && <p className="py-3 text-xs text-slate-500">No item statuses yet at {list.filter(p => !p.item).map(p => p.retailer).join(', ')}.</p>}
                    </div>
                  </Card>
                )) : retailers.map(([key, list]) => (
                  <Card key={key} className="p-5">
                    <Link href={`/admin/retailers/${key}`} className="flex items-center gap-3 text-base font-semibold text-slate-900 hover:text-blue-700"><BrandAvatar name={list[0].retailer} size={40} />{list[0].retailer}</Link>
                    <div className="mt-3 divide-y divide-slate-100">
                      {groupBy(list, p => p.brand).map(([brand, items]) => (
                        <div key={brand} className="grid gap-2 py-3 sm:grid-cols-[200px_1fr]">
                          <p className="flex items-center gap-2 text-sm font-medium text-slate-800"><BrandAvatar name={brand} size={26} />{brand}</p>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {[...items].sort(carriedFirst).map(p => p.item
                              ? <StatusChip key={`${p.rowId}|${p.item}`} label={p.item} status={p.status} href={rowHref(p)} />
                              : <span key={p.rowId} className="text-xs text-slate-500">No item statuses yet</span>)}
                          </div>
                        </div>
                      ))}
                    </div>
                  </Card>
                ))}
              </>
            )}
          </>
        )}
      </main>
      <Drawer open={editing} onClose={closeEdit} title="Edit distributor">
        {editing && distributor && (
          <DistributorForm id={distributor.id} initial={{ name: distributor.name, region: distributor.region, headOffice: distributor.headOffice }}
            onSaved={() => { setEditing(false); toast.success('Distributor saved'); load(); }}
            onDeleted={() => { toast.success('Distributor removed'); router.push('/admin/distributors'); }} />
        )}
      </Drawer>
    </div>
  );
}

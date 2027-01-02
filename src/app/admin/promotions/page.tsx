'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { format, parseISO, subWeeks } from 'date-fns';
import { FiDollarSign, FiPlus } from 'react-icons/fi';
import AdminHeader from '@/components/admin/AdminHeader';
import BrandAvatar from '@/components/admin/BrandAvatar';
import RecordForm from '@/components/admin/RecordForm';
import { FIELD } from '@/components/admin/ProductForm';
import { useBrandsAndChains, type BrandOption } from '@/components/admin/useBrandsAndChains';
import { Card, Drawer, EmptyState, PageHeader, Segmented, btn } from '@/components/ui/kit';
import { isoDay, PROMO_TYPES, promosByWeek, type Promotion } from '../../../../lib/sales';

type When = 'upcoming' | 'past';
type Sort = 'date' | 'brand';
type Form = Omit<Promotion, 'id'>;
const WEEKS = 12;
const BLANK: Form = { scorecardId: '', retailer: '', type: 'TPR', items: '', offer: '', start: '', end: '', notes: '' };
const range = (a: string, b: string) => `${format(parseISO(a), 'MMM d')} to ${format(parseISO(b), 'MMM d, yyyy')}`;

export default function PromotionsPage() {
  const { brands, chains, state } = useBrandsAndChains();
  const [promos, setPromos] = useState<Promotion[] | null>(null);
  const [problem, setProblem] = useState<'setup' | 'failed' | null>(null);
  const [when, setWhen] = useState<When>('upcoming');
  const [sort, setSort] = useState<Sort>('date');
  const [brand, setBrand] = useState('');
  const [retailer, setRetailer] = useState('');
  const [weeks, setWeeks] = useState(WEEKS);
  const [canEdit, setCanEdit] = useState(false);
  const [editing, setEditing] = useState<{ id: string | null; form: Form } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/promotions', { credentials: 'include' });
      const body = await res.json();
      if (!res.ok) { setProblem(body?.setupRequired ? 'setup' : 'failed'); return; }
      setPromos(body.promotions); setCanEdit(body.canEdit); setProblem(null);
    } catch { setProblem('failed'); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const close = useCallback(() => setEditing(null), []);

  const brandName = useMemo(() => new Map(brands.map(b => [b.id, b.name])), [brands]);
  const nameOf = (p: Promotion) => brandName.get(p.scorecardId) ?? '';
  const retailers = [...new Set((promos ?? []).map(p => p.retailer))].sort((a, b) => a.localeCompare(b));
  const scoped = (promos ?? []).filter(p => (!brand || p.scorecardId === brand) && (!retailer || p.retailer === retailer));
  const compare = (a: Promotion, b: Promotion) => (sort === 'brand' ? nameOf(a).localeCompare(nameOf(b)) : 0) || a.start.localeCompare(b.start) || nameOf(a).localeCompare(nameOf(b));
  const now = new Date();
  const list = when === 'upcoming' ? promosByWeek(scoped, isoDay(now), weeks, compare) : promosByWeek(scoped, isoDay(subWeeks(now, weeks)), weeks, compare).reverse();
  const thisWeek = promosByWeek(scoped, isoDay(now), 1, compare)[0]?.start;

  return (
    <div className="min-h-screen bg-slate-50">
      <AdminHeader />
      <main className="mx-auto max-w-[1100px] space-y-5 px-4 py-6 sm:px-8 sm:py-8">
        <PageHeader title="Promotions" description="What's running each week, by date or by brand."
          actions={problem || !canEdit ? undefined : <button type="button" onClick={() => setEditing({ id: null, form: { ...BLANK, scorecardId: brand, retailer } })} className={btn.primary}><FiPlus className="h-4 w-4" />Add promotion</button>} />
        {problem ? <Card><EmptyState icon={<FiDollarSign className="h-5 w-5" />} title={problem === 'setup' ? "Promotions isn't switched on yet" : "Couldn't load promotions"} description={problem === 'setup' ? 'Its table still has to be added to the database.' : 'Reload the page to try again.'} /></Card>
          : !promos || state === 'loading' ? <div className="h-64 animate-pulse rounded-2xl bg-slate-100" /> : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <Segmented<When> value={when} onChange={v => { setWhen(v); setWeeks(WEEKS); }} options={[{ value: 'upcoming', label: 'This week on' }, { value: 'past', label: 'Past weeks' }]} />
                <select aria-label="Brand" value={brand} onChange={e => setBrand(e.target.value)} className={`${FIELD} sm:!w-44`}><option value="">All brands</option>{brands.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
                <select aria-label="Retailer" value={retailer} onChange={e => setRetailer(e.target.value)} className={`${FIELD} sm:!w-44`}><option value="">All retailers</option>{retailers.map(r => <option key={r}>{r}</option>)}</select>
                <select aria-label="Sort" value={sort} onChange={e => setSort(e.target.value as Sort)} className={`${FIELD} sm:ml-auto sm:!w-44`}><option value="date">Sort by date</option><option value="brand">Sort by brand</option></select>
              </div>
              {list.length === 0 ? <Card><EmptyState icon={<FiDollarSign className="h-5 w-5" />} title={promos.length ? 'No promotions in these weeks' : 'No promotions yet'} description={promos.length ? 'Look further ahead, or change the filters.' : canEdit ? 'Add one and it will appear under each week it runs.' : 'They will appear here under each week they run.'} /></Card>
                : list.map(w => (
                  <section key={w.start} className="space-y-2">
                    <h2 className="flex items-baseline gap-2 text-sm font-semibold text-slate-900">{range(w.start, w.end)}{w.start === thisWeek && when === 'upcoming' && <span className="rounded-full bg-slate-900 px-2 py-0.5 text-xs font-medium text-white">This week</span>}</h2>
                    <Card><ul className="divide-y divide-slate-100">
                      {w.promos.map(({ promo: p, week, of }) => {
                        const { id, ...form } = p;
                        return (
                          <li key={p.id}><button type="button" onClick={() => setEditing({ id, form })} className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-left hover:bg-slate-50">
                            <BrandAvatar name={nameOf(p) || '?'} size={40} />
                            <span className="min-w-[180px] flex-1"><span className="block text-sm font-semibold text-slate-900">{nameOf(p)} at {p.retailer}</span><span className="block text-xs text-slate-500">{[p.items, p.offer].filter(Boolean).join(' · ') || 'No items listed'}</span></span>
                            <span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700">{p.type}</span>
                            <span className="text-right text-xs text-slate-500"><span className="block font-medium text-slate-800">{range(p.start, p.end)}</span>{of > 1 && `Week ${week} of ${of}`}</span>
                          </button></li>
                        );
                      })}
                    </ul></Card>
                  </section>
                ))}
              {promos.length > 0 && <button type="button" onClick={() => setWeeks(n => n + WEEKS)} className={btn.secondary}>{when === 'upcoming' ? `Look ${WEEKS} weeks further ahead` : `Look ${WEEKS} weeks further back`}</button>}
            </>
          )}
      </main>
      <Drawer open={!!editing} onClose={close} title={!canEdit ? 'Promotion' : editing?.id ? 'Edit promotion' : 'Add promotion'} width={520}>
        {editing && <PromoForm key={editing.id ?? 'new'} id={editing.id} initial={editing.form} brands={brands} chains={chains} readOnly={!canEdit} onDone={() => { setEditing(null); load(); }} />}
      </Drawer>
    </div>
  );
}

function PromoForm({ id, initial, brands, chains, readOnly, onDone }: { id: string | null; initial: Form; brands: BrandOption[]; chains: string[]; readOnly: boolean; onDone: () => void }) {
  const [form, setForm] = useState(initial);
  const set = (patch: Partial<Form>) => setForm(f => ({ ...f, ...patch }));
  const label = 'mb-1 block text-xs font-medium text-slate-500';
  return (
    <RecordForm url="/api/admin/promotions" id={id} noun="promotion" body={form} onDone={onDone} readOnly={readOnly}>
      <label className="block"><span className={label}>Brand</span><select required value={form.scorecardId} onChange={e => set({ scorecardId: e.target.value })} className={FIELD}><option value="">Choose a brand</option>{brands.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
      <label className="block"><span className={label}>Retailer</span><input required list="promo-chains" maxLength={200} value={form.retailer} onChange={e => set({ retailer: e.target.value })} className={FIELD} /></label>
      <datalist id="promo-chains">{chains.map(c => <option key={c} value={c} />)}</datalist>
      <div className="grid grid-cols-2 gap-3">
        <label className="block"><span className={label}>Starts</span><input required type="date" value={form.start} onChange={e => set({ start: e.target.value, end: form.end && form.end >= e.target.value ? form.end : e.target.value })} className={FIELD} /></label>
        <label className="block"><span className={label}>Ends</span><input required type="date" min={form.start} value={form.end} onChange={e => set({ end: e.target.value })} className={FIELD} /></label>
        <label className="block"><span className={label}>Type</span><select value={form.type} onChange={e => set({ type: e.target.value })} className={FIELD}>{PROMO_TYPES.map(t => <option key={t}>{t}</option>)}</select></label>
        <label className="block"><span className={label}>Offer</span><input maxLength={200} placeholder="2 for $7" value={form.offer} onChange={e => set({ offer: e.target.value })} className={FIELD} /></label>
      </div>
      <label className="block"><span className={label}>Items</span><input maxLength={500} placeholder="All flavors" value={form.items} onChange={e => set({ items: e.target.value })} className={FIELD} /></label>
      <label className="block"><span className={label}>Notes</span><textarea rows={3} maxLength={5000} value={form.notes} onChange={e => set({ notes: e.target.value })} className={`${FIELD} !h-auto py-2`} /></label>
    </RecordForm>
  );
}

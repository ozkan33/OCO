'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { addDays, addMonths, endOfMonth, endOfWeek, format, isSameMonth, parseISO, startOfMonth, startOfWeek } from 'date-fns';
import { FiCalendar, FiChevronLeft, FiChevronRight, FiPlus } from 'react-icons/fi';
import AdminHeader from '@/components/admin/AdminHeader';
import BrandAvatar from '@/components/admin/BrandAvatar';
import RecordForm from '@/components/admin/RecordForm';
import { FIELD, sendJson } from '@/components/admin/ProductForm';
import { useBrandsAndChains, type BrandOption } from '@/components/admin/useBrandsAndChains';
import { Card, Drawer, EmptyState, FilterChip, PageHeader, Segmented, btn } from '@/components/ui/kit';
import { chainKey } from '../../../../lib/chainKey';
import { DUE_DAYS, isoDay, isThisWeek, nextDate, stageOf, type CategoryReview, type Stage } from '../../../../lib/sales';

type View = 'calendar' | 'table';
type Tile = 'active' | 'due' | 'meeting' | 'reset';
type Form = Omit<CategoryReview, 'id' | 'row'>;
const BLANK: Form = { retailer: '', category: '', submission: null, meeting: null, reset: null, submitted: false, done: false, scorecardIds: [], notes: '' };
const STAGE_STYLE: Record<Stage, string> = {
  Overdue: 'bg-rose-50 text-rose-700', 'Submission due': 'bg-amber-50 text-amber-800', Upcoming: 'bg-slate-100 text-slate-600',
  'Meeting ahead': 'bg-blue-50 text-blue-700', 'Awaiting reset': 'bg-violet-50 text-violet-700', Complete: 'bg-emerald-50 text-emerald-700',
};
const KIND = { submission: { label: 'Submission due', className: 'bg-amber-50 text-amber-900 hover:bg-amber-100' }, meeting: { label: 'Meeting', className: 'bg-blue-50 text-blue-800 hover:bg-blue-100' }, reset: { label: 'Store reset', className: 'bg-violet-50 text-violet-800 hover:bg-violet-100' } } as const;
type Kind = keyof typeof KIND;
const KINDS = Object.keys(KIND) as Kind[];
const day = (d: string | null) => (d ? format(parseISO(d), 'MMM d, yyyy') : '–');

export default function CategoryReviewsPage() {
  const { brands, chains, state } = useBrandsAndChains();
  const [saved, setSaved] = useState<CategoryReview[] | null>(null);
  const [problem, setProblem] = useState<'setup' | 'failed' | null>(null);
  const [view, setView] = useState<View>('calendar');
  const [tile, setTile] = useState<Tile | null>(null);
  const [brand, setBrand] = useState('');
  const [retailer, setRetailer] = useState('');
  const [showDone, setShowDone] = useState(false);
  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const [canEdit, setCanEdit] = useState(false);
  const [editing, setEditing] = useState<{ id: string | null; form: Form } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/category-reviews', { credentials: 'include' });
      const body = await res.json();
      if (!res.ok) { setProblem(body?.setupRequired ? 'setup' : 'failed'); setSaved([]); return; }
      setSaved(body.reviews); setCanEdit(body.canEdit); setProblem(null);
    } catch { setProblem('failed'); setSaved([]); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const close = useCallback(() => setEditing(null), []);

  const today = isoDay(new Date());
  const fromScorecards = useMemo(() => brands.flatMap(b => b.rows.flatMap((r): CategoryReview[] => {
    const d = new Date(r.review);
    if (!r.review || isNaN(d.getTime())) return [];
    return [{ ...BLANK, id: `${b.id}-${r.id}`, retailer: r.name, category: 'Category review', meeting: isoDay(d), scorecardIds: [b.id], row: { scorecardId: b.id, rowId: r.id } }];
  })), [brands]);
  const brandName = useMemo(() => new Map(brands.map(b => [b.id, b.name])), [brands]);

  const scoped = [...(saved ?? []), ...fromScorecards]
    .filter(r => (!brand || r.scorecardIds.includes(brand)) && (!retailer || chainKey(r.retailer) === chainKey(retailer)))
    .map(r => ({ r, stage: stageOf(r, today) }));
  type Item = (typeof scoped)[number];
  const inTile: Record<Tile, (i: Item) => boolean> = {
    active: i => i.stage !== 'Complete',
    due: i => i.stage === 'Submission due' || i.stage === 'Overdue',
    meeting: i => i.stage !== 'Complete' && isThisWeek(i.r.meeting, today),
    reset: i => i.stage === 'Awaiting reset',
  };
  const shown = scoped.filter(i => (tile ? inTile[tile](i) : showDone || i.stage !== 'Complete'))
    .sort((a, b) => nextDate(a.r, today).localeCompare(nextDate(b.r, today)));
  const overdue = scoped.filter(i => i.stage === 'Overdue').length;
  const tiles: { key: Tile; label: string; hint: string }[] = [
    { key: 'active', label: 'Active reviews', hint: 'Not finished yet' },
    { key: 'due', label: `Due in ${DUE_DAYS} days`, hint: overdue ? `${overdue} overdue` : 'Submission deadline approaching' },
    { key: 'meeting', label: 'Meetings this week', hint: 'Across all retailers' },
    { key: 'reset', label: 'Awaiting reset', hint: 'Meeting done, reset pending' },
  ];

  const rowHref = (row: { scorecardId: string; rowId: string }) => (canEdit ? `/admin/dashboard?scorecard=${row.scorecardId}&row=${row.rowId}` : `/admin/brands/${row.scorecardId}`);
  const open = (r: CategoryReview) => { const { id, row: _row, ...form } = r; setEditing({ id, form }); };
  const events = shown.flatMap(({ r }) => KINDS.filter(k => r[k]).map(kind => ({ kind, date: r[kind]!, r })));
  const eventBody = (e: (typeof events)[number]) => <><b className="font-semibold">{e.r.retailer}</b> {e.r.category}<span className="block opacity-75">{KIND[e.kind].label}</span></>;
  const eventProps = (e: (typeof events)[number]) => ({ title: `${KIND[e.kind].label}: ${e.r.retailer}, ${e.r.category}`, className: `block w-full rounded-md px-1.5 py-1 text-left text-[11px] leading-tight ${KIND[e.kind].className}` });
  const renderEvent = (e: (typeof events)[number]) => (e.r.row
    ? <Link key={`${e.r.id}-${e.kind}`} href={rowHref(e.r.row)} {...eventProps(e)}>{eventBody(e)}</Link>
    : <button key={`${e.r.id}-${e.kind}`} type="button" onClick={() => open(e.r)} {...eventProps(e)}>{eventBody(e)}</button>);
  const gridStart = startOfWeek(startOfMonth(month)), gridEnd = endOfWeek(endOfMonth(month));
  const days: Date[] = [];
  for (let d = gridStart; d <= gridEnd; d = addDays(d, 1)) days.push(d);
  const inMonth = events.filter(e => e.date.slice(0, 7) === format(month, 'yyyy-MM')).sort((a, b) => a.date.localeCompare(b.date));

  return (
    <div className="min-h-screen bg-slate-50">
      <AdminHeader />
      <main className="mx-auto max-w-[1400px] space-y-5 px-4 py-6 sm:px-8 sm:py-8">
        <PageHeader title="Category reviews" description="Submissions, meetings and store resets by retailer."
          actions={problem || !canEdit ? undefined : <button type="button" onClick={() => setEditing({ id: null, form: { ...BLANK, retailer, scorecardIds: brand ? [brand] : [] } })} className={btn.primary}><FiPlus className="h-4 w-4" />New review</button>} />
        {problem && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">{problem === 'setup' ? "New reviews can't be saved yet. Their database table still has to be added. Dates from scorecards are shown below." : "Couldn't load saved reviews. Reload the page to try again."}</p>}
        {state === 'failed' && <p className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">Couldn&apos;t load brands and scorecard dates. Reload the page to try again.</p>}
        {saved === null || state === 'loading' ? <div className="h-96 animate-pulse rounded-2xl bg-slate-100" /> : (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {tiles.map(t => (
                <button key={t.key} type="button" aria-pressed={tile === t.key} onClick={() => setTile(tile === t.key ? null : t.key)} className={`rounded-2xl border bg-white p-4 text-left hover:shadow-md ${tile === t.key ? 'border-blue-400 ring-2 ring-blue-100' : 'border-slate-200/80'}`}>
                  <span className="block text-xs font-medium text-slate-500">{t.label}</span>
                  <span className="mt-1.5 block text-[28px] font-semibold leading-none tabular-nums text-slate-900">{scoped.filter(inTile[t.key]).length}</span>
                  <span className={`mt-2 block text-xs ${t.key === 'due' && overdue ? 'font-medium text-rose-700' : 'text-slate-500'}`}>{t.hint}</span>
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select aria-label="Brand" value={brand} onChange={e => setBrand(e.target.value)} className={`${FIELD} sm:!w-48`}><option value="">All brands</option>{brands.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
              <select aria-label="Retailer" value={retailer} onChange={e => setRetailer(e.target.value)} className={`${FIELD} sm:!w-48`}><option value="">All retailers</option>{chains.map(c => <option key={c}>{c}</option>)}</select>
              {tile ? <FilterChip label={tiles.find(t => t.key === tile)!.label} onClear={() => setTile(null)} />
                : <label className="flex min-h-[40px] items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={showDone} onChange={e => setShowDone(e.target.checked)} className="h-4 w-4" />Show completed</label>}
              <div className="ml-auto"><Segmented<View> value={view} onChange={setView} options={[{ value: 'calendar', label: 'Calendar' }, { value: 'table', label: 'Table' }]} /></div>
            </div>

            {view === 'calendar' ? (
              <Card className="overflow-hidden">
                <div className="flex items-center gap-1 px-4 py-3">
                  <h2 className="mr-auto text-base font-semibold text-slate-900">{format(month, 'MMMM yyyy')}</h2>
                  <button type="button" onClick={() => setMonth(startOfMonth(new Date()))} className={btn.ghost}>Today</button>
                  <button type="button" aria-label="Previous month" onClick={() => setMonth(m => addMonths(m, -1))} className={btn.ghost}><FiChevronLeft className="h-4 w-4" /></button>
                  <button type="button" aria-label="Next month" onClick={() => setMonth(m => addMonths(m, 1))} className={btn.ghost}><FiChevronRight className="h-4 w-4" /></button>
                </div>
                <div className="hidden border-t border-slate-100 md:block">
                  <div className="grid grid-cols-7 bg-slate-50/60 text-xs font-medium text-slate-500">{days.slice(0, 7).map(d => <span key={d.toISOString()} className="px-2 py-2">{format(d, 'EEE')}</span>)}</div>
                  <div className="grid grid-cols-7">
                    {days.map(d => {
                      const iso = isoDay(d);
                      return (
                        <div key={iso} className={`min-h-[96px] min-w-0 space-y-1 border-r border-t border-slate-100 p-1.5 ${isSameMonth(d, month) ? '' : 'bg-slate-50/70 text-slate-400'}`}>
                          <span className={`inline-grid h-6 min-w-[24px] place-items-center rounded-full px-1 text-xs tabular-nums ${iso === today ? 'bg-slate-900 font-semibold text-white' : ''}`}>{d.getDate()}</span>
                          {events.filter(e => e.date === iso).map(renderEvent)}
                        </div>
                      );
                    })}
                  </div>
                </div>
                <div className="space-y-2 border-t border-slate-100 p-4 md:hidden">
                  {inMonth.map(e => <div key={`${e.r.id}-${e.kind}`} className="flex gap-3"><span className="w-12 shrink-0 pt-1 text-xs font-medium text-slate-500">{format(parseISO(e.date), 'MMM d')}</span>{renderEvent(e)}</div>)}
                </div>
                {inMonth.length === 0 && <p className="border-t border-slate-100 px-4 py-3 text-sm text-slate-500">Nothing scheduled in {format(month, 'MMMM')}.</p>}
              </Card>
            ) : shown.length === 0 ? <Card><EmptyState icon={<FiCalendar className="h-5 w-5" />} title="No reviews here" description="Add a review, or change the filters." /></Card> : (
              <Card className="overflow-hidden"><div className="overflow-x-auto">
                <table className="w-full min-w-[900px] text-left text-sm">
                  <thead><tr className="border-b border-slate-100 bg-slate-50/60 text-xs text-slate-500">{['Retailer', 'Category', 'Submission', 'Meeting', 'Store reset', 'Brands', 'Stage'].map(h => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {shown.map(({ r, stage }) => (
                      <tr key={r.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3"><span className="flex items-center gap-2.5 font-medium text-slate-900"><BrandAvatar name={r.retailer} size={32} />{r.retailer}</span></td>
                        <td className="px-4 py-3">{r.row ? <Link href={rowHref(r.row)} className="font-medium text-blue-700 hover:underline">From the scorecard</Link> : <button type="button" onClick={() => open(r)} className="text-left font-medium text-blue-700 hover:underline">{r.category}</button>}</td>
                        <td className="whitespace-nowrap px-4 py-3 text-slate-700">{day(r.submission)}{r.submitted && <span className="block text-xs text-emerald-700">Submitted</span>}</td>
                        <td className="whitespace-nowrap px-4 py-3 text-slate-700">{day(r.meeting)}</td>
                        <td className="whitespace-nowrap px-4 py-3 text-slate-700">{day(r.reset)}</td>
                        <td className="px-4 py-3 text-slate-700">{r.scorecardIds.map(id => brandName.get(id)).filter(Boolean).join(', ') || '–'}</td>
                        <td className="px-4 py-3"><span className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ${STAGE_STYLE[stage]}`}>{stage}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div></Card>
            )}
          </>
        )}
      </main>
      <Drawer open={!!editing} onClose={close} title={!canEdit ? 'Category review' : editing?.id ? 'Edit category review' : 'New category review'} width={520}>
        {editing && <ReviewForm key={editing.id ?? 'new'} id={editing.id} initial={editing.form} brands={brands} chains={chains} readOnly={!canEdit} onDone={() => { setEditing(null); load(); }} />}
      </Drawer>
    </div>
  );
}

function ReviewForm({ id, initial, brands, chains, readOnly, onDone }: { id: string | null; initial: Form; brands: BrandOption[]; chains: string[]; readOnly: boolean; onDone: () => void }) {
  const [form, setForm] = useState(initial);
  const set = (patch: Partial<Form>) => setForm(f => ({ ...f, ...patch }));
  const label = 'mb-1 block text-xs font-medium text-slate-500';
  return (
    <RecordForm url="/api/admin/category-reviews" id={id} noun="review" body={form} onDone={onDone} readOnly={readOnly}>
      <label className="block"><span className={label}>Retailer</span><input required list="review-chains" maxLength={200} value={form.retailer} onChange={e => set({ retailer: e.target.value })} className={FIELD} /></label>
      <datalist id="review-chains">{chains.map(c => <option key={c} value={c} />)}</datalist>
      <label className="block"><span className={label}>Category</span><input required maxLength={120} placeholder="Frozen appetizers" value={form.category} onChange={e => set({ category: e.target.value })} className={FIELD} /></label>
      <div className="grid gap-3 sm:grid-cols-3">
        {([['submission', 'Submission due'], ['meeting', 'Meeting'], ['reset', 'Store reset']] as const).map(([k, text]) => (
          <label key={k} className="block"><span className={label}>{text}</span><input type="date" value={form[k] ?? ''} onChange={e => set({ [k]: e.target.value || null })} className={FIELD} /></label>
        ))}
      </div>
      <div className="flex flex-wrap gap-x-6">
        <label className="flex min-h-[44px] items-center gap-2.5 text-sm text-slate-700"><input type="checkbox" checked={form.submitted} onChange={e => set({ submitted: e.target.checked })} className="h-4 w-4" />Submitted</label>
        <label className="flex min-h-[44px] items-center gap-2.5 text-sm text-slate-700"><input type="checkbox" checked={form.done} onChange={e => set({ done: e.target.checked })} className="h-4 w-4" />Finished</label>
      </div>
      <fieldset><legend className={label}>Brands</legend>
        <div className="flex flex-wrap gap-1.5">{brands.map(b => {
          const on = form.scorecardIds.includes(b.id);
          return <button key={b.id} type="button" aria-pressed={on} onClick={() => set({ scorecardIds: on ? form.scorecardIds.filter(x => x !== b.id) : [...form.scorecardIds, b.id] })} className={`min-h-[34px] rounded-full border px-3 text-xs font-medium ${on ? 'border-blue-300 bg-blue-50 text-blue-700' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}>{b.name}</button>;
        })}</div>
      </fieldset>
      <label className="block"><span className={label}>Notes</span><textarea rows={3} maxLength={5000} value={form.notes} onChange={e => set({ notes: e.target.value })} className={`${FIELD} !h-auto py-2`} /></label>
    </RecordForm>
  );
}

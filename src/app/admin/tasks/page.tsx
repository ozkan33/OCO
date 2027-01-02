'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { toast } from 'sonner';
import { FiCheckSquare, FiMessageSquare, FiPlus, FiSearch, FiTrash2, FiX } from 'react-icons/fi';
import AdminHeader from '@/components/admin/AdminHeader';
import BrandAvatar from '@/components/admin/BrandAvatar';
import { Card, Drawer, EmptyState, FilterChip, PageHeader, Segmented, btn } from '@/components/ui/kit';
import { chainKey } from '../../../../lib/chainKey';
import { OPEN_TASK_EVENT, TASK_CATEGORIES, TASK_PRIORITIES, type Priority, type Task, type TaskListResponse, type TaskUpdate } from '../../../../lib/taskTypes';

type Status = 'In Progress' | 'Past Due' | 'Completed';
type StatusFilter = Status | 'All';
type Option = { value: string; label: string };
type Draft = {
  title: string; description: string; scorecardId: string; customerKey: string; category: string; priority: Priority; deadline: string;
  deliverables: { title: string; assigneeId: string }[];
};

const FIELD = 'w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100';
const EMPTY: Draft = { title: '', description: '', scorecardId: '', customerKey: '', category: 'Other', priority: 'Medium', deadline: '', deliverables: [{ title: '', assigneeId: '' }] };
const PRIORITY_CLASS: Record<Priority, string> = { High: 'bg-rose-50 text-rose-700', Medium: 'bg-amber-50 text-amber-700', Low: 'bg-slate-100 text-slate-600' };

function statusOf(t: Task): Status {
  if (t.done) return 'Completed';
  return t.deadline && t.deadline < format(new Date(), 'yyyy-MM-dd') ? 'Past Due' : 'In Progress';
}

const initials = (name: string) => name.split(/\s+/).filter(Boolean).map(p => p[0]).slice(0, 2).join('').toUpperCase() || '?';

async function call(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || 'Something went wrong');
  return data;
}

function Select({ label, value, onChange, options, empty, className = '' }: { label: string; value: string; onChange: (v: string) => void; options: Option[]; empty?: string; className?: string }) {
  return (
    <select aria-label={label} value={value} onChange={e => onChange(e.target.value)} className={`${FIELD} h-10 ${className}`}>
      {empty !== undefined && <option value="">{empty}</option>}
      {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

function Labelled({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block"><span className="mb-1 block text-xs font-medium text-slate-500">{label}</span>{children}</label>;
}

const plain = (values: readonly string[]): Option[] => values.map(v => ({ value: v, label: v }));

export default function TasksPage() {
  const [data, setData] = useState<TaskListResponse | null>(null);
  const [problem, setProblem] = useState<'setup' | 'failed' | null>(null);
  const [brands, setBrands] = useState<Option[]>([]);
  const [customers, setCustomers] = useState<Option[]>([]);
  const [status, setStatus] = useState<StatusFilter>('In Progress');
  const [brand, setBrand] = useState('');
  const [customer, setCustomer] = useState('');
  const [category, setCategory] = useState('');
  const [mine, setMine] = useState<'all' | 'assigned' | 'created'>('all');
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/tasks', { credentials: 'include' });
      const body = await res.json();
      if (!res.ok) { setProblem(body?.setupRequired ? 'setup' : 'failed'); return null; }
      setData(body);
      setProblem(null);
      return body as TaskListResponse;
    } catch {
      setProblem('failed');
      return null;
    }
  }, []);

  const openTask = useCallback(async (id: string) => {
    const fresh = await load();
    if (!fresh) return;
    if (fresh.tasks.some(t => t.id === id)) { setDraft(null); setOpenId(id); }
    else toast.error('That task was deleted or is no longer assigned to you');
  }, [load]);

  useEffect(() => {
    const onOpen = (e: Event) => openTask((e as CustomEvent<string>).detail);
    window.addEventListener(OPEN_TASK_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_TASK_EVENT, onOpen);
  }, [openTask]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const linked = params.get('task');
    if (linked) { openTask(linked); window.history.replaceState(null, '', '/admin/tasks'); } else load();
    fetch('/api/scorecards', { credentials: 'include' }).then(r => (r.ok ? r.json() : [])).catch(() => []).then((list: any[]) => {
      if (!Array.isArray(list)) return;
      const byKey = new Map<string, string>();
      for (const sc of list) for (const r of sc.data?.rows ?? []) {
        const k = r?.name ? chainKey(String(r.name)) : '';
        if (k && !byKey.has(k)) byKey.set(k, String(r.name).trim());
      }
      const byLabel = (a: Option, b: Option) => a.label.localeCompare(b.label);
      setBrands(list.map(sc => ({ value: sc.id, label: sc.title || 'Untitled' })).sort(byLabel));
      setCustomers([...byKey].map(([value, label]) => ({ value, label })).sort(byLabel));
    });
    if (params.get('new')) {
      setDraft({ ...EMPTY, customerKey: params.get('customer') ?? '' });
      window.history.replaceState(null, '', '/admin/tasks');
    }
  }, [load, openTask]);

  const act = async (fn: () => Promise<unknown>) => {
    try { await fn(); await load(); return true; } catch (e) { toast.error((e as Error).message); return false; }
  };

  const people = data?.people ?? {};
  const scoped = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data?.tasks ?? []).filter(t =>
      (!brand || t.scorecardId === brand) && (!customer || t.customerKey === customer) && (!category || t.category === category) &&
      (mine === 'all' || (mine === 'created' ? t.createdBy === data?.me : t.deliverables.some(d => d.assigneeId === data?.me))) &&
      (!q || t.title.toLowerCase().includes(q) || `#${t.number}`.includes(q) || t.deliverables.some(d => d.assigneeId && data?.people[d.assigneeId]?.toLowerCase().includes(q))));
  }, [data, brand, customer, category, mine, query]);
  const shown = scoped.filter(t => status === 'All' || statusOf(t) === status);
  const count = (s: Status) => scoped.filter(t => statusOf(t) === s).length;
  const open = data?.tasks.find(t => t.id === openId) ?? null;

  const save = async () => {
    if (!draft) return;
    setSaving(true);
    const ok = await act(() => call('/api/tasks', 'POST', {
      title: draft.title, description: draft.description, category: draft.category, priority: draft.priority,
      scorecardId: draft.scorecardId || null, customerKey: draft.customerKey || null,
      customer: customers.find(c => c.value === draft.customerKey)?.label ?? null, deadline: draft.deadline || null,
      // An assignee without their own wording gets the task title as the deliverable.
      deliverables: draft.deliverables.filter(d => d.title.trim() || d.assigneeId).map(d => ({ title: d.title.trim() || draft.title.trim(), assigneeId: d.assigneeId || null, priority: draft.priority })),
    }));
    setSaving(false);
    if (ok) { setDraft(null); setStatus('In Progress'); toast.success('Task created'); }
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <AdminHeader />
      <main className="mx-auto max-w-[1400px] space-y-5 px-4 py-6 sm:px-8 sm:py-8">
        <PageHeader
          title="Tasks"
          description="Work for the team, by brand and retailer. Clients can't see tasks."
          actions={data ? <button type="button" onClick={() => setDraft(EMPTY)} className={btn.primary}><FiPlus className="h-4 w-4" />Add task</button> : undefined}
        />

        {problem ? (
          <Card><EmptyState icon={<FiCheckSquare className="h-5 w-5" />} title={problem === 'setup' ? "Tasks isn't switched on yet" : "Couldn't load tasks"} description={problem === 'setup' ? 'The database update for Tasks (20261230_tasks.sql) still has to be run.' : 'Reload the page to try again.'} /></Card>
        ) : !data ? (
          <div className="space-y-3">{Array.from({ length: 5 }).map((_, i) => <div key={i} className="h-24 animate-pulse rounded-2xl bg-slate-100" />)}</div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2 lg:grid-cols-5">
              <label className="relative col-span-2 block lg:col-span-1">
                <FiSearch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input aria-label="Search tasks" placeholder="Title, #ID or assignee" value={query} onChange={e => setQuery(e.target.value)} className={`${FIELD} h-10 !pl-9`} />
              </label>
              <Select label="Brand" empty="All brands" value={brand} onChange={setBrand} options={brands} />
              <Select label="Customer" empty="All customers" value={customer} onChange={setCustomer} options={customers} />
              <Select label="Category" empty="All categories" value={category} onChange={setCategory} options={plain(TASK_CATEGORIES)} />
              <Select label="Whose tasks" value={mine} onChange={v => setMine(v as typeof mine)} options={[{ value: 'all', label: data.seesAll ? "Everyone's tasks" : 'All my tasks' }, { value: 'assigned', label: 'Assigned to me' }, { value: 'created', label: 'Created by me' }]} />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="max-w-full overflow-x-auto">
                <Segmented<StatusFilter> value={status} onChange={setStatus} options={[
                  { value: 'In Progress', label: 'In progress', count: count('In Progress') },
                  { value: 'Past Due', label: 'Past due', count: count('Past Due') },
                  { value: 'Completed', label: 'Completed', count: count('Completed') },
                  { value: 'All', label: 'All', count: scoped.length },
                ]} />
              </div>
              {status !== 'All' && <FilterChip label={`Status: ${status}`} onClear={() => setStatus('All')} />}
            </div>

            {shown.length === 0 ? (
              <Card><EmptyState icon={<FiCheckSquare className="h-5 w-5" />} title={data.tasks.length ? 'No tasks match these filters' : 'No tasks yet'} description={data.tasks.length ? 'Clear a filter to see more.' : data.seesAll ? 'Add the first one and assign it to your team.' : 'Tasks you create or are assigned will appear here.'} /></Card>
            ) : (
              <ul className="space-y-3">
                {shown.map(t => {
                  const done = t.deliverables.filter(d => d.done).length;
                  const assignees = [...new Set(t.deliverables.map(d => d.assigneeId).filter((x): x is string => !!x))];
                  const st = statusOf(t);
                  return (
                    <li key={t.id}>
                      <button type="button" onClick={() => setOpenId(t.id)} className="flex w-full items-center gap-4 rounded-2xl border border-slate-200/80 bg-white p-4 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-shadow hover:shadow-md">
                        <BrandAvatar name={t.brand ?? t.customer ?? t.title} size={44} />
                        <span className="min-w-0 flex-1">
                          <span className={`block text-[15px] font-semibold ${t.done ? 'text-slate-500 line-through' : 'text-slate-900'}`}>{t.title}</span>
                          <span className="mt-0.5 block truncate text-xs text-slate-500">#{t.number} · {[t.category, t.brand, t.customer].filter(Boolean).join(' · ')}</span>
                          <span className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                            {t.deliverables.length > 0 && (
                              <span className="flex items-center gap-2">
                                <span className="h-1.5 w-24 overflow-hidden rounded-full bg-slate-100"><span className="block h-full rounded-full bg-emerald-500" style={{ width: `${(done / t.deliverables.length) * 100}%` }} /></span>
                                {done} of {t.deliverables.length} done
                              </span>
                            )}
                            <span className="flex items-center gap-1"><FiMessageSquare className="h-3.5 w-3.5" />{t.updateCount}</span>
                          </span>
                        </span>
                        <span className="hidden -space-x-2 sm:flex">
                          {assignees.slice(0, 4).map(id => <span key={id} title={people[id]} className="grid h-8 w-8 place-items-center rounded-full bg-blue-50 text-[11px] font-semibold text-blue-700 ring-2 ring-white">{initials(people[id] ?? '')}</span>)}
                          {assignees.length > 4 && <span className="grid h-8 w-8 place-items-center rounded-full bg-slate-100 text-[11px] font-semibold text-slate-600 ring-2 ring-white">+{assignees.length - 4}</span>}
                        </span>
                        <span className="w-20 shrink-0 text-right">
                          <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-medium ${PRIORITY_CLASS[t.priority]}`}>{t.priority}</span>
                          <span className={`mt-1.5 block text-xs font-medium ${st === 'Past Due' ? 'text-rose-600' : 'text-slate-500'}`}>{st === 'Past Due' ? 'Past due' : t.deadline ? `Due ${format(parseISO(t.deadline), 'MMM d')}` : 'No deadline'}</span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </main>

      <Drawer open={!!draft && !!data} onClose={() => setDraft(null)} title="New task" width={520}>
        {draft && data && (
          <form className="space-y-4" onSubmit={e => { e.preventDefault(); save(); }}>
            <Labelled label="Title"><input required maxLength={300} value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} className={`${FIELD} h-10`} /></Labelled>
            <Labelled label="Description"><textarea rows={4} maxLength={10000} value={draft.description} onChange={e => setDraft({ ...draft, description: e.target.value })} className={`${FIELD} py-2.5`} /></Labelled>
            <div className="grid grid-cols-2 gap-3">
              <Labelled label="Brand"><Select label="Brand" empty="No brand" value={draft.scorecardId} onChange={v => setDraft({ ...draft, scorecardId: v })} options={brands} /></Labelled>
              <Labelled label="Customer"><Select label="Customer" empty="No customer" value={draft.customerKey} onChange={v => setDraft({ ...draft, customerKey: v })} options={customers} /></Labelled>
              <Labelled label="Category"><Select label="Category" value={draft.category} onChange={v => setDraft({ ...draft, category: v })} options={plain(TASK_CATEGORIES)} /></Labelled>
              <Labelled label="Priority"><Select label="Priority" value={draft.priority} onChange={v => setDraft({ ...draft, priority: v as Priority })} options={plain(TASK_PRIORITIES)} /></Labelled>
              <Labelled label="Deadline"><input type="date" value={draft.deadline} onChange={e => setDraft({ ...draft, deadline: e.target.value })} className={`${FIELD} h-10`} /></Labelled>
            </div>
            <fieldset>
              <legend className="text-sm font-semibold text-slate-900">Who does what</legend>
              <p className="mb-2 text-xs text-slate-500">One line per person. Leave the wording blank to use the task title.</p>
              <div className="space-y-2">
                {draft.deliverables.map((d, i) => {
                  const edit = (patch: Partial<typeof d>) => setDraft({ ...draft, deliverables: draft.deliverables.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
                  return (
                    <div key={i} className="flex gap-2">
                      <Select label="Assignee" empty="Unassigned" value={d.assigneeId} onChange={v => edit({ assigneeId: v })} options={data.team.map(p => ({ value: p.id, label: p.name }))} className="!w-40 shrink-0" />
                      <input aria-label="Deliverable" placeholder="Their part" maxLength={300} value={d.title} onChange={e => edit({ title: e.target.value })} className={`${FIELD} h-10 min-w-0`} />
                      <button type="button" aria-label="Remove line" onClick={() => setDraft({ ...draft, deliverables: draft.deliverables.filter((_, j) => j !== i) })} className="grid h-10 w-9 shrink-0 place-items-center rounded-lg text-slate-400 hover:bg-slate-100"><FiX className="h-4 w-4" /></button>
                    </div>
                  );
                })}
              </div>
              <button type="button" onClick={() => setDraft({ ...draft, deliverables: [...draft.deliverables, { title: '', assigneeId: '' }] })} className={`${btn.ghost} mt-2`}><FiPlus className="h-4 w-4" />Add person</button>
            </fieldset>
            <button type="submit" disabled={saving || !draft.title.trim()} className={`${btn.primary} w-full justify-center`}>{saving ? 'Creating…' : 'Create task'}</button>
          </form>
        )}
      </Drawer>

      <Drawer open={!!open} onClose={() => setOpenId(null)} title={open?.title ?? ''} subtitle={open ? `#${open.number} · ${statusOf(open)}` : undefined} width={560}>
        {open && data && <TaskDetail key={open.id} task={open} data={data} brands={brands} customers={customers} act={act} onDeleted={() => setOpenId(null)} />}
      </Drawer>
    </div>
  );
}

function TaskDetail({ task, data, brands, customers, act, onDeleted }: {
  task: Task; data: TaskListResponse; brands: Option[]; customers: Option[]; act: (fn: () => Promise<unknown>) => Promise<boolean>; onDeleted: () => void;
}) {
  const url = `/api/tasks/${task.id}`;
  const [tab, setTab] = useState<'details' | 'updates'>('details');
  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description);
  const [updates, setUpdates] = useState<TaskUpdate[] | null>(null);
  const [body, setBody] = useState('');
  const [adding, setAdding] = useState({ title: '', assigneeId: '' });
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const loadUpdates = useCallback(() => call(`${url}/updates`, 'GET').then(d => setUpdates(d.updates)).catch(e => { setUpdates([]); toast.error(e.message); }), [url]);
  useEffect(() => { if (tab === 'updates') loadUpdates(); }, [tab, loadUpdates, task.updateCount]);

  const patch = (fields: Record<string, unknown>) => act(() => call(url, 'PATCH', fields));
  const once = async (fn: () => Promise<unknown>) => { setBusy(true); await fn(); setBusy(false); };
  const done = task.deliverables.filter(d => d.done).length;
  const textChanged = title.trim() !== task.title || description !== task.description;
  // Keep a brand or retailer that has since left the scorecards selectable.
  const withCurrent = (options: Option[], value: string | null, label: string | null) =>
    value && !options.some(o => o.value === value) ? [{ value, label: label ?? value }, ...options] : options;

  return (
    <div className="space-y-5">
      <Segmented value={tab} onChange={setTab} options={[{ value: 'details', label: 'Details' }, { value: 'updates', label: 'Updates', count: task.updateCount }]} />

      {tab === 'details' ? (
        <>
          {task.canEdit ? (
            <div className="space-y-3">
              <Labelled label="Title"><input value={title} maxLength={300} onChange={e => setTitle(e.target.value)} className={`${FIELD} h-10`} /></Labelled>
              <Labelled label="Description"><textarea rows={4} value={description} maxLength={10000} onChange={e => setDescription(e.target.value)} className={`${FIELD} py-2.5`} /></Labelled>
              {textChanged && <button type="button" disabled={busy || !title.trim()} onClick={() => once(() => patch({ title, description }))} className={btn.primary}>Save changes</button>}
            </div>
          ) : task.description && <p className="whitespace-pre-wrap text-sm text-slate-700">{task.description}</p>}

          <section>
            <h3 className="text-sm font-semibold text-slate-900">Deliverables <span className="font-normal text-slate-500">{done} of {task.deliverables.length} done</span></h3>
            <ul className="mt-2 divide-y divide-slate-100">
              {task.deliverables.map(d => (
                <li key={d.id} className="flex items-center gap-3 py-2.5">
                  <input type="checkbox" checked={d.done} disabled={busy || (!task.canEdit && d.assigneeId !== data.me)} aria-label={`${d.title} done`}
                    onChange={e => { const next = e.target.checked; once(() => act(() => call(`${url}/deliverables`, 'PATCH', { id: d.id, done: next }))); }} className="h-5 w-5 shrink-0 accent-emerald-600" />
                  <span className="min-w-0 flex-1">
                    <span className={`block text-sm ${d.done ? 'text-slate-400 line-through' : 'text-slate-900'}`}>{d.title}</span>
                    <span className="block text-xs text-slate-500">{d.assigneeId ? data.people[d.assigneeId] ?? 'Former team member' : 'Unassigned'}</span>
                  </span>
                  {task.canEdit && <button type="button" aria-label={`Remove ${d.title}`} disabled={busy} onClick={() => once(() => act(() => call(`${url}/deliverables`, 'DELETE', { id: d.id })))} className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100"><FiX className="h-4 w-4" /></button>}
                </li>
              ))}
            </ul>
            {task.canEdit && (
              <form className="mt-2 flex gap-2" onSubmit={e => { e.preventDefault(); once(async () => { if (await act(() => call(`${url}/deliverables`, 'POST', { title: adding.title, assigneeId: adding.assigneeId || null }))) setAdding({ title: '', assigneeId: '' }); }); }}>
                <Select label="Assignee" empty="Unassigned" value={adding.assigneeId} onChange={v => setAdding({ ...adding, assigneeId: v })} options={data.team.map(p => ({ value: p.id, label: p.name }))} className="!w-36 shrink-0" />
                <input aria-label="New deliverable" placeholder="Add a deliverable" maxLength={300} value={adding.title} onChange={e => setAdding({ ...adding, title: e.target.value })} className={`${FIELD} h-10 min-w-0`} />
                <button type="submit" disabled={busy || !adding.title.trim()} className={btn.secondary}>Add</button>
              </form>
            )}
          </section>

          <fieldset disabled={!task.canEdit || busy} className={`grid grid-cols-2 gap-3 border-t border-slate-100 pt-4 ${task.canEdit ? '' : '[&_input]:bg-slate-100 [&_input]:text-slate-500 [&_select]:bg-slate-100 [&_select]:text-slate-500'}`}>
            <Labelled label="Status"><Select label="Status" value={task.done ? 'done' : 'open'} onChange={v => once(() => patch({ done: v === 'done' }))} options={[{ value: 'open', label: statusOf({ ...task, done: false }) }, { value: 'done', label: 'Completed' }]} /></Labelled>
            <Labelled label="Priority"><Select label="Priority" value={task.priority} onChange={v => once(() => patch({ priority: v }))} options={plain(TASK_PRIORITIES)} /></Labelled>
            <Labelled label="Deadline"><input type="date" key={task.deadline} defaultValue={task.deadline ?? ''} onBlur={e => { const v = e.target.value || null; if (v !== task.deadline) once(() => patch({ deadline: v })); }} className={`${FIELD} h-10`} /></Labelled>
            <Labelled label="Category"><Select label="Category" value={task.category} onChange={v => once(() => patch({ category: v }))} options={plain(TASK_CATEGORIES)} /></Labelled>
            <Labelled label="Brand"><Select label="Brand" empty="No brand" value={task.scorecardId ?? ''} onChange={v => once(() => patch({ scorecardId: v || null }))} options={withCurrent(brands, task.scorecardId, task.brand)} /></Labelled>
            <Labelled label="Customer"><Select label="Customer" empty="No customer" value={task.customerKey ?? ''} onChange={v => once(() => patch({ customerKey: v || null, customer: customers.find(c => c.value === v)?.label ?? null }))} options={withCurrent(customers, task.customerKey, task.customer)} /></Labelled>
          </fieldset>

          <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-4 text-xs text-slate-500">
            <span>Created by {task.createdBy ? data.people[task.createdBy] ?? 'a former team member' : 'a former team member'} · {format(parseISO(task.createdAt), 'MMM d, yyyy')}</span>
            {task.canDelete && (confirming ? (
              <span className="flex items-center gap-1">
                <button type="button" onClick={() => setConfirming(false)} className={btn.ghost}>Keep</button>
                <button type="button" disabled={busy} onClick={() => once(async () => { if (await act(() => call(url, 'DELETE'))) { toast.success('Task deleted'); onDeleted(); } })} className="rounded-lg bg-rose-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-rose-700">Delete for good</button>
              </span>
            ) : <button type="button" onClick={() => setConfirming(true)} className={btn.ghost}><FiTrash2 className="h-4 w-4" />Delete</button>)}
          </div>
        </>
      ) : (
        <>
          <form onSubmit={e => { e.preventDefault(); once(async () => { if (await act(() => call(`${url}/updates`, 'POST', { body }))) { setBody(''); await loadUpdates(); } }); }}>
            <textarea aria-label="Update" rows={3} maxLength={5000} value={body} onChange={e => setBody(e.target.value)} placeholder="What changed?" className={`${FIELD} py-2.5`} />
            <button type="submit" disabled={busy || !body.trim()} className={`${btn.primary} mt-2`}>Post update</button>
          </form>
          {!updates ? <div className="h-20 animate-pulse rounded-xl bg-slate-100" /> : updates.length === 0 ? <EmptyState title="No updates yet" /> : (
            <ul className="space-y-4">
              {updates.map(u => (
                <li key={u.id} className="flex gap-3">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-blue-50 text-[11px] font-semibold text-blue-700">{initials(u.author)}</span>
                  <div className="min-w-0"><p className="text-xs text-slate-500"><span className="font-semibold text-slate-900">{u.author}</span> · {format(parseISO(u.at), 'MMM d, h:mm a')}</p><p className="mt-0.5 whitespace-pre-wrap break-words text-sm text-slate-700">{u.body}</p></div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useParams } from 'next/navigation';
import { format, parseISO } from 'date-fns';
import { toast } from 'sonner';
import { FiArrowLeft, FiCamera, FiDownload, FiEdit2, FiExternalLink, FiFile, FiImage, FiPlus, FiTag, FiTrash2, FiUpload } from 'react-icons/fi';
import AdminHeader from '@/components/admin/AdminHeader';
import BrandNews from '@/components/admin/BrandNews';
import BrandAvatar from '@/components/admin/BrandAvatar';
import PhotoLightbox from '@/components/admin/PhotoLightbox';
import PlacementDrawer from '@/components/admin/PlacementDrawer';
import ProductForm, { FIELD, sendJson, toForm, type ProductDraft } from '@/components/admin/ProductForm';
import { Card, Drawer, EmptyState, Segmented, btn } from '@/components/ui/kit';
import { SCORECARD_SYSTEM_KEYS } from '../../../../../lib/chainKey';
import { brandPlacement, type PlacementEntry } from '../../../../../lib/distributors';
import { FILE_TYPES, MAX_FILE_MB, uploadBrandFile, type BrandPageData, type BrandProfile } from '../../../../../lib/brandPage';
import type { Product } from '../../../../../lib/productSheet';

const AdminDataGrid = dynamic(() => import('@/components/admin/AdminDataGrid'), { ssr: false, loading: () => <div className="m-6 h-96 animate-pulse rounded-2xl bg-slate-100" /> });

type Tab = 'overview' | 'scorecard';
type Sort = 'recent' | 'listed' | 'name';
const SHOWN = 8;
const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;
const fileSize = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

function Section({ title, count, action, children }: { title: string; count?: number; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="flex min-h-[38px] flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold tracking-tight text-slate-900">{title}{count !== undefined && <span className="ml-2 text-sm font-normal tabular-nums text-slate-400">{count}</span>}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export default function BrandPage() {
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<BrandPageData | null>(null);
  const [error, setError] = useState<'missing' | 'failed' | null>(null);
  const [role, setRole] = useState<string | null>(null);
  const [wantedTab, setTab] = useState<Tab>('overview');
  const [isPhone, setIsPhone] = useState(false);
  const [editingProfile, setEditingProfile] = useState(false);
  const [product, setProduct] = useState<ProductDraft | null>(null);
  const [showHidden, setShowHidden] = useState(false);
  const [open, setOpen] = useState<{ kind: 'retailer' | 'distributor'; key: string } | null>(null);
  const [photo, setPhoto] = useState<{ src: string; alt: string } | null>(null);
  const tab = data?.canEdit ? wantedTab : 'overview';
  const flushRef = useRef<(() => Promise<void>) | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/admin/brands/${encodeURIComponent(id)}`, { credentials: 'include' });
      if (!res.ok) { setError(res.status === 404 ? 'missing' : 'failed'); return; }
      setData(await res.json());
      setError(null);
    } catch { setError('failed'); }
  }, [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    fetch('/api/auth/me', { credentials: 'include' }).then(r => (r.ok ? r.json() : null)).then(d => setRole(d?.user?.role ?? null)).catch(() => {});
    if (new URLSearchParams(window.location.search).get('tab') === 'scorecard') setTab('scorecard');
    const check = () => setIsPhone(window.innerWidth < 640);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  const changeTab = async (next: Tab) => {
    if (next === tab) return;
    // The grid saves on a delay, so finish that before it goes away.
    if (tab === 'scorecard') { await flushRef.current?.().catch(() => {}); load(); }
    setTab(next);
    window.history.replaceState(null, '', next === 'scorecard' ? '?tab=scorecard' : window.location.pathname);
  };

  const closeProfile = useCallback(() => setEditingProfile(false), []);
  const closeProduct = useCallback(() => setProduct(null), []);
  const closePlacement = useCallback(() => setOpen(null), []);

  const placement = useMemo(() => (data ? brandPlacement(data.scorecard, data.distributors) : null), [data]);
  const items = useMemo(() => (data?.scorecard.data.columns ?? []).filter((c: any) => c.key && !SCORECARD_SYSTEM_KEYS.has(c.key)).map((c: any) => ({ key: String(c.key), name: String(c.name ?? c.key).trim() })), [data]);
  const entry = open && placement ? placement[open.kind === 'retailer' ? 'retailers' : 'distributors'].find(e => e.key === open.key) : undefined;

  if (error || !data || !placement) {
    return (
      <div className="min-h-screen bg-slate-50">
        <AdminHeader />
        <main className="mx-auto max-w-[1400px] px-4 py-6 sm:px-8 sm:py-8">
          {error ? (
            <Card><EmptyState icon={<FiTag className="h-5 w-5" />} title={error === 'missing' ? 'Brand not found' : "Couldn't load this brand"} description={error === 'missing' ? 'Its scorecard may have been deleted.' : 'Reload the page to try again.'} action={<Link href="/admin/brands" className={btn.secondary}>All brands</Link>} /></Card>
          ) : <div className="h-80 animate-pulse rounded-2xl bg-slate-100" />}
        </main>
      </div>
    );
  }

  const { profile, isAdmin, canEdit, setupRequired } = data;
  const hidden = data.products.filter(p => !p.active);
  const products = showHidden ? data.products : data.products.filter(p => p.active);
  const withoutDetails = items.filter(i => !data.products.some(p => p.columnKey === i.key));
  const hasProfile = profile.about || profile.story || profile.mission;
  const editProduct = (p: Product) => setProduct(toForm(p));

  return (
    <div className="min-h-screen bg-slate-50">
      <AdminHeader />
      <main className={tab === 'scorecard' ? '' : 'mx-auto max-w-[1400px] space-y-8 px-4 py-6 sm:px-8 sm:py-8'}>
        <div className={tab === 'scorecard' ? 'px-4 py-3 sm:px-6' : 'space-y-4'}>
          {tab === 'overview' && <Link href="/admin/brands" className={`${btn.ghost} -ml-2.5`}><FiArrowLeft className="h-4 w-4" />All brands</Link>}
          <div className="flex flex-wrap items-center gap-4">
            <BrandAvatar name={data.name} size={tab === 'scorecard' ? 44 : 80} />
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-2xl font-semibold tracking-tight text-slate-900">{data.name}</h1>
              {tab === 'overview' && (
                <p className="mt-1 text-sm text-slate-500">
                  {plural(placement.retailers.filter(r => r.listed).length, 'retailer')} and {plural(placement.distributors.filter(d => d.listed).length, 'distributor')} carrying it
                  {profile.website && <> · <a href={profile.website} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline">Website<FiExternalLink className="h-3.5 w-3.5" /></a></>}
                </p>
              )}
            </div>
            {canEdit && <Segmented<Tab> value={tab} onChange={changeTab} options={[{ value: 'overview', label: 'Overview' }, { value: 'scorecard', label: 'Scorecard' }]} />}
          </div>
        </div>

        {tab === 'scorecard' ? (
          isPhone ? <div className="px-4"><Card><EmptyState title="Scorecards need a bigger screen" description="Open this brand on a tablet or computer to edit its scorecard." /></Card></div>
            : role && <AdminDataGrid key={id} userRole={role} lockedScorecardId={id} flushRef={flushRef} />
        ) : (
          <>
            {setupRequired && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">Brand info, attachments and product photos can&apos;t be saved yet. Their database tables still have to be added.</p>}

            <Section title="About the brand" action={canEdit && !setupRequired && <button type="button" onClick={() => setEditingProfile(true)} className={btn.secondary}><FiEdit2 className="h-4 w-4" />Edit</button>}>
              <Card className="p-5">
                {hasProfile ? (
                  <div className="grid gap-6 lg:grid-cols-3">
                    {([['The product', profile.about], ['Story', profile.story], ['Mission', profile.mission]] as const).filter(([, v]) => v).map(([label, v]) => (
                      <div key={label}><h3 className="text-xs font-medium text-slate-500">{label}</h3><p className="mt-1.5 whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-700">{v}</p></div>
                    ))}
                  </div>
                ) : <p className="text-sm text-slate-500">No story, mission or product summary yet.</p>}
              </Card>
            </Section>

            <BrandNews id={id} name={data.name} canPost={canEdit && !setupRequired} />

            <Section title="Products" count={data.products.filter(p => p.active).length} action={(
              <div className="flex flex-wrap items-center gap-2">
                {hidden.length > 0 && <button type="button" onClick={() => setShowHidden(v => !v)} className={btn.ghost}>{showHidden ? 'Hide unavailable' : `Show ${hidden.length} unavailable`}</button>}
                {isAdmin && <button type="button" onClick={() => setProduct(toForm(null, { scorecardId: id }))} className={btn.primary}><FiPlus className="h-4 w-4" />Add product</button>}
              </div>
            )}>
              {products.length > 0 && (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {products.map(p => {
                    const src = p.photoPath ? data.photoUrls[p.photoPath] : undefined;
                    return (
                      <Card key={p.id} className={`flex flex-col overflow-hidden ${p.active ? '' : 'opacity-70'}`}>
                        <div className="relative grid h-48 place-items-center bg-white">
                          {/* eslint-disable-next-line @next/next/no-img-element -- signed storage URL */}
                          {src ? <img src={src} alt={p.name} loading="lazy" className="absolute inset-0 h-full w-full object-contain p-4" /> : <FiImage className="h-8 w-8 text-slate-200" />}
                        </div>
                        <div className="flex flex-1 flex-col gap-2 border-t border-slate-100 p-4">
                          <p className="text-base font-semibold leading-snug text-slate-900">{p.name}</p>
                          {!!p.tags?.length && <div className="flex flex-wrap gap-1">{p.tags.map(t => <span key={t} className="rounded-full bg-blue-50 px-2 py-0.5 text-xs text-blue-700">{t}</span>)}</div>}
                          {p.description && <p className="line-clamp-3 text-sm text-slate-600">{p.description}</p>}
                          <div className="mt-auto space-y-1.5 border-t border-slate-100 pt-3 text-sm">
                            <p className="flex items-baseline justify-between"><span className="text-slate-500">SRP {canEdit && !isAdmin ? <PriceCell product={p} onSaved={load} /> : <b className="text-base font-semibold text-slate-900">{p.srp === null ? '–' : `$${p.srp.toFixed(2)}`}</b>}</span><span className="text-slate-500">{p.size}</span></p>
                            <p className="flex items-center justify-between gap-2"><span className="truncate tabular-nums text-slate-500">UPC {p.upc ?? '–'}</span><span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${p.active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>{p.active ? 'Available' : 'Unavailable'}</span></p>
                            {(p.category || isAdmin) && <p className="flex min-h-[32px] items-center justify-between"><span className="text-slate-500">{p.category}</span>{isAdmin && <button type="button" onClick={() => editProduct(p)} aria-label={`Edit ${p.name}`} className={`${btn.ghost} -mr-2.5`}><FiEdit2 className="h-3.5 w-3.5" />Edit</button>}</p>}
                          </div>
                        </div>
                      </Card>
                    );
                  })}
                </div>
              )}
              {withoutDetails.length > 0 ? (
                <Card className="p-5">
                  <p className="text-sm text-slate-600">On the scorecard, but without a UPC, price or photo yet:</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {withoutDetails.map(i => isAdmin
                      ? <button key={i.key} type="button" onClick={() => setProduct(toForm(null, { scorecardId: id, columnKey: i.key, name: i.name }))} className={btn.secondary}><FiPlus className="h-3.5 w-3.5 text-slate-400" />{i.name}</button>
                      : <span key={i.key} className="rounded-xl border border-slate-200 px-3 py-1.5 text-sm text-slate-700">{i.name}</span>)}
                  </div>
                </Card>
              ) : products.length === 0 && <Card><EmptyState title="No products yet" description="Add a product, or import them from Excel on the Products page." /></Card>}
            </Section>

            <Attachments data={data} onChanged={load} />

            <Section title="Retail and distribution">
              <div className="grid items-start gap-6 lg:grid-cols-2">
                <PlacementList title="Retailers" entries={placement.retailers} onOpen={key => setOpen({ kind: 'retailer', key })} />
                <PlacementList title="Distributors" entries={placement.distributors} onOpen={key => setOpen({ kind: 'distributor', key })} />
              </div>
            </Section>

            <Section title="Market visits" count={data.visitCount} action={data.visitCount > 0 && <Link href={`/admin/market-visits?brand=${encodeURIComponent(data.name)}`} className={btn.secondary}>See all visits</Link>}>
              {data.visits.length === 0 ? <Card><EmptyState icon={<FiCamera className="h-5 w-5" />} title="No visits yet" description="Shelf photos tagged with this brand appear here." /></Card> : (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                  {data.visits.map(v => (
                    <button key={v.id} type="button" onClick={() => setPhoto({ src: v.photoUrl, alt: v.store ?? 'Shelf photo' })} className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white text-left hover:shadow-md">
                      {/* eslint-disable-next-line @next/next/no-img-element -- signed storage URL */}
                      <img src={v.photoUrl} alt={v.store ?? 'Shelf photo'} loading="lazy" className="aspect-[4/3] w-full bg-slate-100 object-cover" />
                      <span className="block p-3"><span className="block truncate text-sm font-semibold text-slate-900">{v.store || 'Unknown store'}</span><span className="block text-xs text-slate-500">{format(parseISO(v.date.slice(0, 10)), 'MMM d, yyyy')}</span></span>
                    </button>
                  ))}
                </div>
              )}
            </Section>
          </>
        )}
      </main>

      <Drawer open={editingProfile} onClose={closeProfile} title={`About ${data.name}`} width={560}>
        {editingProfile && <ProfileForm id={id} initial={profile} onDone={() => { setEditingProfile(false); load(); }} />}
      </Drawer>
      <Drawer open={!!product} onClose={closeProduct} title={product?.id ? 'Edit product' : 'Add product'} width={520}>
        {product && <ProductForm key={product.id ?? product.form.columnKey} draft={product} photoUrl={product.form.photoPath ? data.photoUrls[product.form.photoPath] : undefined} brands={[{ id, name: data.name, items }]} onDone={() => { setProduct(null); load(); }} />}
      </Drawer>
      <Drawer open={!!entry} onClose={closePlacement} title={entry?.name ?? ''} subtitle={entry && [`${data.name} at this ${open?.kind}`, entry.region].filter(Boolean).join(' · ')} width={520}>
        {entry && open && <PlacementDrawer key={`${open.kind}-${entry.key}`} entry={entry} kind={open.kind} brandId={id} canEdit={canEdit} onChanged={load} />}
      </Drawer>
      {photo && <PhotoLightbox src={photo.src} alt={photo.alt} onClose={() => setPhoto(null)} />}
    </div>
  );
}

function PriceCell({ product, onSaved }: { product: Product; onSaved: () => void }) {
  const shown = product.srp === null ? '' : product.srp.toFixed(2);
  const [value, setValue] = useState(shown);
  useEffect(() => { setValue(shown); }, [shown]);
  const save = async () => {
    const raw = value.replace(/[$,\s]/g, '');
    const srp = raw ? Number(raw) : null;
    if (srp === product.srp) { setValue(shown); return; }
    if (srp !== null && (!Number.isFinite(srp) || srp < 0)) { toast.error('Enter the price as a number, like 4.99'); setValue(shown); return; }
    try {
      await sendJson(`/api/products/${product.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ srp }) });
      toast.success('Retail price saved');
      onSaved();
    } catch (e) { toast.error((e as Error).message); setValue(shown); }
  };
  return (
    <span className="text-base font-semibold text-slate-900">$<input aria-label={`Retail price of ${product.name}`} inputMode="decimal" maxLength={10} placeholder="–" value={value} onChange={e => setValue(e.target.value)} onBlur={save}
      onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
      className="ml-0.5 h-9 w-20 rounded-lg border border-slate-200 bg-white px-2 text-base font-semibold focus:border-blue-400 focus:outline-none" /></span>
  );
}

function PlacementList({ title, entries, onOpen }: { title: string; entries: PlacementEntry[]; onOpen: (key: string) => void }) {
  const [sort, setSort] = useState<Sort>('listed');
  const [region, setRegion] = useState('');
  const [all, setAll] = useState(false);
  const regions = [...new Set(entries.map(e => e.region).filter(Boolean))].sort();
  const sorted = entries.filter(e => !region || e.region === region).sort((a, b) =>
    (sort === 'recent' ? b.addedAt - a.addedAt : sort === 'listed' ? b.listed - a.listed : 0) || a.name.localeCompare(b.name));
  const select = 'h-9 rounded-xl border border-slate-200 bg-white px-2.5 text-sm text-slate-700';
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="mr-auto text-sm font-semibold text-slate-900">{title}<span className="ml-1.5 font-normal tabular-nums text-slate-400">{entries.length}</span></h3>
        {regions.length > 1 && <select aria-label={`${title} region`} value={region} onChange={e => setRegion(e.target.value)} className={select}><option value="">All regions</option>{regions.map(r => <option key={r}>{r}</option>)}</select>}
        {entries.length > 1 && <select aria-label={`Sort ${title.toLowerCase()}`} value={sort} onChange={e => setSort(e.target.value as Sort)} className={select}><option value="listed">Most listings</option><option value="recent">Recently added</option><option value="name">A to Z</option></select>}
      </div>
      {sorted.length === 0 ? <Card><p className="p-5 text-sm text-slate-500">None on the scorecard yet.</p></Card> : (all ? sorted : sorted.slice(0, SHOWN)).map(e => (
        <button key={e.key} type="button" onClick={() => onOpen(e.key)} className="flex w-full items-center gap-3 rounded-2xl border border-slate-200/80 bg-white p-3 text-left hover:border-blue-300 hover:shadow-sm">
          <BrandAvatar name={e.name} size={44} />
          <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-slate-900">{e.name}</span>{e.region && <span className="block text-xs text-slate-500">{e.region}</span>}</span>
          <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${e.listed ? 'bg-blue-50 text-blue-700' : 'bg-slate-100 text-slate-500'}`}>{plural(e.listed, 'listing')}</span>
        </button>
      ))}
      {sorted.length > SHOWN && <button type="button" onClick={() => setAll(v => !v)} className={btn.ghost}>{all ? 'Show fewer' : `Show all ${sorted.length}`}</button>}
    </div>
  );
}

function Attachments({ data, onChanged }: { data: BrandPageData; onChanged: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const url = `/api/admin/brands/${data.id}/files`;

  const upload = async (files: File[]) => {
    setUploading(true);
    for (const f of files) {
      try {
        const path = await uploadBrandFile(data.id, f, 'file');
        await sendJson(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: f.name, path }) });
        toast.success(`${f.name} added`);
      } catch (e) { toast.error((e as Error).message); }
    }
    setUploading(false);
    onChanged();
  };
  const remove = async (fileId: string) => {
    setConfirming(null);
    try { await sendJson(`${url}/${fileId}`, { method: 'DELETE' }); toast.success('File deleted'); onChanged(); } catch (e) { toast.error((e as Error).message); }
  };

  return (
    <Section title="Attachments" count={data.files.length} action={data.canEdit && !data.setupRequired && (
      <>
        <input ref={input} type="file" multiple accept={FILE_TYPES.map(t => `.${t}`).join(',')} aria-label="Attach files" className="hidden" onChange={e => { const f = [...(e.target.files ?? [])]; e.target.value = ''; if (f.length) upload(f); }} />
        <button type="button" disabled={uploading} onClick={() => input.current?.click()} className={btn.secondary}><FiUpload className="h-4 w-4" />{uploading ? 'Uploading…' : 'Add files'}</button>
      </>
    )}>
      <Card>
        {data.files.length === 0 ? <p className="p-5 text-sm text-slate-500">No files yet. Add sell sheets, price lists or presentations, up to {MAX_FILE_MB} MB each.</p> : (
          <ul className="divide-y divide-slate-100">
            {data.files.map(f => (
              <li key={f.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                <FiFile className="h-5 w-5 shrink-0 text-slate-400" />
                <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium text-slate-900">{f.name}</span><span className="block text-xs text-slate-500">{[fileSize(f.size), format(parseISO(f.at), 'MMM d, yyyy'), f.by].filter(Boolean).join(' · ')}</span></span>
                {confirming === f.id ? (
                  <span className="flex items-center gap-1 text-sm text-rose-800">Delete for good?
                    <button type="button" onClick={() => setConfirming(null)} className={btn.ghost}>Keep it</button>
                    <button type="button" onClick={() => remove(f.id)} className="rounded-lg bg-rose-600 px-3 py-1.5 font-medium text-white hover:bg-rose-700">Delete</button>
                  </span>
                ) : (
                  <>
                    <a href={`${url}/${f.id}`} className={btn.ghost}><FiDownload className="h-4 w-4" />Download</a>
                    {data.canEdit && <button type="button" aria-label={`Delete ${f.name}`} onClick={() => setConfirming(f.id)} className={btn.ghost}><FiTrash2 className="h-4 w-4" /></button>}
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </Section>
  );
}

function ProfileForm({ id, initial, onDone }: { id: string; initial: BrandProfile; onDone: () => void }) {
  const [form, setForm] = useState(initial);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await sendJson(`/api/admin/brands/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) });
      toast.success('Brand info saved');
      onDone();
    } catch (e) { toast.error((e as Error).message); setBusy(false); }
  };
  return (
    <form onSubmit={e => { e.preventDefault(); save(); }} className="space-y-4">
      {([['about', 'What the product is about'], ['story', 'Story'], ['mission', 'Mission']] as const).map(([key, label]) => (
        <label key={key} className="block"><span className="mb-1 block text-xs font-medium text-slate-500">{label}</span>
          <textarea rows={5} maxLength={10000} value={form[key]} onChange={e => setForm(f => ({ ...f, [key]: e.target.value }))} className={`${FIELD} !h-auto py-2`} />
        </label>
      ))}
      <label className="block"><span className="mb-1 block text-xs font-medium text-slate-500">Website</span><input maxLength={300} value={form.website} onChange={e => setForm(f => ({ ...f, website: e.target.value }))} className={FIELD} /></label>
      <button type="submit" disabled={busy} className={`${btn.primary} w-full justify-center`}>{busy ? 'Saving…' : 'Save'}</button>
    </form>
  );
}

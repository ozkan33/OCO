'use client';

import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { FiImage, FiTrash2 } from 'react-icons/fi';
import { btn } from '@/components/ui/kit';
import { caseCostOf, marginOf, type Product, type ProductBrand } from '../../../lib/productSheet';
import { PRODUCT_TAGS, uploadBrandFile } from '../../../lib/brandPage';

type Form = Record<'scorecardId' | 'columnKey' | 'name' | 'size' | 'upc' | 'sku' | 'units' | 'unitCost' | 'caseCost' | 'srp', string> & { active: boolean; description: string; category: string; tags: string[]; photoPath: string | null };
export interface ProductDraft { id: string | null; unitCost: number | null; form: Form }

export const FIELD = 'h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100';
const BLANK: Form = { scorecardId: '', columnKey: '', name: '', size: '', upc: '', sku: '', units: '', unitCost: '', caseCost: '', srp: '', active: true, description: '', category: '', tags: [], photoPath: null };
const num = (s: string) => { const t = s.replace(/[$,\s]/g, ''); return t && Number.isFinite(Number(t)) ? Number(t) : null; };
const str = (n: number | null) => (n === null ? '' : String(n));
const priceText = (n: number) => String(Math.round(n * 10000) / 10000);

export function toForm(p: Product | null, start: Partial<Form> = {}): ProductDraft {
  if (!p) return { id: null, unitCost: null, form: { ...BLANK, ...start } };
  return {
    id: p.id, unitCost: p.unitCost,
    form: {
      scorecardId: p.scorecardId, columnKey: p.columnKey ?? '', name: p.name, size: p.size, upc: p.upc ?? '', sku: p.sku ?? '', units: str(p.unitsPerCase),
      unitCost: p.unitCost === null ? '' : priceText(p.unitCost), caseCost: str(caseCostOf(p)), srp: str(p.srp), active: p.active,
      description: p.description ?? '', category: p.category ?? '', tags: p.tags ?? [], photoPath: p.photoPath ?? null,
    },
  };
}

export async function sendJson(url: string, init: RequestInit) {
  const res = await fetch(url, { credentials: 'include', ...init });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error || 'Something went wrong');
  return body;
}

function Labelled({ label, children, className = '' }: { label: string; children: React.ReactNode; className?: string }) {
  return <label className={`block ${className}`}><span className="mb-1 block text-xs font-medium text-slate-500">{label}</span>{children}</label>;
}

export default function ProductForm({ draft, brands, photoUrl, onDone }: { draft: ProductDraft; brands: ProductBrand[]; photoUrl?: string; onDone: () => void }) {
  const { id, unitCost: savedCost, form: initial } = draft;
  const [preview, setPreview] = useState(photoUrl ?? '');
  const [uploading, setUploading] = useState(false);
  const photoInput = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  // Case cost typed by the user stays exact; unit cost is worked out from it.
  const [costFrom, setCostFrom] = useState<'unit' | 'case'>('unit');
  useEffect(() => () => { if (preview.startsWith('blob:')) URL.revokeObjectURL(preview); }, [preview]);

  const choosePhoto = async (file: File) => {
    setUploading(true);
    try {
      const path = await uploadBrandFile(form.scorecardId, file, 'photo');
      set({ photoPath: path });
      setPreview(URL.createObjectURL(file));
    } catch (e) { toast.error((e as Error).message); }
    setUploading(false);
  };
  const set = (patch: Partial<Form>) => setForm(f => ({ ...f, ...patch }));

  const setCosts = (patch: Partial<Pick<Form, 'units' | 'unitCost' | 'caseCost'>>, from: 'unit' | 'case') => {
    setCostFrom(from);
    setForm(f => {
      const next = { ...f, ...patch };
      const units = num(next.units);
      if (from === 'case') {
        const c = num(next.caseCost);
        if (units) next.unitCost = c === null ? '' : priceText(c / units);
      } else {
        const u = num(next.unitCost);
        next.caseCost = u === null || !units ? '' : String(Math.round(u * units * 100) / 100);
      }
      return next;
    });
  };

  const run = async (fn: () => Promise<unknown>, message: string) => {
    setBusy(true);
    try { await fn(); toast.success(message); onDone(); } catch (e) { toast.error((e as Error).message); setBusy(false); }
  };

  const save = () => {
    const bad = ([['Units per case', form.units], ['Unit cost', form.unitCost], ['Case cost', form.caseCost], ['SRP', form.srp]] as const).find(([, v]) => v.trim() && num(v) === null);
    if (bad) { toast.error(`${bad[0]} isn't a number`); return; }
    const units = num(form.units), caseCost = num(form.caseCost);
    if (caseCost !== null && !units) { toast.error('Case cost needs units per case'); return; }
    // The field shows a rounded cost, so an untouched one goes back exactly as saved.
    const unitCost = costFrom === 'case' && caseCost !== null && units ? caseCost / units
      : form.unitCost === initial.unitCost ? savedCost : num(form.unitCost);
    run(() => sendJson(id ? `/api/products/${id}` : '/api/products', {
      method: id ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scorecardId: form.scorecardId, columnKey: form.columnKey || null, name: form.name, size: form.size, upc: form.upc || null, sku: form.sku || null,
        unitsPerCase: units, unitCost, srp: num(form.srp), active: form.active,
        description: form.description, category: form.category, tags: form.tags, photoPath: form.photoPath,
      }),
    }), id ? 'Product saved' : 'Product added');
  };

  const items = brands.find(b => b.id === form.scorecardId)?.items ?? [];
  const cost = num(form.unitCost), srp = num(form.srp);
  const margin = marginOf({ unitCost: cost, srp });

  return (
    <form onSubmit={e => { e.preventDefault(); save(); }} className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <Labelled label="Brand">
          <select required disabled={brands.length === 1} value={form.scorecardId} onChange={e => { set({ scorecardId: e.target.value, columnKey: '', photoPath: null }); setPreview(''); }} className={FIELD}>
            <option value="">Choose a brand</option>
            {brands.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </Labelled>
        <Labelled label="Scorecard item">
          <select value={form.columnKey} onChange={e => set({ columnKey: e.target.value })} disabled={!items.length} className={`${FIELD} disabled:bg-slate-100`}>
            <option value="">None</option>
            {items.map(i => <option key={i.key} value={i.key}>{i.name}</option>)}
          </select>
        </Labelled>
        <Labelled label="Product name" className="col-span-2"><input required maxLength={200} value={form.name} onChange={e => set({ name: e.target.value })} className={FIELD} /></Labelled>
        <Labelled label="Size"><input maxLength={60} placeholder="12 oz" value={form.size} onChange={e => set({ size: e.target.value })} className={FIELD} /></Labelled>
        <Labelled label="SKU"><input maxLength={100} value={form.sku} onChange={e => set({ sku: e.target.value })} className={FIELD} /></Labelled>
        <Labelled label="UPC (up to 14 digits)"><input inputMode="numeric" maxLength={40} value={form.upc} onChange={e => set({ upc: e.target.value })} className={FIELD} /></Labelled>
        <Labelled label="Units per case"><input inputMode="numeric" value={form.units} onChange={e => setCosts({ units: e.target.value }, costFrom)} className={FIELD} /></Labelled>
        <Labelled label="Unit cost"><input inputMode="decimal" value={form.unitCost} onChange={e => setCosts({ unitCost: e.target.value }, 'unit')} className={FIELD} /></Labelled>
        <Labelled label="Case cost"><input inputMode="decimal" value={form.caseCost} onChange={e => setCosts({ caseCost: e.target.value }, 'case')} className={FIELD} /></Labelled>
        <Labelled label="SRP"><input inputMode="decimal" value={form.srp} onChange={e => set({ srp: e.target.value })} className={FIELD} /></Labelled>
        <div><span className="mb-1 block text-xs font-medium text-slate-500">Retailer margin</span><p className="flex h-10 items-center text-sm font-semibold text-slate-900">{margin === null ? '–' : `${Math.round(margin * 100)}%`}</p></div>
      </div>
      <div className="space-y-3 border-t border-slate-100 pt-4">
        <div className="flex items-center gap-3">
          <div className="relative grid h-24 w-24 shrink-0 place-items-center overflow-hidden rounded-xl border border-slate-200 bg-white">
            {/* eslint-disable-next-line @next/next/no-img-element -- signed or local preview URL */}
            {preview ? <img src={preview} alt="Product" className="absolute inset-0 h-full w-full object-contain" /> : <FiImage className="h-6 w-6 text-slate-300" />}
          </div>
          <div className="space-y-1">
            <input ref={photoInput} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" aria-label="Product photo" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) choosePhoto(f); }} />
            <button type="button" disabled={uploading || !form.scorecardId} onClick={() => photoInput.current?.click()} className={btn.secondary}>{uploading ? 'Uploading…' : form.photoPath ? 'Change photo' : 'Add photo'}</button>
            {form.photoPath && <button type="button" onClick={() => { set({ photoPath: null }); setPreview(''); }} className={btn.ghost}>Remove</button>}
            <p className="text-xs text-slate-500">{form.scorecardId ? 'JPG, PNG or WebP' : 'Choose a brand first'}</p>
          </div>
        </div>
        <Labelled label="Description"><textarea rows={2} maxLength={2000} value={form.description} onChange={e => set({ description: e.target.value })} className={`${FIELD} !h-auto py-2`} /></Labelled>
        <Labelled label="Category"><input maxLength={60} placeholder="Deli" value={form.category} onChange={e => set({ category: e.target.value })} className={FIELD} /></Labelled>
        <fieldset>
          <legend className="mb-1.5 text-xs font-medium text-slate-500">Labels</legend>
          <div className="flex flex-wrap gap-1.5">
            {PRODUCT_TAGS.map(t => {
              const on = form.tags.includes(t);
              return <button key={t} type="button" aria-pressed={on} onClick={() => set({ tags: on ? form.tags.filter(x => x !== t) : [...form.tags, t] })} className={`min-h-[34px] rounded-full border px-3 text-xs font-medium ${on ? 'border-blue-300 bg-blue-50 text-blue-700' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}>{t}</button>;
            })}
          </div>
        </fieldset>
      </div>
      <label className="flex min-h-[44px] items-center gap-2.5 text-sm text-slate-700">
        <input type="checkbox" checked={form.active} onChange={e => set({ active: e.target.checked })} className="h-4 w-4" />Available
      </label>
      <button type="submit" disabled={busy || uploading} className={`${btn.primary} w-full justify-center`}>{busy ? 'Saving…' : id ? 'Save changes' : 'Add product'}</button>
      {id && (confirming ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">
          <span className="mr-auto">Delete this product? This can&apos;t be undone.</span>
          <button type="button" onClick={() => setConfirming(false)} className={btn.ghost}>Keep it</button>
          <button type="button" disabled={busy} onClick={() => run(() => sendJson(`/api/products/${id}`, { method: 'DELETE' }), 'Product deleted')} className="rounded-lg bg-rose-600 px-3 py-1.5 font-medium text-white hover:bg-rose-700">Delete for good</button>
        </div>
      ) : <button type="button" onClick={() => setConfirming(true)} className={`${btn.ghost} text-rose-600`}><FiTrash2 className="h-4 w-4" />Delete product</button>)}
    </form>
  );
}

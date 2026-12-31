'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { FiDownload, FiPackage, FiPlus, FiSearch, FiUpload } from 'react-icons/fi';
import ProductForm, { FIELD, sendJson as send, toForm, type ProductDraft } from '@/components/admin/ProductForm';
import AdminHeader from '@/components/admin/AdminHeader';
import BrandAvatar from '@/components/admin/BrandAvatar';
import { Card, Drawer, EmptyState, PageHeader, Segmented, btn } from '@/components/ui/kit';
import { caseCostOf, marginOf, missingOf, type ImportResult, type ImportRow, type Product, type ProductListResponse } from '../../../../lib/productSheet';

type Filter = 'active' | 'missing' | 'inactive';

const ACTION: Record<ImportRow['action'], { label: string; className: string }> = {
  error: { label: 'Problem', className: 'bg-rose-50 text-rose-700' },
  new: { label: 'New', className: 'bg-emerald-50 text-emerald-700' },
  update: { label: 'Update', className: 'bg-blue-50 text-blue-700' },
  same: { label: 'No change', className: 'bg-slate-100 text-slate-600' },
};
const PREVIEW_LIMIT = 200;

const money = (n: number | null) => (n === null ? '–' : `$${n.toFixed(2)}`);
const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;

export default function ProductsPage() {
  const [data, setData] = useState<ProductListResponse | null>(null);
  const [problem, setProblem] = useState<'setup' | 'failed' | null>(null);
  const [brand, setBrand] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('active');
  const [editing, setEditing] = useState<ProductDraft | null>(null);
  const [importing, setImporting] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/products', { credentials: 'include' });
      const body = await res.json();
      if (!res.ok) { setProblem(body?.setupRequired ? 'setup' : 'failed'); return; }
      setData(body);
      setProblem(null);
    } catch {
      setProblem('failed');
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const closeEdit = useCallback(() => setEditing(null), []);
  const closeImport = useCallback(() => setImporting(false), []);

  const brandOf = useMemo(() => new Map((data?.brands ?? []).map(b => [b.id, b])), [data]);
  const scoped = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data?.products ?? [])
      .filter(p => (!brand || p.scorecardId === brand) &&
        (!q || `${p.name} ${p.size} ${p.sku ?? ''} ${brandOf.get(p.scorecardId)?.name ?? ''}`.toLowerCase().includes(q) || (/\d/.test(q) && !!p.upc?.includes(q.replace(/\D/g, '')))))
      .sort((a, b) => (brandOf.get(a.scorecardId)?.name ?? '').localeCompare(brandOf.get(b.scorecardId)?.name ?? ''));
  }, [data, brand, query, brandOf]);
  const inFilter = (p: Product, f: Filter) => (f === 'inactive' ? !p.active : p.active && (f === 'active' || missingOf(p).length > 0));
  const shown = scoped.filter(p => inFilter(p, filter));

  const edit = (p: Product) => setEditing(toForm(p));

  return (
    <div className="min-h-screen bg-slate-50">
      <AdminHeader />
      <main className="mx-auto max-w-[1400px] space-y-5 px-4 py-6 sm:px-8 sm:py-8">
        <PageHeader
          title="Products"
          description="UPCs, case packs and costs for every brand. Only admins can see this page."
          actions={problem ? undefined : (
            <div className="flex flex-wrap gap-2">
              <a href="/api/products/template" download className={btn.secondary}><FiDownload className="h-4 w-4" />Download Excel</a>
              <button type="button" onClick={() => setImporting(true)} className={btn.secondary}><FiUpload className="h-4 w-4" />Import Excel</button>
              <button type="button" onClick={() => setEditing(toForm(null, { scorecardId: brand }))} className={btn.primary}><FiPlus className="h-4 w-4" />Add product</button>
            </div>
          )}
        />

        {problem ? (
          <Card><EmptyState icon={<FiPackage className="h-5 w-5" />} title={problem === 'setup' ? "Products isn't switched on yet" : "Couldn't load products"} description={problem === 'setup' ? 'The products table still has to be added to the database.' : 'Reload the page to try again.'} /></Card>
        ) : !data ? (
          <div className="h-64 animate-pulse rounded-2xl bg-slate-100" />
        ) : (
          <>
            <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
              <label className="relative block lg:w-80">
                <FiSearch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input aria-label="Search products" placeholder="Product, UPC, SKU or brand" value={query} onChange={e => setQuery(e.target.value)} className={`${FIELD} !pl-9`} />
              </label>
              <select aria-label="Brand" value={brand} onChange={e => setBrand(e.target.value)} className={`${FIELD} lg:w-56`}>
                <option value="">All brands</option>
                {data.brands.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
              <div className="max-w-full overflow-x-auto lg:ml-auto">
                <Segmented<Filter> value={filter} onChange={setFilter} options={[
                  { value: 'active', label: 'Active', count: scoped.filter(p => inFilter(p, 'active')).length },
                  { value: 'missing', label: 'Missing details', count: scoped.filter(p => inFilter(p, 'missing')).length },
                  { value: 'inactive', label: 'Inactive', count: scoped.filter(p => inFilter(p, 'inactive')).length },
                ]} />
              </div>
            </div>

            {shown.length === 0 ? (
              <Card>
                <EmptyState
                  icon={<FiPackage className="h-5 w-5" />}
                  title={data.products.length ? 'No products match' : 'No products yet'}
                  description={data.products.length ? 'Try a different search or filter.' : 'Download the Excel file. Your brands and scorecard items are already in it. Fill in the details and import it here.'}
                />
              </Card>
            ) : (
              <Card className="overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[900px] text-sm">
                    <thead>
                      <tr className="border-b border-slate-100 bg-slate-50/60 text-left text-xs font-medium text-slate-500">
                        <th className="px-5 py-3">Product</th><th className="px-3 py-3">Brand</th><th className="px-3 py-3">UPC</th>
                        <th className="px-3 py-3 text-right">Case pack</th><th className="px-3 py-3 text-right">Unit cost</th><th className="px-3 py-3 text-right">Case cost</th>
                        <th className="px-3 py-3 text-right">SRP</th><th className="px-5 py-3 text-right">Margin</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {shown.map(p => {
                        const b = brandOf.get(p.scorecardId);
                        const margin = marginOf(p);
                        const missing = missingOf(p);
                        return (
                          <tr key={p.id} onClick={() => edit(p)} className="cursor-pointer hover:bg-slate-50">
                            <td className="px-5 py-3">
                              <button type="button" onClick={e => { e.stopPropagation(); edit(p); }} className="text-left font-medium text-slate-900 hover:text-blue-700">{p.name}{p.size && <span className="font-normal text-slate-500"> · {p.size}</span>}</button>
                              {missing.length > 0 && <div className="mt-0.5 text-xs text-amber-700">Missing {missing.join(', ')}</div>}
                            </td>
                            <td className="px-3 py-3"><span className="flex items-center gap-2 whitespace-nowrap text-slate-700"><BrandAvatar name={b?.name ?? '?'} size={28} />{b?.name}</span></td>
                            <td className="px-3 py-3 tabular-nums text-slate-700">{p.upc ?? '–'}</td>
                            <td className="px-3 py-3 text-right tabular-nums text-slate-700">{p.unitsPerCase ?? '–'}</td>
                            <td className="px-3 py-3 text-right tabular-nums text-slate-700">{money(p.unitCost)}</td>
                            <td className="px-3 py-3 text-right tabular-nums text-slate-700">{money(caseCostOf(p))}</td>
                            <td className="px-3 py-3 text-right tabular-nums text-slate-700">{money(p.srp)}</td>
                            <td className={`px-5 py-3 text-right font-medium tabular-nums ${margin !== null && margin < 0 ? 'text-rose-700' : 'text-slate-900'}`}>{margin === null ? '–' : `${Math.round(margin * 100)}%`}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </Card>
            )}
          </>
        )}
      </main>

      <Drawer open={!!editing} onClose={closeEdit} title={editing?.id ? 'Edit product' : 'Add product'} width={520}>
        {editing && data && <ProductForm key={editing.id ?? 'new'} draft={editing} brands={data.brands} onDone={() => { setEditing(null); load(); }} />}
      </Drawer>
      <Drawer open={importing} onClose={closeImport} title="Import products" subtitle="Nothing is saved until you've checked the preview" width={640}>
        {importing && <ImportPanel onDone={() => { setImporting(false); load(); }} />}
      </Drawer>
    </div>
  );
}

function ImportPanel({ onDone }: { onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const upload = (f: File, save: boolean) => {
    const body = new FormData();
    body.append('file', f);
    if (save) body.append('save', 'true');
    return send('/api/products/import', { method: 'POST', body });
  };
  const preview = async (f: File) => {
    setFile(f); setResult(null); setError(null); setBusy(true);
    try { setResult(await upload(f, false)); } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };
  const save = async () => {
    if (!file) return;
    setBusy(true); setError(null);
    try {
      const { saved } = await upload(file, true);
      toast.success(`${plural(saved, 'product')} saved`);
      onDone();
    } catch (e) { setError((e as Error).message); setBusy(false); }
  };

  const count = (a: ImportRow['action']) => result?.rows.filter(r => r.action === a).length ?? 0;
  const toSave = count('new') + count('update');
  const order = { error: 0, update: 1, new: 2, same: 3 };
  const rows = [...(result?.rows ?? [])].sort((a, b) => order[a.action] - order[b.action] || Number(b.warnings.length > 0) - Number(a.warnings.length > 0) || a.row - b.row);

  return (
    <div className="space-y-5">
      <ol className="list-decimal space-y-1.5 pl-5 text-sm text-slate-600">
        <li><a href="/api/products/template" download className="font-medium text-blue-700 hover:underline">Download the Excel file</a>. It already lists your brands, scorecard items and current products.</li>
        <li>Fill in the UPC, case pack, cost and SRP. Leave a cell blank to keep its current value.</li>
        <li>Choose the file below to see what will change.</li>
      </ol>
      <input ref={input} type="file" accept=".xlsx,.csv" className="hidden" aria-label="Product file" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) preview(f); }} />
      <button type="button" disabled={busy} onClick={() => input.current?.click()} className="flex w-full flex-col items-center gap-1 rounded-2xl border-2 border-dashed border-slate-200 px-4 py-6 text-sm text-slate-600 hover:border-blue-300 hover:bg-blue-50/40 disabled:opacity-60">
        <FiUpload className="h-5 w-5 text-slate-400" />
        <span className="font-medium text-slate-800">{busy ? (result ? 'Saving…' : 'Checking the file…') : file ? 'Choose a different file' : 'Choose a file'}</span>
        <span className="max-w-full truncate text-xs">{file?.name ?? 'Excel (.xlsx) or CSV'}</span>
      </button>
      {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
      {result && (
        <>
          <p className="text-sm text-slate-700">
            <b>{count('new')}</b> new, <b>{count('update')}</b> updated, <b>{count('same')}</b> unchanged
            {count('error') > 0 && <>, <b className="text-rose-700">{count('error')}</b> with a problem that will be skipped</>}
            {result.unfilled > 0 && <>. {plural(result.unfilled, 'row')} not filled in yet</>}.
          </p>
          <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200">
            {rows.slice(0, PREVIEW_LIMIT).map(r => (
              <li key={r.row} className="flex items-start gap-3 px-4 py-3 text-sm">
                <span className="w-14 shrink-0 pt-0.5 text-xs text-slate-400">Row {r.row}</span>
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-slate-900">{r.label}</p>
                  {r.messages.map(m => <p key={m} className={`text-xs ${r.action === 'error' ? 'text-rose-700' : 'text-slate-500'}`}>{m}</p>)}
                  {r.warnings.map(w => <p key={w} className="text-xs text-amber-700">{w}</p>)}
                </div>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${ACTION[r.action].className}`}>{ACTION[r.action].label}</span>
              </li>
            ))}
          </ul>
          {rows.length > PREVIEW_LIMIT && <p className="text-xs text-slate-500">Showing the first {PREVIEW_LIMIT} of {rows.length.toLocaleString()} rows.</p>}
          <button type="button" disabled={busy || toSave === 0} onClick={save} className={`${btn.primary} sticky bottom-0 w-full justify-center`}>
            {toSave === 0 ? 'Nothing to import' : `Import ${plural(toSave, 'product')}`}
          </button>
        </>
      )}
    </div>
  );
}

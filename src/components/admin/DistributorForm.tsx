'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { FiTrash2 } from 'react-icons/fi';
import { btn } from '@/components/ui/kit';
import { REGIONS, type Distributor } from '../../../lib/distributors';
import { refreshDistributors } from './distributorStore';

const FIELD = 'h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100';

export default function DistributorForm({ id, initial, onSaved, onDeleted }: { id?: string; initial: Omit<Distributor, 'id'>; onSaved: () => void; onDeleted?: () => void }) {
  const [form, setForm] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const send = async (method: 'POST' | 'PUT' | 'DELETE', done?: () => void) => {
    setBusy(true);
    try {
      const res = await fetch(id ? `/api/distributors/${id}` : '/api/distributors', {
        method, credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: method === 'DELETE' ? undefined : JSON.stringify(form),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || 'Something went wrong');
      refreshDistributors();
      done?.();
    } catch (e) {
      toast.error((e as Error).message);
    }
    setBusy(false);
  };

  return (
    <form onSubmit={e => { e.preventDefault(); send(id ? 'PUT' : 'POST', onSaved); }} className="space-y-4">
      <label className="block"><span className="mb-1 block text-xs font-medium text-slate-500">Name</span>
        <input required maxLength={120} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} className={FIELD} /></label>
      <label className="block"><span className="mb-1 block text-xs font-medium text-slate-500">Region</span>
        <select value={form.region} onChange={e => setForm({ ...form, region: e.target.value })} className={FIELD}>
          <option value="">Not set</option>
          {REGIONS.map(r => <option key={r}>{r}</option>)}
        </select></label>
      <label className="block"><span className="mb-1 block text-xs font-medium text-slate-500">Head office</span>
        <input maxLength={120} placeholder="City, State" value={form.headOffice} onChange={e => setForm({ ...form, headOffice: e.target.value })} className={FIELD} /></label>
      {id && <p className="text-xs text-slate-500">Scorecards keep the name they already have. If you rename this distributor, update Route To Market there too.</p>}
      <button type="submit" disabled={busy} className={`${btn.primary} w-full justify-center`}>{busy ? 'Saving…' : id ? 'Save changes' : 'Add distributor'}</button>
      {id && onDeleted && (confirming ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">
          <span className="mr-auto">Remove from the list? This can&apos;t be undone.</span>
          <button type="button" onClick={() => setConfirming(false)} className={btn.ghost}>Keep it</button>
          <button type="button" disabled={busy} onClick={() => send('DELETE', onDeleted)} className="rounded-lg bg-rose-600 px-3 py-1.5 font-medium text-white hover:bg-rose-700">Remove</button>
        </div>
      ) : <button type="button" onClick={() => setConfirming(true)} className={`${btn.ghost} text-rose-600`}><FiTrash2 className="h-4 w-4" />Remove distributor</button>)}
    </form>
  );
}

'use client';

import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { FiTrash2 } from 'react-icons/fi';
import { btn } from '@/components/ui/kit';
import { sendJson } from './ProductForm';

// Save and delete buttons for a record kept at `url` (new) or `url/id`.
export default function RecordForm({ url, id, noun, body, onDone, readOnly = false, children }: { url: string; id: string | null; noun: string; body: unknown; onDone: () => void; readOnly?: boolean; children: ReactNode }) {
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const send = async (method: 'POST' | 'PUT' | 'DELETE', message: string) => {
    setBusy(true);
    try {
      await sendJson(id ? `${url}/${id}` : url, { method, headers: { 'Content-Type': 'application/json' }, body: method === 'DELETE' ? undefined : JSON.stringify(body) });
      toast.success(message);
      onDone();
    } catch (e) { toast.error((e as Error).message); setBusy(false); }
  };
  const Noun = noun[0].toUpperCase() + noun.slice(1);
  if (readOnly) return <fieldset disabled className="space-y-4 [&_input]:bg-slate-100 [&_select]:bg-slate-100 [&_textarea]:bg-slate-100">{children}</fieldset>;
  return (
    <form onSubmit={e => { e.preventDefault(); send(id ? 'PUT' : 'POST', id ? `${Noun} saved` : `${Noun} added`); }} className="space-y-4">
      {children}
      <button type="submit" disabled={busy} className={`${btn.primary} w-full justify-center`}>{busy ? 'Saving…' : id ? 'Save changes' : `Add ${noun}`}</button>
      {id && (confirming ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">
          <span className="mr-auto">Delete this {noun}? This can&apos;t be undone.</span>
          <button type="button" onClick={() => setConfirming(false)} className={btn.ghost}>Keep it</button>
          <button type="button" disabled={busy} onClick={() => send('DELETE', `${Noun} deleted`)} className="rounded-lg bg-rose-600 px-3 py-1.5 font-medium text-white hover:bg-rose-700">Delete for good</button>
        </div>
      ) : <button type="button" onClick={() => setConfirming(true)} className={`${btn.ghost} text-rose-600`}><FiTrash2 className="h-4 w-4" />Delete {noun}</button>)}
    </form>
  );
}

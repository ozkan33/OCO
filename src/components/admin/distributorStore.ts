import { useSyncExternalStore } from 'react';
import type { Distributor } from '../../../lib/distributors';

// Loaded once and shared, so opening a cell doesn't wait on the network.
let list: Distributor[] = [];
let state: 'idle' | 'loading' | 'ready' = 'idle';
const listeners = new Set<() => void>();
const EMPTY: Distributor[] = [];

export function loadDistributors() {
  if (state !== 'idle') return;
  state = 'loading';
  fetch('/api/distributors', { credentials: 'include' })
    .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .then(d => { list = d.distributors ?? []; state = 'ready'; listeners.forEach(l => l()); })
    .catch(() => { state = 'idle'; });
}

export function refreshDistributors() {
  state = 'idle';
  loadDistributors();
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useDistributors = () => useSyncExternalStore(subscribe, () => list, () => EMPTY);

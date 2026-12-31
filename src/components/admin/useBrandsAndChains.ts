import { useEffect, useState } from 'react';
import { chainKey } from '../../../lib/chainKey';

export interface BrandOption { id: string; name: string; rows: { id: string; name: string; review: string }[] }

// Every brand, plus each retailer name used on their scorecards once.
export function useBrandsAndChains() {
  const [brands, setBrands] = useState<BrandOption[]>([]);
  const [chains, setChains] = useState<string[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  useEffect(() => {
    fetch('/api/scorecards', { credentials: 'include' })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((list: any[]) => {
        const names = new Map<string, string>();
        const out = list.map(sc => ({
          id: sc.id as string, name: (sc.title || 'Untitled') as string,
          rows: (sc.data?.rows ?? []).filter((r: any) => r?.name).map((r: any) => ({ id: String(r.id), name: String(r.name).trim(), review: String(r.category_review_date ?? '').trim() })),
        })).sort((a, b) => a.name.localeCompare(b.name));
        for (const b of out) for (const r of b.rows) if (!names.has(chainKey(r.name))) names.set(chainKey(r.name), r.name);
        setBrands(out);
        setChains([...names.values()].sort((a, b) => a.localeCompare(b)));
        setState('ready');
      })
      .catch(() => setState('failed'));
  }, []);
  return { brands, chains, state };
}

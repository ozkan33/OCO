import type { StoreLookup } from './lookupStoreByName';

export type DirectoryCandidate = StoreLookup & { closeNumber: boolean };
export interface VisitedStore { storeName: string; address: string | null; distanceM: number }
export interface StoreChoice { name: string; address: string | null; visitedM: number | null; sure: boolean }

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
const firstWord = (s: string) => s.toLowerCase().replace(/['’]/g, '').split(/[^a-z0-9]+/).find(Boolean) ?? '';

// Past visits often carry an older spelling of a directory store
// ("Oxendale's Market" vs "OXENDALES-MINNEAPOLIS"). Both are already known to be
// at this spot, so a loose name match is enough. City names don't count.
function sameStore(visited: string, dir: StoreLookup): boolean {
  const a = key(visited), b = key(dir.store_name ?? '');
  if (!a || !b) return false;
  if (a === b) return true;
  if (Math.min(a.length, b.length) >= 5 && (a.startsWith(b) || b.startsWith(a))) return true;
  const w = firstWord(visited);
  return w.length >= 5 && w === firstWord(dir.store_name ?? '') && !key(dir.city ?? '').startsWith(w);
}

// Phone GPS is off by 20m or more, which can't separate neighbouring stores.
// So a name is only filled in when a single store fits; otherwise the user picks.
export function buildStoreChoices(
  directory: DirectoryCandidate[],
  visited: VisitedStore[],
  mapName: string | null,
): { choices: StoreChoice[]; autoFill: StoreChoice | null } {
  const choices: StoreChoice[] = directory
    .filter(d => d.store_name)
    .map(d => ({ name: d.store_name!, address: d.address || null, visitedM: null, sure: d.closeNumber }));

  for (const v of visited) {
    const match = directory.find(d => key(d.store_name ?? '') === key(v.storeName)) ?? directory.find(d => sameStore(v.storeName, d));
    const existing = choices.find(c => key(c.name) === key(match?.store_name ?? v.storeName));
    if (existing) {
      existing.visitedM = Math.min(existing.visitedM ?? Infinity, v.distanceM);
      existing.sure = true;
    } else {
      choices.push({ name: v.storeName, address: v.address, visitedM: v.distanceM, sure: true });
    }
  }
  if (choices.length === 0 && mapName) choices.push({ name: mapName, address: null, visitedM: null, sure: false });

  const rank = (c: StoreChoice) => c.visitedM ?? Number.MAX_SAFE_INTEGER;
  choices.sort((a, b) => rank(a) - rank(b));
  return { choices, autoFill: choices.length === 1 && choices[0].sure ? choices[0] : null };
}

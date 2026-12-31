import type { VisitedStore } from './storeChoices';

// Previously visited stores near the given coords, closest first.
export async function findNearbyStores(lat: number, lng: number): Promise<VisitedStore[]> {
  try {
    const res = await fetch(`/api/market-visits/nearby-store?lat=${lat}&lng=${lng}`, { credentials: 'include' });
    if (!res.ok) return [];
    return (await res.json())?.stores ?? [];
  } catch {
    return [];
  }
}

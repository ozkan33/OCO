import type { DirectoryCandidate } from './storeChoices';
import type { AddressDetails } from './reverseGeocode';

// Asks the server to fuzzy-match Nominatim's structured address against
// chain_stores. Returns every store that fits about equally well, best first.
export async function findStoresByAddress(
  details: AddressDetails,
): Promise<DirectoryCandidate[]> {
  if (!details || (!details.road && !details.city && !details.postcode)) return [];
  try {
    const res = await fetch('/api/stores/match-by-address', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        road: details.road,
        city: details.city,
        state: details.state,
        postcode: details.postcode,
        house_number: details.house_number,
      }),
    });
    if (!res.ok) return [];
    const data = await res.json();
    return data?.candidates ?? [];
  } catch {
    return [];
  }
}

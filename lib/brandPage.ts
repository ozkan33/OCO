// Client-safe shapes and rules shared by the brand page and its APIs.
import type { Product } from './productSheet';
import type { Distributor } from './distributors';

export const BRAND_BUCKET = 'brand-files';
export const MAX_FILE_MB = 25;
export const FILE_TYPES = ['pdf', 'jpg', 'jpeg', 'png', 'webp', 'doc', 'docx', 'xls', 'xlsx', 'csv', 'ppt', 'pptx', 'txt', 'zip', 'ai', 'eps', 'mp4'];
export const PHOTO_TYPES = ['jpg', 'jpeg', 'png', 'webp'];
export const PRODUCT_TAGS = ['Kosher', 'Halal', 'Vegan', 'Vegetarian', 'Gluten Free', 'Dairy Free', 'Nut Free', 'Organic', 'Non-GMO', 'Keto'];

export interface BrandProfile { about: string; story: string; mission: string; website: string }
export interface BrandFile { id: string; name: string; size: number; at: string; by: string | null }
export interface BrandVisit { id: string; photoUrl: string; date: string; store: string | null; note: string | null }
export interface BrandPageData {
  id: string;
  name: string;
  scorecard: { id: string; title: string; data: { columns: any[]; rows: any[] } };
  profile: BrandProfile;
  products: Product[];
  photoUrls: Record<string, string>;
  files: BrandFile[];
  visits: BrandVisit[];
  visitCount: number;
  distributors: Distributor[];
  isAdmin: boolean;
  canEdit: boolean;
  setupRequired: boolean;
}

export const extensionOf = (name: string) => (/\.([a-z0-9]+)$/i.exec(name.trim())?.[1] ?? '').toLowerCase();

// Files go straight to storage, because the host rejects request bodies over 4.5 MB.
export async function uploadBrandFile(brandId: string, file: File, kind: 'file' | 'photo'): Promise<string> {
  if (file.size > MAX_FILE_MB * 1024 * 1024) throw new Error(`${file.name} is over ${MAX_FILE_MB} MB`);
  const res = await fetch(`/api/admin/brands/${brandId}/uploads`, {
    method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: file.name, kind }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error || "Couldn't start the upload");
  const put = await fetch(body.url, { method: 'PUT', headers: { 'Content-Type': file.type || 'application/octet-stream' }, body: file });
  if (!put.ok) throw new Error(`${file.name} didn't upload. Try again.`);
  return body.path;
}

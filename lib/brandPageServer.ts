import { z } from 'zod';
import { supabaseAdmin } from './supabaseAdmin';
import { resolveAuthorInfo } from './commentAuthors';
import { Capability, hasCapability, Role } from './rbac';
import { canManageAny, HttpError, requireStaff, type Actor } from './tasks';
import { mapProduct } from './products';
import { BRAND_BUCKET, type BrandPageData } from './brandPage';

const URL_TTL = 3600;
const VISITS_SHOWN = 12;
export const isMissing = (e: { code?: string } | null) => e?.code === '42P01' || e?.code === 'PGRST205';

export async function requireManager(request: Request): Promise<Actor> {
  const actor = await requireStaff(request);
  if (!canManageAny(actor)) throw new HttpError(403, 'Forbidden');
  return actor;
}

export async function requireSalesViewer(request: Request): Promise<Actor> {
  const actor = await requireStaff(request);
  if (!hasCapability(actor.role, Capability.SALES_READ)) throw new HttpError(403, 'Forbidden');
  return actor;
}

export async function requireBrand(request: Request, id: string, access: 'view' | 'edit' = 'edit'): Promise<{ actor: Actor; id: string; title: string; data: any }> {
  const actor = await (access === 'view' ? requireSalesViewer : requireManager)(request);
  if (!z.string().uuid().safeParse(id).success) throw new HttpError(404, 'Brand not found');
  const { data, error } = await supabaseAdmin.from('user_scorecards').select('id, title, data').eq('id', id).maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(404, 'Brand not found');
  return { actor, id: data.id, title: data.title || 'Untitled', data: data.data ?? {} };
}

export async function signAll(bucket: string, paths: string[]): Promise<Map<string, string>> {
  if (!paths.length) return new Map();
  const { data, error } = await supabaseAdmin.storage.from(bucket).createSignedUrls(paths, URL_TTL);
  if (error) throw error;
  return new Map((data ?? []).flatMap((s): [string, string][] => (s.path && s.signedUrl ? [[s.path, s.signedUrl]] : [])));
}

export async function loadBrandPage(request: Request, brandId: string): Promise<BrandPageData> {
  const { actor, id, title, data } = await requireBrand(request, brandId, 'view');
  const [profile, files, products, distributors, visits] = await Promise.all([
    supabaseAdmin.from('brand_profiles').select('about, story, mission, website').eq('scorecard_id', id).maybeSingle(),
    supabaseAdmin.from('brand_files').select('id, name, size_bytes, uploaded_by, created_at').eq('scorecard_id', id).order('created_at', { ascending: false }),
    supabaseAdmin.from('products').select('*').eq('scorecard_id', id).order('name').order('size').order('id'),
    supabaseAdmin.from('distributors').select('id, name, region, head_office').order('name').limit(1000),
    supabaseAdmin.from('market_visits').select('id, photo_storage_path, visit_date, store_name, note', { count: 'exact' })
      .contains('brands', [title]).order('visit_date', { ascending: false }).order('created_at', { ascending: false }).limit(VISITS_SHOWN),
  ]);
  const setupRequired = isMissing(profile.error) || isMissing(files.error);
  for (const r of [profile, files]) if (r.error && !isMissing(r.error)) throw r.error;
  for (const r of [products, distributors, visits]) if (r.error) throw r.error;

  const isAdmin = actor.role === Role.ADMIN;
  const list = (products.data ?? []).map(mapProduct);
  const [authors, photos, shots] = await Promise.all([
    resolveAuthorInfo((files.data ?? []).map(f => f.uploaded_by), new Map()),
    signAll(BRAND_BUCKET, list.map(p => p.photoPath).filter((p): p is string => !!p)),
    signAll('market-photos', (visits.data ?? []).map(v => v.photo_storage_path).filter(Boolean)),
  ]);

  return {
    id, name: title, isAdmin, canEdit: canManageAny(actor), setupRequired,
    scorecard: {
      id, title,
      data: { columns: data.columns ?? [], rows: (data.rows ?? []).map(({ subgrid: _stores, ...row }: any) => row) },
    },
    profile: profile.data ?? { about: '', story: '', mission: '', website: '' },
    // Costs are for admins only.
    products: isAdmin ? list : list.map(p => ({ ...p, unitCost: null })),
    photoUrls: Object.fromEntries(photos),
    files: (files.data ?? []).map(f => ({ id: f.id, name: f.name, size: Number(f.size_bytes), at: f.created_at, by: authors.get(f.uploaded_by)?.name ?? null })),
    visits: (visits.data ?? []).flatMap(v => {
      const photoUrl = shots.get(v.photo_storage_path);
      return photoUrl ? [{ id: v.id, photoUrl, date: v.visit_date, store: v.store_name, note: v.note }] : [];
    }),
    visitCount: visits.count ?? 0,
    distributors: (distributors.data ?? []).map(d => ({ id: d.id, name: d.name, region: d.region, headOffice: d.head_office })),
  };
}

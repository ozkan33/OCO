import { z } from 'zod';
import { supabaseAdmin } from './supabaseAdmin';
import { getUserFromToken } from './apiAuth';
import { Role, getRoleFromUser } from './rbac';
import { SCORECARD_SYSTEM_KEYS } from './chainKey';
import { HttpError } from './tasks';
import { PRODUCT_TAGS } from './brandPage';
import { readUpc, type Product, type ProductBrand } from './productSheet';

export async function requireAdmin(request: Request): Promise<string> {
  const user = await getUserFromToken(request).catch(() => { throw new HttpError(401, 'Unauthorized'); });
  if (getRoleFromUser(user) !== Role.ADMIN) throw new HttpError(403, 'Forbidden');
  return user.id;
}

const optional = (max: number) => z.string().trim().max(max).nullable().transform(v => v || null);
export const productSchema = z.object({
  scorecardId: z.string().uuid('Choose a brand'),
  columnKey: optional(200),
  name: z.string().trim().min(1, 'Name is required').max(200),
  size: z.string().trim().max(60),
  upc: z.string().max(40).nullable().transform((v, ctx) => {
    const { upc, error } = readUpc(v);
    if (error) ctx.addIssue({ code: z.ZodIssueCode.custom, message: error });
    return upc;
  }),
  sku: optional(100),
  unitsPerCase: z.number().int('Units per case must be a whole number').min(1).max(10000).nullable(),
  unitCost: z.number().min(0).max(99999).nullable(),
  srp: z.number().min(0).max(99999).nullable(),
  active: z.boolean(),
  description: z.string().trim().max(2000).optional(),
  category: z.string().trim().max(60).optional(),
  tags: z.array(z.enum(PRODUCT_TAGS as [string, ...string[]])).max(PRODUCT_TAGS.length).optional(),
  photoPath: z.string().max(200).nullable().optional(),
}).refine(
  p => !p.photoPath || (p.photoPath.startsWith(`${p.scorecardId}/photo-`) && /^[0-9a-f-]{36}\/photo-[0-9a-f-]{36}\.(jpe?g|png|webp)$/.test(p.photoPath)),
  'Upload the photo again for this brand',
);

export const toRow = (p: z.output<typeof productSchema>, userId: string) => ({
  scorecard_id: p.scorecardId, column_key: p.columnKey, name: p.name, size: p.size, upc: p.upc, sku: p.sku,
  units_per_case: p.unitsPerCase, unit_cost: p.unitCost, srp: p.srp, active: p.active,
  updated_by: userId, updated_at: new Date().toISOString(),
  ...(p.description !== undefined && { description: p.description }),
  ...(p.category !== undefined && { category: p.category }),
  ...(p.tags !== undefined && { tags: p.tags }),
  ...(p.photoPath !== undefined && { photo_path: p.photoPath }),
});

export function throwDbError(error: { code?: string } & object): never {
  if (error.code === '23505') throw new HttpError(409, 'This brand already has a product with that UPC, or that name and size');
  if (error.code === '23503') throw new HttpError(400, 'Brand not found');
  throw error;
}

export async function loadBrands(): Promise<ProductBrand[]> {
  const { data, error } = await supabaseAdmin.from('user_scorecards').select('id, title, columns:data->columns').order('title');
  if (error) throw error;
  return (data ?? []).map((sc: any) => ({
    id: sc.id, name: sc.title || 'Untitled',
    items: (sc.columns ?? []).filter((c: any) => c.key && !SCORECARD_SYSTEM_KEYS.has(c.key)).map((c: any) => ({ key: c.key, name: String(c.name ?? c.key).trim() })),
  }));
}

const num = (v: unknown) => (v === null ? null : Number(v));
export const mapProduct = (r: any): Product => ({
  id: r.id, scorecardId: r.scorecard_id, columnKey: r.column_key, name: r.name, size: r.size, upc: r.upc, sku: r.sku,
  unitsPerCase: r.units_per_case, unitCost: num(r.unit_cost), srp: num(r.srp), active: r.active,
  description: r.description ?? '', category: r.category ?? '', tags: r.tags ?? [], photoPath: r.photo_path ?? null,
});

export async function loadProducts(): Promise<Product[]> {
  const out: Product[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabaseAdmin.from('products').select('*').order('name').order('size').order('id').range(from, from + 999);
    if (error) throw error;
    out.push(...(data ?? []).map(mapProduct));
    if ((data?.length ?? 0) < 1000) return out;
  }
}

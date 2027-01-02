import { NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '../../../../../lib/supabaseAdmin';
import { canManageAny, handleTaskRoute } from '../../../../../lib/tasks';
import { Role } from '../../../../../lib/rbac';
import { isMissing, requireBrand, requireSalesViewer, signAll } from '../../../../../lib/brandPageServer';
import { loadProducts } from '../../../../../lib/products';
import { BRAND_BUCKET } from '../../../../../lib/brandPage';
import { buildListings, type ListingCode } from '../../../../../lib/sales';

async function loadCodes(): Promise<{ codes: ListingCode[]; missing: boolean }> {
  const codes: ListingCode[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabaseAdmin.from('listing_codes').select('scorecard_id, row_id, item_key, dist_code, retailer_code')
      .order('scorecard_id').order('row_id').order('item_key').range(from, from + 999);
    if (isMissing(error)) return { codes: [], missing: true };
    if (error) throw error;
    codes.push(...(data ?? []));
    if ((data?.length ?? 0) < 1000) return { codes, missing: false };
  }
}

export async function GET(request: Request) {
  return handleTaskRoute(async () => {
    const actor = await requireSalesViewer(request);
    const [scorecards, distributors, products, { codes, missing }] = await Promise.all([
      supabaseAdmin.from('user_scorecards').select('id, title, data'),
      supabaseAdmin.from('distributors').select('id, name, region, head_office').limit(1000),
      loadProducts(),
      loadCodes(),
    ]);
    if (scorecards.error) throw scorecards.error;
    if (distributors.error) throw distributors.error;
    const list = distributors.data.map(d => ({ id: d.id, name: d.name, region: d.region, headOffice: d.head_office }));
    const isAdmin = actor.role === Role.ADMIN;
    const listings = buildListings(scorecards.data as any[], products, list, codes);
    const photos = await signAll(BRAND_BUCKET, [...new Set(listings.map(l => l.photoPath).filter((p): p is string => !!p))]);
    return NextResponse.json({
      // Costs are for admins only.
      listings: isAdmin ? listings : listings.map(l => ({ ...l, cost: null })),
      photoUrls: Object.fromEntries(photos), isAdmin, canEdit: canManageAny(actor), setupRequired: missing,
    });
  });
}

const schema = z.object({
  scorecardId: z.string().uuid(), rowId: z.string().min(1).max(100), itemKey: z.string().min(1).max(200),
  distCode: z.string().trim().max(60), retailerCode: z.string().trim().max(60),
});

export async function PUT(request: Request) {
  return handleTaskRoute(async () => {
    const body = schema.parse(await request.json());
    const { id } = await requireBrand(request, body.scorecardId);
    const { error } = await supabaseAdmin.from('listing_codes').upsert({
      scorecard_id: id, row_id: body.rowId, item_key: body.itemKey, dist_code: body.distCode, retailer_code: body.retailerCode, updated_at: new Date().toISOString(),
    });
    if (error) throw error;
    return NextResponse.json({ ok: true });
  });
}

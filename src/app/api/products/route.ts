import { NextResponse } from 'next/server';
import { supabaseAdmin } from '../../../../lib/supabaseAdmin';
import { handleTaskRoute } from '../../../../lib/tasks';
import { loadBrands, loadProducts, productSchema, requireAdmin, throwDbError, toRow } from '../../../../lib/products';

export async function GET(request: Request) {
  return handleTaskRoute(async () => {
    await requireAdmin(request);
    const [products, brands] = await Promise.all([loadProducts(), loadBrands()]);
    return NextResponse.json({ products, brands });
  });
}

export async function POST(request: Request) {
  return handleTaskRoute(async () => {
    const userId = await requireAdmin(request);
    const { error } = await supabaseAdmin.from('products').insert(toRow(productSchema.parse(await request.json()), userId));
    if (error) throwDbError(error);
    return NextResponse.json({ ok: true }, { status: 201 });
  });
}

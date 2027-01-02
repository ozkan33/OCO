import { NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '../../../../../../../../lib/supabaseAdmin';
import { handleTaskRoute, HttpError } from '../../../../../../../../lib/tasks';
import { requireBrand } from '../../../../../../../../lib/brandPageServer';
import { BRAND_BUCKET } from '../../../../../../../../lib/brandPage';

type Ctx = { params: Promise<{ id: string; fileId: string }> };

async function findFile(request: Request, params: Ctx['params'], access: 'view' | 'edit') {
  const { id, fileId } = await params;
  const brand = await requireBrand(request, id, access);
  if (!z.string().uuid().safeParse(fileId).success) throw new HttpError(404, 'File not found');
  const { data, error } = await supabaseAdmin.from('brand_files').select('id, name, storage_path').eq('id', fileId).eq('scorecard_id', brand.id).maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(404, 'File not found');
  return data;
}

export async function GET(request: Request, { params }: Ctx) {
  return handleTaskRoute(async () => {
    const file = await findFile(request, params, 'view');
    // Always downloaded, never rendered, so an uploaded file can't run in the browser.
    const { data, error } = await supabaseAdmin.storage.from(BRAND_BUCKET).createSignedUrl(file.storage_path, 60, { download: file.name });
    if (error) throw error;
    return NextResponse.redirect(data.signedUrl);
  });
}

export async function DELETE(request: Request, { params }: Ctx) {
  return handleTaskRoute(async () => {
    const file = await findFile(request, params, 'edit');
    const { error } = await supabaseAdmin.from('brand_files').delete().eq('id', file.id);
    if (error) throw error;
    await supabaseAdmin.storage.from(BRAND_BUCKET).remove([file.storage_path]);
    return NextResponse.json({ ok: true });
  });
}

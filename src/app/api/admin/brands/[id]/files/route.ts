import { NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '../../../../../../../lib/supabaseAdmin';
import { handleTaskRoute, HttpError } from '../../../../../../../lib/tasks';
import { requireBrand } from '../../../../../../../lib/brandPageServer';
import { BRAND_BUCKET } from '../../../../../../../lib/brandPage';

const schema = z.object({ name: z.string().trim().min(1).max(255), path: z.string().max(200) });

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleTaskRoute(async () => {
    const { actor, id } = await requireBrand(request, (await params).id);
    const { name, path } = schema.parse(await request.json());
    const file = path.startsWith(`${id}/file-`) ? path.slice(id.length + 1) : '';
    if (!/^file-[0-9a-f-]{36}\.[a-z0-9]+$/.test(file)) throw new HttpError(400, 'Invalid file');
    const { data: found, error: listError } = await supabaseAdmin.storage.from(BRAND_BUCKET).list(id, { search: file });
    if (listError) throw listError;
    const stored = found?.find(f => f.name === file);
    if (!stored) throw new HttpError(400, "The file didn't finish uploading. Try again.");
    const { error } = await supabaseAdmin.from('brand_files')
      .insert({ scorecard_id: id, name, storage_path: path, size_bytes: stored.metadata?.size ?? 0, uploaded_by: actor.id });
    if (error) throw error;
    return NextResponse.json({ ok: true }, { status: 201 });
  });
}

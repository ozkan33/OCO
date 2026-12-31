import { randomUUID } from 'crypto';
import { NextResponse } from 'next/server';
import { parseSpreadsheetToRows, UnsupportedXlsError } from '@/lib/spreadsheetImport';
import { supabaseAdmin } from '../../../../../lib/supabaseAdmin';
import { handleTaskRoute, HttpError } from '../../../../../lib/tasks';
import { loadBrands, loadProducts, requireAdmin, throwDbError, toRow } from '../../../../../lib/products';
import { readProductRows } from '../../../../../lib/productSheet';

const MAX_BYTES = 4 * 1024 * 1024;
const MAX_ROWS = 5000;

// Without save=true this only reports what the file would change.
export async function POST(request: Request) {
  return handleTaskRoute(async () => {
    const userId = await requireAdmin(request);
    const form = await request.formData();
    const file = form.get('file');
    if (!(file instanceof File)) throw new HttpError(400, 'Choose a file');
    if (file.size > MAX_BYTES) throw new HttpError(400, 'The file must be under 4 MB');
    if (!/\.(xlsx|csv|xls)$/i.test(file.name)) throw new HttpError(400, 'Use an Excel (.xlsx) or CSV file');

    const sheet = await parseSpreadsheetToRows(await file.arrayBuffer(), file.name).catch((e: unknown) => {
      throw new HttpError(400, e instanceof UnsupportedXlsError ? e.message : "This file couldn't be read. Save it as .xlsx and try again.");
    });
    const [brands, existing] = await Promise.all([loadBrands(), loadProducts()]);
    const result = readProductRows(sheet, brands, existing, randomUUID);
    if (result.error) throw new HttpError(400, result.error);
    if (result.rows.length > MAX_ROWS) throw new HttpError(400, `Import up to ${MAX_ROWS.toLocaleString()} products at a time`);

    if (form.get('save') !== 'true') return NextResponse.json(result);

    const changed = result.rows.filter(r => r.action === 'new' || r.action === 'update');
    if (changed.length) {
      // One statement, so the import either all lands or none of it does.
      const { error } = await supabaseAdmin.from('products').upsert(changed.map(r => ({ id: r.product!.id, ...toRow(r.product!, userId) })));
      if (error) throwDbError(error);
    }
    return NextResponse.json({ saved: changed.length });
  });
}

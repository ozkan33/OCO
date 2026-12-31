import ExcelJS from 'exceljs';
import { NextResponse } from 'next/server';
import { handleTaskRoute } from '../../../../../lib/tasks';
import { loadBrands, loadProducts, requireAdmin } from '../../../../../lib/products';
import { caseCostOf, SHEET_COLUMNS } from '../../../../../lib/productSheet';

const SPARE_ROWS = 300;

// The template is also the export: current products, then one row for every
// scorecard item that has no product yet.
export async function GET(request: Request) {
  return handleTaskRoute(async () => {
    await requireAdmin(request);
    const [brands, products] = await Promise.all([loadBrands(), loadProducts()]);
    const book = new ExcelJS.Workbook();

    const sheet = book.addWorksheet('Products', { views: [{ state: 'frozen', ySplit: 1 }] });
    sheet.columns = SHEET_COLUMNS.map(c => ({
      key: c.key, header: c.header, width: c.width,
      // Text, so Excel keeps leading zeros.
      style: { numFmt: c.key === 'upc' || c.key === 'sku' ? '@' : ['unitCost', 'caseCost', 'srp'].includes(c.key) ? '$#,##0.00' : 'General' },
    }));
    for (const b of brands) {
      const mine = products.filter(p => p.scorecardId === b.id);
      for (const p of mine) {
        sheet.addRow({
          brand: b.name, name: p.name, size: p.size, upc: p.upc ?? '', sku: p.sku ?? '', units: p.unitsPerCase, unitCost: p.unitCost,
          caseCost: caseCostOf(p), srp: p.srp, item: b.items.find(i => i.key === p.columnKey)?.name ?? '', active: p.active ? 'Yes' : 'No',
        });
      }
      for (const i of b.items) if (!mine.some(p => p.columnKey === i.key)) sheet.addRow({ brand: b.name, name: i.name, item: i.name });
    }
    sheet.getRow(1).eachCell(c => {
      c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
    });

    const help = book.addWorksheet('How to fill this in');
    help.columns = [{ width: 20 }, { width: 100 }];
    help.addRow(['Column', 'What to enter']).font = { bold: true };
    for (const c of SHEET_COLUMNS) help.addRow([c.header, c.help]);
    help.addRow([]);
    for (const line of [
      'Use one row per product and size. Rows already in the sheet come from the portal.',
      'A blank cell leaves the current value as it is. To clear a value, edit the product in the portal.',
      'Rows with only a brand and a name are skipped, so you can leave them for later.',
      'Importing never deletes products.',
    ]) help.addRow(['', line]);

    const lists = book.addWorksheet('Lists', { state: 'hidden' });
    brands.forEach(b => lists.addRow([b.name]));
    const lastRow = sheet.rowCount + SPARE_ROWS;
    for (let r = 2; r <= lastRow; r++) {
      sheet.getCell(r, 1).dataValidation = { type: 'list', allowBlank: true, formulae: [`Lists!$A$1:$A$${Math.max(brands.length, 1)}`], showErrorMessage: true, errorTitle: 'Brand', error: 'Pick a brand from the list.' };
      sheet.getCell(r, SHEET_COLUMNS.length).dataValidation = { type: 'list', allowBlank: true, formulae: ['"Yes,No"'] };
    }

    return new NextResponse(await book.xlsx.writeBuffer() as ArrayBuffer, {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': 'attachment; filename="3B-products.xlsx"',
        'Cache-Control': 'no-store',
      },
    });
  });
}

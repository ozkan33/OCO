// Client-safe product shapes, plus the rules for reading the product
// spreadsheet. No I/O here, so the import can be previewed and tested alone.
import { chainKey } from './chainKey';

export interface ProductFields {
  scorecardId: string; columnKey: string | null; name: string; size: string; upc: string | null; sku: string | null;
  unitsPerCase: number | null; unitCost: number | null; srp: number | null; active: boolean;
  // Not in the spreadsheet, so an import leaves them alone.
  description?: string; category?: string; tags?: string[]; photoPath?: string | null;
}
export interface Product extends ProductFields { id: string }
export interface ProductBrand { id: string; name: string; items: { key: string; name: string }[] }
export interface ProductListResponse { products: Product[]; brands: ProductBrand[] }

export interface ImportRow {
  row: number; action: 'new' | 'update' | 'same' | 'error';
  label: string; messages: string[]; warnings: string[]; product: Product | null;
}
export interface ImportResult { rows: ImportRow[]; unfilled: number; error: string | null }

export const SHEET_COLUMNS = [
  { key: 'brand', header: 'Brand', width: 22, help: 'Required. Must match a brand in the portal. Pick it from the dropdown.' },
  { key: 'name', header: 'Product Name', width: 32, help: 'Required.' },
  { key: 'size', header: 'Size', width: 12, help: 'For example 12 oz.' },
  { key: 'upc', header: 'UPC', width: 18, help: 'Up to 14 digits, including the last one. Dashes and spaces are fine.' },
  { key: 'sku', header: 'SKU', width: 14, help: 'Your own or the distributor item number.' },
  { key: 'units', header: 'Units per Case', width: 15, help: 'Case pack, as a whole number.' },
  { key: 'unitCost', header: 'Unit Cost', width: 12, help: 'What the retailer pays for one unit. Fill in this or Case Cost; the other is worked out.' },
  { key: 'caseCost', header: 'Case Cost', width: 12, help: 'What the retailer pays for one case. Needs Units per Case.' },
  { key: 'srp', header: 'SRP', width: 10, help: 'Suggested retail price for one unit.' },
  { key: 'item', header: 'Scorecard Item', width: 22, help: 'The scorecard column this product belongs to. Optional.' },
  { key: 'active', header: 'Active', width: 10, help: 'Yes or No. Blank means Yes for a new product.' },
] as const;
type ColumnKey = (typeof SHEET_COLUMNS)[number]['key'];

export const caseCostOf = (p: Pick<ProductFields, 'unitCost' | 'unitsPerCase'>) =>
  p.unitCost === null || p.unitsPerCase === null ? null : Math.round(p.unitCost * p.unitsPerCase * 100) / 100;
export const marginOf = (p: Pick<ProductFields, 'unitCost' | 'srp'>) =>
  p.unitCost === null || !p.srp ? null : (p.srp - p.unitCost) / p.srp;
export const missingOf = (p: ProductFields) =>
  [!p.upc && 'UPC', !p.unitsPerCase && 'case pack', p.unitCost === null && 'cost', p.srp === null && 'SRP'].filter(Boolean) as string[];

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;
const text = (v: unknown) => (v === null || v === undefined ? '' : String(v)).trim();
const nameKey = (name: string, size: string) => `${name.trim().toLowerCase()}|${size.trim().toLowerCase()}`;

function validCheckDigit(code: string): boolean {
  const digits = [...code].reverse().map(Number);
  const sum = digits.slice(1).reduce((s, d, i) => s + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === digits[0];
}

// Excel drops leading zeros from UPCs typed as numbers, so a short code is
// padded back only when its check digit then proves the padding right.
export function readUpc(raw: unknown): { upc: string | null; error?: string; warning?: string } {
  const s = text(raw);
  if (!s) return { upc: null };
  if (/e\+?\d+$/i.test(s)) return { upc: null, error: 'UPC was shortened by Excel. Format the UPC column as Text and type it again' };
  if (/[^\d\s-]/.test(s)) return { upc: null, error: `UPC "${s}" has characters that aren't digits` };
  const digits = s.replace(/\D/g, '');
  if (digits.length > 14) return { upc: null, error: `UPC "${s}" has ${digits.length} digits. The most it can have is 14` };
  if (!digits) return { upc: null, error: `UPC "${s}" has no digits` };
  if (digits.length < 12 && validCheckDigit(digits.padStart(12, '0'))) return { upc: digits.padStart(12, '0') };
  if (digits.length < 12) return { upc: digits, warning: `UPC ${digits} has only ${digits.length} digits. Check it` };
  return validCheckDigit(digits) ? { upc: digits } : { upc: digits, warning: `UPC ${digits} may have a typo: its last digit doesn't fit the others` };
}

function readMoney(raw: unknown, label: string, errors: string[]): number | null {
  const s = text(raw).replace(/[$,\s]/g, '');
  if (!s) return null;
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0 || n >= 100000) { errors.push(`${label} "${text(raw)}" isn't a price`); return null; }
  return n;
}

const money = (n: number | null) => (n === null ? 'blank' : `$${n.toFixed(2)}`);
export function describeChanges(before: Product, after: Product, brand: ProductBrand): string[] {
  const out: string[] = [];
  const say = (label: string, a: string, b: string) => { if (a !== b) out.push(`${label}: ${a} → ${b}`); };
  const item = (k: string | null) => brand.items.find(i => i.key === k)?.name ?? 'none';
  say('Name', before.name, after.name);
  say('Size', before.size || 'blank', after.size || 'blank');
  say('UPC', before.upc ?? 'blank', after.upc ?? 'blank');
  say('SKU', before.sku ?? 'blank', after.sku ?? 'blank');
  say('Units per case', String(before.unitsPerCase ?? 'blank'), String(after.unitsPerCase ?? 'blank'));
  if (Math.abs((before.unitCost ?? -1) - (after.unitCost ?? -1)) > 0.00001) out.push(`Unit cost: ${money(before.unitCost)} → ${money(after.unitCost)}`);
  say('SRP', money(before.srp), money(after.srp));
  say('Scorecard item', item(before.columnKey), item(after.columnKey));
  say('Active', before.active ? 'Yes' : 'No', after.active ? 'Yes' : 'No');
  return out;
}

export function readProductRows(sheet: unknown[][], brands: ProductBrand[], existing: Product[], newId: () => string): ImportResult {
  const fail = (error: string): ImportResult => ({ rows: [], unfilled: 0, error });
  const norm = (v: unknown) => text(v).toLowerCase().replace(/[^a-z]/g, '');
  const headerAt = sheet.slice(0, 10).findIndex(r => r.some(c => norm(c) === 'brand') && r.some(c => norm(c) === 'productname'));
  if (headerAt < 0) return fail('Couldn\'t find the "Brand" and "Product Name" headings. Use the template and keep its heading row.');
  const header = sheet[headerAt].map(norm);
  const at = Object.fromEntries(SHEET_COLUMNS.map(c => [c.key, header.indexOf(norm(c.header))])) as Record<ColumnKey, number>;

  const brandByKey = new Map(brands.map(b => [chainKey(b.name), b]));
  const used = new Map<string, number>();
  const usedUpc = new Map<string, number>();
  const usedName = new Map<string, number>();
  const rows: ImportRow[] = [];
  let unfilled = 0;

  for (let i = headerAt + 1; i < sheet.length; i++) {
    const cell = (k: ColumnKey) => (at[k] < 0 ? '' : sheet[i][at[k]]);
    if (!sheet[i].some(c => text(c))) continue;
    const row = i + 1;
    const brandName = text(cell('brand')), name = text(cell('name')), size = text(cell('size'));
    const label = [name || 'No name', size].filter(Boolean).join(' · ');
    // Rows the template pre-fills with just a brand and item, left untouched.
    if (!(['size', 'upc', 'sku', 'units', 'unitCost', 'caseCost', 'srp'] as const).some(k => text(cell(k))) &&
        !existing.some(p => p.scorecardId === brandByKey.get(chainKey(brandName))?.id && p.name.toLowerCase() === name.toLowerCase())) {
      unfilled++;
      continue;
    }

    const errors: string[] = [], warnings: string[] = [];
    const brand = brandByKey.get(chainKey(brandName));
    if (!brandName) errors.push('Brand is missing');
    else if (!brand) errors.push(`Brand "${brandName}" isn't in the portal`);
    if (!name) errors.push('Product Name is missing');
    if (name.length > 200 || size.length > 60) errors.push('Name or size is too long');

    const { upc, error: upcError, warning: upcWarning } = readUpc(cell('upc'));
    if (upcError) errors.push(upcError);
    if (upcWarning) warnings.push(upcWarning);

    const unitsText = text(cell('units'));
    const units = unitsText ? Number(unitsText) : null;
    if (units !== null && (!Number.isInteger(units) || units < 1 || units > 10000)) errors.push(`Units per Case "${unitsText}" isn't a whole number`);
    const unitCostIn = readMoney(cell('unitCost'), 'Unit Cost', errors);
    const caseCost = readMoney(cell('caseCost'), 'Case Cost', errors);
    const srp = readMoney(cell('srp'), 'SRP', errors);
    const activeText = norm(cell('active'));
    if (activeText && !['yes', 'y', 'true', 'no', 'n', 'false'].includes(activeText)) errors.push(`Active should be Yes or No, not "${text(cell('active'))}"`);

    const ofBrand = existing.filter(p => p.scorecardId === brand?.id);
    const sameName = ofBrand.filter(p => p.name.trim().toLowerCase() === name.toLowerCase());
    const before = (upc ? ofBrand.find(p => p.upc === upc) : undefined)
      ?? ofBrand.find(p => nameKey(p.name, p.size) === nameKey(name, size))
      ?? (!size && sameName.length === 1 ? sameName[0] : undefined);

    const effectiveUnits = units ?? before?.unitsPerCase ?? null;
    let unitCost = unitCostIn;
    if (caseCost !== null) {
      if (!effectiveUnits) errors.push('Case Cost needs Units per Case');
      else if (unitCostIn !== null && Math.abs(unitCostIn * effectiveUnits - caseCost) > effectiveUnits * 0.005 + 0.01) {
        errors.push(`Unit Cost × Units per Case is ${money(unitCostIn * effectiveUnits)}, but Case Cost says ${money(caseCost)}`);
      } else unitCost = caseCost / effectiveUnits;
    }

    const itemText = text(cell('item'));
    let columnKey = before?.columnKey ?? null;
    if (brand) {
      const match = brand.items.find(x => chainKey(x.name) === chainKey(itemText || name));
      if (match && (itemText || !columnKey)) columnKey = match.key;
      if (itemText && !match) warnings.push(`"${itemText}" isn't a column on the ${brand.name} scorecard, so it won't be linked`);
    }

    const product: Product | null = brand && {
      id: before?.id ?? newId(), scorecardId: brand.id, columnKey, name, size: size || before?.size || '',
      upc: upc ?? before?.upc ?? null, sku: text(cell('sku')).slice(0, 100) || before?.sku || null, unitsPerCase: effectiveUnits,
      unitCost: unitCost === null ? before?.unitCost ?? null : round6(unitCost),
      srp: srp === null ? before?.srp ?? null : Math.round(srp * 100) / 100,
      active: activeText ? ['yes', 'y', 'true'].includes(activeText) : before?.active ?? true,
    } || null;

    if (product) {
      const upcKey = product.upc && `${product.scorecardId}|${product.upc}`;
      const fullName = `${product.scorecardId}|${nameKey(product.name, product.size)}`;
      const clash = used.get(product.id) ?? (upcKey ? usedUpc.get(upcKey) : undefined) ?? usedName.get(fullName);
      if (clash) errors.push(`Same product as row ${clash}`);
      const other = ofBrand.find(p => p.id !== product.id && nameKey(p.name, p.size) === nameKey(product.name, product.size));
      if (other) errors.push('Another product of this brand already has this name and size');
      if (product.srp !== null && product.unitCost !== null && product.srp < product.unitCost) warnings.push('SRP is lower than the unit cost');
      if (!errors.length) {
        used.set(product.id, row);
        if (upcKey) usedUpc.set(upcKey, row);
        usedName.set(fullName, row);
      }
    }

    if (errors.length || !product) rows.push({ row, action: 'error', label, messages: errors, warnings, product: null });
    else {
      const changes = before && brand ? describeChanges(before, product, brand) : [];
      rows.push({ row, action: !before ? 'new' : changes.length ? 'update' : 'same', label: `${brand!.name} · ${label}`, messages: changes, warnings, product });
    }
  }
  if (rows.length === 0) return fail(unfilled ? 'No product details are filled in yet. Add UPCs, costs or case packs to the rows you want to import.' : 'The sheet has no products.');
  return { rows, unfilled, error: null };
}

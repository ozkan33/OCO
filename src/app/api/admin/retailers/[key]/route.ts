import { NextResponse } from 'next/server';
import { getUserFromToken } from '../../../../../../lib/apiAuth';
import { logger } from '../../../../../../lib/logger';
import { Capability, getRoleFromUser, hasCapability } from '../../../../../../lib/rbac';
import { loadRetailerHub } from '../../../../../../lib/retailerHub';

// GET /api/admin/retailers/[key] - one retailer across every brand scorecard
export async function GET(request: Request, { params }: { params: Promise<{ key: string }> }) {
  let role;
  try {
    role = getRoleFromUser(await getUserFromToken(request));
  } catch {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!hasCapability(role, Capability.SALES_READ) || !hasCapability(role, Capability.ADMIN_ACCESS)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  try {
    const { key } = await params;
    const hub = await loadRetailerHub(key);
    if (!hub) return NextResponse.json({ error: 'Retailer not found' }, { status: 404 });
    return NextResponse.json({ ...hub, canEdit: hasCapability(role, Capability.SCORECARD_WRITE) });
  } catch (err) {
    logger.error('Retailer GET failed:', err);
    return NextResponse.json({ error: 'Failed to load retailer' }, { status: 500 });
  }
}

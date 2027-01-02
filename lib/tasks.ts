import { z } from 'zod';
import { NextResponse } from 'next/server';
import { supabaseAdmin } from './supabaseAdmin';
import { getUserFromToken } from './apiAuth';
import { logger } from './logger';
import { capitalizeEmailPrefix } from './commentAuthors';
import { Capability, Role, ROLE_LABELS, getRoleFromUser, hasCapability } from './rbac';
import { TASK_CATEGORIES, TASK_PRIORITIES } from './taskTypes';

export interface Actor { id: string; role: Role }

const priority = z.enum(TASK_PRIORITIES);
export const deliverableSchema = z.object({
  title: z.string().trim().min(1).max(300),
  assigneeId: z.string().uuid().nullable().default(null),
  priority: priority.default('Medium'),
});
const taskFields = {
  title: z.string().trim().min(1, 'Title is required').max(300),
  description: z.string().max(10000),
  scorecardId: z.string().uuid().nullable(),
  customerKey: z.string().max(200).nullable(),
  customer: z.string().trim().max(200).nullable(),
  category: z.enum(TASK_CATEGORIES),
  priority,
  deadline: z.string().date().nullable(),
};
export const createTaskSchema = z.object({ ...taskFields, deliverables: z.array(deliverableSchema).max(50) });
export const patchTaskSchema = z.object({ ...taskFields, done: z.boolean() }).partial();

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function requireStaff(request: Request): Promise<Actor> {
  const user = await getUserFromToken(request).catch(() => { throw new HttpError(401, 'Unauthorized'); });
  const role = getRoleFromUser(user);
  if (!role || !hasCapability(role, Capability.ADMIN_ACCESS)) throw new HttpError(403, 'Forbidden');
  return { id: user.id, role };
}

export const canManageAny = (a: Actor) => hasCapability(a.role, Capability.SCORECARD_WRITE);

export const seesAllTasks = (a: Actor) => hasCapability(a.role, Capability.ADMIN_FULL);

// Everyone but admins sees only work they created or were assigned.
export const canSeeTask = (a: Actor, t: { created_by: string | null; task_deliverables: { assignee_id: string | null }[] }) =>
  seesAllTasks(a) || t.created_by === a.id || t.task_deliverables.some(d => d.assignee_id === a.id);

export async function loadTaskFor(actor: Actor, id: string) {
  if (!z.string().uuid().safeParse(id).success) throw new HttpError(404, 'Task not found');
  const { data, error } = await supabaseAdmin.from('tasks').select('*, task_deliverables(*)').eq('id', id).maybeSingle();
  if (error) throw error;
  if (!data || !canSeeTask(actor, data as any)) throw new HttpError(404, 'Task not found');
  return data as any;
}

export async function listTeam(): Promise<{ id: string; name: string; role: string }[]> {
  const team: { id: string; name: string; role: string }[] = [];
  for (let page = 1; ; page++) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    for (const u of data.users) {
      const role = getRoleFromUser(u);
      if (!role || !hasCapability(role, Capability.ADMIN_ACCESS)) continue;
      const saved = typeof u.user_metadata?.name === 'string' ? u.user_metadata.name.trim() : '';
      team.push({ id: u.id, name: saved || capitalizeEmailPrefix(u.email), role: ROLE_LABELS[role] });
    }
    if (data.users.length < 200) break;
  }
  return team.sort((a, b) => a.name.localeCompare(b.name));
}

export async function assertStaffAssignees(ids: (string | null | undefined)[]) {
  const wanted = [...new Set(ids.filter((x): x is string => !!x))];
  if (!wanted.length) return;
  const team = new Set((await listTeam()).map(t => t.id));
  if (wanted.some(id => !team.has(id))) throw new HttpError(400, 'Tasks can only be assigned to team members');
}

export async function brandNameFor(scorecardId: string | null): Promise<string | null> {
  if (!scorecardId) return null;
  const { data, error } = await supabaseAdmin.from('user_scorecards').select('title').eq('id', scorecardId).maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(400, 'Brand not found');
  return data.title;
}

export async function handleTaskRoute(fn: () => Promise<NextResponse>): Promise<NextResponse> {
  try {
    return await fn();
  } catch (err: any) {
    if (err instanceof HttpError) return NextResponse.json({ error: err.message }, { status: err.status });
    if (err instanceof z.ZodError) return NextResponse.json({ error: err.issues[0]?.message ?? 'Invalid request' }, { status: 400 });
    if (err instanceof SyntaxError) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
    if (err?.code === '42P01' || err?.code === 'PGRST205' || err?.code === 'PGRST200') {
      return NextResponse.json({ error: 'Tasks tables are missing', setupRequired: true }, { status: 503 });
    }
    logger.error('Tasks route failed:', err);
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 });
  }
}

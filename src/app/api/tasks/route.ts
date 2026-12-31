import { NextResponse } from 'next/server';
import { supabaseAdmin } from '../../../../lib/supabaseAdmin';
import { Role } from '../../../../lib/rbac';
import { assertStaffAssignees, brandNameFor, canManageAny, canSeeTask, createTaskSchema, handleTaskRoute, HttpError, listTeam, requireStaff } from '../../../../lib/tasks';
import { notifyTask } from '../../../../lib/taskNotifications';
import type { Task, TaskListResponse } from '../../../../lib/taskTypes';

const PAGE = 1000;

// GET /api/tasks - every task the caller may see, plus the people to assign to
export async function GET(request: Request) {
  return handleTaskRoute(async () => {
    const actor = await requireStaff(request);
    const rows: any[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabaseAdmin
        .from('tasks')
        .select('*, task_deliverables(*), task_updates(count)')
        .order('deadline', { ascending: true, nullsFirst: false })
        .order('number', { ascending: false })
        .range(from, from + PAGE - 1);
      if (error) throw error;
      rows.push(...(data ?? []));
      if (!data || data.length < PAGE) break;
    }
    const team = await listTeam();
    const manage = canManageAny(actor);
    const tasks: Task[] = rows.filter(t => canSeeTask(actor, t)).map(t => ({
      id: t.id, number: t.number, title: t.title, description: t.description,
      scorecardId: t.scorecard_id, brand: t.brand_name, customerKey: t.customer_key, customer: t.customer_name,
      category: t.category, priority: t.priority, deadline: t.deadline, done: !!t.completed_at,
      createdBy: t.created_by, createdAt: t.created_at, updateCount: t.task_updates?.[0]?.count ?? 0,
      deliverables: [...t.task_deliverables]
        .sort((a: any, b: any) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
        .map((d: any) => ({ id: d.id, title: d.title, assigneeId: d.assignee_id, priority: d.priority, done: !!d.completed_at })),
      canEdit: manage || t.created_by === actor.id,
      canDelete: actor.role === Role.ADMIN || t.created_by === actor.id,
    }));
    const body: TaskListResponse = { tasks, team, people: Object.fromEntries(team.map(p => [p.id, p.name])), me: actor.id, canCreate: manage };
    return NextResponse.json(body);
  });
}

// POST /api/tasks - create a task with its deliverables
export async function POST(request: Request) {
  return handleTaskRoute(async () => {
    const actor = await requireStaff(request);
    if (!canManageAny(actor)) throw new HttpError(403, 'Forbidden');
    const input = createTaskSchema.parse(await request.json());
    const [brand] = await Promise.all([brandNameFor(input.scorecardId), assertStaffAssignees(input.deliverables.map(d => d.assigneeId))]);

    const { data: task, error } = await supabaseAdmin.from('tasks').insert({
      title: input.title, description: input.description, scorecard_id: input.scorecardId, brand_name: brand,
      customer_key: input.customerKey, customer_name: input.customer, category: input.category,
      priority: input.priority, deadline: input.deadline, created_by: actor.id,
    }).select('id').single();
    if (error) throw error;

    if (input.deliverables.length) {
      const { error: dErr } = await supabaseAdmin.from('task_deliverables').insert(
        input.deliverables.map(d => ({ task_id: task.id, title: d.title, assignee_id: d.assigneeId, priority: d.priority })),
      );
      if (dErr) {
        await supabaseAdmin.from('tasks').delete().eq('id', task.id);
        throw dErr;
      }
    }
    await notifyTask('task_assigned', { id: task.id, title: input.title, brand_name: brand }, actor.id, input.deliverables.map(d => d.assigneeId));
    return NextResponse.json({ id: task.id }, { status: 201 });
  });
}

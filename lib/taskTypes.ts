// Client-safe shapes shared by /api/tasks and the Tasks page.
export const TASK_CATEGORIES = ['Category Review', 'File Center', 'Info Request', 'Meetings', 'Merchandising/Sales', 'Product Updates', 'Promotions', 'Sample Request', 'Store Visit', 'Other'] as const;
export const TASK_PRIORITIES = ['High', 'Medium', 'Low'] as const;
export type Priority = (typeof TASK_PRIORITIES)[number];

export interface Deliverable { id: string; title: string; assigneeId: string | null; priority: Priority; done: boolean }
export interface Task {
  id: string; number: number; title: string; description: string;
  scorecardId: string | null; brand: string | null; customerKey: string | null; customer: string | null;
  category: string; priority: Priority; deadline: string | null; done: boolean;
  createdBy: string | null; createdAt: string; updateCount: number; deliverables: Deliverable[];
  canEdit: boolean; canDelete: boolean;
}
export interface TaskUpdate { id: string; author: string; body: string; at: string }
export interface TaskListResponse { tasks: Task[]; team: { id: string; name: string; role: string }[]; people: Record<string, string>; me: string; seesAll: boolean }

export type TaskAlert = 'task_assigned' | 'task_update';
export const isTaskAlert = (action: string): action is TaskAlert => action === 'task_assigned' || action === 'task_update';
export const OPEN_TASK_EVENT = 'admin:open-task';

-- Internal team tasks, each tied to a brand (scorecard) and a retailer.
-- One task has one deliverable per piece of assigned work; progress rolls up
-- from them. "Past due" is computed from the deadline, never stored.
-- No client policies: all access goes through /api/tasks with the service role.
CREATE TABLE IF NOT EXISTS tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  number BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  scorecard_id UUID REFERENCES user_scorecards(id) ON DELETE SET NULL,
  brand_name TEXT,
  customer_key TEXT,
  customer_name TEXT,
  category TEXT NOT NULL DEFAULT 'Other',
  priority TEXT NOT NULL DEFAULT 'Medium' CHECK (priority IN ('High', 'Medium', 'Low')),
  deadline DATE,
  completed_at TIMESTAMPTZ,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_tasks_open_deadline ON tasks (deadline) WHERE completed_at IS NULL;

CREATE TABLE IF NOT EXISTS task_deliverables (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id UUID NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  assignee_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  priority TEXT NOT NULL DEFAULT 'Medium' CHECK (priority IN ('High', 'Medium', 'Low')),
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_task_deliverables_task ON task_deliverables (task_id);
CREATE INDEX IF NOT EXISTS idx_task_deliverables_assignee ON task_deliverables (assignee_id);

CREATE TABLE IF NOT EXISTS task_updates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id UUID NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_task_updates_task ON task_updates (task_id, created_at);

ALTER TABLE tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_deliverables ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_updates ENABLE ROW LEVEL SECURITY;

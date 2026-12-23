-- Organisation: tasks, recurring tasks, projects and milestones, scoped by space
-- (private = owner only, common = household members by module level).
CREATE TABLE IF NOT EXISTS org_projects (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','done','archived')),
  due_date TEXT,
  budget_cents INTEGER,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_org_projects_space ON org_projects(space_id);
CREATE TABLE IF NOT EXISTS org_milestones (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES org_projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  due_date TEXT,
  done_at TEXT
);
CREATE TABLE IF NOT EXISTS org_tasks (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL,
  project_id TEXT REFERENCES org_projects(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  due_date TEXT,
  priority INTEGER NOT NULL DEFAULT 1 CHECK (priority BETWEEN 0 AND 2),
  recurrence TEXT NOT NULL DEFAULT 'none' CHECK (recurrence IN ('none','daily','weekly','monthly','yearly')),
  remind_days INTEGER NOT NULL DEFAULT 0,
  assignee_user_id TEXT,
  created_by TEXT,
  done_at TEXT,
  last_done_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_org_tasks_space ON org_tasks(space_id, done_at, due_date);

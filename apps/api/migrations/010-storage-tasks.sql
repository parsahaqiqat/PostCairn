CREATE TABLE storage_tasks (
    id uuid PRIMARY KEY,
    account_id text NOT NULL,
    domain text NOT NULL,
    address text NOT NULL,
    created_by text NOT NULL,
    action text NOT NULL CHECK (action IN ('quota', 'suspend')),
    quota_bytes bigint,
    previous_quota_bytes bigint,
    reason text NOT NULL CHECK (length(reason) BETWEEN 3 AND 500),
    run_at timestamptz NOT NULL,
    available_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    finished_at timestamptz,
    status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'completed', 'cancelled', 'failed')),
    attempts integer NOT NULL DEFAULT 0,
    failure_code text
);

CREATE UNIQUE INDEX storage_tasks_pending_action ON storage_tasks (account_id, action) WHERE status = 'scheduled';
CREATE INDEX storage_tasks_due ON storage_tasks (available_at) WHERE status = 'scheduled';

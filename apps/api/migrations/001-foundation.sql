CREATE TABLE oauth_flows (
    state_hash text PRIMARY KEY,
    browser_hash text NOT NULL,
    verifier text NOT NULL,
    expires_at timestamptz NOT NULL
);

CREATE TABLE oauth_sessions (
    id_hash text PRIMARY KEY,
    account_id text NOT NULL,
    username text NOT NULL,
    sealed_tokens text NOT NULL,
    token_expires_at timestamptz NOT NULL,
    absolute_expires_at timestamptz NOT NULL,
    idle_expires_at timestamptz NOT NULL
);
CREATE INDEX oauth_sessions_account ON oauth_sessions (account_id);

CREATE TABLE app_roles (
    account_id text NOT NULL,
    role text NOT NULL CHECK (role IN ('owner','security_admin','domain_admin','mail_operator','compliance_reviewer')),
    domain text NOT NULL DEFAULT '',
    PRIMARY KEY (account_id, role, domain)
);

CREATE TABLE enrollment (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    activated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE api_keys (
    id uuid PRIMARY KEY,
    label text NOT NULL,
    verifier text NOT NULL,
    sender text NOT NULL,
    minute_quota integer NOT NULL CHECK (minute_quota BETWEEN 1 AND 60),
    day_quota integer NOT NULL CHECK (day_quota BETWEEN 1 AND 1000),
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    revoked_at timestamptz
);

CREATE TABLE api_key_usage_buckets (
    key_id uuid NOT NULL REFERENCES api_keys(id),
    bucket text NOT NULL,
    starts_at timestamptz NOT NULL,
    usage integer NOT NULL DEFAULT 0,
    PRIMARY KEY (key_id, bucket, starts_at)
);

CREATE TABLE send_jobs (
    id uuid PRIMARY KEY,
    key_id uuid NOT NULL REFERENCES api_keys(id),
    idempotency_key text NOT NULL,
    digest text NOT NULL,
    sealed_payload text,
    recipient_count integer NOT NULL,
    status text NOT NULL CHECK (status IN ('accepted','processing','submission_unknown','submitted','failed','cancelled')),
    upstream_message_id text,
    upstream_submission_id text,
    failure_code text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (key_id, idempotency_key)
);
CREATE INDEX send_jobs_ready ON send_jobs (created_at) WHERE status = 'accepted';

CREATE TABLE audit_events (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    time timestamptz NOT NULL DEFAULT now(),
    actor text NOT NULL,
    action text NOT NULL,
    target text NOT NULL,
    request_id text,
    outcome text NOT NULL,
    metadata jsonb NOT NULL DEFAULT '{}'
);

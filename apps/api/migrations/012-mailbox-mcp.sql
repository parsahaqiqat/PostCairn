ALTER TABLE oauth_flows ADD COLUMN mcp_flow text;

CREATE TABLE mcp_clients (
    id uuid PRIMARY KEY,
    label text NOT NULL,
    redirects text[] NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE mcp_flows (
    id_hash text PRIMARY KEY,
    client_id uuid NOT NULL REFERENCES mcp_clients(id),
    redirect_uri text NOT NULL,
    challenge text NOT NULL,
    state text NOT NULL,
    expires_at timestamptz NOT NULL
);
CREATE INDEX mcp_flows_expiry ON mcp_flows(expires_at);

CREATE TABLE mcp_grants (
    id uuid PRIMARY KEY,
    session_id text NOT NULL REFERENCES oauth_sessions(id_hash) ON DELETE CASCADE,
    client_id uuid NOT NULL REFERENCES mcp_clients(id),
    scopes text[] NOT NULL,
    code_hash text UNIQUE,
    code_expires_at timestamptz NOT NULL,
    redirect_uri text NOT NULL,
    challenge text NOT NULL,
    token_hash text UNIQUE,
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX mcp_grants_session ON mcp_grants(session_id);
CREATE INDEX mcp_grants_expiry ON mcp_grants(expires_at);
CREATE INDEX mcp_grants_client ON mcp_grants(client_id);
CREATE INDEX mcp_flows_client ON mcp_flows(client_id);

CREATE TABLE mcp_approvals (
    id uuid PRIMARY KEY,
    grant_id uuid NOT NULL REFERENCES mcp_grants(id) ON DELETE CASCADE,
    operation text NOT NULL CHECK (operation IN ('send_message','delete_message')),
    sealed_arguments text,
    report jsonb,
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processing','completed','rejected','failed')),
    expires_at timestamptz NOT NULL,
    request_key uuid NOT NULL,
    UNIQUE (grant_id, request_key)
);
CREATE INDEX mcp_approvals_pending_expiry ON mcp_approvals(expires_at) WHERE sealed_arguments IS NOT NULL;

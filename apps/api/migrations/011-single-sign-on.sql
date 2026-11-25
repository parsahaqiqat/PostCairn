CREATE TABLE sso_providers (
    id text PRIMARY KEY,
    label text NOT NULL,
    issuer text NOT NULL,
    client_id text NOT NULL,
    auth_method text NOT NULL CHECK (auth_method IN ('none', 'client_secret_basic', 'client_secret_post')),
    sealed_secret text,
    metadata jsonb NOT NULL,
    enabled boolean NOT NULL DEFAULT false,
    logo bytea,
    revision integer NOT NULL DEFAULT 1,
    UNIQUE (issuer, client_id)
);

CREATE TABLE sso_flows (
    state_hash text PRIMARY KEY,
    browser_hash text NOT NULL,
    provider_id text NOT NULL REFERENCES sso_providers(id) ON DELETE CASCADE,
    revision integer NOT NULL,
    nonce text NOT NULL,
    verifier text NOT NULL,
    theme text,
    expires_at timestamptz NOT NULL
);
CREATE INDEX sso_flows_expiry ON sso_flows(expires_at);

CREATE TABLE sso_pending (
    token_hash text PRIMARY KEY,
    provider_id text NOT NULL REFERENCES sso_providers(id) ON DELETE CASCADE,
    revision integer NOT NULL,
    subject_hash text NOT NULL,
    expires_at timestamptz NOT NULL
);
CREATE INDEX sso_pending_expiry ON sso_pending(expires_at);

CREATE TABLE sso_links (
    id uuid PRIMARY KEY,
    provider_id text NOT NULL REFERENCES sso_providers(id) ON DELETE CASCADE,
    subject_hash text NOT NULL,
    account_id text NOT NULL,
    username text NOT NULL,
    sealed_tokens text NOT NULL,
    token_expires_at timestamptz NOT NULL,
    UNIQUE (provider_id, subject_hash),
    UNIQUE (provider_id, account_id)
);
CREATE INDEX sso_links_account ON sso_links(account_id);

ALTER TABLE oauth_flows ADD COLUMN sso_pending_hash text;
ALTER TABLE oauth_sessions ALTER COLUMN sealed_tokens DROP NOT NULL;
ALTER TABLE oauth_sessions ADD COLUMN sso_link_id uuid REFERENCES sso_links(id) ON DELETE CASCADE;
ALTER TABLE oauth_sessions ADD CONSTRAINT oauth_session_credential CHECK (
    (sealed_tokens IS NULL) <> (sso_link_id IS NULL)
);
CREATE INDEX oauth_sessions_sso ON oauth_sessions(sso_link_id) WHERE sso_link_id IS NOT NULL;

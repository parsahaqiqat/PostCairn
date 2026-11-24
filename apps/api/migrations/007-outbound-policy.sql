CREATE TABLE outbound_policy_revisions (
    scope text NOT NULL,
    version integer NOT NULL CHECK (version > 0),
    max_recipients integer NOT NULL CHECK (max_recipients BETWEEN 1 AND 50),
    blocked_domains text[] NOT NULL CHECK (cardinality(blocked_domains) <= 32),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (scope,version)
);

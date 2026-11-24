CREATE TABLE domain_verifications (
    domain_id text PRIMARY KEY,
    domain_name text NOT NULL UNIQUE,
    challenge text NOT NULL,
    verified_at timestamptz
);

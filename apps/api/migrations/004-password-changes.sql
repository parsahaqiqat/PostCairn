CREATE TABLE password_change_requirements (
    account_id text PRIMARY KEY,
    phase text NOT NULL CHECK (phase IN ('pending', 'required')),
    verifier text CHECK (verifier IS NULL OR length(verifier) = 64),
    updated_at timestamptz NOT NULL DEFAULT now()
);

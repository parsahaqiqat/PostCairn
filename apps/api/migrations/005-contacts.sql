CREATE TABLE contacts (
    id uuid PRIMARY KEY,
    owner_id text NOT NULL,
    email_verifier text NOT NULL,
    sealed_contact text NOT NULL,
    UNIQUE (owner_id, email_verifier)
);

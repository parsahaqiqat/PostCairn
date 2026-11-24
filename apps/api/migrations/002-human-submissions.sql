CREATE TABLE human_submissions (
    account_id text NOT NULL,
    idempotency_key uuid NOT NULL,
    digest text NOT NULL,
    status text NOT NULL CHECK(status IN ('processing','submitted','failed','submission_unknown')),
    upstream_message_id text,
    upstream_submission_id text,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(account_id,idempotency_key)
);

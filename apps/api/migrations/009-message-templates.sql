CREATE TABLE message_templates (
    id uuid PRIMARY KEY,
    scope text NOT NULL,
    sealed_template text NOT NULL,
    revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX message_templates_scope ON message_templates(scope, updated_at DESC);

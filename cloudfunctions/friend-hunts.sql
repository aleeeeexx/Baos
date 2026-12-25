-- CloudBase PostgreSQL. Create and secure the ledger together, before exposing it.
DO $migration$
BEGIN
  CREATE TABLE public.friend_hunts (
    id text PRIMARY KEY CHECK (id ~ '^[0-9a-f]{32}$'),
    state text NOT NULL CHECK (state IN ('invite', 'opened', 'earned', 'spent', 'receipt')),
    owner text,
    day date,
    initial text,
    selected text,
    target text,
    spend_id text,
    granted_by text,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((state = 'invite' AND owner IS NULL AND day IS NULL) OR
           (state <> 'invite' AND owner IS NOT NULL AND day IS NOT NULL)),
    CHECK (state <> 'receipt' OR (initial IS NOT NULL AND selected IS NOT NULL AND target IS NOT NULL)),
    CHECK (state <> 'spent' OR spend_id IS NOT NULL)
  );
  CREATE INDEX friend_hunts_balance ON public.friend_hunts (owner, day, state);
  CREATE UNIQUE INDEX friend_hunts_one_debit ON public.friend_hunts (spend_id) WHERE spend_id IS NOT NULL;
  CREATE UNIQUE INDEX friend_hunts_one_grant ON public.friend_hunts (granted_by) WHERE granted_by IS NOT NULL;
  ALTER TABLE public.friend_hunts ENABLE ROW LEVEL SECURITY;
  REVOKE ALL ON public.friend_hunts FROM PUBLIC, anon, authenticated, service_role;
  GRANT SELECT, INSERT, UPDATE ON public.friend_hunts TO service_role;
  CREATE POLICY friend_hunts_server ON public.friend_hunts FOR ALL TO service_role USING (true) WITH CHECK (true);
END
$migration$;

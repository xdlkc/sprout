#!/bin/sh
# Idempotent PostgreSQL 17 initializer & migration runner for Sprout Self-Hosted Mode.
# Works both inside /docker-entrypoint-initdb.d/ and as a standalone runner against a live DB.
set -eu

DB_USER="${POSTGRES_USER:-${PGUSER:-postgres}}"
DB_NAME="${POSTGRES_DB:-${PGDATABASE:-sprout}}"
APP_ROLE="${DATABASE_APP_ROLE:-anxinya_app}"

case "$APP_ROLE" in
  postgres|root|rds_superuser|supabase_admin|""|[!a-z_]*|*[!a-z0-9_]*)
    echo "ERROR: DATABASE_APP_ROLE ('$APP_ROLE') must be a valid non-superuser PostgreSQL identifier" >&2
    exit 1
    ;;
esac

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
if [ -n "${MIGRATIONS_DIR:-}" ] && [ -d "$MIGRATIONS_DIR" ]; then
  MIG_DIR="$MIGRATIONS_DIR"
elif [ -d "/opt/sprout-migrations" ]; then
  MIG_DIR="/opt/sprout-migrations"
elif [ -d "$SCRIPT_DIR/../../cloudbase/migrations" ]; then
  MIG_DIR="$SCRIPT_DIR/../../cloudbase/migrations"
else
  echo "ERROR: Could not locate cloudbase/migrations directory" >&2
  exit 1
fi

run_psql() {
  psql -v ON_ERROR_STOP=1 --username "$DB_USER" --dbname "$DB_NAME" "$@"
}

echo "[sprout-init] Bootstrapping pgcrypto, JWT auth helpers, and non-superuser RLS roles (app_role=$APP_ROLE)..."
run_psql <<SQL
CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO \$\$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  ELSE
    ALTER ROLE anon NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  ELSE
    ALTER ROLE authenticated NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  ELSE
    ALTER ROLE service_role NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;

  -- Non-superuser, NOBYPASSRLS owner for tables and SECURITY DEFINER RPCs so
  -- PostgreSQL FORCE ROW LEVEL SECURITY is enforced even inside SECURITY DEFINER!
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anxinya_owner') THEN
    CREATE ROLE anxinya_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  ELSE
    ALTER ROLE anxinya_owner NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${APP_ROLE}') THEN
    CREATE ROLE ${APP_ROLE} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  ELSE
    ALTER ROLE ${APP_ROLE} NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
END
\$\$;

GRANT authenticated, service_role TO anxinya_owner;
GRANT ${APP_ROLE} TO CURRENT_USER;

CREATE SCHEMA IF NOT EXISTS auth;

CREATE OR REPLACE FUNCTION auth.jwt()
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = pg_catalog
AS \$\$
  SELECT CASE
    WHEN nullif(current_setting('request.jwt.claims', true), '') IS NULL THEN '{}'::jsonb
    ELSE current_setting('request.jwt.claims', true)::jsonb
  END;
\$\$;

CREATE OR REPLACE FUNCTION auth.role()
RETURNS text
LANGUAGE sql
STABLE
SET search_path = pg_catalog
AS \$\$
  SELECT coalesce(
    nullif(pg_catalog.jsonb_extract_path_text(auth.jwt(), 'role'), ''),
    nullif(current_setting('request.jwt.claim.role', true), '')
  );
\$\$;

CREATE OR REPLACE FUNCTION auth.uid()
RETURNS text
LANGUAGE sql
STABLE
SET search_path = pg_catalog
AS \$\$
  SELECT coalesce(
    nullif(pg_catalog.jsonb_extract_path_text(auth.jwt(), 'sub'), ''),
    nullif(current_setting('request.jwt.claim.sub', true), '')
  );
\$\$;

GRANT USAGE ON SCHEMA public, auth TO anon, authenticated, service_role, anxinya_owner, ${APP_ROLE};
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA auth TO PUBLIC, anon, authenticated, service_role, anxinya_owner, ${APP_ROLE};

CREATE TABLE IF NOT EXISTS public._sprout_migrations (
  filename text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public._sprout_migrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public._sprout_migrations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public._sprout_migrations FROM PUBLIC, anon, authenticated, ${APP_ROLE};
SQL

# Apply cloudbase/migrations/*.sql in deterministic filename order
for file in $(LC_ALL=C ls "$MIG_DIR"/*.sql 2>/dev/null); do
  base=$(basename "$file")
  escaped=$(printf "%s" "$base" | sed "s/'/''/g")
  already=$(run_psql -tAq -c "SELECT 1 FROM public._sprout_migrations WHERE filename = '$escaped' LIMIT 1;")
  if [ "$already" = "1" ]; then
    echo "[sprout-init] Skipping already applied migration: $base"
    continue
  fi
  echo "[sprout-init] Applying migration: $base"
  run_psql -f "$file"
  run_psql -c "INSERT INTO public._sprout_migrations (filename) VALUES ('$escaped') ON CONFLICT (filename) DO NOTHING;"
done

echo "[sprout-init] Enforcing non-superuser ownership, FORCE RLS policies, and least-privilege RPC grants..."
run_psql <<SQL
DO \$\$
DECLARE
  r record;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'anxinya_agent_private') THEN
    EXECUTE 'ALTER SCHEMA anxinya_agent_private OWNER TO anxinya_owner';
  END IF;

  FOR r IN
    SELECT schemaname, tablename
    FROM pg_tables
    WHERE (schemaname = 'public' AND tablename LIKE 'anxinya_%')
       OR schemaname = 'anxinya_agent_private'
  LOOP
    EXECUTE format('ALTER TABLE %I.%I OWNER TO anxinya_owner', r.schemaname, r.tablename);
  END LOOP;

  FOR r IN
    SELECT n.nspname AS schema_name, p.proname AS func_name, pg_get_function_identity_arguments(p.oid) AS args
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE (n.nspname = 'public' AND p.proname LIKE 'anxinya_%')
       OR n.nspname = 'anxinya_agent_private'
  LOOP
    EXECUTE format('ALTER FUNCTION %I.%I(%s) OWNER TO anxinya_owner', r.schema_name, r.func_name, r.args);
  END LOOP;

  -- Clean up any ad-hoc policies on the 3 journal tables from earlier manual/Phase-1 provisioning
  FOR r IN
    SELECT policyname, tablename
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('anxinya_families', 'anxinya_members', 'anxinya_creation_receipts')
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', r.policyname, r.tablename);
  END LOOP;
END
\$\$;

-- Only the non-login RPC owner can execute the multi-row onboarding and
-- membership checks. Do not recurse into members from its own policy.
ALTER TABLE public.anxinya_families ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.anxinya_families FORCE ROW LEVEL SECURITY;
CREATE POLICY journal_rpc ON public.anxinya_families FOR ALL TO anxinya_owner
  USING (auth.role() IN ('anon','authenticated','service_role'))
  WITH CHECK (auth.role() IN ('anon','authenticated','service_role'));
ALTER TABLE public.anxinya_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.anxinya_members FORCE ROW LEVEL SECURITY;
CREATE POLICY journal_rpc ON public.anxinya_members FOR ALL TO anxinya_owner
  USING (auth.role() IN ('anon','authenticated','service_role'))
  WITH CHECK (auth.role() IN ('anon','authenticated','service_role'));
ALTER TABLE public.anxinya_creation_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.anxinya_creation_receipts FORCE ROW LEVEL SECURITY;
CREATE POLICY journal_rpc ON public.anxinya_creation_receipts FOR ALL TO anxinya_owner
  USING (auth.role() IN ('anon','authenticated','service_role'))
  WITH CHECK (auth.role() IN ('anon','authenticated','service_role'));

-- Harness & platform tables: explicitly enforce both ENABLE + FORCE ROW LEVEL SECURITY.
ALTER TABLE public.anxinya_family_memories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.anxinya_family_memories FORCE ROW LEVEL SECURITY;
ALTER TABLE public.anxinya_agent_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.anxinya_agent_sessions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.anxinya_agent_recall ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.anxinya_agent_recall FORCE ROW LEVEL SECURITY;
ALTER TABLE public.anxinya_family_evolution ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.anxinya_family_evolution FORCE ROW LEVEL SECURITY;
ALTER TABLE public.anxinya_platform_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.anxinya_platform_config FORCE ROW LEVEL SECURITY;
ALTER TABLE public.anxinya_platform_skills ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.anxinya_platform_skills FORCE ROW LEVEL SECURITY;
ALTER TABLE public.anxinya_platform_evolution ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.anxinya_platform_evolution FORCE ROW LEVEL SECURITY;
ALTER TABLE anxinya_agent_private.pending_turns ENABLE ROW LEVEL SECURITY;
ALTER TABLE anxinya_agent_private.pending_turns FORCE ROW LEVEL SECURITY;

-- Tighten FORCE RLS policies so authenticated vs service_role is checked against auth.role()
-- even when SECURITY DEFINER runs as non-superuser anxinya_owner (NOBYPASSRLS).
DROP POLICY IF EXISTS anxinya_family_memories_member_policy ON public.anxinya_family_memories;
CREATE POLICY anxinya_family_memories_member_policy ON public.anxinya_family_memories
  FOR ALL TO authenticated
  USING (auth.role() = 'authenticated' AND EXISTS (SELECT 1 FROM public.anxinya_members m WHERE m.family_code = anxinya_family_memories.family_code AND m.openid = auth.uid()))
  WITH CHECK (auth.role() = 'authenticated' AND EXISTS (SELECT 1 FROM public.anxinya_members m WHERE m.family_code = anxinya_family_memories.family_code AND m.openid = auth.uid()));

DROP POLICY IF EXISTS anxinya_family_memories_service_policy ON public.anxinya_family_memories;
CREATE POLICY anxinya_family_memories_service_policy ON public.anxinya_family_memories
  FOR ALL TO service_role
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');

DROP POLICY IF EXISTS anxinya_agent_sessions_member_policy ON public.anxinya_agent_sessions;
CREATE POLICY anxinya_agent_sessions_member_policy ON public.anxinya_agent_sessions
  FOR ALL TO authenticated
  USING (auth.role() = 'authenticated' AND EXISTS (SELECT 1 FROM public.anxinya_members m WHERE m.family_code = anxinya_agent_sessions.family_code AND m.openid = auth.uid()))
  WITH CHECK (auth.role() = 'authenticated' AND EXISTS (SELECT 1 FROM public.anxinya_members m WHERE m.family_code = anxinya_agent_sessions.family_code AND m.openid = auth.uid()));

DROP POLICY IF EXISTS anxinya_agent_sessions_service_policy ON public.anxinya_agent_sessions;
CREATE POLICY anxinya_agent_sessions_service_policy ON public.anxinya_agent_sessions
  FOR ALL TO service_role
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');

DROP POLICY IF EXISTS anxinya_agent_recall_member_policy ON public.anxinya_agent_recall;
CREATE POLICY anxinya_agent_recall_member_policy ON public.anxinya_agent_recall
  FOR ALL TO authenticated
  USING (auth.role() = 'authenticated' AND EXISTS (SELECT 1 FROM public.anxinya_members m WHERE m.family_code = anxinya_agent_recall.family_code AND m.openid = auth.uid()))
  WITH CHECK (auth.role() = 'authenticated' AND EXISTS (SELECT 1 FROM public.anxinya_members m WHERE m.family_code = anxinya_agent_recall.family_code AND m.openid = auth.uid()));

DROP POLICY IF EXISTS anxinya_agent_recall_service_policy ON public.anxinya_agent_recall;
CREATE POLICY anxinya_agent_recall_service_policy ON public.anxinya_agent_recall
  FOR ALL TO service_role
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');

DROP POLICY IF EXISTS anxinya_family_evolution_member_policy ON public.anxinya_family_evolution;
CREATE POLICY anxinya_family_evolution_member_policy ON public.anxinya_family_evolution
  FOR ALL TO authenticated
  USING (auth.role() = 'authenticated' AND EXISTS (SELECT 1 FROM public.anxinya_members m WHERE m.family_code = anxinya_family_evolution.family_code AND m.openid = auth.uid()))
  WITH CHECK (auth.role() = 'authenticated' AND EXISTS (SELECT 1 FROM public.anxinya_members m WHERE m.family_code = anxinya_family_evolution.family_code AND m.openid = auth.uid()));

DROP POLICY IF EXISTS anxinya_family_evolution_service_policy ON public.anxinya_family_evolution;
CREATE POLICY anxinya_family_evolution_service_policy ON public.anxinya_family_evolution
  FOR ALL TO service_role
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');

DROP POLICY IF EXISTS pending_turns_member_policy ON anxinya_agent_private.pending_turns;
CREATE POLICY pending_turns_member_policy ON anxinya_agent_private.pending_turns
  FOR ALL TO authenticated
  USING (auth.role() = 'authenticated' AND EXISTS (SELECT 1 FROM public.anxinya_members m WHERE m.family_code = pending_turns.family_code AND m.openid = auth.uid()))
  WITH CHECK (auth.role() = 'authenticated' AND EXISTS (SELECT 1 FROM public.anxinya_members m WHERE m.family_code = pending_turns.family_code AND m.openid = auth.uid()));

DROP POLICY IF EXISTS pending_turns_service_policy ON anxinya_agent_private.pending_turns;
CREATE POLICY pending_turns_service_policy ON anxinya_agent_private.pending_turns
  FOR ALL TO service_role
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');

DROP POLICY IF EXISTS anxinya_platform_config_service_policy ON public.anxinya_platform_config;
CREATE POLICY anxinya_platform_config_service_policy ON public.anxinya_platform_config
  FOR ALL TO service_role
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');

DROP POLICY IF EXISTS anxinya_platform_skills_service_policy ON public.anxinya_platform_skills;
CREATE POLICY anxinya_platform_skills_service_policy ON public.anxinya_platform_skills
  FOR ALL TO service_role
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');

DROP POLICY IF EXISTS anxinya_platform_evolution_service_policy ON public.anxinya_platform_evolution;
CREATE POLICY anxinya_platform_evolution_service_policy ON public.anxinya_platform_evolution
  FOR ALL TO service_role
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');

-- Revoke direct table access from runtime role; expose only RLS-governed RPC entrypoints.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated, ${APP_ROLE};
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, anon, authenticated, ${APP_ROLE};
REVOKE ALL ON SCHEMA anxinya_agent_private FROM PUBLIC, anon, authenticated, service_role, ${APP_ROLE};
REVOKE ALL ON ALL TABLES IN SCHEMA anxinya_agent_private FROM PUBLIC, anon, authenticated, service_role, ${APP_ROLE};
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA anxinya_agent_private FROM PUBLIC, anon, authenticated, service_role, ${APP_ROLE};

GRANT USAGE ON SCHEMA anxinya_agent_private TO anxinya_owner;
GRANT ALL ON ALL TABLES IN SCHEMA public TO anxinya_owner;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO anxinya_owner;
GRANT ALL ON ALL TABLES IN SCHEMA anxinya_agent_private TO anxinya_owner;
GRANT ALL ON ALL SEQUENCES IN SCHEMA anxinya_agent_private TO anxinya_owner;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO anxinya_owner;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA anxinya_agent_private TO anxinya_owner;

REVOKE ALL ON FUNCTION public.anxinya_build_result(text, text) FROM PUBLIC, anon, authenticated, ${APP_ROLE};
GRANT EXECUTE ON FUNCTION public.anxinya_build_result(text, text) TO anxinya_owner;

GRANT EXECUTE ON FUNCTION public.anxinya_rpc(jsonb) TO anon, authenticated, service_role, ${APP_ROLE};
GRANT EXECUTE ON FUNCTION public.anxinya_family_agent_rpc(jsonb) TO authenticated, service_role, ${APP_ROLE};
GRANT EXECUTE ON FUNCTION public.anxinya_platform_admin_rpc(jsonb) TO service_role, ${APP_ROLE};
GRANT EXECUTE ON FUNCTION public.anxinya_valid_storage_object(text, text) TO anon, authenticated, service_role, ${APP_ROLE};
SQL

echo "[sprout-init] Database initialization complete."

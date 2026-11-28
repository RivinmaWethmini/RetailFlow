-- Creates the restricted runtime role used by the NestJS application.
-- Crucially: NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS ensures PostgreSQL
-- Row-Level Security (RLS) policies can NEVER be bypassed by application queries.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'velnora_app') THEN
    CREATE ROLE velnora_app
      LOGIN
      PASSWORD 'velnora_app_local_dev'
      NOSUPERUSER
      NOCREATEDB
      NOCREATEROLE
      NOINHERIT
      NOREPLICATION
      NOBYPASSRLS;
  END IF;
END
$$;

GRANT CONNECT ON DATABASE velnora TO velnora_app;
GRANT USAGE ON SCHEMA public TO velnora_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO velnora_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO velnora_app;

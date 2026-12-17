-- 00_roller.sql: rollen appen kobler til med
-- Kjøres av en administrator (for eksempel postgres). Tabellene eies av
-- administratoren, mens appen bare får de rettighetene den trenger.
-- Passordet kommer fra psql-variabelen app_passord (se scripts/init-db.sh).

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'northline_app') THEN
    CREATE ROLE northline_app LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
END $$;

ALTER ROLE northline_app PASSWORD :'app_passord';

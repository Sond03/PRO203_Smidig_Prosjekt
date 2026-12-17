-- 02_tilgang.sql: dataisolasjon per kunde (H5a)
--
-- Turnip-plattformen er flerleid: flere kunder ligger i samme database, og data
-- skal aldri krysse mellom dem. Vi bruker Row Level Security (RLS) i PostgreSQL.
--
-- Prinsipp:
--   1. Appen kobler til som rollen northline_app. Den eier ingen tabeller og har
--      ikke BYPASSRLS, så RLS gjelder alltid for den.
--   2. For hver forespørsel setter backend app.kunde_id til kunden til den
--      innloggede brukeren, og bare innenfor én transaksjon (SET LOCAL).
--   3. Hver tabell har en regel som bare slipper gjennom rader med samme kunde_id,
--      både ved lesing (USING) og skriving (WITH CHECK).
--   4. Er app.kunde_id ikke satt, blir svaret tomt. Feil i backend gir altså
--      ingen data i stedet for alle data ("fail closed").

-- Rollen appen bruker. Passordet settes i 00_roller.sql / miljøvariabler.
GRANT USAGE ON SCHEMA public TO northline_app;
GRANT SELECT, INSERT, UPDATE ON
  kunde, bruker, prosjekt, kalenderavtale, sone, avvik, erfaring, erfaring_bruk, varsel
  TO northline_app;

-- Hjelpefunksjon: kunden for denne transaksjonen, eller NULL hvis den ikke er satt
CREATE FUNCTION gjeldende_kunde() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('app.kunde_id', true), '')::uuid
$$;

-- Slå på RLS for alle tabeller med kundedata. FORCE gjør at regelen gjelder
-- også for tabelleieren, slik at ingen glemmer den ved en feil.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['bruker','prosjekt','kalenderavtale','sone','avvik',
                           'erfaring','erfaring_bruk','varsel']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY kun_egen_kunde ON %I
         USING (kunde_id = gjeldende_kunde())
         WITH CHECK (kunde_id = gjeldende_kunde())', t);
  END LOOP;
END $$;

ALTER TABLE kunde ENABLE ROW LEVEL SECURITY;
ALTER TABLE kunde FORCE ROW LEVEL SECURITY;
CREATE POLICY kun_egen_kunde ON kunde USING (id = gjeldende_kunde()) WITH CHECK (false);

-- Innlogging: før vi vet hvilken kunde brukeren tilhører, kan RLS ikke slippe
-- noe gjennom. Denne funksjonen slår opp én bruker på e-post og returnerer bare
-- det backend trenger for å starte en sesjon. Den kjører med eierens rettigheter
-- (SECURITY DEFINER), men gir ikke tilgang til noe annet.
CREATE FUNCTION finn_bruker_for_innlogging(p_epost text)
RETURNS TABLE (id uuid, kunde_id uuid, navn text, rolle text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT b.id, b.kunde_id, b.navn, b.rolle
  FROM bruker b
  WHERE lower(b.epost) = lower(p_epost)
$$;

REVOKE ALL ON FUNCTION finn_bruker_for_innlogging(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION finn_bruker_for_innlogging(text) TO northline_app;

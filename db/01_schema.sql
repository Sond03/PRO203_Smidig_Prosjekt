-- Northline / Turnip AS: Ett-klikk-registrering av avvik og erfaring
-- 01_schema.sql: tabeller og regler i databasen
--
-- Alle tabeller med kundedata har kolonnen kunde_id (H5a).
-- Regler som skal gjelde uansett hvilken klient som skriver, ligger her som
-- CHECK-regler og triggere, ikke bare i appen.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE kunde (
  id    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  navn  text NOT NULL UNIQUE
);

CREATE TABLE bruker (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kunde_id     uuid NOT NULL REFERENCES kunde(id),
  navn         text NOT NULL,
  epost        text NOT NULL UNIQUE,
  rolle        text NOT NULL CHECK (rolle IN ('ingenior', 'kvalitetsleder')),
  -- H4: brukeren bestemmer selv om posisjon skal brukes
  posisjon_paa boolean NOT NULL DEFAULT true,
  UNIQUE (kunde_id, id)
);

CREATE TABLE prosjekt (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kunde_id  uuid NOT NULL REFERENCES kunde(id),
  nummer    text NOT NULL,
  navn      text NOT NULL,
  UNIQUE (kunde_id, nummer),
  UNIQUE (kunde_id, id)
);

-- H1: prosjekt foreslås fra avtalene i brukerens kalender
CREATE TABLE kalenderavtale (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kunde_id    uuid NOT NULL REFERENCES kunde(id),
  bruker_id   uuid NOT NULL,
  prosjekt_id uuid NOT NULL,
  tittel      text NOT NULL,
  start_tid   timestamptz NOT NULL,
  slutt_tid   timestamptz NOT NULL,
  CHECK (slutt_tid > start_tid),
  FOREIGN KEY (kunde_id, bruker_id) REFERENCES bruker (kunde_id, id),
  FOREIGN KEY (kunde_id, prosjekt_id) REFERENCES prosjekt (kunde_id, id)
);

-- H1: sted foreslås ved å finne nærmeste sone i prosjektet.
-- Brukerens posisjon sendes bare med i registreringsøyeblikket og lagres aldri.
CREATE TABLE sone (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kunde_id    uuid NOT NULL REFERENCES kunde(id),
  prosjekt_id uuid NOT NULL,
  navn        text NOT NULL,
  breddegrad  double precision NOT NULL,
  lengdegrad  double precision NOT NULL,
  FOREIGN KEY (kunde_id, prosjekt_id) REFERENCES prosjekt (kunde_id, id)
);

-- Sammensatte fremmednøkler (kunde_id, id) gjør at et avvik bare kan peke på
-- prosjekter og brukere hos samme kunde. Det gjelder i alle tabellene under.
CREATE TABLE avvik (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kunde_id         uuid NOT NULL REFERENCES kunde(id),
  bruker_id        uuid NOT NULL,
  prosjekt_id      uuid NOT NULL,
  prosjekt_kilde   text NOT NULL CHECK (prosjekt_kilde IN ('kalender', 'manuell')),
  sted             text NOT NULL,
  sted_kilde       text NOT NULL CHECK (sted_kilde IN ('posisjon', 'manuell')),
  -- H3: om brukeren har bekreftet forslagene før innsending
  bekreftet        boolean NOT NULL DEFAULT false,
  beskrivelse      text NOT NULL DEFAULT '',
  -- H8a-c: om beskrivelsen ble skrevet eller snakket inn
  beskrivelse_kilde text NOT NULL DEFAULT 'tekst' CHECK (beskrivelse_kilde IN ('tekst', 'tale')),
  status           text NOT NULL DEFAULT 'utkast' CHECK (status IN ('utkast', 'sendt', 'lukket')),
  ansvarlig        text,
  opprettet        timestamptz NOT NULL DEFAULT now(),
  lukket           timestamptz,
  -- H2: et avvik kan ikke sendes eller lukkes uten beskrivelse
  CONSTRAINT beskrivelse_kreves CHECK (status = 'utkast' OR length(trim(beskrivelse)) > 0),
  FOREIGN KEY (kunde_id, bruker_id) REFERENCES bruker (kunde_id, id),
  FOREIGN KEY (kunde_id, prosjekt_id) REFERENCES prosjekt (kunde_id, id)
);

-- H7: tre tydelige kategorier for erfaringer, i stedet for fire uklare
CREATE TABLE erfaring (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kunde_id    uuid NOT NULL REFERENCES kunde(id),
  bruker_id   uuid NOT NULL,
  prosjekt_id uuid NOT NULL,
  kategori    text NOT NULL CHECK (kategori IN ('fungerte', 'annerledes', 'tvil')),
  tekst       text NOT NULL CHECK (length(trim(tekst)) > 0),
  opprettet   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (kunde_id, id),
  FOREIGN KEY (kunde_id, bruker_id) REFERENCES bruker (kunde_id, id),
  FOREIGN KEY (kunde_id, prosjekt_id) REFERENCES prosjekt (kunde_id, id)
);

-- H6: logg over når en erfaring blir brukt i et annet prosjekt
CREATE TABLE erfaring_bruk (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kunde_id    uuid NOT NULL REFERENCES kunde(id),
  erfaring_id uuid NOT NULL,
  prosjekt_id uuid NOT NULL,
  brukt_av    uuid NOT NULL,
  hvordan     text NOT NULL,
  opprettet   timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (kunde_id, erfaring_id) REFERENCES erfaring (kunde_id, id),
  FOREIGN KEY (kunde_id, prosjekt_id) REFERENCES prosjekt (kunde_id, id),
  FOREIGN KEY (kunde_id, brukt_av) REFERENCES bruker (kunde_id, id)
);

-- H6: varsel til den som delte erfaringen
CREATE TABLE varsel (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kunde_id  uuid NOT NULL REFERENCES kunde(id),
  bruker_id uuid NOT NULL,
  tekst     text NOT NULL,
  lest      boolean NOT NULL DEFAULT false,
  opprettet timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (kunde_id, bruker_id) REFERENCES bruker (kunde_id, id)
);

CREATE INDEX ON avvik (kunde_id, status);
CREATE INDEX ON erfaring (kunde_id, bruker_id);
CREATE INDEX ON kalenderavtale (bruker_id, start_tid);

-- H6: når en erfaring blir brukt, får den som delte den et varsel automatisk.
-- Triggeren kjører med rettighetene til den som skriver, og varselet får samme
-- kunde_id som erfaringen. Dermed kan varsler aldri havne hos en annen kunde.
CREATE FUNCTION lag_varsel_ved_bruk() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  e erfaring%ROWTYPE;
  p prosjekt%ROWTYPE;
BEGIN
  SELECT * INTO e FROM erfaring WHERE id = NEW.erfaring_id;
  SELECT * INTO p FROM prosjekt WHERE id = NEW.prosjekt_id;
  IF e.kunde_id IS DISTINCT FROM NEW.kunde_id OR p.kunde_id IS DISTINCT FROM NEW.kunde_id THEN
    RAISE EXCEPTION 'Erfaring og prosjekt må tilhøre samme kunde';
  END IF;
  INSERT INTO varsel (kunde_id, bruker_id, tekst)
  VALUES (NEW.kunde_id, e.bruker_id,
          'Erfaringen din ble brukt i ' || p.navn || ': ' || NEW.hvordan);
  RETURN NEW;
END $$;

CREATE TRIGGER varsel_ved_bruk
AFTER INSERT ON erfaring_bruk
FOR EACH ROW EXECUTE FUNCTION lag_varsel_ved_bruk();

-- H2: tidspunkt for lukking settes av databasen
CREATE FUNCTION sett_lukket_tid() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'lukket' AND OLD.status <> 'lukket' THEN
    NEW.lukket := now();
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER lukket_tid
BEFORE UPDATE ON avvik
FOR EACH ROW EXECUTE FUNCTION sett_lukket_tid();

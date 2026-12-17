-- 03_testdata.sql: fiktive testdata
-- To kunder, slik at dataisolasjonen kan vises og testes. Alle navn er fiktive.
-- Kalenderavtalene lages for hver dag fra en uke tilbake til 60 dager frem,
-- slik at "dagens prosjekt" alltid finnes når løsningen demonstreres.

INSERT INTO kunde (id, navn) VALUES
  ('11111111-1111-1111-1111-111111111111', 'Fjordprosjekt Rådgivning AS'),
  ('22222222-2222-2222-2222-222222222222', 'Nordbygg Ingeniører AS');

INSERT INTO bruker (id, kunde_id, navn, epost, rolle) VALUES
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111',
   'Ingrid Berg', 'ingrid@fjordprosjekt.test', 'ingenior'),
  ('a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111',
   'Kari Lund', 'kari@fjordprosjekt.test', 'kvalitetsleder'),
  ('b2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222',
   'Ola Nilsen', 'ola@nordbygg.test', 'ingenior'),
  ('b2000000-0000-0000-0000-000000000002', '22222222-2222-2222-2222-222222222222',
   'Siri Dahl', 'siri@nordbygg.test', 'kvalitetsleder');

INSERT INTO prosjekt (id, kunde_id, nummer, navn) VALUES
  ('a3000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'P-2041', 'Fjordparken, bygg B'),
  ('a3000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'P-2055', 'Havnelageret'),
  ('a3000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'P-2060', 'Skolen i Lia'),
  ('b3000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'NB-310', 'Sentrumskvartalet'),
  ('b3000000-0000-0000-0000-000000000002', '22222222-2222-2222-2222-222222222222', 'NB-322', 'Elvebredden boliger');

-- Soner i prosjektene (koordinatene er fiktive, men realistiske for Oslo)
INSERT INTO sone (kunde_id, prosjekt_id, navn, breddegrad, lengdegrad) VALUES
  ('11111111-1111-1111-1111-111111111111', 'a3000000-0000-0000-0000-000000000001', '3. etasje, akse C', 59.90810, 10.75420),
  ('11111111-1111-1111-1111-111111111111', 'a3000000-0000-0000-0000-000000000001', '2. etasje, korridor', 59.90790, 10.75380),
  ('11111111-1111-1111-1111-111111111111', 'a3000000-0000-0000-0000-000000000001', 'Tak, teknisk rom', 59.90830, 10.75460),
  ('11111111-1111-1111-1111-111111111111', 'a3000000-0000-0000-0000-000000000002', 'Lagerhall nord', 59.90400, 10.74000),
  ('22222222-2222-2222-2222-222222222222', 'b3000000-0000-0000-0000-000000000001', 'Kjeller, sjakt S1', 59.91300, 10.74900),
  ('22222222-2222-2222-2222-222222222222', 'b3000000-0000-0000-0000-000000000002', 'Fasade øst', 59.92000, 10.76000);

-- Kalender: Ingrid er på Fjordparken, Ola på Sentrumskvartalet
INSERT INTO kalenderavtale (kunde_id, bruker_id, prosjekt_id, tittel, start_tid, slutt_tid)
SELECT '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001',
       'a3000000-0000-0000-0000-000000000001', 'P-2041 Befaring Fjordparken',
       d + time '00:00', d + time '23:59'
FROM generate_series(current_date - 7, current_date + 60, interval '1 day') AS d;

INSERT INTO kalenderavtale (kunde_id, bruker_id, prosjekt_id, tittel, start_tid, slutt_tid)
SELECT '22222222-2222-2222-2222-222222222222', 'b2000000-0000-0000-0000-000000000001',
       'b3000000-0000-0000-0000-000000000001', 'NB-310 Byggemøte og befaring',
       d + time '00:00', d + time '23:59'
FROM generate_series(current_date - 7, current_date + 60, interval '1 day') AS d;

-- Noen avvik og erfaringer per kunde
INSERT INTO avvik (kunde_id, bruker_id, prosjekt_id, prosjekt_kilde, sted, sted_kilde,
                   bekreftet, beskrivelse, status, opprettet) VALUES
  ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001',
   'a3000000-0000-0000-0000-000000000001', 'kalender', '3. etasje, akse C', 'posisjon',
   true, 'Sjakt S2 er tegnet 10 cm for smal. Ventilasjonskanal får ikke plass.', 'sendt', now() - interval '2 days'),
  ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001',
   'a3000000-0000-0000-0000-000000000001', 'kalender', '2. etasje, korridor', 'posisjon',
   true, '', 'utkast', now() - interval '3 hours'),
  ('22222222-2222-2222-2222-222222222222', 'b2000000-0000-0000-0000-000000000001',
   'b3000000-0000-0000-0000-000000000001', 'kalender', 'Kjeller, sjakt S1', 'posisjon',
   true, 'Lekkasje ved rørgjennomføring i kjellervegg.', 'sendt', now() - interval '1 day');

INSERT INTO erfaring (id, kunde_id, bruker_id, prosjekt_id, kategori, tekst, opprettet) VALUES
  ('a4000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111',
   'a1000000-0000-0000-0000-000000000001', 'a3000000-0000-0000-0000-000000000001', 'fungerte',
   'Ny type brannmansjett gikk mye raskere å montere enn den gamle.', now() - interval '10 days'),
  ('b4000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222',
   'b2000000-0000-0000-0000-000000000001', 'b3000000-0000-0000-0000-000000000001', 'annerledes',
   'Fuktsperre burde vært montert før isolasjonen, ikke etter.', now() - interval '5 days');

-- Kvalitetslederne har også prosjektet sitt i kalenderen
INSERT INTO kalenderavtale (kunde_id, bruker_id, prosjekt_id, tittel, start_tid, slutt_tid)
SELECT '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000002',
       'a3000000-0000-0000-0000-000000000001', 'P-2041 Kvalitetsoppfølging', d + time '00:00', d + time '23:59'
FROM generate_series(current_date - 7, current_date + 60, interval '1 day') AS d;
INSERT INTO kalenderavtale (kunde_id, bruker_id, prosjekt_id, tittel, start_tid, slutt_tid)
SELECT '22222222-2222-2222-2222-222222222222', 'b2000000-0000-0000-0000-000000000002',
       'b3000000-0000-0000-0000-000000000001', 'NB-310 Kvalitetsoppfølging', d + time '00:00', d + time '23:59'
FROM generate_series(current_date - 7, current_date + 60, interval '1 day') AS d;

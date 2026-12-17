// Tester akseptkriteriene for brukerhistoriene gjennom API-et og databasen.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { pool } from "../src/db.js";
import { startApp, PROSJEKT_A, PROSJEKT_A2, KUNDE_A } from "./hjelp.js";

let app: Awaited<ReturnType<typeof startApp>>;
// Koordinater som ligger i sonen "3. etasje, akse C" i Fjordparken (testdata)
const POSISJON_FJORDPARKEN = { breddegrad: 59.90811, lengdegrad: 10.75421 };

before(async () => { app = await startApp(); });
after(async () => { await app.stopp(); await pool.end(); });

test("H1: prosjekt hentes fra kalenderen og sted fra posisjon, med kilde", async () => {
  const ingrid = await app.klient("ingrid@fjordprosjekt.test");
  await ingrid.kall("PUT", "/api/innstillinger", { posisjon_paa: true });
  const k = await ingrid.kall("POST", "/api/kontekst", POSISJON_FJORDPARKEN);
  assert.equal(k.data.prosjekt.navn, "Fjordparken, bygg B");
  assert.equal(k.data.prosjekt.kilde, "kalender");
  assert.equal(k.data.sted.navn, "3. etasje, akse C");
  assert.equal(k.data.sted.kilde, "posisjon");
});

test("H1: posisjon langt unna prosjektet gir ikke noe gjettet sted", async () => {
  const ingrid = await app.klient("ingrid@fjordprosjekt.test");
  const k = await ingrid.kall("POST", "/api/kontekst", { breddegrad: 60.39, lengdegrad: 5.32 });
  assert.equal(k.data.sted, null);
});

test("H4: når posisjon er slått av, brukes ikke koordinatene", async () => {
  const ingrid = await app.klient("ingrid@fjordprosjekt.test");
  await ingrid.kall("PUT", "/api/innstillinger", { posisjon_paa: false });
  const k = await ingrid.kall("POST", "/api/kontekst", POSISJON_FJORDPARKEN);
  assert.equal(k.data.posisjon_paa, false);
  assert.equal(k.data.sted, null);
  assert.ok(k.data.soner.length > 0, "brukeren skal få velge sted selv");
  await ingrid.kall("PUT", "/api/innstillinger", { posisjon_paa: true });
});

test("H4: posisjonen lagres aldri i databasen", async () => {
  const { rows } = await pool.query(
    `SELECT count(*)::int AS n FROM information_schema.columns
      WHERE table_name = 'avvik' AND column_name IN ('breddegrad', 'lengdegrad')`,
  );
  assert.equal(rows[0].n, 0);
});

test("H3: et avvik med gjettede felt kan ikke sendes før de er bekreftet", async () => {
  const ingrid = await app.klient("ingrid@fjordprosjekt.test");
  const r = await ingrid.kall("POST", "/api/avvik", {
    prosjekt_id: PROSJEKT_A, prosjekt_kilde: "kalender", sted: "3. etasje, akse C", sted_kilde: "posisjon",
    bekreftet: false, beskrivelse: "Feil i sjakt", send: true,
  });
  assert.equal(r.status, 422);
});

test("H2: uten beskrivelse lagres avviket som utkast, og kan fullføres senere", async () => {
  const ingrid = await app.klient("ingrid@fjordprosjekt.test");
  const r = await ingrid.kall("POST", "/api/avvik", {
    prosjekt_id: PROSJEKT_A, prosjekt_kilde: "kalender", sted: "Tak, teknisk rom", sted_kilde: "posisjon",
    bekreftet: true, beskrivelse: "   ", send: true,
  });
  assert.equal(r.status, 201);
  assert.equal(r.data.status, "utkast");

  const utkast = await ingrid.kall("GET", "/api/avvik/utkast");
  assert.ok(utkast.data.some((u: any) => u.id === r.data.id));

  const tom = await ingrid.kall("PUT", `/api/avvik/${r.data.id}`, { beskrivelse: "" });
  assert.equal(tom.status, 422);

  const ferdig = await ingrid.kall("PUT", `/api/avvik/${r.data.id}`, {
    beskrivelse: "Kabelbru krysser ventilasjonskanal", beskrivelse_kilde: "tale",
  });
  assert.equal(ferdig.data.status, "sendt");
});

test("H2: databasen nekter å lukke et avvik uten beskrivelse", async () => {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    await db.query("SELECT set_config('app.kunde_id', $1, true)", [KUNDE_A]);
    const { rows } = await db.query("SELECT id FROM avvik WHERE status = 'utkast' AND beskrivelse = '' LIMIT 1");
    assert.ok(rows.length === 1, "testdata skal ha et tomt utkast");
    await assert.rejects(
      db.query("UPDATE avvik SET status = 'lukket' WHERE id = $1", [rows[0].id]),
      (e: any) => e.code === "23514" && e.constraint === "beskrivelse_kreves",
    );
  } finally {
    await db.query("ROLLBACK");
    db.release();
  }
});

test("H2: bare kvalitetsleder kan lukke, og ansvarlig settes da", async () => {
  const ingrid = await app.klient("ingrid@fjordprosjekt.test");
  const kari = await app.klient("kari@fjordprosjekt.test");
  const nytt = await ingrid.kall("POST", "/api/avvik", {
    prosjekt_id: PROSJEKT_A, prosjekt_kilde: "kalender", sted: "2. etasje, korridor", sted_kilde: "posisjon",
    bekreftet: true, beskrivelse: "Branntetting mangler rundt rør", send: true,
  });
  const nekt = await ingrid.kall("POST", `/api/avvik/${nytt.data.id}/lukk`, { ansvarlig: "Kari" });
  assert.equal(nekt.status, 403);
  const lukk = await kari.kall("POST", `/api/avvik/${nytt.data.id}/lukk`, { ansvarlig: "Rørlegger" });
  assert.equal(lukk.data.status, "lukket");
  assert.ok(lukk.data.lukket);
});

test("H7: en erfaring må ha en av de tre kategoriene", async () => {
  const ingrid = await app.klient("ingrid@fjordprosjekt.test");
  const feil = await ingrid.kall("POST", "/api/erfaringer", {
    prosjekt_id: PROSJEKT_A, kategori: "tips", tekst: "Noe lurt",
  });
  assert.equal(feil.status, 400);
  const ok = await ingrid.kall("POST", "/api/erfaringer", {
    prosjekt_id: PROSJEKT_A, kategori: "tvil", tekst: "Usikker på om membranen tåler frost",
  });
  assert.equal(ok.status, 201);
});

test("H6: når en erfaring blir brukt, får den som delte den varsel og ser det på effektskjermen", async () => {
  const ingrid = await app.klient("ingrid@fjordprosjekt.test");
  const kari = await app.klient("kari@fjordprosjekt.test");
  const delt = await ingrid.kall("POST", "/api/erfaringer", {
    prosjekt_id: PROSJEKT_A, kategori: "fungerte", tekst: "Prefabrikkerte sjakter sparte to dager",
  });
  const før = (await ingrid.kall("GET", "/api/effekt")).data.antall;

  const bruk = await kari.kall("POST", `/api/erfaringer/${delt.data.id}/bruk`, {
    prosjekt_id: PROSJEKT_A2, hvordan: "Tatt med i prosjekteringen",
  });
  assert.equal(bruk.status, 201);

  const effekt = await ingrid.kall("GET", "/api/effekt");
  assert.equal(effekt.data.antall, før + 1);
  const varsler = await ingrid.kall("GET", "/api/varsler");
  assert.match(varsler.data[0].tekst, /Havnelageret/);

  const nekt = await ingrid.kall("POST", `/api/erfaringer/${delt.data.id}/bruk`, { prosjekt_id: PROSJEKT_A2 });
  assert.equal(nekt.status, 403, "bare kvalitetsleder kan registrere bruk");
});

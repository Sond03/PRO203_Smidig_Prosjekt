// H5b: automatisk test av dataisolasjonen mellom kunder.
// Testene prøver bevisst å lese og skrive en annen kundes data.
// Hvert forsøk SKAL mislykkes. Lykkes ett av dem, feiler testen og bygget stopper.

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { pool } from "../src/db.js";
import {
  startApp, KUNDE_A, KUNDE_B, PROSJEKT_A, PROSJEKT_B, BRUKER_A, ERFARING_B,
} from "./hjelp.js";

const TABELLER = ["bruker", "prosjekt", "kalenderavtale", "sone", "avvik", "erfaring", "erfaring_bruk", "varsel"];

async function somKunde<T>(kundeId: string | null, fn: (db: any) => Promise<T>): Promise<T> {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    if (kundeId) await db.query("SELECT set_config('app.kunde_id', $1, true)", [kundeId]);
    return await fn(db);
  } finally {
    await db.query("ROLLBACK");
    db.release();
  }
}

after(() => pool.end());

test("appen kobler til med en rolle som ikke kan omgå RLS", async () => {
  const { rows } = await pool.query(
    "SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user",
  );
  assert.equal(rows[0].rolsuper, false);
  assert.equal(rows[0].rolbypassrls, false);
});

test("uten kunde satt ser appen ingen data (fail closed)", async () => {
  await somKunde(null, async (db) => {
    for (const t of TABELLER) {
      const { rows } = await db.query(`SELECT count(*)::int AS n FROM ${t}`);
      assert.equal(rows[0].n, 0, `${t} skal være tom uten kunde`);
    }
  });
});

test("kunde A ser ingen rader fra kunde B i noen tabell", async () => {
  await somKunde(KUNDE_A, async (db) => {
    for (const t of TABELLER) {
      const { rows } = await db.query(`SELECT count(*)::int AS n FROM ${t} WHERE kunde_id = $1`, [KUNDE_B]);
      assert.equal(rows[0].n, 0, `${t}: kunde A fikk se data fra kunde B`);
    }
    const egne = await db.query("SELECT count(*)::int AS n FROM avvik");
    assert.ok(egne.rows[0].n > 0, "kunde A skal se sine egne avvik");
  });
});

test("kunde A kan ikke lagre data med kunde B sin ID", async () => {
  await somKunde(KUNDE_A, async (db) => {
    await assert.rejects(
      db.query(
        `INSERT INTO avvik (kunde_id, bruker_id, prosjekt_id, prosjekt_kilde, sted, sted_kilde)
         VALUES ($1, $2, $3, 'manuell', 'Test', 'manuell')`,
        [KUNDE_B, BRUKER_A, PROSJEKT_A],
      ),
      (e: any) => e.code === "42501",
    );
  });
});

test("kunde A kan ikke endre eller flytte kunde B sine data", async () => {
  await somKunde(KUNDE_A, async (db) => {
    const r = await db.query("UPDATE erfaring SET tekst = 'endret' WHERE id = $1", [ERFARING_B]);
    assert.equal(r.rowCount, 0);
    await assert.rejects(
      db.query("UPDATE avvik SET kunde_id = $1", [KUNDE_B]),
      (e: any) => e.code === "42501",
    );
  });
});

test("et avvik hos kunde A kan ikke peke på et prosjekt hos kunde B", async () => {
  await somKunde(KUNDE_A, async (db) => {
    await assert.rejects(
      db.query(
        `INSERT INTO avvik (kunde_id, bruker_id, prosjekt_id, prosjekt_kilde, sted, sted_kilde)
         VALUES ($1, $2, $3, 'manuell', 'Test', 'manuell')`,
        [KUNDE_A, BRUKER_A, PROSJEKT_B],
      ),
      (e: any) => e.code === "23503",
    );
  });
});

test("kunde-ID-en lekker ikke over til neste transaksjon på samme tilkobling", async () => {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    await db.query("SELECT set_config('app.kunde_id', $1, true)", [KUNDE_A]);
    await db.query("COMMIT");
    const { rows } = await db.query("SELECT count(*)::int AS n FROM avvik");
    assert.equal(rows[0].n, 0);
  } finally {
    db.release();
  }
});

test("gjennom API-et ser en innlogget bruker bare sin egen kunde", async () => {
  const app = await startApp();
  try {
    const ingrid = await app.klient("ingrid@fjordprosjekt.test");
    const kari = await app.klient("kari@fjordprosjekt.test");

    const kontekst = await ingrid.kall("POST", "/api/kontekst", {});
    const prosjektIder = kontekst.data.prosjekter.map((p: any) => p.id);
    assert.ok(prosjektIder.includes(PROSJEKT_A));
    assert.ok(!prosjektIder.includes(PROSJEKT_B));

    const avvik = await kari.kall("GET", "/api/avvik");
    assert.ok(avvik.data.length > 0);
    assert.ok(avvik.data.every((a: any) => a.prosjekt !== "Sentrumskvartalet"));

    const erfaringer = await kari.kall("GET", "/api/erfaringer");
    assert.ok(erfaringer.data.every((e: any) => e.id !== ERFARING_B));

    // Prøver å bruke kunde B sin erfaring i et av kunde A sine prosjekter
    const bruk = await kari.kall("POST", `/api/erfaringer/${ERFARING_B}/bruk`, { prosjekt_id: PROSJEKT_A });
    assert.equal(bruk.status, 400);

    // Prøver å registrere et avvik i kunde B sitt prosjekt
    const lagre = await ingrid.kall("POST", "/api/avvik", {
      prosjekt_id: PROSJEKT_B, sted: "Kjeller", bekreftet: true, beskrivelse: "test", send: true,
    });
    assert.equal(lagre.status, 400);
  } finally {
    await app.stopp();
  }
});

test("en endret sesjon (falsk kunde-ID) blir avvist", async () => {
  const app = await startApp();
  try {
    const ingrid = await app.klient("ingrid@fjordprosjekt.test");
    const [navn, verdi] = ingrid.cookie.split("=");
    const [innhold, signatur] = verdi.split(".");
    const sesjon = JSON.parse(Buffer.from(innhold, "base64url").toString());
    sesjon.kundeId = KUNDE_B;
    const falsk = `${navn}=${Buffer.from(JSON.stringify(sesjon)).toString("base64url")}.${signatur}`;
    const r = await fetch(app.base + "/api/avvik", { headers: { cookie: falsk } });
    assert.equal(r.status, 401);
  } finally {
    await app.stopp();
  }
});

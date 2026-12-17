import express, { type Request, type Response, type NextFunction } from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pool, medKunde } from "./db.js";
import { settSesjon, slettSesjon, krevInnlogging, krevKvalitetsleder } from "./sesjon.js";

export const app = express();
app.use(express.json({ limit: "20kb" }));

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const erUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
const tekst = (v: unknown, maks = 2000) => (typeof v === "string" ? v.trim().slice(0, maks) : "");

// Avstand i meter mellom to punkter (haversine-formelen)
function avstand(a: [number, number], b: [number, number]) {
  const r = 6371000;
  const rad = (g: number) => (g * Math.PI) / 180;
  const dLat = rad(b[0] - a[0]);
  const dLon = rad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(h));
}
const MAKS_AVSTAND_M = 300;

type Behandler = (req: Request, res: Response) => Promise<unknown>;
const asynk = (fn: Behandler) => (req: Request, res: Response, neste: NextFunction) =>
  fn(req, res).catch(neste);

// ---------- Innlogging ----------

app.post("/api/logginn", asynk(async (req, res) => {
  const epost = tekst(req.body?.epost, 200);
  const { rows } = await pool.query("SELECT * FROM finn_bruker_for_innlogging($1)", [epost]);
  if (rows.length === 0) return res.status(401).json({ feil: "Fant ingen bruker med den e-posten." });
  const b = rows[0];
  settSesjon(res, { brukerId: b.id, kundeId: b.kunde_id, rolle: b.rolle, navn: b.navn });
  res.json({ navn: b.navn, rolle: b.rolle });
}));

app.post("/api/loggut", (_req, res) => {
  slettSesjon(res);
  res.json({ ok: true });
});

app.use("/api", krevInnlogging);

app.get("/api/meg", asynk(async (req, res) => {
  const svar = await medKunde(req.sesjon, async (db) => {
    const { rows } = await db.query(
      `SELECT b.navn, b.rolle, b.posisjon_paa, k.navn AS kunde
         FROM bruker b JOIN kunde k ON k.id = b.kunde_id WHERE b.id = $1`,
      [req.sesjon.brukerId],
    );
    return rows[0];
  });
  res.json(svar);
}));

// ---------- H4: bryter for posisjon ----------

app.put("/api/innstillinger", asynk(async (req, res) => {
  const paa = req.body?.posisjon_paa === true;
  await medKunde(req.sesjon, (db) =>
    db.query("UPDATE bruker SET posisjon_paa = $1 WHERE id = $2", [paa, req.sesjon.brukerId]),
  );
  res.json({ posisjon_paa: paa });
}));

// ---------- H1 og H3: forslag til prosjekt og sted, med kilde ----------

app.post("/api/kontekst", asynk(async (req, res) => {
  const svar = await medKunde(req.sesjon, async (db) => {
    const meg = await db.query("SELECT posisjon_paa FROM bruker WHERE id = $1", [req.sesjon.brukerId]);
    const posisjonPaa: boolean = meg.rows[0]?.posisjon_paa ?? false;

    // Prosjekt fra avtalen i kalenderen akkurat nå
    const avtale = await db.query(
      `SELECT p.id, p.navn, p.nummer FROM kalenderavtale a JOIN prosjekt p ON p.id = a.prosjekt_id
        WHERE a.bruker_id = $1 AND now() BETWEEN a.start_tid AND a.slutt_tid
        ORDER BY a.start_tid DESC LIMIT 1`,
      [req.sesjon.brukerId],
    );
    const prosjekt = avtale.rows[0] ?? null;

    const prosjekter = (await db.query("SELECT id, navn, nummer FROM prosjekt ORDER BY navn")).rows;
    const soner = prosjekt
      ? (await db.query(
          "SELECT navn, breddegrad, lengdegrad FROM sone WHERE prosjekt_id = $1 ORDER BY navn",
          [prosjekt.id],
        )).rows
      : [];

    // Posisjonen brukes bare her, i minnet, og lagres aldri (dataminimering).
    // Er bryteren av, ser vi ikke på koordinatene i det hele tatt.
    let sted: { navn: string; avstand_m: number } | null = null;
    const lat = Number(req.body?.breddegrad);
    const lon = Number(req.body?.lengdegrad);
    if (posisjonPaa && Number.isFinite(lat) && Number.isFinite(lon)) {
      for (const s of soner) {
        const m = avstand([lat, lon], [s.breddegrad, s.lengdegrad]);
        if (m <= MAKS_AVSTAND_M && (!sted || m < sted.avstand_m)) sted = { navn: s.navn, avstand_m: Math.round(m) };
      }
    }

    return {
      posisjon_paa: posisjonPaa,
      prosjekt: prosjekt ? { ...prosjekt, kilde: "kalender" } : null,
      sted: sted ? { navn: sted.navn, kilde: "posisjon" } : null,
      prosjekter,
      soner: soner.map((s) => s.navn),
    };
  });
  res.json(svar);
}));

// ---------- Avvik (H1, H2, H3, H8a-c) ----------

function lesAvvik(body: any) {
  return {
    prosjektId: body?.prosjekt_id,
    prosjektKilde: body?.prosjekt_kilde === "kalender" ? "kalender" : "manuell",
    sted: tekst(body?.sted, 200),
    stedKilde: body?.sted_kilde === "posisjon" ? "posisjon" : "manuell",
    bekreftet: body?.bekreftet === true,
    beskrivelse: tekst(body?.beskrivelse),
    beskrivelseKilde: body?.beskrivelse_kilde === "tale" ? "tale" : "tekst",
    send: body?.send === true,
  };
}

app.post("/api/avvik", asynk(async (req, res) => {
  const a = lesAvvik(req.body);
  if (!erUuid(a.prosjektId) || !a.sted) {
    return res.status(400).json({ feil: "Prosjekt og sted må være fylt ut." });
  }
  // H3: gjettede felt må være bekreftet før avviket kan sendes
  if (a.send && !a.bekreftet) {
    return res.status(422).json({ feil: "Bekreft prosjekt og sted før du sender." });
  }
  // H2: uten beskrivelse lagres avviket som utkast i stedet for å sendes
  const status = a.send && a.beskrivelse ? "sendt" : "utkast";
  const rad = await medKunde(req.sesjon, async (db) => {
    const { rows } = await db.query(
      `INSERT INTO avvik (kunde_id, bruker_id, prosjekt_id, prosjekt_kilde, sted, sted_kilde,
                          bekreftet, beskrivelse, beskrivelse_kilde, status)
       VALUES (gjeldende_kunde(), $1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id, status, opprettet`,
      [req.sesjon.brukerId, a.prosjektId, a.prosjektKilde, a.sted, a.stedKilde,
       a.bekreftet, a.beskrivelse, a.beskrivelseKilde, status],
    );
    return rows[0];
  });
  const melding = rad.status === "sendt"
    ? "Avviket er sendt til kvalitetsleder."
    : "Avviket er lagret som utkast. Legg til en kort beskrivelse innen 24 timer, så sendes det.";
  res.status(201).json({ ...rad, melding });
}));

app.get("/api/avvik/utkast", asynk(async (req, res) => {
  const rader = await medKunde(req.sesjon, async (db) =>
    (await db.query(
      `SELECT a.id, a.sted, a.beskrivelse, a.opprettet, p.navn AS prosjekt,
              a.opprettet + interval '24 hours' AS frist
         FROM avvik a JOIN prosjekt p ON p.id = a.prosjekt_id
        WHERE a.bruker_id = $1 AND a.status = 'utkast' ORDER BY a.opprettet DESC`,
      [req.sesjon.brukerId],
    )).rows,
  );
  res.json(rader);
}));

// Fullføre et utkast: legge til beskrivelse og sende
app.put("/api/avvik/:id", asynk(async (req, res) => {
  if (!erUuid(req.params.id)) return res.status(404).json({ feil: "Fant ikke avviket." });
  const beskrivelse = tekst(req.body?.beskrivelse);
  const kilde = req.body?.beskrivelse_kilde === "tale" ? "tale" : "tekst";
  if (!beskrivelse) return res.status(422).json({ feil: "Skriv eller snakk inn en kort beskrivelse." });
  const rad = await medKunde(req.sesjon, async (db) =>
    (await db.query(
      `UPDATE avvik SET beskrivelse = $1, beskrivelse_kilde = $2, status = 'sendt'
        WHERE id = $3 AND bruker_id = $4 AND status = 'utkast' RETURNING id, status`,
      [beskrivelse, kilde, req.params.id, req.sesjon.brukerId],
    )).rows[0],
  );
  if (!rad) return res.status(404).json({ feil: "Fant ikke utkastet." });
  res.json({ ...rad, melding: "Avviket er sendt til kvalitetsleder." });
}));

// Kvalitetsleder ser alle innsendte avvik hos sin egen kunde
app.get("/api/avvik", asynk(async (req, res) => {
  const bareEgne = req.sesjon.rolle !== "kvalitetsleder";
  const rader = await medKunde(req.sesjon, async (db) =>
    (await db.query(
      `SELECT a.id, a.sted, a.sted_kilde, a.prosjekt_kilde, a.beskrivelse, a.beskrivelse_kilde,
              a.status, a.ansvarlig, a.opprettet, p.navn AS prosjekt, b.navn AS meldt_av
         FROM avvik a JOIN prosjekt p ON p.id = a.prosjekt_id JOIN bruker b ON b.id = a.bruker_id
        WHERE ($1::boolean = false OR a.bruker_id = $2) AND a.status <> 'utkast'
        ORDER BY a.opprettet DESC`,
      [bareEgne, req.sesjon.brukerId],
    )).rows,
  );
  res.json(rader);
}));

// H2: kvalitetsleder setter ansvarlig og lukker. Databasen stopper lukking uten beskrivelse.
app.post("/api/avvik/:id/lukk", krevKvalitetsleder, asynk(async (req, res) => {
  if (!erUuid(req.params.id)) return res.status(404).json({ feil: "Fant ikke avviket." });
  const ansvarlig = tekst(req.body?.ansvarlig, 200) || null;
  const rad = await medKunde(req.sesjon, async (db) =>
    (await db.query(
      "UPDATE avvik SET status = 'lukket', ansvarlig = coalesce($1, ansvarlig) WHERE id = $2 RETURNING id, status, lukket",
      [ansvarlig, req.params.id],
    )).rows[0],
  );
  if (!rad) return res.status(404).json({ feil: "Fant ikke avviket." });
  res.json(rad);
}));

// ---------- Erfaringer (H6, H7) ----------

const KATEGORIER = ["fungerte", "annerledes", "tvil"];

app.post("/api/erfaringer", asynk(async (req, res) => {
  const kategori = req.body?.kategori;
  const innhold = tekst(req.body?.tekst);
  const prosjektId = req.body?.prosjekt_id;
  if (!KATEGORIER.includes(kategori)) return res.status(400).json({ feil: "Velg en av de tre kategoriene." });
  if (!innhold || !erUuid(prosjektId)) return res.status(400).json({ feil: "Skriv kort hva du erfarte." });
  const rad = await medKunde(req.sesjon, async (db) =>
    (await db.query(
      `INSERT INTO erfaring (kunde_id, bruker_id, prosjekt_id, kategori, tekst)
       VALUES (gjeldende_kunde(), $1, $2, $3, $4) RETURNING id, opprettet`,
      [req.sesjon.brukerId, prosjektId, kategori, innhold],
    )).rows[0],
  );
  res.status(201).json({ ...rad, melding: "Takk! Du får beskjed når noen bruker erfaringen din." });
}));

app.get("/api/erfaringer", asynk(async (req, res) => {
  const rader = await medKunde(req.sesjon, async (db) =>
    (await db.query(
      `SELECT e.id, e.kategori, e.tekst, e.opprettet, p.navn AS prosjekt, b.navn AS delt_av,
              (SELECT count(*)::int FROM erfaring_bruk u WHERE u.erfaring_id = e.id) AS brukt
         FROM erfaring e JOIN prosjekt p ON p.id = e.prosjekt_id JOIN bruker b ON b.id = e.bruker_id
        ORDER BY e.opprettet DESC`,
    )).rows,
  );
  res.json(rader);
}));

// H6: kvalitetsleder registrerer at en erfaring er brukt i et prosjekt.
// Varselet til den som delte den lages av en trigger i databasen.
app.post("/api/erfaringer/:id/bruk", krevKvalitetsleder, asynk(async (req, res) => {
  const prosjektId = req.body?.prosjekt_id;
  const hvordan = tekst(req.body?.hvordan, 300) || "Lagt inn som sjekkpunkt i kvalitetsplanen.";
  if (!erUuid(req.params.id) || !erUuid(prosjektId)) return res.status(400).json({ feil: "Ugyldig erfaring eller prosjekt." });
  const rad = await medKunde(req.sesjon, async (db) =>
    (await db.query(
      `INSERT INTO erfaring_bruk (kunde_id, erfaring_id, prosjekt_id, brukt_av, hvordan)
       VALUES (gjeldende_kunde(), $1, $2, $3, $4) RETURNING id`,
      [req.params.id, prosjektId, req.sesjon.brukerId, hvordan],
    )).rows[0],
  );
  res.status(201).json(rad);
}));

// H6: effektskjermen "Erfaringene dine er brukt"
app.get("/api/effekt", asynk(async (req, res) => {
  const rader = await medKunde(req.sesjon, async (db) =>
    (await db.query(
      `SELECT e.tekst, p.navn AS prosjekt, u.hvordan, u.opprettet
         FROM erfaring_bruk u JOIN erfaring e ON e.id = u.erfaring_id JOIN prosjekt p ON p.id = u.prosjekt_id
        WHERE e.bruker_id = $1 ORDER BY u.opprettet DESC`,
      [req.sesjon.brukerId],
    )).rows,
  );
  res.json({ antall: rader.length, liste: rader });
}));

app.get("/api/varsler", asynk(async (req, res) => {
  const rader = await medKunde(req.sesjon, async (db) =>
    (await db.query(
      "SELECT id, tekst, lest, opprettet FROM varsel WHERE bruker_id = $1 ORDER BY opprettet DESC LIMIT 20",
      [req.sesjon.brukerId],
    )).rows,
  );
  res.json(rader);
}));

app.post("/api/varsler/lest", asynk(async (req, res) => {
  await medKunde(req.sesjon, (db) =>
    db.query("UPDATE varsel SET lest = true WHERE bruker_id = $1 AND lest = false", [req.sesjon.brukerId]),
  );
  res.json({ ok: true });
}));

// ---------- Feil og statiske filer ----------

app.use("/api", (_req, res) => res.status(404).json({ feil: "Finnes ikke." }));

app.use((feil: any, _req: Request, res: Response, _neste: NextFunction) => {
  // Brudd på regler i databasen (CHECK, RLS) gir 422 i stedet for en kryptisk 500
  if (feil?.code === "23514" || feil?.code === "42501") {
    return res.status(422).json({ feil: "Dette er ikke tillatt.", detalj: feil.constraint ?? feil.code });
  }
  if (feil?.code === "23503" || feil?.code === "P0001") {
    return res.status(400).json({ feil: "Ugyldig referanse." });
  }
  console.error(feil);
  res.status(500).json({ feil: "Noe gikk galt på serveren." });
});

const mappe = path.dirname(fileURLToPath(import.meta.url));
app.use(express.static(path.join(mappe, "..", "public")));

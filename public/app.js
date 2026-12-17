// Northline: klientkoden for appen. Snakker med API-et i src/app.ts.

// Simulert posisjon i sonen "3. etasje, akse C" i Fjordparken (testdata)
const DEMO_POSISJON = { breddegrad: 59.90811, lengdegrad: 10.75421 };

const $ = (id) => document.getElementById(id);
let meg = null;
let kontekst = null;
let startTid = 0;
let historikk = [];

// ---------- Hjelpere ----------

async function api(metode, sti, body) {
  const r = await fetch(sti, {
    method: metode,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && sti !== "/api/logginn") { vis("logginn", true); throw new Error(data.feil); }
  if (!r.ok) throw new Error(data.feil || "Noe gikk galt.");
  return data;
}

function esc(t) {
  return String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function melding(el, tekst, ok = true) {
  el.textContent = tekst;
  el.className = "melding vis " + (ok ? "ok" : "feil");
}

function siden(dato) {
  const min = Math.round((Date.now() - new Date(dato)) / 60000);
  if (min < 60) return `for ${Math.max(min, 1)} min siden`;
  const t = Math.round(min / 60);
  if (t < 24) return `for ${t} t siden`;
  return `for ${Math.round(t / 24)} dager siden`;
}

const KATEGORI_NAVN = { fungerte: "Fungerte bra", annerledes: "Burde vært gjort annerledes", tvil: "En tvil som ble stående" };

// ---------- Navigasjon ----------

const LASTERE = {
  hjem: lastHjem, avvik: lastAvvik, utkast: lastUtkast, erfaring: lastErfaring, effekt: lastEffekt,
  innstillinger: lastInnstillinger, "leder-avvik": lastLederAvvik, "leder-erfaringer": lastLederErfaringer,
};

function vis(navn, nullstill = false) {
  if (nullstill) historikk = [];
  const aktiv = document.querySelector(".skjerm.aktiv");
  if (aktiv && !nullstill && aktiv.id !== "s-" + navn && aktiv.id !== "s-sendt") historikk.push(aktiv.id.slice(2));
  document.querySelectorAll(".skjerm").forEach((s) => s.classList.remove("aktiv"));
  const skjerm = $("s-" + navn);
  skjerm.classList.add("aktiv");
  $("tittel").textContent = navn === "hjem" && meg ? `Hei, ${meg.navn.split(" ")[0]}` : skjerm.dataset.tittel;
  $("tilbake").hidden = navn === "hjem" || navn === "logginn" || navn === "sendt";
  if (LASTERE[navn]) LASTERE[navn]().catch((e) => console.error(e));
}

$("tilbake").addEventListener("click", () => vis(historikk.pop() || "hjem", historikk.length === 0));
document.addEventListener("click", (e) => {
  const mål = e.target.closest("[data-gaa]");
  if (mål) vis(mål.dataset.gaa, mål.dataset.gaa === "hjem");
});

// ---------- Tale til tekst (H8a), stor knapp (H8b), sjekk før lagring (H8c) ----------

const Gjenkjenning = window.SpeechRecognition || window.webkitSpeechRecognition;
let aktivTale = null; // bare ett opptak av gangen

function lagTaleFelt(rot, plassholder, vedEndring) {
  rot.innerHTML = `
    <div class="beskrivelse">
      <div class="topp"><span class="etikett" style="margin:0">Beskrivelse</span>
        <span class="kilde" hidden>Fra tale, ikke sjekket</span></div>
      <textarea placeholder="${esc(plassholder)}"></textarea>
      <div class="forelopig"></div>
      <div class="kontroll">
        <p>Sjekk teksten over. Trykk i feltet for å rette ord som ble feil.</p>
        <div class="knapperad">
          <button class="angre" type="button">Snakk på nytt</button>
          <button class="bekreft" type="button">Teksten stemmer</button>
        </div>
      </div>
    </div>
    <button class="mic" type="button" aria-label="Snakk inn beskrivelsen">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0"/><line x1="12" y1="17" x2="12" y2="22"/></svg>
      <span>Trykk og snakk</span>
    </button>
    <div class="hint">Knappen er stor nok til å trykke på med arbeidshansker.</div>`;

  const boks = rot.querySelector(".beskrivelse");
  const felt = rot.querySelector("textarea");
  const forelopig = rot.querySelector(".forelopig");
  const merke = rot.querySelector(".kilde");
  const kontroll = rot.querySelector(".kontroll");
  const knapp = rot.querySelector(".mic");
  const knappTekst = knapp.querySelector("span");
  const hint = rot.querySelector(".hint");

  let tekstFørOpptak = "";
  let ventePåSjekk = false;
  let bruktTale = false;
  let lytter = false;
  let fikkTekst = false;
  let tale = null;

  const settHint = (t, feil = false) => { hint.textContent = t; hint.classList.toggle("feil", feil); };
  const vibrer = (m) => navigator.vibrate && navigator.vibrate(m); // H8b: kjennes gjennom hansken

  function visKontroll() {
    ventePåSjekk = true; merke.hidden = false;
    kontroll.classList.add("vis"); boks.classList.add("sjekk"); vedEndring();
  }
  function skjulKontroll() {
    ventePåSjekk = false; merke.hidden = true;
    kontroll.classList.remove("vis"); boks.classList.remove("sjekk"); vedEndring();
  }

  felt.addEventListener("input", () => { if (ventePåSjekk) skjulKontroll(); vedEndring(); });
  kontroll.querySelector(".bekreft").addEventListener("click", () => {
    skjulKontroll(); settHint("Teksten er sjekket.");
  });
  kontroll.querySelector(".angre").addEventListener("click", () => {
    felt.value = tekstFørOpptak; skjulKontroll();
    settHint("Teksten fra forrige opptak er fjernet. Trykk på knappen og snakk igjen.");
  });

  if (!Gjenkjenning) {
    knapp.disabled = true;
    settHint("Denne nettleseren støtter ikke tale til tekst. Åpne siden i Chrome eller Edge.", true);
  } else {
    tale = new Gjenkjenning();
    tale.lang = "nb-NO";
    tale.interimResults = true;
    tale.continuous = true;

    knapp.addEventListener("click", () => {
      if (lytter) { tale.stop(); return; }
      if (aktivTale && aktivTale !== tale) aktivTale.stop();
      aktivTale = tale;
      tekstFørOpptak = felt.value; fikkTekst = false; skjulKontroll();
      try { tale.start(); } catch { /* allerede i gang */ }
    });
    tale.onstart = () => {
      lytter = true; vibrer(60);
      knapp.classList.add("lytter"); knappTekst.textContent = "Lytter ... trykk for å stoppe";
      boks.classList.add("aktiv"); settHint("Snakk tydelig. Trykk på knappen igjen når du er ferdig.");
    };
    tale.onresult = (h) => {
      let ferdig = "", underveis = "";
      for (let i = h.resultIndex; i < h.results.length; i++) {
        if (h.results[i].isFinal) ferdig += h.results[i][0].transcript; else underveis += h.results[i][0].transcript;
      }
      if (ferdig) {
        let ny = ferdig.trim(); ny = ny.charAt(0).toUpperCase() + ny.slice(1);
        felt.value = felt.value.trim() ? felt.value.trim() + " " + ny : ny;
        fikkTekst = true; bruktTale = true;
      }
      forelopig.textContent = underveis;
    };
    tale.onerror = (h) => {
      const tekster = {
        "not-allowed": "Mikrofonen er blokkert. Trykk Tillat når nettleseren spør om mikrofon.",
        "service-not-allowed": "Mikrofonen er blokkert. Trykk Tillat når nettleseren spør om mikrofon.",
        "no-speech": "Hørte ingenting. Prøv å snakke litt nærmere mikrofonen.",
        "audio-capture": "Fant ingen mikrofon. Sjekk at en mikrofon er koblet til.",
        "network": "Talegjenkjenningen trenger internett. Sjekk nettverket.",
      };
      settHint(tekster[h.error] || `Noe gikk galt (${h.error}). Prøv igjen.`, true);
    };
    tale.onend = () => {
      lytter = false; vibrer([40, 60, 40]);
      knapp.classList.remove("lytter"); knappTekst.textContent = "Trykk og snakk";
      boks.classList.remove("aktiv"); forelopig.textContent = "";
      if (fikkTekst) { visKontroll(); settHint("Les over teksten og rett den hvis noe ble feil."); }
      else if (!hint.classList.contains("feil")) settHint("Knappen er stor nok til å trykke på med arbeidshansker.");
    };
  }

  return {
    verdi: () => felt.value.trim(),
    kilde: () => (bruktTale ? "tale" : "tekst"),
    sjekket: () => !ventePåSjekk,
    nullstill() {
      if (lytter && tale) tale.stop();
      felt.value = ""; bruktTale = false; skjulKontroll();
      settHint("Knappen er stor nok til å trykke på med arbeidshansker.");
    },
  };
}

// ---------- Innlogging ----------

async function loggInn(epost) {
  try {
    await api("POST", "/api/logginn", { epost });
    await start();
  } catch (e) {
    melding($("loggInnFeil"), e.message, false);
  }
}
$("loggInnKnapp").addEventListener("click", () => loggInn($("epost").value));
$("testbrukere").addEventListener("click", (e) => {
  const rad = e.target.closest("[data-epost]");
  if (rad) loggInn(rad.dataset.epost);
});
$("loggUt").addEventListener("click", async () => {
  await api("POST", "/api/loggut");
  meg = null; vis("logginn", true);
});

async function start() {
  try { meg = await api("GET", "/api/meg"); } catch { return vis("logginn", true); }
  $("lederMeny").hidden = meg.rolle !== "kvalitetsleder";
  $("arkKunde").textContent = meg.kunde;
  vis("hjem", true);
}

// ---------- Hjem ----------

async function hentKontekst() {
  kontekst = await api("POST", "/api/kontekst", DEMO_POSISJON);
  return kontekst;
}

async function lastHjem() {
  const [k, utkast, effekt, varsler] = await Promise.all([
    hentKontekst(), api("GET", "/api/avvik/utkast"), api("GET", "/api/effekt"), api("GET", "/api/varsler"),
  ]);
  $("dagensProsjekt").textContent = k.prosjekt ? k.prosjekt.navn : "Ingen prosjekt i kalenderen nå";
  $("antallUtkast").textContent = utkast.length;
  $("antallBrukt").textContent = `${effekt.antall} ${effekt.antall === 1 ? "gang" : "ganger"}`;
  const uleste = varsler.filter((v) => !v.lest);
  const banner = $("varselBanner");
  banner.hidden = uleste.length === 0;
  if (uleste.length) banner.textContent = "🔔 " + uleste[0].tekst;
}

$("varselBanner").addEventListener("click", async () => {
  await api("POST", "/api/varsler/lest");
  vis("effekt");
});
$("hvorforKnapp").addEventListener("click", () => { $("hvorforArk").classList.add("vis"); $("arkBakgrunn").classList.add("vis"); });
const lukkArk = () => { $("hvorforArk").classList.remove("vis"); $("arkBakgrunn").classList.remove("vis"); };
$("lukkArk").addEventListener("click", lukkArk);
$("arkBakgrunn").addEventListener("click", lukkArk);

// ---------- Registrer avvik ----------

const taleAvvik = lagTaleFelt($("taleAvvik"), "Trykk på den store knappen og fortell hva som er galt", oppdaterAvvik);
let skjema = null; // { prosjekt, sted }

function feltHtml(etikett, verdi, kilde, bekreftet, valg) {
  const merke = kilde === "kalender" ? `<span class="kilde ok">Fra kalenderen</span>`
    : kilde === "posisjon" ? (bekreftet ? `<span class="kilde ok">Bekreftet</span>` : `<span class="kilde">Gjettet fra posisjon</span>`)
    : `<span class="kilde manuell">Valgt av deg</span>`;
  const knapper = kilde === "posisjon" && !bekreftet
    ? `<div class="valg"><button class="liten gronn" data-handling="bekreft">Stemmer</button><button class="liten grå" data-handling="endre">Endre</button></div>`
    : `<div class="valg"><button class="liten grå" data-handling="endre">Endre</button></div>`;
  const velger = valg
    ? `<select data-handling="velg"><option value="">Velg ${etikett.toLowerCase()}</option>${valg.map((v) => `<option value="${esc(v.verdi)}">${esc(v.navn)}</option>`).join("")}</select>`
    : "";
  return `<div class="topp"><div><small>${etikett}</small><strong>${esc(verdi || "Ikke valgt")}</strong></div>${verdi ? merke : ""}</div>${verdi ? knapper : velger}`;
}

function tegnSkjema() {
  const p = skjema.prosjekt, s = skjema.sted;
  $("feltProsjekt").innerHTML = feltHtml("Prosjekt", p.navn, p.kilde, true,
    p.velger ? kontekst.prosjekter.map((x) => ({ verdi: x.id, navn: `${x.navn} (${x.nummer})` })) : null);
  $("feltSted").innerHTML = feltHtml("Sted", s.navn, s.kilde, s.bekreftet,
    s.velger ? kontekst.soner.map((x) => ({ verdi: x, navn: x })) : null);
  // H3: gjettede felt er tydelig merket til brukeren har bekreftet dem
  $("feltSted").classList.toggle("gjettet", s.kilde === "posisjon" && !s.bekreftet);
  oppdaterAvvik();
}

async function lastAvvik() {
  startTid = Date.now();
  $("avvikMelding").className = "melding";
  taleAvvik.nullstill();
  const k = await hentKontekst();
  skjema = {
    prosjekt: k.prosjekt ? { id: k.prosjekt.id, navn: k.prosjekt.navn, kilde: "kalender" } : { velger: true },
    sted: k.sted ? { navn: k.sted.navn, kilde: "posisjon", bekreftet: false } : { velger: true },
  };
  tegnSkjema();
}

$("feltProsjekt").addEventListener("click", (e) => {
  if (e.target.dataset.handling === "endre") { skjema.prosjekt = { velger: true }; tegnSkjema(); }
});
$("feltProsjekt").addEventListener("change", (e) => {
  const valgt = kontekst.prosjekter.find((x) => x.id === e.target.value);
  if (valgt) {
    skjema.prosjekt = { id: valgt.id, navn: valgt.navn, kilde: "manuell" };
    // Byttes prosjekt, passer ikke stedsforslaget lenger
    if (skjema.sted.kilde === "posisjon") skjema.sted = { velger: true };
    tegnSkjema();
  }
});
$("feltSted").addEventListener("click", (e) => {
  if (e.target.dataset.handling === "bekreft") { skjema.sted.bekreftet = true; tegnSkjema(); }
  if (e.target.dataset.handling === "endre") { skjema.sted = { velger: true }; tegnSkjema(); }
});
$("feltSted").addEventListener("change", (e) => {
  if (e.target.value) { skjema.sted = { navn: e.target.value, kilde: "manuell", bekreftet: true }; tegnSkjema(); }
});

function alleFeltBekreftet() {
  return skjema && skjema.prosjekt.id && skjema.sted.navn && (skjema.sted.kilde !== "posisjon" || skjema.sted.bekreftet);
}

function oppdaterAvvik() {
  if (!skjema) return;
  const klar = alleFeltBekreftet() && taleAvvik.sjekket();
  // H2: Send krever beskrivelse. Uten beskrivelse må avviket lagres som utkast.
  $("sendAvvik").disabled = !klar || !taleAvvik.verdi();
  $("utkastAvvik").disabled = !alleFeltBekreftet() || !taleAvvik.sjekket();
}

async function lagreAvvik(send) {
  try {
    const svar = await api("POST", "/api/avvik", {
      prosjekt_id: skjema.prosjekt.id, prosjekt_kilde: skjema.prosjekt.kilde,
      sted: skjema.sted.navn, sted_kilde: skjema.sted.kilde, bekreftet: alleFeltBekreftet(),
      beskrivelse: taleAvvik.verdi(), beskrivelse_kilde: taleAvvik.kilde(), send,
    });
    if (svar.status === "sendt") {
      $("sendtTittel").textContent = "Avviket er sendt";
      $("sendtTid").textContent = Math.max(1, Math.round((Date.now() - startTid) / 1000)) + " sek";
      $("sendtTekst").textContent = `Kvalitetsleder på ${skjema.prosjekt.navn} har fått beskjed.`;
      vis("sendt");
    } else {
      melding($("avvikMelding"), svar.melding);
      setTimeout(() => vis("hjem", true), 1800);
    }
  } catch (e) {
    melding($("avvikMelding"), e.message, false);
  }
}
$("sendAvvik").addEventListener("click", () => lagreAvvik(true));
$("utkastAvvik").addEventListener("click", () => lagreAvvik(false));

// ---------- Utkast (H2) ----------

const taleUtkast = lagTaleFelt($("taleUtkast"), "Legg til en kort beskrivelse", () => {
  $("sendUtkast").disabled = !taleUtkast.verdi() || !taleUtkast.sjekket();
});
let valgtUtkast = null;

async function lastUtkast() {
  valgtUtkast = null;
  $("utkastFullfor").hidden = true;
  $("utkastMelding").className = "melding";
  const liste = await api("GET", "/api/avvik/utkast");
  $("utkastListe").innerHTML = liste.length === 0 ? `<div class="tom">Ingen utkast. Bra jobbet!</div>`
    : liste.map((u) => {
      const timer = Math.round((new Date(u.frist) - Date.now()) / 3600000);
      const frist = timer > 0 ? `<span class="pille gul">${timer} t igjen</span>` : `<span class="pille rod">Frist ute</span>`;
      return `<div class="rad klikkbar" data-utkast="${u.id}"><span>${esc(u.sted)}<small>${esc(u.prosjekt)} · ${siden(u.opprettet)}</small></span>${frist}</div>`;
    }).join("");
}
$("utkastListe").addEventListener("click", (e) => {
  const rad = e.target.closest("[data-utkast]");
  if (!rad) return;
  valgtUtkast = rad.dataset.utkast;
  document.querySelectorAll("#utkastListe .rad").forEach((r) => r.style.background = r === rad ? "#EAF2FA" : "");
  taleUtkast.nullstill();
  $("utkastFullfor").hidden = false;
});
$("sendUtkast").addEventListener("click", async () => {
  try {
    const svar = await api("PUT", `/api/avvik/${valgtUtkast}`, { beskrivelse: taleUtkast.verdi(), beskrivelse_kilde: taleUtkast.kilde() });
    melding($("utkastMelding"), svar.melding);
    setTimeout(() => lastUtkast(), 1200);
  } catch (e) { melding($("utkastMelding"), e.message, false); }
});

// ---------- Del erfaring (H7) ----------

let valgtKategori = null;
const taleErfaring = lagTaleFelt($("taleErfaring"), "Skriv kort, eller trykk og snakk", oppdaterErfaring);
function oppdaterErfaring() {
  $("delErfaring").disabled = !valgtKategori || !taleErfaring.verdi() || !taleErfaring.sjekket();
}
async function lastErfaring() {
  startTid = Date.now();
  valgtKategori = null;
  document.querySelectorAll(".chip").forEach((c) => c.classList.remove("valgt"));
  $("erfaringMelding").className = "melding";
  taleErfaring.nullstill();
  await hentKontekst();
  oppdaterErfaring();
}
$("kategorier").addEventListener("click", (e) => {
  const chip = e.target.closest(".chip");
  if (!chip) return;
  valgtKategori = chip.dataset.kategori;
  document.querySelectorAll(".chip").forEach((c) => c.classList.toggle("valgt", c === chip));
  oppdaterErfaring();
});
$("delErfaring").addEventListener("click", async () => {
  const prosjekt = kontekst.prosjekt || kontekst.prosjekter[0];
  try {
    const svar = await api("POST", "/api/erfaringer", { prosjekt_id: prosjekt.id, kategori: valgtKategori, tekst: taleErfaring.verdi() });
    $("sendtTittel").textContent = "Erfaringen er delt";
    $("sendtTid").textContent = Math.max(1, Math.round((Date.now() - startTid) / 1000)) + " sek";
    $("sendtTekst").textContent = svar.melding;
    vis("sendt");
  } catch (e) { melding($("erfaringMelding"), e.message, false); }
});

// ---------- Effektskjerm (H6) ----------

async function lastEffekt() {
  const effekt = await api("GET", "/api/effekt");
  $("effektListe").innerHTML = effekt.antall === 0
    ? `<div class="tom">Ingen av erfaringene dine er brukt ennå. Del gjerne flere, så kan de hjelpe andre prosjekter.</div>`
    : effekt.liste.map((e) => `<div class="effekt"><b>${esc(e.tekst)}</b>Brukt i ${esc(e.prosjekt)}: ${esc(e.hvordan)}<br><small>${siden(e.opprettet)}</small></div>`).join("");
}

// ---------- Innstillinger (H4) ----------

async function lastInnstillinger() {
  meg = await api("GET", "/api/meg");
  $("posisjonBryter").classList.toggle("paa", meg.posisjon_paa);
  $("kundeInfo").textContent = `Innlogget som ${meg.navn} hos ${meg.kunde}.`;
}
$("posisjonBryter").addEventListener("click", async () => {
  const svar = await api("PUT", "/api/innstillinger", { posisjon_paa: !$("posisjonBryter").classList.contains("paa") });
  $("posisjonBryter").classList.toggle("paa", svar.posisjon_paa);
});

// ---------- Kvalitetsleder ----------

async function lastLederAvvik() {
  const liste = await api("GET", "/api/avvik");
  $("lederAvvikListe").innerHTML = liste.length === 0 ? `<div class="tom">Ingen innsendte avvik.</div>`
    : liste.map((a) => `
      <div class="felt">
        <div class="topp"><div><small>${esc(a.prosjekt)} · ${esc(a.sted)}</small><strong>${esc(a.beskrivelse)}</strong></div>
          <span class="pille ${a.status === "lukket" ? "gronn" : "gul"}">${a.status === "lukket" ? "Lukket" : "Åpen"}</span></div>
        <p class="under" style="margin:8px 0 0">Meldt av ${esc(a.meldt_av)} ${siden(a.opprettet)}${a.beskrivelse_kilde === "tale" ? " · snakket inn" : ""}${a.ansvarlig ? " · ansvarlig: " + esc(a.ansvarlig) : ""}</p>
        ${a.status === "lukket" ? "" : `<div class="valg"><input type="text" placeholder="Ansvarlig" data-ansvarlig="${a.id}"><button class="liten gronn" data-lukk="${a.id}">Lukk</button></div>`}
      </div>`).join("");
}
$("lederAvvikListe").addEventListener("click", async (e) => {
  const id = e.target.dataset.lukk;
  if (!id) return;
  const ansvarlig = document.querySelector(`[data-ansvarlig="${id}"]`).value;
  await api("POST", `/api/avvik/${id}/lukk`, { ansvarlig });
  lastLederAvvik();
});

async function lastLederErfaringer() {
  const [liste, k] = await Promise.all([api("GET", "/api/erfaringer"), hentKontekst()]);
  const valg = k.prosjekter.map((p) => `<option value="${p.id}">${esc(p.navn)}</option>`).join("");
  $("lederErfaringListe").innerHTML = liste.map((e) => `
    <div class="felt">
      <small>${KATEGORI_NAVN[e.kategori]} · ${esc(e.delt_av)} · ${esc(e.prosjekt)}</small>
      <strong>${esc(e.tekst)}</strong>
      <p class="under" style="margin:6px 0 0">Brukt ${e.brukt} ${e.brukt === 1 ? "gang" : "ganger"}</p>
      <select data-prosjekt="${e.id}">${valg}</select>
      <div class="valg"><button class="liten gronn" data-bruk="${e.id}">Bruk i prosjektet</button></div>
    </div>`).join("");
}
$("lederErfaringListe").addEventListener("click", async (e) => {
  const id = e.target.dataset.bruk;
  if (!id) return;
  const prosjektId = document.querySelector(`[data-prosjekt="${id}"]`).value;
  await api("POST", `/api/erfaringer/${id}/bruk`, { prosjekt_id: prosjektId, hvordan: "Lagt inn som sjekkpunkt i kvalitetsplanen" });
  lastLederErfaringer();
});

start();

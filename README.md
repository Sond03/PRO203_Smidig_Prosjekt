# Northline: ett-klikk-registrering av avvik og erfaring

Team Northline, PRO203 Smidig prosjekt, Høyskolen Kristiania, høsten 2026.
Case: Turnip AS, «Ett-klikk-registrering av avvik og erfaring».

En mobil nettapp der en ingeniør kan registrere et avvik eller dele en erfaring på sekunder.
Prosjekt og sted fylles ut automatisk med synlig kilde, beskrivelsen kan snakkes inn med hansker på,
og dataene til hver kunde er isolert i databasen.

## Funksjoner per brukerhistorie

| Sak | Hva | Hvor i koden |
| --- | --- | --- |
| H1 | Prosjekt fra kalenderen og sted fra posisjon, med kilde ved hvert felt | `POST /api/kontekst` i `src/app.ts`, `tegnSkjema()` i `public/app.js` |
| H2 | Avvik uten beskrivelse lagres som utkast og kan ikke sendes eller lukkes | CHECK-regelen `beskrivelse_kreves` i `db/01_schema.sql`, `/api/avvik` |
| H3 | Gjettede felt er merket gult til brukeren trykker «Stemmer» | `feltHtml()` i `public/app.js`, sjekk i `POST /api/avvik` |
| H4 | Bryter for posisjon. Når den er av, brukes ikke koordinatene, og brukeren velger sted selv | `PUT /api/innstillinger`, `POST /api/kontekst` |
| H5a | Dataisolasjon per kunde med Row Level Security i PostgreSQL | `db/02_tilgang.sql`, `medKunde()` i `src/db.ts` |
| H5b | Automatisk test som prøver å lese og skrive andre kunders data, og som skal feile | `test/isolasjon.test.ts`, `.github/workflows/test.yml` |
| H6 | Varsel og effektskjerm når en erfaring blir brukt | trigger `varsel_ved_bruk`, `GET /api/effekt` |
| H7 | Tre tydelige kategorier for erfaringer | CHECK på `erfaring.kategori`, skjermen «Del en erfaring» |
| H8a | Tale til tekst i beskrivelsesfeltet (Web Speech API, norsk bokmål) | `lagTaleFelt()` i `public/app.js` |
| H8b | Stor opptaksknapp (112 px høy) med vibrasjon ved start og stopp | `.mic` i `public/style.css` |
| H8c | Teksten fra tale må sjekkes før avviket kan sendes | `visKontroll()` og `sjekket()` i `public/app.js` |

## Teknologi

- **Frontend:** HTML, CSS og JavaScript uten rammeverk, i mappen `public/`.
- **Backend:** Node.js med Express, skrevet i TypeScript (`src/`).
- **Database:** PostgreSQL 16 med Row Level Security (`db/`).
- **Tester:** Node sin innebygde testløper (`node:test`), kjøres i GitHub Actions ved hver push.

## Krav til utviklingsmiljø

- Node.js 20 eller nyere (testet med 22)
- PostgreSQL 16 (14 eller nyere skal fungere)
- Bash og `psql` for å opprette databasen
- Chrome eller Edge for tale til tekst. Talegjenkjenningen krever internett og tillatelse til mikrofonen.

## Kom i gang

```bash
git clone <repo-url> northline-turnip
cd northline-turnip
npm install

# Opprett databasen, rollen northline_app og testdata.
# ADMIN_URL må peke på en bruker som kan opprette databaser og roller.
ADMIN_URL=postgres://postgres:postgres@localhost:5432/postgres npm run db:init

# Start appen
npm start
# Åpne http://localhost:3000
```

Miljøvariabler står i `.env.example`. Uten dem brukes standardverdiene over.

### Testbrukere (fiktive)

| E-post | Rolle | Kunde |
| --- | --- | --- |
| ingrid@fjordprosjekt.test | Ingeniør | A: Fjordprosjekt Rådgivning AS |
| kari@fjordprosjekt.test | Kvalitetsleder | A: Fjordprosjekt Rådgivning AS |
| ola@nordbygg.test | Ingeniør | B: Nordbygg Ingeniører AS |
| siri@nordbygg.test | Kvalitetsleder | B: Nordbygg Ingeniører AS |

Innloggingen er forenklet til e-post uten passord, fordi Turnip har egen innlogging i dagens løsning.
I demoen er posisjonen simulert til Fjordparken, 3. etasje, siden løsningen ikke brukes på en ekte byggeplass.

## Tester

```bash
npm run db:init   # testene forventer ferske testdata
npm test
npm run typecheck
```

19 tester: 9 for dataisolasjonen (H5b) og 10 for akseptkriteriene i H1, H2, H3, H4, H6 og H7.

I tillegg finnes en nettlesertest for tale til tekst (H8a til H8c) med simulert talegjenkjenning:
`python3 test/nettleser/tale_test.py` (krever Playwright og at appen kjører).
Testen av dataisolasjonen er kontrollert ved å slå av RLS på tabellen `avvik`. Da feilet 5 av testene, som forventet.

## Mappestruktur

```
db/                 SQL: rolle, tabeller, tilgangsregler, testdata
scripts/init-db.sh  oppretter databasen fra bunnen av
src/                backend (Express + TypeScript)
public/             appen brukeren ser
test/               automatiske tester
.github/workflows/  GitHub Actions
```

## Sikkerhet i korte trekk

- Appen kobler til som `northline_app`, som ikke er superbruker og ikke kan omgå RLS.
- Kunde-ID settes per transaksjon med `set_config(..., true)` og forsvinner når transaksjonen er ferdig.
- Uten kunde-ID returnerer databasen ingen rader ("fail closed").
- Sammensatte fremmednøkler `(kunde_id, id)` hindrer at data hos én kunde peker på data hos en annen.
- Sesjonen er signert med HMAC-SHA256, så brukeren kan ikke endre sin egen kunde-ID.
- Posisjonen lagres aldri. Det finnes ingen kolonne for koordinater i databasen (dataminimering, GDPR art. 5).

## Begrensninger

- Ikke klar for produksjon: ingen ekte innlogging, ingen HTTPS-oppsett og ingen rate limiting.
- Bilde av avviket fra klikkprototypen er ikke med i den fungerende løsningen.
- Kalender og soner er testdata, ikke koblet til ekte kalender eller tegninger.

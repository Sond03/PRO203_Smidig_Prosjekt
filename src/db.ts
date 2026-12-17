import pg from "pg";

// Appen kobler alltid til som northline_app, som ikke kan omgå RLS (H5a).
export const pool = new pg.Pool({
  connectionString:
    process.env.DATABASE_URL ?? "postgres://northline_app:northline@localhost:5432/northline",
  max: 10,
});

export type Sesjon = { brukerId: string; kundeId: string; rolle: "ingenior" | "kvalitetsleder"; navn: string };

/**
 * Kjører en funksjon i én transaksjon der databasen vet hvilken kunde
 * forespørselen gjelder. SET LOCAL (set_config med true) gjør at innstillingen
 * forsvinner når transaksjonen er ferdig, så en tilkobling som gjenbrukes fra
 * poolen tar aldri med seg forrige kundes ID.
 */
export async function medKunde<T>(sesjon: Sesjon, arbeid: (db: pg.PoolClient) => Promise<T>): Promise<T> {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    await db.query("SELECT set_config('app.kunde_id', $1, true)", [sesjon.kundeId]);
    const svar = await arbeid(db);
    await db.query("COMMIT");
    return svar;
  } catch (feil) {
    await db.query("ROLLBACK");
    throw feil;
  } finally {
    db.release();
  }
}

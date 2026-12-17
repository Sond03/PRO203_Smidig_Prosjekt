import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { app } from "../src/app.js";

export const KUNDE_A = "11111111-1111-1111-1111-111111111111"; // Fjordprosjekt
export const KUNDE_B = "22222222-2222-2222-2222-222222222222"; // Nordbygg
export const PROSJEKT_A = "a3000000-0000-0000-0000-000000000001";
export const PROSJEKT_A2 = "a3000000-0000-0000-0000-000000000002";
export const PROSJEKT_B = "b3000000-0000-0000-0000-000000000001";
export const BRUKER_A = "a1000000-0000-0000-0000-000000000001";
export const BRUKER_B = "b2000000-0000-0000-0000-000000000001";
export const ERFARING_B = "b4000000-0000-0000-0000-000000000001";

// Starter appen på en ledig port og gir en enkel klient med informasjonskapsel
export async function startApp() {
  const server: Server = await new Promise((ok) => {
    const s = app.listen(0, () => ok(s));
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  async function klient(epost: string) {
    const inn = await fetch(base + "/api/logginn", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ epost }),
    });
    const cookie = (inn.headers.get("set-cookie") ?? "").split(";")[0];
    const kall = async (metode: string, sti: string, body?: unknown) => {
      const r = await fetch(base + sti, {
        method: metode,
        headers: { "content-type": "application/json", cookie },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: r.status, data: await r.json().catch(() => null) as any };
    };
    return { cookie, kall };
  }

  return { base, klient, stopp: () => new Promise<void>((ok) => server.close(() => ok())) };
}

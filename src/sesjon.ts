import crypto from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import type { Sesjon } from "./db.js";

// Sesjonen ligger i en signert informasjonskapsel. Signaturen (HMAC-SHA256)
// gjør at brukeren ikke kan endre kunde-ID-en sin selv og dermed se andres data.
const HEMMELIGHET = process.env.SESJON_HEMMELIGHET ?? "bytt-meg-i-produksjon";
const NAVN = "northline_sesjon";

function signer(innhold: string): string {
  return crypto.createHmac("sha256", HEMMELIGHET).update(innhold).digest("base64url");
}

export function settSesjon(res: Response, sesjon: Sesjon) {
  const innhold = Buffer.from(JSON.stringify(sesjon)).toString("base64url");
  res.cookie(NAVN, `${innhold}.${signer(innhold)}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 8 * 60 * 60 * 1000, // en arbeidsdag
  });
}

export function slettSesjon(res: Response) {
  res.clearCookie(NAVN);
}

export function lesSesjon(req: Request): Sesjon | null {
  const rå = (req.headers.cookie ?? "")
    .split(";")
    .map((d) => d.trim())
    .find((d) => d.startsWith(NAVN + "="));
  if (!rå) return null;
  const [innhold, signatur] = rå.slice(NAVN.length + 1).split(".");
  if (!innhold || !signatur) return null;
  const forventet = signer(innhold);
  if (signatur.length !== forventet.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(signatur), Buffer.from(forventet))) return null;
  try {
    return JSON.parse(Buffer.from(innhold, "base64url").toString());
  } catch {
    return null;
  }
}

declare global {
  namespace Express {
    interface Request {
      sesjon: Sesjon;
    }
  }
}

export function krevInnlogging(req: Request, res: Response, neste: NextFunction) {
  const sesjon = lesSesjon(req);
  if (!sesjon) return res.status(401).json({ feil: "Du må logge inn." });
  req.sesjon = sesjon;
  neste();
}

export function krevKvalitetsleder(req: Request, res: Response, neste: NextFunction) {
  if (req.sesjon.rolle !== "kvalitetsleder") {
    return res.status(403).json({ feil: "Bare kvalitetsleder kan gjøre dette." });
  }
  neste();
}

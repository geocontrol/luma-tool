// Access checks and log-safe identifiers. The tool runs on a public tunnel, so the dashboard API needs a token,
// and logs must never hold what people wrote or who wrote it (bridged WhatsApp/Signal IDs contain phone numbers).

import { createHash, timingSafeEqual } from "crypto";
import type { Request, Response, NextFunction } from "express";

// Compares a secret in constant time. Hashing first makes both sides the same length, so length isn't leaked either.
export function secretsMatch(given: string | undefined, expected: string | undefined) {
    if (!given || !expected) return false;
    const digest = (value: string) => createHash("sha256").update(value).digest();
    return timingSafeEqual(digest(given), digest(expected));
}

export function bearerToken(req: Pick<Request, "get">) {
    const match = (req.get("authorization") ?? "").match(/^Bearer\s+(.+)$/i);
    return match?.[1].trim();
}

// Dashboard API: needs "Authorization: Bearer <ADMIN_TOKEN>". With no ADMIN_TOKEN set the API is switched off.
export function requireAdmin(req: Request, res: Response, next: NextFunction) {
    const { ADMIN_TOKEN } = process.env;
    if (!ADMIN_TOKEN)
        return res.status(503).send({ error: "Dashboard API is disabled: set ADMIN_TOKEN to use it" });
    if (!secretsMatch(bearerToken(req), ADMIN_TOKEN))
        return res.status(401).send({ error: "Missing or wrong token" });
    next();
}

// A short, stable stand-in for a room ID in logs: enough to tell rooms apart, not to recover the ID
export function roomRef(roomId: unknown) {
    if (typeof roomId !== "string" || !roomId) return "-";
    return createHash("sha256").update(roomId).digest("hex").slice(0, 10);
}

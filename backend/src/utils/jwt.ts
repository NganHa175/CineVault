// Tạo / xác thực Access Token, Media Stream Token, và Password Reset Token (JWT)
import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import type { UserRole } from "@prisma/client";
import { env } from "../config/env";

export interface TokenPayload {
  sub: string; // userId
  role: UserRole;
}

export function signAccessToken(payload: TokenPayload): string {
  return jwt.sign(payload, env.JWT_SECRET, { algorithm: "HS256", expiresIn: "7d" });
}

export function verifyAccessToken(token: string): TokenPayload {
  const decoded = jwt.verify(token, env.JWT_SECRET, { algorithms: ["HS256"] });
  if (
    typeof decoded !== "object" ||
    decoded === null ||
    typeof decoded.sub !== "string" ||
    (decoded.role !== "USER" && decoded.role !== "ADMIN")
  ) {
    throw new Error("Invalid token payload");
  }
  return { sub: decoded.sub, role: decoded.role as UserRole };
}

// Short-lived signed token to authorize <video src> media streams (default 15m TTL)
export interface MediaTokenPayload {
  key: string; // object key, e.g. "videos/abc.mp4"
  sub?: string | undefined;
}

export function signMediaToken(key: string, userId?: string): string {
  return jwt.sign(
    { key, ...(userId ? { sub: userId } : {}), typ: "media" },
    env.JWT_SECRET,
    { algorithm: "HS256", expiresIn: env.MEDIA_TOKEN_TTL_SECONDS },
  );
}

export function verifyMediaTokenPayload(
  token: string,
  expectedKey: string,
): MediaTokenPayload | null {
  try {
    const decoded = jwt.verify(token, env.JWT_SECRET, { algorithms: ["HS256"] });
    if (
      typeof decoded !== "object" ||
      decoded === null ||
      decoded.typ !== "media" ||
      decoded.key !== expectedKey
    ) {
      return null;
    }
    return {
      key: expectedKey,
      sub: typeof decoded.sub === "string" ? decoded.sub : undefined,
    };
  } catch {
    return null;
  }
}

export function verifyMediaToken(token: string, expectedKey: string): boolean {
  return verifyMediaTokenPayload(token, expectedKey) !== null;
}

/**
 * Short-lived (15m) single-use password reset token.
 * Bound to a SHA-256 fingerprint of the user's current passwordHash so it auto-invalidates
 * immediately once the password is changed (no extra DB table required).
 */
export function buildPasswordFingerprint(passwordHash: string): string {
  return crypto
    .createHmac("sha256", env.JWT_SECRET)
    .update(passwordHash)
    .digest("hex")
    .slice(0, 24);
}

export function signPasswordResetToken(
  userId: string,
  passwordHash: string,
): string {
  return jwt.sign(
    {
      sub: userId,
      fp: buildPasswordFingerprint(passwordHash),
      typ: "pwd_reset",
    },
    env.JWT_SECRET,
    { algorithm: "HS256", expiresIn: "15m" },
  );
}

export function verifyPasswordResetToken(
  token: string,
): { sub: string; fp: string } | null {
  try {
    const decoded = jwt.verify(token, env.JWT_SECRET, { algorithms: ["HS256"] });
    if (
      typeof decoded !== "object" ||
      decoded === null ||
      decoded.typ !== "pwd_reset" ||
      typeof decoded.sub !== "string" ||
      typeof decoded.fp !== "string"
    ) {
      return null;
    }
    return { sub: decoded.sub, fp: decoded.fp };
  } catch {
    return null;
  }
}

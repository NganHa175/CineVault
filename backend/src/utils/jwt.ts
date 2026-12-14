// Tạo / xác thực Access Token (JWT)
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

// Short-lived signed token to authorize <video src> media streams (cannot send Authorization header)
export interface MediaTokenPayload {
  key: string; // object key, e.g. "videos/abc.mp4"
  sub?: string | undefined;
}

export function signMediaToken(key: string, userId?: string): string {
  return jwt.sign(
    { key, ...(userId ? { sub: userId } : {}), typ: "media" },
    env.JWT_SECRET,
    { algorithm: "HS256", expiresIn: "6h" },
  );
}

export function verifyMediaToken(token: string, expectedKey: string): boolean {
  try {
    const decoded = jwt.verify(token, env.JWT_SECRET, { algorithms: ["HS256"] });
    return (
      typeof decoded === "object" &&
      decoded !== null &&
      decoded.typ === "media" &&
      decoded.key === expectedKey
    );
  } catch {
    return false;
  }
}

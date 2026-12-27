// Environment configuration
import "dotenv/config";

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable ${name} in .env`);
  }
  return value;
}

const NODE_ENV = process.env.NODE_ENV?.trim() || "development";
const IS_PRODUCTION = NODE_ENV === "production";

const KNOWN_WEAK_JWT_SECRETS = new Set([
  "cinevault-dev-secret",
  "change-this-to-a-long-random-secret",
]);

function resolveJwtSecret(): string {
  const secret = requireEnv("JWT_SECRET");
  if (IS_PRODUCTION && (secret.length < 32 || KNOWN_WEAK_JWT_SECRETS.has(secret))) {
    throw new Error(
      "JWT_SECRET must be a strong random string (at least 32 characters) in production",
    );
  }
  return secret;
}

const ZALOPAY_SANDBOX_KEY1 = "sdngKKJmqEMzvh5QQcdD2A9XBSKUNaYn";
const ZALOPAY_SANDBOX_KEY2 = "trMrHtvjo6myautxDUiAcYsVtaeQ8nhf";

function resolveZaloPayConfig() {
  if (IS_PRODUCTION) {
    const appIdRaw = requireEnv("ZALOPAY_APP_ID");
    const appId = Number(appIdRaw);
    if (!Number.isInteger(appId) || appId <= 0) {
      throw new Error("ZALOPAY_APP_ID must be a valid positive integer in production");
    }
    const key1 = requireEnv("ZALOPAY_KEY1");
    const key2 = requireEnv("ZALOPAY_KEY2");
    if (key1 === ZALOPAY_SANDBOX_KEY1 || key2 === ZALOPAY_SANDBOX_KEY2) {
      throw new Error(
        "Refusing to run with public ZaloPay Sandbox keys in production. Configure real merchant keys in .env",
      );
    }
    const endpoint = requireEnv("ZALOPAY_ENDPOINT").replace(/\/+$/, "");
    return { appId, key1, key2, endpoint };
  }

  const appId = Number(process.env.ZALOPAY_APP_ID ?? 2554);
  const key1 = process.env.ZALOPAY_KEY1?.trim() || ZALOPAY_SANDBOX_KEY1;
  const key2 = process.env.ZALOPAY_KEY2?.trim() || ZALOPAY_SANDBOX_KEY2;
  const endpoint = (
    process.env.ZALOPAY_ENDPOINT?.trim() || "https://sb-openapi.zalopay.vn/v2"
  ).replace(/\/+$/, "");
  return { appId, key1, key2, endpoint };
}

const zaloPay = resolveZaloPayConfig();

const STREAM_MODE_RAW = process.env.STREAM_MODE?.trim().toLowerCase();
const STREAM_MODE = (
  STREAM_MODE_RAW === "presigned" || STREAM_MODE_RAW === "proxy"
    ? STREAM_MODE_RAW
    : "auto"
) as "auto" | "presigned" | "proxy";

const MEDIA_TOKEN_TTL_RAW = Number(process.env.MEDIA_TOKEN_TTL_SECONDS ?? 900);
const MEDIA_TOKEN_TTL_SECONDS =
  Number.isFinite(MEDIA_TOKEN_TTL_RAW) && MEDIA_TOKEN_TTL_RAW >= 60
    ? Math.min(7200, Math.trunc(MEDIA_TOKEN_TTL_RAW))
    : 900;

export const env = {
  DATABASE_URL: requireEnv("DATABASE_URL"),
  JWT_SECRET: resolveJwtSecret(),
  PORT: Number(process.env.PORT ?? 3000),
  CLIENT_URL: process.env.CLIENT_URL ?? "http://localhost:5173",
  GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID ?? "",
  OMDB_API_KEY: process.env.OMDB_API_KEY?.trim() ?? "",
  // Disabled by default and never allowed in production (prevents free self-topup)
  ALLOW_DEMO_TOPUP: !IS_PRODUCTION && process.env.ALLOW_DEMO_TOPUP === "true",
  ZALOPAY_APP_ID: zaloPay.appId,
  ZALOPAY_KEY1: zaloPay.key1,
  ZALOPAY_KEY2: zaloPay.key2,
  ZALOPAY_ENDPOINT: zaloPay.endpoint,
  ZALOPAY_CALLBACK_URL: process.env.ZALOPAY_CALLBACK_URL?.trim() ?? "",
  ZALOPAY_REDIRECT_URL: process.env.ZALOPAY_REDIRECT_URL?.trim() ?? "",
  UPLOAD_DIR: process.env.UPLOAD_DIR?.trim() ?? "",
  STORAGE_DRIVER: (process.env.STORAGE_DRIVER?.trim().toLowerCase() === "s3"
    ? "s3"
    : "local") as "s3" | "local",
  S3_ENDPOINT: process.env.S3_ENDPOINT?.trim() ?? "http://localhost:9000",
  S3_PUBLIC_ENDPOINT: process.env.S3_PUBLIC_ENDPOINT?.trim() ?? "",
  S3_REGION: process.env.S3_REGION?.trim() ?? "us-east-1",
  S3_BUCKET: process.env.S3_BUCKET?.trim() ?? "cinevault",
  S3_ACCESS_KEY: process.env.S3_ACCESS_KEY?.trim() ?? "cinevaultadmin",
  S3_SECRET_KEY: process.env.S3_SECRET_KEY?.trim() ?? "cinevaultsecret123",
  S3_FORCE_PATH_STYLE: process.env.S3_FORCE_PATH_STYLE !== "false",
  STREAM_MODE,
  MEDIA_TOKEN_TTL_SECONDS,
  NODE_ENV,
  IS_PRODUCTION,
};

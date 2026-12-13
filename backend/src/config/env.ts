// Environment configuration
import "dotenv/config";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable ${name} in .env`);
  }
  return value;
}

export const env = {
  DATABASE_URL: requireEnv("DATABASE_URL"),
  JWT_SECRET: process.env.JWT_SECRET ?? "cinevault-dev-secret",
  PORT: Number(process.env.PORT ?? 3000),
  CLIENT_URL: process.env.CLIENT_URL ?? "http://localhost:5173",
  GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID ?? "",
  UPLOAD_DIR: process.env.UPLOAD_DIR?.trim() ?? "",
  STORAGE_DRIVER: (process.env.STORAGE_DRIVER?.trim().toLowerCase() === "s3"
    ? "s3"
    : "local") as "s3" | "local",
  S3_ENDPOINT: process.env.S3_ENDPOINT?.trim() ?? "http://localhost:9000",
  S3_REGION: process.env.S3_REGION?.trim() ?? "us-east-1",
  S3_BUCKET: process.env.S3_BUCKET?.trim() ?? "cinevault",
  S3_ACCESS_KEY: process.env.S3_ACCESS_KEY?.trim() ?? "cinevaultadmin",
  S3_SECRET_KEY: process.env.S3_SECRET_KEY?.trim() ?? "cinevaultsecret123",
  S3_FORCE_PATH_STYLE: process.env.S3_FORCE_PATH_STYLE !== "false",
  NODE_ENV: process.env.NODE_ENV ?? "development",
};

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
  NODE_ENV: process.env.NODE_ENV ?? "development",
};

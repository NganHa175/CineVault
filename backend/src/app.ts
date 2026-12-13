// app.ts — Express middlewares, static media streaming, API routes, frontend SPA, error handler
import fs from "node:fs";
import path from "node:path";
import cors from "cors";
import express from "express";
import { env } from "./config/env";
import { errorHandler } from "./middlewares/errorHandler";
import { UPLOADS_ROOT } from "./middlewares/upload";
import { apiRouter } from "./routes";
import { StorageService } from "./services/StorageService";

const FRONTEND_DIST_DIR = path.resolve(
  __dirname,
  "..",
  "..",
  "frontend",
  "dist",
);

export function createApp() {
  const app = express();
  app.set("trust proxy", 1);

  const allowedOrigins =
    env.NODE_ENV === "development"
      ? [
          env.CLIENT_URL,
          /^http:\/\/localhost:\d+$/,
          /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/,
        ]
      : env.CLIENT_URL;
  app.use(cors({ origin: allowedOrigins, credentials: true }));
  app.use(express.json({ limit: "10mb" }));

  // Serve uploaded movie videos (with HTTP Range 206 seeking) & poster/backdrop images.
  // When STORAGE_DRIVER="s3", stream directly from S3-compatible object storage (RustFS/MinIO/R2)
  // with transparent fallback to local disk if an object is not in S3 yet.
  app.use("/uploads", async (req, res, next) => {
    if (
      !StorageService.isS3Enabled() ||
      (req.method !== "GET" && req.method !== "HEAD")
    ) {
      return next();
    }

    const rawPath = decodeURIComponent(req.path).replace(/^\/+/, "");
    if (!rawPath || rawPath.includes("..") || rawPath.includes("\\")) {
      return res.status(400).json({ message: "Invalid media path" });
    }

    try {
      const served = await StorageService.streamToResponse(rawPath, req, res);
      if (!served) {
        return next();
      }
    } catch (err) {
      return next(err);
    }
  });

  app.use(
    "/uploads",
    express.static(UPLOADS_ROOT, {
      acceptRanges: true,
      maxAge: "1d",
      setHeaders: (res, filePath) => {
        res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
        res.setHeader("Accept-Ranges", "bytes");
        const ext = path.extname(filePath).toLowerCase();
        if (ext === ".mkv") {
          res.setHeader("Content-Type", "video/x-matroska");
        } else if (ext === ".webm") {
          res.setHeader("Content-Type", "video/webm");
        } else if (ext === ".mp4" || ext === ".m4v") {
          res.setHeader("Content-Type", "video/mp4");
        }
      },
    }),
  );

  app.get("/health", (_req, res) => {
    res.json({
      status: "ok",
      service: "CineVault API",
      storage: StorageService.isS3Enabled()
        ? {
            driver: "s3",
            endpoint: StorageService.getEndpoint(),
            bucket: StorageService.getBucket(),
          }
        : { driver: "local" },
    });
  });

  app.use("/api", apiRouter);

  // Serve built frontend bundle on the same port (single-port mode for Cloudflare Tunnel)
  const indexHtmlPath = path.join(FRONTEND_DIST_DIR, "index.html");
  if (fs.existsSync(indexHtmlPath)) {
    app.use(express.static(FRONTEND_DIST_DIR, { maxAge: "1h" }));
    app.use((req, res, next) => {
      if (
        req.method !== "GET" ||
        req.path.startsWith("/api") ||
        req.path.startsWith("/uploads") ||
        req.path === "/health"
      ) {
        return next();
      }
      res.sendFile(indexHtmlPath);
    });
  }

  app.use(errorHandler);

  return app;
}

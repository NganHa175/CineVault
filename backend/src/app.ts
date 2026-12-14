// app.ts — Express middlewares, static media streaming, API routes, frontend SPA, error handler
import fs from "node:fs";
import path from "node:path";
import cors from "cors";
import express from "express";
import { env } from "./config/env";
import { prisma } from "./config/prisma";
import { errorHandler } from "./middlewares/errorHandler";
import { UPLOADS_ROOT } from "./middlewares/upload";
import { apiRouter } from "./routes";
import { StorageService } from "./services/StorageService";
import { verifyAccessToken, verifyMediaToken } from "./utils/jwt";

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

  // Security gate for /uploads:
  // - Never expose /uploads/tmp/* chunk staging files over HTTP
  // - Require a valid short-lived signed stream token (or active ADMIN Bearer token) for /uploads/videos/*
  app.use("/uploads", async (req, res, next) => {
    let rawPath: string;
    try {
      rawPath = decodeURIComponent(req.path).replace(/^\/+/, "");
    } catch {
      return res.status(400).json({ message: "Invalid media path" });
    }

    if (!rawPath || rawPath.includes("..") || rawPath.includes("\\")) {
      return res.status(400).json({ message: "Invalid media path" });
    }

    if (rawPath === "tmp" || rawPath.startsWith("tmp/")) {
      return res.status(404).json({ message: "Not found" });
    }

    if (rawPath.startsWith("videos/")) {
      const queryToken =
        typeof req.query.token === "string" ? req.query.token : "";
      let authorized = queryToken ? verifyMediaToken(queryToken, rawPath) : false;

      if (!authorized) {
        const authHeader = req.headers.authorization;
        if (authHeader && authHeader.startsWith("Bearer ")) {
          try {
            const payload = verifyAccessToken(authHeader.slice(7).trim());
            const dbUser = await prisma.user.findUnique({
              where: { id: payload.sub },
              select: { role: true, accountStatus: true },
            });
            authorized =
              dbUser?.role === "ADMIN" && dbUser.accountStatus === "ACTIVE";
          } catch {
            authorized = false;
          }
        }
      }

      if (!authorized) {
        return res
          .status(403)
          .json({ message: "Bạn chưa có quyền phát nội dung video này" });
      }
    }

    return next();
  });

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
        if (ext === ".mkv" || ext === ".webm" || ext === ".mp4" || ext === ".m4v" || ext === ".mov") {
          res.setHeader("Cache-Control", "private, max-age=3600");
        }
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
      storage: {
        driver: StorageService.isS3Enabled() ? "s3" : "local",
      },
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

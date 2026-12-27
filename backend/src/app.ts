// app.ts — Express middlewares, static media streaming, API routes, frontend SPA, error handler
import fs from "node:fs";
import path from "node:path";
import cors from "cors";
import express from "express";
import { env } from "./config/env";
import { prisma } from "./config/prisma";
import { errorHandler } from "./middlewares/errorHandler";
import { IMAGES_DIR, VIDEOS_DIR } from "./middlewares/upload";
import { apiRouter } from "./routes";
import { getMimeTypeForFilename, StorageService } from "./services/StorageService";
import { verifyAccessToken, verifyMediaTokenPayload } from "./utils/jwt";

const USER_ACTIVE_CACHE_TTL_MS = 15_000;
const userActiveCache = new Map<string, { active: boolean; cachedAt: number }>();

async function isUserActiveCached(userId: string): Promise<boolean> {
  const cached = userActiveCache.get(userId);
  const now = Date.now();
  if (cached && now - cached.cachedAt < USER_ACTIVE_CACHE_TTL_MS) {
    return cached.active;
  }
  const dbUser = await prisma.user.findUnique({
    where: { id: userId },
    select: { accountStatus: true },
  });
  const active = dbUser?.accountStatus === "ACTIVE";
  if (userActiveCache.size > 5000) {
    userActiveCache.clear();
  }
  userActiveCache.set(userId, { active, cachedAt: now });
  return active;
}

const FRONTEND_DIST_DIR = path.resolve(
  __dirname,
  "..",
  "..",
  "frontend",
  "dist",
);

const RESOLVED_IMAGES_DIR = path.resolve(IMAGES_DIR);
const RESOLVED_VIDEOS_DIR = path.resolve(VIDEOS_DIR);

/**
 * Extracts a single safe filename from a sub-mounted Express req.path (e.g. "/abc.mp4").
 * Rejects any path traversal ("..", ".", nested "/", "\\", null bytes, or encoded tricks).
 */
function parseSingleSafeFileName(reqPath: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(reqPath);
  } catch {
    return null;
  }
  if (!decoded || decoded.includes("\0") || decoded.includes("\\")) {
    return null;
  }
  const normalized = path.posix.normalize(decoded);
  if (!normalized.startsWith("/")) return null;
  const trimmed = normalized.slice(1);
  if (
    !trimmed ||
    trimmed === "." ||
    trimmed === ".." ||
    trimmed.includes("/") ||
    trimmed.includes("..")
  ) {
    return null;
  }
  // Ensure the raw path did not contain traversal segments like "/./x.mp4"
  if (decoded !== `/${trimmed}`) {
    return null;
  }
  return trimmed;
}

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

  // 1) Public media assets: /uploads/images/<filename> ONLY (never serves videos/ or tmp/)
  app.use("/uploads/images", async (req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") {
      return res.status(405).json({ message: "Method not allowed" });
    }
    const fileName = parseSingleSafeFileName(req.path);
    if (!fileName) {
      return res.status(400).json({ message: "Invalid image path" });
    }

    if (StorageService.isS3Enabled()) {
      try {
        const served = await StorageService.streamToResponse(
          `images/${fileName}`,
          req,
          res,
        );
        if (served) return;
      } catch (err) {
        return next(err);
      }
    }

    const localFilePath = path.resolve(RESOLVED_IMAGES_DIR, fileName);
    if (!localFilePath.startsWith(`${RESOLVED_IMAGES_DIR}${path.sep}`)) {
      return res.status(400).json({ message: "Invalid image path" });
    }
    if (!fs.existsSync(localFilePath)) {
      return res.status(404).json({ message: "Image not found" });
    }

    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    res.setHeader("Cache-Control", "public, max-age=86400");
    return res.sendFile(localFilePath, { dotfiles: "deny" });
  });

  // 2) Protected video streams: /uploads/videos/<filename>
  // Never exposed through express.static(UPLOADS_ROOT); strictly requires signed media JWT or active ADMIN Bearer token.
  app.use("/uploads/videos", async (req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") {
      return res.status(405).json({ message: "Method not allowed" });
    }

    const fileName = parseSingleSafeFileName(req.path);
    if (!fileName) {
      return res.status(400).json({ message: "Invalid video path" });
    }

    const canonicalKey = `videos/${fileName}`;
    const queryToken =
      typeof req.query.token === "string" ? req.query.token : "";
    const mediaPayload = queryToken
      ? verifyMediaTokenPayload(queryToken, canonicalKey)
      : null;
    let authorized = false;

    if (mediaPayload) {
      // Also re-verify account status (15s TTL cache) so locking a user revokes playback promptly
      authorized = mediaPayload.sub
        ? await isUserActiveCached(mediaPayload.sub)
        : true;
    }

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

    // Offload bandwidth: 302 redirect directly to short-lived S3 Pre-signed URL when reachable
    if (StorageService.shouldUsePresignedUrl(req.hostname)) {
      try {
        const presignedUrl = await StorageService.getPresignedGetUrl(
          canonicalKey,
          env.MEDIA_TOKEN_TTL_SECONDS,
        );
        if (presignedUrl) {
          res.setHeader("Cache-Control", "private, no-store");
          return res.redirect(302, presignedUrl);
        }
      } catch (err) {
        return next(err);
      }
    }

    if (StorageService.isS3Enabled()) {
      try {
        const served = await StorageService.streamToResponse(
          canonicalKey,
          req,
          res,
        );
        if (served) return;
      } catch (err) {
        return next(err);
      }
    }

    const localFilePath = path.resolve(RESOLVED_VIDEOS_DIR, fileName);
    if (!localFilePath.startsWith(`${RESOLVED_VIDEOS_DIR}${path.sep}`)) {
      return res.status(400).json({ message: "Invalid video path" });
    }
    if (!fs.existsSync(localFilePath)) {
      return res.status(404).json({ message: "Video not found" });
    }

    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    res.setHeader("Accept-Ranges", "bytes");
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.setHeader("Content-Type", getMimeTypeForFilename(fileName));
    return res.sendFile(localFilePath, { dotfiles: "deny" });
  });

  // 3) Deny all other /uploads/* paths (including /uploads/tmp/* and traversal attempts like /uploads/./videos/*)
  app.use("/uploads", (_req, res) => {
    res.status(404).json({ message: "Not found" });
  });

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

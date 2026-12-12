// app.ts — Express middlewares, static media streaming, API routes, error handler
import path from "node:path";
import cors from "cors";
import express from "express";
import { env } from "./config/env";
import { errorHandler } from "./middlewares/errorHandler";
import { UPLOADS_ROOT } from "./middlewares/upload";
import { apiRouter } from "./routes";

export function createApp() {
  const app = express();

  const allowedOrigins =
    env.NODE_ENV === "development"
      ? [env.CLIENT_URL, /^http:\/\/localhost:\d+$/]
      : env.CLIENT_URL;
  app.use(cors({ origin: allowedOrigins, credentials: true }));
  app.use(express.json({ limit: "10mb" }));

  // Serve uploaded movie videos (with HTTP Range 206 seeking) & poster/backdrop images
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
    res.json({ status: "ok", service: "CineVault API" });
  });

  app.use("/api", apiRouter);

  app.use(errorHandler);

  return app;
}

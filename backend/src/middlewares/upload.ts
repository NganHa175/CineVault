import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import multer from "multer";
import { env } from "../config/env";
import { badRequest } from "../utils/httpError";

export const UPLOADS_ROOT = env.UPLOAD_DIR
  ? path.resolve(env.UPLOAD_DIR)
  : path.resolve(process.cwd(), "uploads");
export const VIDEOS_DIR = path.join(UPLOADS_ROOT, "videos");
export const IMAGES_DIR = path.join(UPLOADS_ROOT, "images");

fs.mkdirSync(VIDEOS_DIR, { recursive: true });
fs.mkdirSync(IMAGES_DIR, { recursive: true });

const ALLOWED_VIDEO_EXTS = new Set([".mp4", ".webm", ".mkv", ".mov", ".m4v"]);
const ALLOWED_IMAGE_EXTS = new Set([".jpg", ".jpeg", ".png", ".webp", ".avif"]);

const storage = multer.diskStorage({
  destination: (_req, file, cb) => {
    const dir = file.fieldname === "video" ? VIDEOS_DIR : IMAGES_DIR;
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (_req, file, cb) => {
    const rawExt = path.extname(file.originalname).toLowerCase();
    const safeExt =
      file.fieldname === "video"
        ? ALLOWED_VIDEO_EXTS.has(rawExt)
          ? rawExt
          : ".mp4"
        : ALLOWED_IMAGE_EXTS.has(rawExt)
          ? rawExt
          : ".jpg";
    cb(null, `${Date.now()}-${crypto.randomUUID()}${safeExt}`);
  },
});

const fileFilter: multer.Options["fileFilter"] = (_req, file, cb) => {
  const ext = path.extname(file.originalname).toLowerCase();
  if (file.fieldname === "video") {
    if (file.mimetype.startsWith("video/") || ALLOWED_VIDEO_EXTS.has(ext)) {
      cb(null, true);
      return;
    }
    cb(badRequest("Invalid video format. Supported: MP4, WebM, MKV, MOV"));
    return;
  }

  if (
    file.fieldname === "poster" ||
    file.fieldname === "backdrop" ||
    file.fieldname === "thumbnail"
  ) {
    if (file.mimetype.startsWith("image/") || ALLOWED_IMAGE_EXTS.has(ext)) {
      cb(null, true);
      return;
    }
    cb(badRequest("Invalid image format. Supported: JPG, PNG, WebP"));
    return;
  }

  cb(badRequest(`Unexpected upload field: ${file.fieldname}`));
};

const uploader = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 25 * 1024 * 1024 * 1024, // up to 25GB fallback limit
  },
});

export const uploadMovieMedia = uploader.fields([
  { name: "video", maxCount: 1 },
  { name: "poster", maxCount: 1 },
  { name: "backdrop", maxCount: 1 },
]);

export const uploadMovieArtwork = uploader.fields([
  { name: "poster", maxCount: 1 },
  { name: "backdrop", maxCount: 1 },
]);

export const uploadSeriesMedia = uploader.fields([
  { name: "poster", maxCount: 1 },
  { name: "backdrop", maxCount: 1 },
]);

export const uploadEpisodeMedia = uploader.fields([
  { name: "video", maxCount: 1 },
  { name: "thumbnail", maxCount: 1 },
]);

export const uploadEpisodeThumbnail = uploader.single("thumbnail");

export const uploadSingleVideo = uploader.single("video");

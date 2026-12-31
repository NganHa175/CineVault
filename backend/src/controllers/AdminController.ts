import fs from "node:fs";
import type { Request, Response } from "express";
import { z } from "zod";
import { AdminService } from "../services/AdminService";
import { ChunkUploadService } from "../services/ChunkUploadService";
import { ImdbService } from "../services/ImdbService";
import { RecommendationService } from "../services/RecommendationService";
import { StorageService } from "../services/StorageService";
import { badRequest } from "../utils/httpError";
import { parse } from "../utils/validate";

const priceSourceEnum = z.enum(["PRESET_1", "PRESET_2", "CUSTOM"]);

const createMovieSchema = z.object({
  title: z.string().trim().min(1, "Movie title is required"),
  originalTitle: z.string().trim().optional(),
  overview: z.string().trim().min(1, "Overview is required"),
  posterUrl: z.string().trim().min(1, "Poster is required"),
  backdropUrl: z.string().trim().optional(),
  playbackUrl: z.string().trim().optional(),
  trailerUrl: z.string().trim().optional(),
  genres: z.array(z.string().trim().min(1)).min(1, "Select at least one genre"),
  releaseYear: z.number().int().min(1888).max(2100),
  runtimeMinutes: z.number().int().min(1),
  director: z.string().trim().optional(),
  cast: z.string().trim().optional(),
  voteAverage: z.number().min(0).max(10).optional(),
  accessMode: z.enum(["FREE", "LOCKED"]),
  priceSource: priceSourceEnum.optional(),
  customPrice: z.number().min(0).optional(),
  unlockDurationHours: z.number().int().min(1).optional(),
  publicationStatus: z.enum(["PUBLISHED", "HIDDEN"]),
  isFeatured: z.boolean().optional(),
});

const updateMovieSchema = z.object({
  title: z.string().trim().min(1, "Movie title is required").optional(),
  originalTitle: z.string().trim().optional(),
  overview: z.string().trim().min(1, "Overview is required").optional(),
  posterUrl: z.string().trim().min(1, "Poster is required").optional(),
  backdropUrl: z.string().trim().optional(),
  genres: z
    .array(z.string().trim().min(1))
    .min(1, "Select at least one genre")
    .optional(),
  releaseYear: z.number().int().min(1888).max(2100).optional(),
  runtimeMinutes: z.number().int().min(1).optional(),
  director: z.string().trim().optional(),
  cast: z.string().optional(),
  voteAverage: z.number().min(0).max(10).optional(),
  publicationStatus: z.enum(["PUBLISHED", "HIDDEN"]).optional(),
  playbackUrl: z.string().optional(),
  trailerUrl: z.string().optional(),
  accessMode: z.enum(["FREE", "LOCKED"]).optional(),
  priceSource: priceSourceEnum.optional(),
  customPrice: z.number().min(0).optional(),
  unlockDurationHours: z.number().int().min(1).optional(),
  isFeatured: z.boolean().optional(),
});

const updateSeriesSchema = z.object({
  publicationStatus: z.enum(["PUBLISHED", "HIDDEN"]).optional(),
  defaultAccessMode: z.enum(["FREE", "LOCKED"]).optional(),
});

const updateSeasonSchema = z.object({
  publicationStatus: z.enum(["PUBLISHED", "HIDDEN"]).optional(),
  defaultAccessMode: z.enum(["FREE", "LOCKED"]),
  defaultPriceSource: priceSourceEnum.optional(),
  defaultCustomPrice: z.number().min(0).optional(),
  defaultUnlockDurationHours: z.number().int().min(1),
  applyMode: z.enum(["future", "inheriting", "all"]).optional(),
});

const updateEpisodeSchema = z.object({
  episodeNumber: z.number().int().min(1, "Episode number must be at least 1").optional(),
  title: z.string().trim().min(1, "Episode title is required").optional(),
  overview: z.string().trim().min(1, "Episode overview is required").optional(),
  durationMinutes: z.number().int().min(1, "Duration must be at least 1 minute").optional(),
  thumbnailUrl: z.string().optional(),
  playbackUrl: z.string().optional(),
  publicationStatus: z.enum(["PUBLISHED", "HIDDEN"]).optional(),
  settingSource: z.enum(["SEASON", "OVERRIDE"]).optional(),
  accessMode: z.enum(["FREE", "LOCKED"]).optional(),
  priceSource: priceSourceEnum.optional(),
  customPrice: z.number().min(0).optional(),
  unlockDurationHours: z.number().int().min(1).optional(),
});

const createSeriesSchema = z.object({
  title: z.string().trim().min(1, "Series title is required"),
  originalTitle: z.string().trim().optional(),
  overview: z.string().trim().min(1, "Overview is required"),
  posterUrl: z.string().trim().min(1, "Poster is required"),
  backdropUrl: z.string().trim().optional(),
  trailerUrl: z.string().trim().optional(),
  genres: z.array(z.string().trim().min(1)).min(1, "Select at least one genre"),
  releaseYear: z.number().int().min(1888).max(2100),
  director: z.string().trim().optional(),
  cast: z.string().trim().optional(),
  defaultAccessMode: z.enum(["FREE", "LOCKED"]),
  defaultPriceSource: priceSourceEnum.optional(),
  defaultCustomPrice: z.number().min(0).optional(),
  defaultUnlockDurationHours: z.number().int().min(1).optional(),
  publicationStatus: z.enum(["PUBLISHED", "HIDDEN"]),
  isFeatured: z.boolean().optional(),
  createInitialSeason: z.boolean().optional(),
  initialSeasonTitle: z.string().trim().optional(),
});

const createSeasonSchema = z.object({
  seasonNumber: z.number().int().min(1, "Season number must be at least 1"),
  title: z.string().trim().min(1, "Season title is required"),
  overview: z.string().trim().optional(),
  airDate: z.string().trim().optional(),
  publicationStatus: z.enum(["PUBLISHED", "HIDDEN"]),
  defaultAccessMode: z.enum(["FREE", "LOCKED"]),
  defaultPriceSource: priceSourceEnum.optional(),
  defaultCustomPrice: z.number().min(0).optional(),
  defaultUnlockDurationHours: z.number().int().min(1),
});

const createEpisodeSchema = z.object({
  episodeNumber: z.number().int().min(1, "Episode number must be at least 1"),
  title: z.string().trim().min(1, "Episode title is required"),
  overview: z.string().trim().min(1, "Episode overview is required"),
  durationMinutes: z.number().int().min(1, "Duration must be at least 1 minute"),
  playbackUrl: z.string().trim().min(1, "Episode video is required"),
  thumbnailUrl: z.string().trim().optional(),
  publicationStatus: z.enum(["PUBLISHED", "HIDDEN"]),
  settingSource: z.enum(["SEASON", "OVERRIDE"]),
  accessMode: z.enum(["FREE", "LOCKED"]).optional(),
  priceSource: priceSourceEnum.optional(),
  customPrice: z.number().min(0).optional(),
  unlockDurationHours: z.number().int().min(1).optional(),
});

const presetSchema = z.object({
  name: z.string().trim().min(1, "Preset name is required").max(60),
  amount: z.number().int().min(1000, "Amount must be at least 1,000 VND"),
});

const userStatusSchema = z
  .object({
    accountStatus: z.enum(["ACTIVE", "LOCKED"]),
    reason: z
      .string()
      .trim()
      .max(500, "Ban message must be at most 500 characters")
      .optional(),
  })
  .superRefine((data, ctx) => {
    if (
      data.accountStatus === "LOCKED" &&
      (!data.reason || data.reason.length < 2)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["reason"],
        message: "A ban message is required when locking an account",
      });
    }
  });

const predictMovieSchema = z.object({
  title: z.string().trim().min(1, "Enter a movie title to predict"),
  overview: z.string().trim().min(1, "Enter an overview to predict"),
  genres: z.array(z.string().trim().min(1)).min(1, "Select at least one genre"),
  director: z.string().trim().optional(),
  cast: z.string().trim().optional(),
  keywords: z.array(z.string().trim().min(1)).optional(),
});

const initChunkUploadSchema = z.object({
  fingerprint: z.string().trim().min(3).max(200),
  fileName: z.string().trim().min(1).max(300),
  fileSize: z.number().int().positive(),
  chunkSize: z.number().int().positive().optional(),
});

const adjustWalletSchema = z.object({
  userId: z.string().trim().min(1),
  direction: z.enum(["increase", "decrease"]),
  amount: z.number().int().min(1000, "Amount must be at least 1,000 VND"),
  reason: z.string().trim().min(2, "Reason is required").max(300),
});

const refundTransactionSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(2, "Refund reason is required")
    .max(300, "Refund reason is too long"),
});

export const AdminController = {
  async dashboard(_req: Request, res: Response) {
    const result = await AdminService.dashboard();
    res.json(result);
  },

  async listContent(_req: Request, res: Response) {
    const result = await AdminService.listContent();
    res.json(result);
  },

  async createMovie(req: Request, res: Response) {
    const data = parse(createMovieSchema, req.body);
    const movie = await AdminService.createMovie(data);
    res.status(201).json({ message: "Movie uploaded", movie });
  },

  async uploadMovie(req: Request, res: Response) {
    const filesMap = (req.files ?? {}) as Record<string, Express.Multer.File[]>;
    const videoFile = filesMap.video?.[0];
    const posterFile = filesMap.poster?.[0];
    const backdropFile = filesMap.backdrop?.[0];

    const uploadedS3Keys: string[] = [];

    const cleanupFiles = () => {
      for (const f of [videoFile, posterFile, backdropFile]) {
        if (f?.path && fs.existsSync(f.path)) {
          fs.unlink(f.path, () => undefined);
        }
      }
      for (const key of uploadedS3Keys) {
        void StorageService.deleteObject(key).catch(() => undefined);
      }
    };

    try {
      const body = req.body as Record<string, unknown>;
      const preUploadedPlaybackUrl =
        typeof body.playbackUrl === "string" && body.playbackUrl.trim()
          ? body.playbackUrl.trim()
          : undefined;

      if (!videoFile && !preUploadedPlaybackUrl) {
        throw badRequest("Movie video file is required");
      }
      if (!posterFile) throw badRequest("Poster image file is required");

      // Stream uploaded poster/backdrop/video files to S3-compatible Object Storage when enabled
      if (StorageService.isS3Enabled()) {
        const posterKey = `images/${posterFile.filename}`;
        await StorageService.uploadFile(posterFile.path, posterKey, posterFile.mimetype);
        uploadedS3Keys.push(posterKey);
        fs.unlink(posterFile.path, () => undefined);

        if (backdropFile) {
          const backdropKey = `images/${backdropFile.filename}`;
          await StorageService.uploadFile(backdropFile.path, backdropKey, backdropFile.mimetype);
          uploadedS3Keys.push(backdropKey);
          fs.unlink(backdropFile.path, () => undefined);
        }

        if (videoFile) {
          const videoKey = `videos/${videoFile.filename}`;
          await StorageService.uploadFile(videoFile.path, videoKey, videoFile.mimetype);
          uploadedS3Keys.push(videoKey);
          fs.unlink(videoFile.path, () => undefined);
        }
      }

      const playbackUrl = videoFile
        ? `/uploads/videos/${videoFile.filename}`
        : preUploadedPlaybackUrl!;
      const posterUrl = `/uploads/images/${posterFile.filename}`;
      const backdropUrl = backdropFile
        ? `/uploads/images/${backdropFile.filename}`
        : undefined;
      let genres: string[] = [];
      if (typeof body.genres === "string") {
        try {
          const parsed = JSON.parse(body.genres) as unknown;
          genres = Array.isArray(parsed)
            ? parsed.map(String)
            : body.genres.split(",").map((g) => g.trim()).filter(Boolean);
        } catch {
          genres = body.genres.split(",").map((g) => g.trim()).filter(Boolean);
        }
      } else if (Array.isArray(body.genres)) {
        genres = body.genres.map(String);
      }

      const data = parse(createMovieSchema, {
        title: typeof body.title === "string" ? body.title : "",
        originalTitle:
          typeof body.originalTitle === "string" && body.originalTitle.trim()
            ? body.originalTitle.trim()
            : undefined,
        overview: typeof body.overview === "string" ? body.overview : "",
        posterUrl,
        backdropUrl,
        playbackUrl,
        trailerUrl:
          typeof body.trailerUrl === "string" && body.trailerUrl.trim()
            ? body.trailerUrl.trim()
            : undefined,
        genres,
        releaseYear: Number(body.releaseYear),
        runtimeMinutes: Number(body.runtimeMinutes),
        director:
          typeof body.director === "string" && body.director.trim()
            ? body.director.trim()
            : undefined,
        cast:
          typeof body.cast === "string" && body.cast.trim()
            ? body.cast.trim()
            : undefined,
        voteAverage:
          body.voteAverage !== undefined && String(body.voteAverage).trim() !== ""
            ? Number(body.voteAverage)
            : undefined,
        accessMode: body.accessMode === "LOCKED" ? "LOCKED" : "FREE",
        priceSource:
          body.priceSource === "PRESET_1" ||
          body.priceSource === "PRESET_2" ||
          body.priceSource === "CUSTOM"
            ? body.priceSource
            : undefined,
        customPrice:
          body.customPrice !== undefined && String(body.customPrice).trim() !== ""
            ? Number(body.customPrice)
            : undefined,
        unlockDurationHours:
          body.unlockDurationHours !== undefined &&
          String(body.unlockDurationHours).trim() !== ""
            ? Number(body.unlockDurationHours)
            : undefined,
        publicationStatus:
          body.publicationStatus === "HIDDEN" ? "HIDDEN" : "PUBLISHED",
        isFeatured:
          body.isFeatured === true || body.isFeatured === "true",
      });

      const movie = await AdminService.createMovie(data);
      res.status(201).json({ message: "Movie uploaded successfully", movie });
    } catch (err) {
      cleanupFiles();
      throw err;
    }
  },

  async initChunkUpload(req: Request, res: Response) {
    const data = parse(initChunkUploadSchema, req.body);
    const session = await ChunkUploadService.initSession(data);
    res.json(session);
  },

  async uploadChunk(req: Request, res: Response) {
    const uploadId = req.params.uploadId as string;
    const chunkIndex = Number(req.params.chunkIndex);
    const buffer = req.body as Buffer;
    if (!Buffer.isBuffer(buffer)) {
      throw badRequest("Chunk body must be binary (application/octet-stream)");
    }
    const result = await ChunkUploadService.saveChunk(
      uploadId,
      chunkIndex,
      buffer,
    );
    res.json(result);
  },

  async chunkUploadStatus(req: Request, res: Response) {
    const status = await ChunkUploadService.getStatus(
      req.params.uploadId as string,
    );
    res.json(status);
  },

  async completeChunkUpload(req: Request, res: Response) {
    const result = await ChunkUploadService.completeSession(
      req.params.uploadId as string,
    );
    res.json({ message: "Video assembled and verified", ...result });
  },

  async cancelChunkUpload(req: Request, res: Response) {
    await ChunkUploadService.cancelSession(req.params.uploadId as string);
    res.json({ message: "Upload session cancelled" });
  },

  async uploadMovieVideo(req: Request, res: Response) {
    const videoFile = req.file;
    if (!videoFile) throw badRequest("Video file is required");

    const videoKey = `videos/${videoFile.filename}`;
    const playbackUrl = `/uploads/${videoKey}`;
    let uploadedToS3 = false;

    try {
      if (StorageService.isS3Enabled()) {
        await StorageService.uploadFile(videoFile.path, videoKey, videoFile.mimetype);
        uploadedToS3 = true;
        fs.unlink(videoFile.path, () => undefined);
      }
      const movie = await AdminService.updateMovie(req.params.id as string, {
        playbackUrl,
      });
      res.json({ message: "Movie video uploaded", movie });
    } catch (err) {
      if (fs.existsSync(videoFile.path)) {
        fs.unlink(videoFile.path, () => undefined);
      }
      if (uploadedToS3) {
        void StorageService.deleteObject(videoKey).catch(() => undefined);
      }
      throw err;
    }
  },

  async predictMovie(req: Request, res: Response) {
    const data = parse(predictMovieSchema, req.body);
    const prediction = await RecommendationService.predictUpcomingMovie(data);
    res.json(prediction);
  },

  async lookupImdb(req: Request, res: Response) {
    const imdbId =
      typeof req.query.imdbId === "string" ? req.query.imdbId : undefined;
    const title =
      typeof req.query.title === "string" ? req.query.title : undefined;
    const rawYear =
      typeof req.query.year === "string" && req.query.year.trim()
        ? Number(req.query.year)
        : undefined;
    const year =
      rawYear !== undefined && Number.isInteger(rawYear) && rawYear >= 1888
        ? rawYear
        : undefined;
    const type =
      req.query.type === "movie" || req.query.type === "series"
        ? req.query.type
        : undefined;

    const result = await ImdbService.lookup({ imdbId, title, year, type });
    res.json(result);
  },

  async updateMovie(req: Request, res: Response) {
    const filesMap = (req.files ?? {}) as Record<string, Express.Multer.File[]>;
    const posterFile = filesMap.poster?.[0];
    const backdropFile = filesMap.backdrop?.[0];
    const uploadedS3Keys: string[] = [];

    const cleanupFiles = () => {
      for (const f of [posterFile, backdropFile]) {
        if (f?.path && fs.existsSync(f.path)) {
          fs.unlink(f.path, () => undefined);
        }
      }
      for (const key of uploadedS3Keys) {
        void StorageService.deleteObject(key).catch(() => undefined);
      }
    };

    try {
      const body = (req.body ?? {}) as Record<string, unknown>;

      if (StorageService.isS3Enabled()) {
        if (posterFile) {
          const posterKey = `images/${posterFile.filename}`;
          await StorageService.uploadFile(
            posterFile.path,
            posterKey,
            posterFile.mimetype,
          );
          uploadedS3Keys.push(posterKey);
          fs.unlink(posterFile.path, () => undefined);
        }
        if (backdropFile) {
          const backdropKey = `images/${backdropFile.filename}`;
          await StorageService.uploadFile(
            backdropFile.path,
            backdropKey,
            backdropFile.mimetype,
          );
          uploadedS3Keys.push(backdropKey);
          fs.unlink(backdropFile.path, () => undefined);
        }
      }

      const toOptionalNumber = (val: unknown): number | undefined => {
        if (val === undefined || val === null) return undefined;
        if (typeof val === "number") return val;
        if (typeof val === "string") {
          const trimmed = val.trim();
          if (!trimmed) return undefined;
          return Number(trimmed);
        }
        return undefined;
      };

      const toOptionalBoolean = (val: unknown): boolean | undefined => {
        if (typeof val === "boolean") return val;
        if (val === "true") return true;
        if (val === "false") return false;
        return undefined;
      };

      let genres: string[] | undefined;
      if (body.genres !== undefined) {
        if (Array.isArray(body.genres)) {
          genres = body.genres.map(String);
        } else if (typeof body.genres === "string") {
          try {
            const parsed = JSON.parse(body.genres) as unknown;
            genres = Array.isArray(parsed)
              ? parsed.map(String)
              : body.genres
                  .split(",")
                  .map((g) => g.trim())
                  .filter(Boolean);
          } catch {
            genres = body.genres
              .split(",")
              .map((g) => g.trim())
              .filter(Boolean);
          }
        }
      }

      const clearBackdrop =
        body.clearBackdrop === true || body.clearBackdrop === "true";
      const posterUrl = posterFile
        ? `/uploads/images/${posterFile.filename}`
        : typeof body.posterUrl === "string"
          ? body.posterUrl
          : undefined;
      const backdropUrl = backdropFile
        ? `/uploads/images/${backdropFile.filename}`
        : clearBackdrop
          ? ""
          : typeof body.backdropUrl === "string"
            ? body.backdropUrl
            : undefined;

      const data = parse(updateMovieSchema, {
        ...(typeof body.title === "string" ? { title: body.title } : {}),
        ...(typeof body.originalTitle === "string"
          ? { originalTitle: body.originalTitle }
          : {}),
        ...(typeof body.overview === "string" ? { overview: body.overview } : {}),
        ...(posterUrl !== undefined ? { posterUrl } : {}),
        ...(backdropUrl !== undefined ? { backdropUrl } : {}),
        ...(genres !== undefined ? { genres } : {}),
        ...(toOptionalNumber(body.releaseYear) !== undefined
          ? { releaseYear: toOptionalNumber(body.releaseYear) }
          : {}),
        ...(toOptionalNumber(body.runtimeMinutes) !== undefined
          ? { runtimeMinutes: toOptionalNumber(body.runtimeMinutes) }
          : {}),
        ...(typeof body.director === "string" ? { director: body.director } : {}),
        ...(typeof body.cast === "string" ? { cast: body.cast } : {}),
        ...(toOptionalNumber(body.voteAverage) !== undefined
          ? { voteAverage: toOptionalNumber(body.voteAverage) }
          : {}),
        ...(body.publicationStatus !== undefined
          ? { publicationStatus: body.publicationStatus }
          : {}),
        ...(typeof body.playbackUrl === "string"
          ? { playbackUrl: body.playbackUrl }
          : {}),
        ...(typeof body.trailerUrl === "string"
          ? { trailerUrl: body.trailerUrl }
          : {}),
        ...(body.accessMode !== undefined ? { accessMode: body.accessMode } : {}),
        ...(body.priceSource !== undefined
          ? { priceSource: body.priceSource }
          : {}),
        ...(toOptionalNumber(body.customPrice) !== undefined
          ? { customPrice: toOptionalNumber(body.customPrice) }
          : {}),
        ...(toOptionalNumber(body.unlockDurationHours) !== undefined
          ? { unlockDurationHours: toOptionalNumber(body.unlockDurationHours) }
          : {}),
        ...(toOptionalBoolean(body.isFeatured) !== undefined
          ? { isFeatured: toOptionalBoolean(body.isFeatured) }
          : {}),
      });

      const movie = await AdminService.updateMovie(
        req.params.id as string,
        data,
      );
      res.json({ message: "Movie updated", movie });
    } catch (err) {
      cleanupFiles();
      throw err;
    }
  },

  async updateSeries(req: Request, res: Response) {
    const data = parse(updateSeriesSchema, req.body);
    const series = await AdminService.updateSeries(
      req.params.id as string,
      data,
    );
    res.json({ message: "Series updated", series });
  },

  async updateSeason(req: Request, res: Response) {
    const data = parse(updateSeasonSchema, req.body);
    await AdminService.updateSeason(req.params.id as string, data);
    res.json({ message: "Season settings updated" });
  },

  async updateEpisode(req: Request, res: Response) {
    const thumbnailFile = req.file;
    let uploadedS3Key: string | null = null;

    const cleanupFile = () => {
      if (thumbnailFile?.path && fs.existsSync(thumbnailFile.path)) {
        fs.unlink(thumbnailFile.path, () => undefined);
      }
      if (uploadedS3Key) {
        void StorageService.deleteObject(uploadedS3Key).catch(() => undefined);
      }
    };

    try {
      const body = (req.body ?? {}) as Record<string, unknown>;

      if (thumbnailFile && StorageService.isS3Enabled()) {
        const thumbKey = `images/${thumbnailFile.filename}`;
        await StorageService.uploadFile(
          thumbnailFile.path,
          thumbKey,
          thumbnailFile.mimetype,
        );
        uploadedS3Key = thumbKey;
        fs.unlink(thumbnailFile.path, () => undefined);
      }

      const toOptionalNumber = (val: unknown): number | undefined => {
        if (val === undefined || val === null) return undefined;
        if (typeof val === "number") return val;
        if (typeof val === "string") {
          const trimmed = val.trim();
          if (!trimmed) return undefined;
          return Number(trimmed);
        }
        return undefined;
      };

      const clearThumbnail =
        body.clearThumbnail === true || body.clearThumbnail === "true";
      const thumbnailUrl = thumbnailFile
        ? `/uploads/images/${thumbnailFile.filename}`
        : clearThumbnail
          ? ""
          : typeof body.thumbnailUrl === "string"
            ? body.thumbnailUrl
            : undefined;

      const data = parse(updateEpisodeSchema, {
        ...(toOptionalNumber(body.episodeNumber) !== undefined
          ? { episodeNumber: toOptionalNumber(body.episodeNumber) }
          : {}),
        ...(typeof body.title === "string" ? { title: body.title } : {}),
        ...(typeof body.overview === "string" ? { overview: body.overview } : {}),
        ...(toOptionalNumber(body.durationMinutes) !== undefined
          ? { durationMinutes: toOptionalNumber(body.durationMinutes) }
          : {}),
        ...(thumbnailUrl !== undefined ? { thumbnailUrl } : {}),
        ...(typeof body.playbackUrl === "string"
          ? { playbackUrl: body.playbackUrl }
          : {}),
        ...(body.publicationStatus !== undefined
          ? { publicationStatus: body.publicationStatus }
          : {}),
        ...(body.settingSource !== undefined
          ? { settingSource: body.settingSource }
          : {}),
        ...(body.accessMode !== undefined ? { accessMode: body.accessMode } : {}),
        ...(body.priceSource !== undefined
          ? { priceSource: body.priceSource }
          : {}),
        ...(toOptionalNumber(body.customPrice) !== undefined
          ? { customPrice: toOptionalNumber(body.customPrice) }
          : {}),
        ...(toOptionalNumber(body.unlockDurationHours) !== undefined
          ? { unlockDurationHours: toOptionalNumber(body.unlockDurationHours) }
          : {}),
      });

      const episode = await AdminService.updateEpisode(
        req.params.id as string,
        data,
      );
      res.json({ message: "Episode updated", episode });
    } catch (err) {
      cleanupFile();
      throw err;
    }
  },

  async uploadSeries(req: Request, res: Response) {
    const filesMap = (req.files ?? {}) as Record<string, Express.Multer.File[]>;
    const posterFile = filesMap.poster?.[0];
    const backdropFile = filesMap.backdrop?.[0];
    const uploadedS3Keys: string[] = [];

    const cleanupFiles = () => {
      for (const f of [posterFile, backdropFile]) {
        if (f?.path && fs.existsSync(f.path)) {
          fs.unlink(f.path, () => undefined);
        }
      }
      for (const key of uploadedS3Keys) {
        void StorageService.deleteObject(key).catch(() => undefined);
      }
    };

    try {
      const body = req.body as Record<string, unknown>;
      if (!posterFile) throw badRequest("Series poster image is required");

      if (StorageService.isS3Enabled()) {
        const posterKey = `images/${posterFile.filename}`;
        await StorageService.uploadFile(posterFile.path, posterKey, posterFile.mimetype);
        uploadedS3Keys.push(posterKey);
        fs.unlink(posterFile.path, () => undefined);

        if (backdropFile) {
          const backdropKey = `images/${backdropFile.filename}`;
          await StorageService.uploadFile(backdropFile.path, backdropKey, backdropFile.mimetype);
          uploadedS3Keys.push(backdropKey);
          fs.unlink(backdropFile.path, () => undefined);
        }
      }

      const posterUrl = `/uploads/images/${posterFile.filename}`;
      const backdropUrl = backdropFile
        ? `/uploads/images/${backdropFile.filename}`
        : undefined;

      let genres: string[] = [];
      if (typeof body.genres === "string") {
        try {
          const parsed = JSON.parse(body.genres) as unknown;
          genres = Array.isArray(parsed)
            ? parsed.map(String)
            : body.genres.split(",").map((g) => g.trim()).filter(Boolean);
        } catch {
          genres = body.genres.split(",").map((g) => g.trim()).filter(Boolean);
        }
      } else if (Array.isArray(body.genres)) {
        genres = body.genres.map(String);
      }

      const data = parse(createSeriesSchema, {
        title: typeof body.title === "string" ? body.title : "",
        originalTitle:
          typeof body.originalTitle === "string" && body.originalTitle.trim()
            ? body.originalTitle.trim()
            : undefined,
        overview: typeof body.overview === "string" ? body.overview : "",
        posterUrl,
        backdropUrl,
        trailerUrl:
          typeof body.trailerUrl === "string" && body.trailerUrl.trim()
            ? body.trailerUrl.trim()
            : undefined,
        genres,
        releaseYear: Number(body.releaseYear),
        director:
          typeof body.director === "string" && body.director.trim()
            ? body.director.trim()
            : undefined,
        cast:
          typeof body.cast === "string" && body.cast.trim()
            ? body.cast.trim()
            : undefined,
        defaultAccessMode:
          body.defaultAccessMode === "LOCKED" ? "LOCKED" : "FREE",
        defaultPriceSource:
          body.defaultPriceSource === "PRESET_1" ||
          body.defaultPriceSource === "PRESET_2" ||
          body.defaultPriceSource === "CUSTOM"
            ? body.defaultPriceSource
            : undefined,
        defaultCustomPrice:
          body.defaultCustomPrice !== undefined &&
          String(body.defaultCustomPrice).trim() !== ""
            ? Number(body.defaultCustomPrice)
            : undefined,
        defaultUnlockDurationHours:
          body.defaultUnlockDurationHours !== undefined &&
          String(body.defaultUnlockDurationHours).trim() !== ""
            ? Number(body.defaultUnlockDurationHours)
            : undefined,
        publicationStatus:
          body.publicationStatus === "HIDDEN" ? "HIDDEN" : "PUBLISHED",
        isFeatured: body.isFeatured === true || body.isFeatured === "true",
        createInitialSeason: body.createInitialSeason !== "false",
        initialSeasonTitle:
          typeof body.initialSeasonTitle === "string" &&
          body.initialSeasonTitle.trim()
            ? body.initialSeasonTitle.trim()
            : undefined,
      });

      const series = await AdminService.createSeries(data);
      res.status(201).json({ message: "Series created successfully", series });
    } catch (err) {
      cleanupFiles();
      throw err;
    }
  },

  async createSeason(req: Request, res: Response) {
    const data = parse(createSeasonSchema, req.body);
    const season = await AdminService.createSeason(
      req.params.seriesId as string,
      data,
    );
    res.status(201).json({ message: "Season created successfully", season });
  },

  async uploadEpisode(req: Request, res: Response) {
    const filesMap = (req.files ?? {}) as Record<string, Express.Multer.File[]>;
    const videoFile = filesMap.video?.[0];
    const thumbnailFile = filesMap.thumbnail?.[0];
    const uploadedS3Keys: string[] = [];

    const cleanupFiles = () => {
      for (const f of [videoFile, thumbnailFile]) {
        if (f?.path && fs.existsSync(f.path)) {
          fs.unlink(f.path, () => undefined);
        }
      }
      for (const key of uploadedS3Keys) {
        void StorageService.deleteObject(key).catch(() => undefined);
      }
    };

    try {
      const body = req.body as Record<string, unknown>;
      const preUploadedPlaybackUrl =
        typeof body.playbackUrl === "string" && body.playbackUrl.trim()
          ? body.playbackUrl.trim()
          : undefined;

      if (!videoFile && !preUploadedPlaybackUrl) {
        throw badRequest("Episode video file is required");
      }

      if (StorageService.isS3Enabled()) {
        if (thumbnailFile) {
          const thumbKey = `images/${thumbnailFile.filename}`;
          await StorageService.uploadFile(
            thumbnailFile.path,
            thumbKey,
            thumbnailFile.mimetype,
          );
          uploadedS3Keys.push(thumbKey);
          fs.unlink(thumbnailFile.path, () => undefined);
        }
        if (videoFile) {
          const videoKey = `videos/${videoFile.filename}`;
          await StorageService.uploadFile(
            videoFile.path,
            videoKey,
            videoFile.mimetype,
          );
          uploadedS3Keys.push(videoKey);
          fs.unlink(videoFile.path, () => undefined);
        }
      }

      const playbackUrl = videoFile
        ? `/uploads/videos/${videoFile.filename}`
        : preUploadedPlaybackUrl!;
      const thumbnailUrl = thumbnailFile
        ? `/uploads/images/${thumbnailFile.filename}`
        : undefined;

      const data = parse(createEpisodeSchema, {
        episodeNumber: Number(body.episodeNumber),
        title: typeof body.title === "string" ? body.title : "",
        overview: typeof body.overview === "string" ? body.overview : "",
        durationMinutes: Number(body.durationMinutes),
        playbackUrl,
        thumbnailUrl,
        publicationStatus:
          body.publicationStatus === "HIDDEN" ? "HIDDEN" : "PUBLISHED",
        settingSource:
          body.settingSource === "OVERRIDE" ? "OVERRIDE" : "SEASON",
        accessMode: body.accessMode === "LOCKED" ? "LOCKED" : "FREE",
        priceSource:
          body.priceSource === "PRESET_1" ||
          body.priceSource === "PRESET_2" ||
          body.priceSource === "CUSTOM"
            ? body.priceSource
            : undefined,
        customPrice:
          body.customPrice !== undefined &&
          String(body.customPrice).trim() !== ""
            ? Number(body.customPrice)
            : undefined,
        unlockDurationHours:
          body.unlockDurationHours !== undefined &&
          String(body.unlockDurationHours).trim() !== ""
            ? Number(body.unlockDurationHours)
            : undefined,
      });

      const episode = await AdminService.createEpisode(
        req.params.seasonId as string,
        data,
      );
      res.status(201).json({ message: "Episode uploaded successfully", episode });
    } catch (err) {
      cleanupFiles();
      throw err;
    }
  },

  async getPricing(_req: Request, res: Response) {
    const result = await AdminService.getPricing();
    res.json(result);
  },

  async createPreset(req: Request, res: Response) {
    const data = parse(presetSchema, req.body);
    const preset = await AdminService.createPricePreset(data);
    res.status(201).json({ message: "Preset created", preset });
  },

  async updatePreset(req: Request, res: Response) {
    const data = parse(presetSchema, req.body);
    const preset = await AdminService.updatePricePreset(
      req.params.id as string,
      data,
    );
    res.json({ message: "Preset updated", preset });
  },

  async deletePreset(req: Request, res: Response) {
    await AdminService.deletePricePreset(req.params.id as string);
    res.json({ message: "Preset deleted" });
  },

  async listUsers(_req: Request, res: Response) {
    const result = await AdminService.listUsers();
    res.json(result);
  },

  async updateUserStatus(req: Request, res: Response) {
    const data = parse(userStatusSchema, req.body);
    const result = await AdminService.updateUserStatus(
      req.user!.userId,
      req.params.id as string,
      data.accountStatus,
      data.reason,
    );
    res.json({
      message:
        data.accountStatus === "LOCKED"
          ? "Account locked and user notified"
          : "Account unlocked",
      ...result,
    });
  },

  async listTransactions(req: Request, res: Response) {
    const rawPage = Number(req.query.page);
    const rawLimit = Number(req.query.limit);
    const page =
      Number.isFinite(rawPage) && rawPage >= 1 ? Math.trunc(rawPage) : 1;
    const limit =
      Number.isFinite(rawLimit) && rawLimit >= 1
        ? Math.min(200, Math.trunc(rawLimit))
        : 50;
    const type =
      typeof req.query.type === "string" && req.query.type.trim()
        ? req.query.type.trim()
        : undefined;
    const status =
      typeof req.query.status === "string" && req.query.status.trim()
        ? req.query.status.trim()
        : undefined;
    const q =
      typeof req.query.q === "string" && req.query.q.trim()
        ? req.query.q.trim()
        : undefined;
    const result = await AdminService.listTransactions({
      page,
      limit,
      type,
      status,
      q,
    });
    res.json(result);
  },

  async adjustWallet(req: Request, res: Response) {
    const data = parse(adjustWalletSchema, req.body);
    const transaction = await AdminService.adjustWallet(
      req.user!.userId,
      data,
    );
    res.status(201).json({ message: "Wallet adjusted", transaction });
  },

  async refundTransaction(req: Request, res: Response) {
    const data = parse(refundTransactionSchema, req.body);
    const transaction = await AdminService.refundTransaction(
      req.user!.userId,
      req.params.id as string,
      data.reason,
    );
    res.status(201).json({ message: "Transaction refunded", transaction });
  },
};

// ChunkUploadService — Production-ready resumable 10MB chunked video uploads up to 25GB:
// - Stores media under UPLOADS_ROOT (configurable outside OneDrive via UPLOAD_DIR)
// - Disk-space preflight via fs.statfs before accepting large uploads
// - Single-file random-access offset writes (1x disk usage, safe concurrent chunks)
// - Instant atomic fs.rename assembly (<10ms even for 10GB+ files)
// - Optional lossless MP4 faststart (moov atom to front via ffmpeg -c copy if installed)
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { badRequest, notFound } from "../utils/httpError";
import { UPLOADS_ROOT, VIDEOS_DIR } from "../middlewares/upload";
import { StorageService } from "./StorageService";

const execFileAsync = promisify(execFile);

export const TMP_UPLOADS_DIR = path.join(UPLOADS_ROOT, "tmp");
export const MAX_VIDEO_BYTES = 25 * 1024 * 1024 * 1024; // 25 GB
export const DEFAULT_CHUNK_SIZE = 10 * 1024 * 1024; // 10 MB
const DISK_SAFETY_BUFFER_BYTES = 512 * 1024 * 1024; // 512 MB safety buffer
const SESSION_TTL_MS = 24 * 3600 * 1000; // 24 hours

const ALLOWED_VIDEO_EXTS = new Set([".mp4", ".webm", ".mkv", ".mov", ".m4v"]);

interface UploadSessionMeta {
  uploadId: string;
  fingerprint: string;
  fileName: string;
  fileSize: number;
  chunkSize: number;
  totalChunks: number;
  uploadedChunks: number[];
  createdAt: number;
}

fs.mkdirSync(TMP_UPLOADS_DIR, { recursive: true });
fs.mkdirSync(VIDEOS_DIR, { recursive: true });

// Per-session in-memory lock to serialize meta.json updates across concurrent chunk uploads
const sessionLocks = new Map<string, Promise<unknown>>();
const BROWSER_AUDIO_CODECS = new Set(["aac", "mp3", "opus"]);
let cachedFfmpegPath: string | null | undefined;
let cachedFfprobePath: string | null | undefined;

function withSessionLock<T>(uploadId: string, task: () => Promise<T>): Promise<T> {
  const previous = sessionLocks.get(uploadId) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(task);
  sessionLocks.set(uploadId, next);
  void next.finally(() => {
    if (sessionLocks.get(uploadId) === next) {
      sessionLocks.delete(uploadId);
    }
  });
  return next;
}

function safeUploadId(uploadId: string): string {
  if (!/^[a-zA-Z0-9_-]{8,80}$/.test(uploadId)) {
    throw badRequest("Invalid uploadId");
  }
  return uploadId;
}

function sessionDir(uploadId: string): string {
  return path.join(TMP_UPLOADS_DIR, safeUploadId(uploadId));
}

function metaPath(uploadId: string): string {
  return path.join(sessionDir(uploadId), "meta.json");
}

function dataFilePath(uploadId: string): string {
  return path.join(sessionDir(uploadId), "video.uploading");
}

async function readMeta(uploadId: string): Promise<UploadSessionMeta> {
  try {
    const raw = await fsp.readFile(metaPath(uploadId), "utf8");
    const parsed = JSON.parse(raw) as UploadSessionMeta;
    if (!Array.isArray(parsed.uploadedChunks)) {
      parsed.uploadedChunks = [];
    }
    return parsed;
  } catch {
    throw notFound("Upload session not found or expired");
  }
}

async function writeMeta(meta: UploadSessionMeta): Promise<void> {
  const target = metaPath(meta.uploadId);
  await fsp.writeFile(target, JSON.stringify(meta, null, 2), "utf8");
}

async function getFreeDiskBytes(): Promise<number | null> {
  try {
    const stats = await fsp.statfs(UPLOADS_ROOT);
    const availableBlocks = Number(stats.bavail || stats.bfree);
    const blockSize = Number(stats.bsize);
    if (!Number.isFinite(availableBlocks) || !Number.isFinite(blockSize)) {
      return null;
    }
    return availableBlocks * blockSize;
  } catch {
    return null;
  }
}

async function assertDiskSpace(requiredBytes: number): Promise<void> {
  const freeBytes = await getFreeDiskBytes();
  if (freeBytes === null) return;
  if (freeBytes < requiredBytes) {
    const freeGB = (freeBytes / (1024 * 1024 * 1024)).toFixed(2);
    const needGB = (requiredBytes / (1024 * 1024 * 1024)).toFixed(2);
    throw badRequest(
      `Insufficient disk space in ${UPLOADS_ROOT}: ${freeGB} GB free, need at least ${needGB} GB`,
    );
  }
}

async function resolveBinary(
  envVar: string,
  exeName: string,
): Promise<string | null> {
  const candidates = [
    process.env[envVar]?.trim(),
    path.resolve(UPLOADS_ROOT, "..", "bin", `${exeName}.exe`),
    path.resolve(UPLOADS_ROOT, "..", "bin", exeName),
    exeName,
  ].filter((c): c is string => Boolean(c));

  for (const candidate of candidates) {
    try {
      await execFileAsync(candidate, ["-version"], { timeout: 3000 });
      return candidate;
    } catch {
      // Try next candidate
    }
  }
  return null;
}

async function getFfmpegPath(): Promise<string | null> {
  if (cachedFfmpegPath !== undefined) return cachedFfmpegPath;
  cachedFfmpegPath = await resolveBinary("FFMPEG_PATH", "ffmpeg");
  return cachedFfmpegPath;
}

async function getFfprobePath(): Promise<string | null> {
  if (cachedFfprobePath !== undefined) return cachedFfprobePath;
  cachedFfprobePath = await resolveBinary("FFPROBE_PATH", "ffprobe");
  return cachedFfprobePath;
}

interface MediaProbe {
  videoCodec?: string;
  audioCodec?: string;
}

async function probeMediaStreams(filePath: string): Promise<MediaProbe | null> {
  const ffprobe = await getFfprobePath();
  if (!ffprobe) return null;
  try {
    const { stdout } = await execFileAsync(
      ffprobe,
      [
        "-v",
        "error",
        "-print_format",
        "json",
        "-show_streams",
        filePath,
      ],
      { timeout: 15000, maxBuffer: 8 * 1024 * 1024 },
    );
    const parsed = JSON.parse(stdout) as {
      streams?: Array<{ codec_type?: string; codec_name?: string }>;
    };
    const streams = parsed.streams ?? [];
    const videoStream = streams.find((s) => s.codec_type === "video");
    const audioStream = streams.find((s) => s.codec_type === "audio");
    const probe: MediaProbe = {};
    if (videoStream?.codec_name) {
      probe.videoCodec = videoStream.codec_name.toLowerCase();
    }
    if (audioStream?.codec_name) {
      probe.audioCodec = audioStream.codec_name.toLowerCase();
    }
    return probe;
  } catch {
    return null;
  }
}

/**
 * Ensures uploaded videos play smoothly with full audio in HTML5 browsers:
 * - Video stream is ALWAYS copied losslessly (-c:v copy) with zero re-encoding.
 * - If container is MKV/MOV or audio is Dolby E-AC3/AC3/DTS/TrueHD/FLAC, remuxes
 *   to MP4 + AAC 192k stereo + faststart so Chrome/Edge/Safari/Firefox play with sound.
 * - If already MP4 with AAC/MP3/Opus audio, applies lossless +faststart only.
 */
async function prepareBrowserCompatibleMedia(
  filePath: string,
  filename: string,
  fileSize: number,
  ext: string,
): Promise<{
  finalFilename: string;
  fileSize: number;
  faststarted: boolean;
  audioTranscoded: boolean;
}> {
  const fallback = {
    finalFilename: filename,
    fileSize,
    faststarted: false,
    audioTranscoded: false,
  };

  const ffmpeg = await getFfmpegPath();
  if (!ffmpeg) return fallback;

  const probe = await probeMediaStreams(filePath);
  if (!probe || !probe.videoCodec) {
    // Non-media or unreadable file -> keep original bytes untouched
    return fallback;
  }

  const needsAudioTranscode = Boolean(
    probe.audioCodec && !BROWSER_AUDIO_CODECS.has(probe.audioCodec),
  );
  const needsMp4Remux = ext === ".mkv" || ext === ".mov";
  const isMp4 = ext === ".mp4" || ext === ".m4v";

  if (!needsAudioTranscode && !needsMp4Remux && !isMp4) {
    return fallback;
  }

  // Need enough free space for temporary output while remuxing
  const freeBytes = await getFreeDiskBytes();
  if (freeBytes !== null && freeBytes < fileSize + DISK_SAFETY_BUFFER_BYTES) {
    return fallback;
  }

  const targetFilename =
    needsMp4Remux ? `${path.parse(filename).name}.mp4` : filename;
  const targetPath = path.join(VIDEOS_DIR, targetFilename);
  const tempOutputPath = `${targetPath}.remux.mp4`;

  const ffmpegArgs =
    needsAudioTranscode || needsMp4Remux
      ? [
          "-y",
          "-i",
          filePath,
          "-map",
          "0:v:0",
          "-map",
          "0:a:0?",
          "-c:v",
          "copy",
          ...(needsAudioTranscode
            ? ["-c:a", "aac", "-b:a", "192k", "-ac", "2"]
            : ["-c:a", "copy"]),
          "-movflags",
          "+faststart",
          tempOutputPath,
        ]
      : [
          "-y",
          "-i",
          filePath,
          "-c",
          "copy",
          "-movflags",
          "+faststart",
          tempOutputPath,
        ];

  try {
    await execFileAsync(ffmpeg, ffmpegArgs, {
      maxBuffer: 16 * 1024 * 1024,
    });
    const stat = await fsp.stat(tempOutputPath);
    if (stat.size > 0) {
      await fsp.rm(filePath, { force: true });
      await fsp.rename(tempOutputPath, targetPath);
      return {
        finalFilename: targetFilename,
        fileSize: stat.size,
        faststarted: true,
        audioTranscoded: needsAudioTranscode,
      };
    }
  } catch {
    await fsp.rm(tempOutputPath, { force: true }).catch(() => undefined);
  }

  return fallback;
}

/** Remove abandoned temp upload folders older than 24 hours */
async function cleanupStaleSessions(): Promise<void> {
  try {
    const entries = await fsp.readdir(TMP_UPLOADS_DIR);
    const now = Date.now();
    for (const entry of entries) {
      const full = path.join(TMP_UPLOADS_DIR, entry);
      try {
        const raw = await fsp.readFile(path.join(full, "meta.json"), "utf8");
        const meta = JSON.parse(raw) as UploadSessionMeta;
        if (now - meta.createdAt > SESSION_TTL_MS) {
          await fsp.rm(full, { recursive: true, force: true });
        }
      } catch {
        const stat = await fsp.stat(full).catch(() => null);
        if (stat && now - stat.mtimeMs > SESSION_TTL_MS) {
          await fsp.rm(full, { recursive: true, force: true });
        }
      }
    }
  } catch {
    // Ignore cleanup errors
  }
}

export const ChunkUploadService = {
  async initSession(input: {
    fingerprint: string;
    fileName: string;
    fileSize: number;
    chunkSize?: number | undefined;
  }) {
    void cleanupStaleSessions();

    if (!Number.isFinite(input.fileSize) || input.fileSize <= 0) {
      throw badRequest("Invalid video file size");
    }
    if (input.fileSize > MAX_VIDEO_BYTES) {
      throw badRequest("Maximum supported video file size is 25 GB");
    }

    const chunkSize = Math.min(
      20 * 1024 * 1024,
      Math.max(1024 * 1024, Math.trunc(input.chunkSize ?? DEFAULT_CHUNK_SIZE)),
    );
    const totalChunks = Math.ceil(input.fileSize / chunkSize);

    // Check if a matching resumable session already exists for this exact file fingerprint
    try {
      const existingDirs = await fsp.readdir(TMP_UPLOADS_DIR);
      for (const dir of existingDirs) {
        try {
          const raw = await fsp.readFile(
            path.join(TMP_UPLOADS_DIR, dir, "meta.json"),
            "utf8",
          );
          const meta = JSON.parse(raw) as UploadSessionMeta;
          if (
            meta.fingerprint === input.fingerprint &&
            meta.fileSize === input.fileSize &&
            meta.chunkSize === chunkSize &&
            fs.existsSync(dataFilePath(meta.uploadId))
          ) {
            const uploadedChunks = Array.isArray(meta.uploadedChunks)
              ? [...meta.uploadedChunks].sort((a, b) => a - b)
              : [];
            const alreadyWrittenBytes = uploadedChunks.reduce((sum, idx) => {
              const len =
                idx === meta.totalChunks - 1
                  ? meta.fileSize - idx * meta.chunkSize
                  : meta.chunkSize;
              return sum + Math.max(0, len);
            }, 0);
            const remainingBytes = Math.max(
              0,
              meta.fileSize - alreadyWrittenBytes,
            );
            await assertDiskSpace(remainingBytes + DISK_SAFETY_BUFFER_BYTES);

            return {
              uploadId: meta.uploadId,
              chunkSize: meta.chunkSize,
              totalChunks: meta.totalChunks,
              uploadedChunks,
              resumed: uploadedChunks.length > 0,
            };
          }
        } catch {
          // Ignore malformed entry
        }
      }
    } catch {
      // Ignore directory scan failure
    }

    // Disk-space preflight for a new upload (only 1x disk space needed!)
    await assertDiskSpace(input.fileSize + DISK_SAFETY_BUFFER_BYTES);

    const uploadId = crypto.randomUUID().replace(/-/g, "");
    const dir = sessionDir(uploadId);
    await fsp.mkdir(dir, { recursive: true });

    // Create single target file for in-place random-access offset writes
    const fh = await fsp.open(dataFilePath(uploadId), "w");
    await fh.close();

    const meta: UploadSessionMeta = {
      uploadId,
      fingerprint: input.fingerprint,
      fileName: input.fileName,
      fileSize: input.fileSize,
      chunkSize,
      totalChunks,
      uploadedChunks: [],
      createdAt: Date.now(),
    };
    await writeMeta(meta);

    return {
      uploadId,
      chunkSize,
      totalChunks,
      uploadedChunks: [] as number[],
      resumed: false,
    };
  },

  async saveChunk(uploadId: string, chunkIndex: number, buffer: Buffer) {
    const meta = await readMeta(uploadId);
    if (
      !Number.isInteger(chunkIndex) ||
      chunkIndex < 0 ||
      chunkIndex >= meta.totalChunks
    ) {
      throw badRequest(`Invalid chunkIndex ${chunkIndex}`);
    }
    if (!buffer || buffer.length === 0) {
      throw badRequest("Empty chunk payload");
    }

    const expectedSize =
      chunkIndex === meta.totalChunks - 1
        ? meta.fileSize - chunkIndex * meta.chunkSize
        : meta.chunkSize;
    if (buffer.length !== expectedSize) {
      throw badRequest(
        `Chunk ${chunkIndex} size mismatch (got ${buffer.length}, expected ${expectedSize})`,
      );
    }

    // Write directly to exact byte offset in single backing file (safe across concurrent disjoint chunks)
    const offset = chunkIndex * meta.chunkSize;
    const handle = await fsp.open(dataFilePath(uploadId), "r+");
    try {
      let bytesWritten = 0;
      while (bytesWritten < buffer.length) {
        const res = await handle.write(
          buffer,
          bytesWritten,
          buffer.length - bytesWritten,
          offset + bytesWritten,
        );
        bytesWritten += res.bytesWritten;
      }
    } finally {
      await handle.close();
    }

    // Atomically record completed chunk index under per-session lock
    const uploadedCount = await withSessionLock(uploadId, async () => {
      const latest = await readMeta(uploadId);
      const set = new Set<number>(latest.uploadedChunks);
      set.add(chunkIndex);
      latest.uploadedChunks = Array.from(set).sort((a, b) => a - b);
      await writeMeta(latest);
      return latest.uploadedChunks.length;
    });

    return {
      received: true,
      chunkIndex,
      uploadedCount,
      totalChunks: meta.totalChunks,
    };
  },

  async getStatus(uploadId: string) {
    const meta = await readMeta(uploadId);
    return {
      uploadId: meta.uploadId,
      fileName: meta.fileName,
      fileSize: meta.fileSize,
      chunkSize: meta.chunkSize,
      totalChunks: meta.totalChunks,
      uploadedChunks: [...meta.uploadedChunks].sort((a, b) => a - b),
    };
  },

  async completeSession(uploadId: string) {
    return withSessionLock(uploadId, async () => {
      const meta = await readMeta(uploadId);
      const uniqueChunks = new Set<number>(meta.uploadedChunks);

      if (uniqueChunks.size !== meta.totalChunks) {
        const missingCount = meta.totalChunks - uniqueChunks.size;
        throw badRequest(
          `Upload incomplete: ${missingCount} chunk(s) missing. Please resume upload.`,
        );
      }

      const srcFile = dataFilePath(uploadId);
      const stat = await fsp.stat(srcFile).catch(() => null);
      if (!stat || stat.size !== meta.fileSize) {
        throw badRequest(
          `Assembled file integrity check failed (${stat?.size ?? 0} != ${meta.fileSize} bytes)`,
        );
      }

      const rawExt = path.extname(meta.fileName).toLowerCase();
      const safeExt = ALLOWED_VIDEO_EXTS.has(rawExt) ? rawExt : ".mp4";
      const finalFilename = `${Date.now()}-${crypto.randomUUID()}${safeExt}`;
      const finalFilePath = path.join(VIDEOS_DIR, finalFilename);

      await fsp.mkdir(VIDEOS_DIR, { recursive: true });

      // Zero-copy instant atomic rename (same volume -> <10ms even for 10GB+ files!)
      await fsp.rename(srcFile, finalFilePath);

      // Remove temporary session folder immediately
      await fsp.rm(sessionDir(uploadId), { recursive: true, force: true });

      // Ensure browser-compatible MP4 container + AAC audio (lossless video copy) + faststart
      const prepared = await prepareBrowserCompatibleMedia(
        finalFilePath,
        finalFilename,
        meta.fileSize,
        safeExt,
      );

      // Persist final media into S3-compatible Object Storage (RustFS / MinIO / AWS S3 / R2)
      const preparedPath = path.join(VIDEOS_DIR, prepared.finalFilename);
      if (StorageService.isS3Enabled()) {
        await StorageService.uploadFile(
          preparedPath,
          `videos/${prepared.finalFilename}`,
        );
        await fsp.rm(preparedPath, { force: true });
      }

      return {
        filename: prepared.finalFilename,
        fileSize: prepared.fileSize,
        faststarted: prepared.faststarted,
        audioTranscoded: prepared.audioTranscoded,
        storage: StorageService.isS3Enabled() ? "s3" : "local",
        playbackUrl: `/uploads/videos/${prepared.finalFilename}`,
      };
    });
  },

  async cancelSession(uploadId: string) {
    await withSessionLock(uploadId, async () => {
      const dir = sessionDir(uploadId);
      await fsp.rm(dir, { recursive: true, force: true });
    });
  },
};

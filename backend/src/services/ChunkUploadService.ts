// ChunkUploadService — Resumable 10MB chunked video uploads (supports up to 25GB,
// preserves 100% byte-for-byte original quality, atomic chunk writes, stream assembly).
import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { badRequest, notFound } from "../utils/httpError";
import { UPLOADS_ROOT, VIDEOS_DIR } from "../middlewares/upload";

export const TMP_UPLOADS_DIR = path.join(UPLOADS_ROOT, "tmp");
export const MAX_VIDEO_BYTES = 25 * 1024 * 1024 * 1024; // 25 GB
export const DEFAULT_CHUNK_SIZE = 10 * 1024 * 1024; // 10 MB
const SESSION_TTL_MS = 24 * 3600 * 1000; // 24 hours

const ALLOWED_VIDEO_EXTS = new Set([".mp4", ".webm", ".mkv", ".mov", ".m4v"]);

interface UploadSessionMeta {
  uploadId: string;
  fingerprint: string;
  fileName: string;
  fileSize: number;
  chunkSize: number;
  totalChunks: number;
  createdAt: number;
}

fs.mkdirSync(TMP_UPLOADS_DIR, { recursive: true });
fs.mkdirSync(VIDEOS_DIR, { recursive: true });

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

function chunkPath(uploadId: string, index: number): string {
  return path.join(
    sessionDir(uploadId),
    `chunk_${String(index).padStart(6, "0")}`,
  );
}

async function readMeta(uploadId: string): Promise<UploadSessionMeta> {
  try {
    const raw = await fsp.readFile(metaPath(uploadId), "utf8");
    return JSON.parse(raw) as UploadSessionMeta;
  } catch {
    throw notFound("Upload session not found or expired");
  }
}

async function listUploadedChunkIndices(uploadId: string): Promise<number[]> {
  try {
    const entries = await fsp.readdir(sessionDir(uploadId));
    const indices: number[] = [];
    for (const name of entries) {
      const m = /^chunk_(\d{6})$/.exec(name);
      if (m?.[1]) indices.push(Number(m[1]));
    }
    return indices.sort((a, b) => a - b);
  } catch {
    return [];
  }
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

function pipeFileIntoStream(
  srcPath: string,
  dest: fs.WriteStream,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const reader = fs.createReadStream(srcPath);
    reader.on("error", reject);
    reader.on("end", resolve);
    reader.pipe(dest, { end: false });
  });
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
            meta.chunkSize === chunkSize
          ) {
            const uploadedChunks = await listUploadedChunkIndices(
              meta.uploadId,
            );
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

    const uploadId = crypto.randomUUID().replace(/-/g, "");
    const dir = sessionDir(uploadId);
    await fsp.mkdir(dir, { recursive: true });

    const meta: UploadSessionMeta = {
      uploadId,
      fingerprint: input.fingerprint,
      fileName: input.fileName,
      fileSize: input.fileSize,
      chunkSize,
      totalChunks,
      createdAt: Date.now(),
    };
    await fsp.writeFile(metaPath(uploadId), JSON.stringify(meta, null, 2));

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

    // Atomic write: write to .part first, then rename so interrupted writes never corrupt chunks
    const finalPath = chunkPath(uploadId, chunkIndex);
    const partPath = `${finalPath}.part`;
    await fsp.writeFile(partPath, buffer);
    await fsp.rename(partPath, finalPath);

    const uploadedChunks = await listUploadedChunkIndices(uploadId);
    return {
      received: true,
      chunkIndex,
      uploadedCount: uploadedChunks.length,
      totalChunks: meta.totalChunks,
    };
  },

  async getStatus(uploadId: string) {
    const meta = await readMeta(uploadId);
    const uploadedChunks = await listUploadedChunkIndices(uploadId);
    return {
      uploadId: meta.uploadId,
      fileName: meta.fileName,
      fileSize: meta.fileSize,
      chunkSize: meta.chunkSize,
      totalChunks: meta.totalChunks,
      uploadedChunks,
    };
  },

  async completeSession(uploadId: string, baseUrl: string) {
    const meta = await readMeta(uploadId);
    const uploadedChunks = await listUploadedChunkIndices(uploadId);

    if (uploadedChunks.length !== meta.totalChunks) {
      const missingCount = meta.totalChunks - uploadedChunks.length;
      throw badRequest(
        `Upload incomplete: ${missingCount} chunk(s) missing. Please resume upload.`,
      );
    }

    const rawExt = path.extname(meta.fileName).toLowerCase();
    const safeExt = ALLOWED_VIDEO_EXTS.has(rawExt) ? rawExt : ".mp4";
    const finalFilename = `${Date.now()}-${crypto.randomUUID()}${safeExt}`;
    const finalFilePath = path.join(VIDEOS_DIR, finalFilename);

    await fsp.mkdir(VIDEOS_DIR, { recursive: true });
    const writeStream = fs.createWriteStream(finalFilePath);

    try {
      for (let i = 0; i < meta.totalChunks; i++) {
        await pipeFileIntoStream(chunkPath(uploadId, i), writeStream);
      }

      await new Promise<void>((resolve, reject) => {
        writeStream.on("error", reject);
        writeStream.on("finish", resolve);
        writeStream.end();
      });

      // Verify exact byte-for-byte file size matches original file (lossless integrity)
      const stat = await fsp.stat(finalFilePath);
      if (stat.size !== meta.fileSize) {
        await fsp.rm(finalFilePath, { force: true });
        throw badRequest(
          `Assembled file integrity check failed (${stat.size} != ${meta.fileSize} bytes)`,
        );
      }
    } catch (err) {
      writeStream.destroy();
      await fsp.rm(finalFilePath, { force: true }).catch(() => undefined);
      throw err;
    }

    // Remove temporary chunk folder after successful assembly
    await fsp.rm(sessionDir(uploadId), { recursive: true, force: true });

    return {
      filename: finalFilename,
      fileSize: meta.fileSize,
      playbackUrl: `${baseUrl}/uploads/videos/${finalFilename}`,
    };
  },

  async cancelSession(uploadId: string) {
    const dir = sessionDir(uploadId);
    await fsp.rm(dir, { recursive: true, force: true });
  },
};

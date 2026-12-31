import fs from "node:fs";
import path from "node:path";
import { prisma } from "../../config/prisma";
import { UPLOADS_ROOT } from "../../middlewares/upload";
import { badRequest } from "../../utils/httpError";
import { normalizeMediaUrl } from "../../utils/mediaUrl";
import { invalidateLeaderboardCache, type PriceSourceLabel } from "../MovieService";
import { invalidateRecommendationCache } from "../RecommendationService";
import { StorageService } from "../StorageService";

export function invalidateCatalogCaches() {
  invalidateRecommendationCache();
  invalidateLeaderboardCache();
}

export function extractYoutubeId(raw?: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const vMatch = /[?&]v=([A-Za-z0-9_-]{6,})/.exec(trimmed);
  if (vMatch?.[1]) return vMatch[1];
  const shortMatch = /youtu\.be\/([A-Za-z0-9_-]{6,})/.exec(trimmed);
  if (shortMatch?.[1]) return shortMatch[1];
  const embedMatch = /embed\/([A-Za-z0-9_-]{6,})/.exec(trimmed);
  if (embedMatch?.[1]) return embedMatch[1];
  return trimmed;
}

function extractUploadedObjectKey(url: string | null | undefined): string | null {
  const normalized = normalizeMediaUrl(url);
  if (!normalized) return null;
  const cleanPath = normalized.split("?")[0] ?? normalized;
  if (
    !cleanPath.startsWith("/uploads/videos/") &&
    !cleanPath.startsWith("/uploads/images/")
  ) {
    return null;
  }
  const key = cleanPath.slice("/uploads/".length);
  if (!key || key.includes("..") || key.includes("\\")) return null;
  return key;
}

export async function cleanupOrphanedMedia(
  urls: Array<string | null | undefined>,
) {
  const uniqueKeys = new Set<string>();
  for (const url of urls) {
    const key = extractUploadedObjectKey(url);
    if (key) uniqueKeys.add(key);
  }
  if (uniqueKeys.size === 0) return;

  for (const key of uniqueKeys) {
    const mediaPath = `/uploads/${key}`;
    const [movieRefs, seriesRefs, episodeRefs] = await Promise.all([
      prisma.movie.count({
        where: {
          OR: [
            { playbackUrl: mediaPath },
            { posterUrl: mediaPath },
            { backdropUrl: mediaPath },
          ],
        },
      }),
      prisma.series.count({
        where: {
          OR: [{ posterUrl: mediaPath }, { backdropUrl: mediaPath }],
        },
      }),
      prisma.episode.count({
        where: {
          OR: [{ playbackUrl: mediaPath }, { thumbnailUrl: mediaPath }],
        },
      }),
    ]);

    if (movieRefs + seriesRefs + episodeRefs > 0) continue;

    if (StorageService.isS3Enabled()) {
      await StorageService.deleteObject(key).catch(() => undefined);
    }

    const localFilePath = path.resolve(UPLOADS_ROOT, key);
    const uploadsPrefix = `${path.resolve(UPLOADS_ROOT)}${path.sep}`;
    if (localFilePath.startsWith(uploadsPrefix) && fs.existsSync(localFilePath)) {
      await fs.promises.unlink(localFilePath).catch(() => undefined);
    }
  }
}

export function mergeCastFromString(
  rawCast: string,
  existingCast: unknown,
): Array<{ name: string; role: string; photoUrl?: string }> {
  const existingMap = new Map<
    string,
    { name: string; role: string; photoUrl?: string }
  >();
  if (Array.isArray(existingCast)) {
    for (const entry of existingCast) {
      if (
        entry &&
        typeof entry === "object" &&
        typeof (entry as { name?: unknown }).name === "string"
      ) {
        const castObj = entry as {
          name: string;
          role?: unknown;
          photoUrl?: unknown;
        };
        const key = castObj.name.trim().toLowerCase();
        if (key && !existingMap.has(key)) {
          existingMap.set(key, {
            name: castObj.name.trim(),
            role:
              typeof castObj.role === "string" && castObj.role.trim()
                ? castObj.role.trim()
                : "Cast",
            ...(typeof castObj.photoUrl === "string" && castObj.photoUrl.trim()
              ? { photoUrl: castObj.photoUrl.trim() }
              : {}),
          });
        }
      }
    }
  }

  return rawCast
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((name) => {
      const prev = existingMap.get(name.toLowerCase());
      if (prev) {
        return {
          name,
          role: prev.role,
          ...(prev.photoUrl ? { photoUrl: prev.photoUrl } : {}),
        };
      }
      return { name, role: "Cast" };
    });
}

export async function resolvePriceColumns(input: {
  accessMode: "FREE" | "LOCKED";
  priceSource?: PriceSourceLabel | undefined;
  customPrice?: number | null | undefined;
}): Promise<{
  accessMode: "FREE" | "LOCKED";
  pricePresetId: string | null;
  customPrice: number | null;
}> {
  if (input.accessMode === "FREE") {
    return { accessMode: "FREE", pricePresetId: null, customPrice: null };
  }

  const activePresets = await prisma.pricePreset.findMany({
    where: { isActive: true },
    orderBy: { amount: "asc" },
    take: 2,
  });

  const source = input.priceSource ?? "PRESET_1";
  if (source === "PRESET_1") {
    const p1 = activePresets[0];
    if (!p1) throw badRequest("No active Default Price 1 preset configured");
    return { accessMode: "LOCKED", pricePresetId: p1.id, customPrice: null };
  }
  if (source === "PRESET_2") {
    const p2 = activePresets[1];
    if (!p2) throw badRequest("No active Default Price 2 preset configured");
    return { accessMode: "LOCKED", pricePresetId: p2.id, customPrice: null };
  }

  const custom = Number(input.customPrice ?? 0);
  if (!Number.isFinite(custom) || custom <= 0) {
    throw badRequest("Custom price must be greater than 0 VND");
  }
  return {
    accessMode: "LOCKED",
    pricePresetId: null,
    customPrice: Math.round(custom),
  };
}

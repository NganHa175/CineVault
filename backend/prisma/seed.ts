// prisma/seed.ts — seeds CineVault with the same data as the frontend mocks
// (frontend/src/mocks/users.ts, transactions.ts) plus movies/series from seedMoviesA/B, seedSeriesA/B.
// Safe to run repeatedly: everything is wiped (child tables first) and re-inserted with fixed ids.
import { PrismaClient, Prisma, $Enums } from "@prisma/client";
import { hashPassword } from "../src/utils/hash";
import { MOVIES_A } from "./seedMoviesA";
import { MOVIES_B } from "./seedMoviesB";
import { SERIES_A } from "./seedSeriesA";
import { SERIES_B } from "./seedSeriesB";
import { img } from "./seedImages";
import type { CastSeed, MovieSeed, SeriesSeed } from "./seedTypes";

const prisma = new PrismaClient();

// Shared login password for every demo account
const DEMO_PASSWORD = "123456";

const ALL_MOVIES: MovieSeed[] = [...MOVIES_A, ...MOVIES_B];
const ALL_SERIES: SeriesSeed[] = [...SERIES_A, ...SERIES_B];

// ─────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────

const d = (iso: string) => new Date(iso);

const PRESET_IDS = { 1: "pp1", 2: "pp2" } as const;
const presetId = (p?: 1 | 2): string | null => (p ? PRESET_IDS[p] : null);

const pubStatus = (published?: boolean): $Enums.PublicationStatus =>
  published === false ? "HIDDEN" : "PUBLISHED";

const accessMode = (m: "FREE" | "LOCKED"): $Enums.AccessMode => m;

// Cast is stored as Json: [{ name, role, photoUrl? }]
const castJson = (cast: CastSeed[]): Prisma.InputJsonValue =>
  cast.map((c) =>
    c.photo
      ? { name: c.name, role: c.role, photoUrl: img(c.photo) }
      : { name: c.name, role: c.role },
  );

// Fail early with a clear message if a mock references an id that was not seeded
function assertIds(kind: string, known: Set<string>, ids: string[]) {
  const missing = ids.filter((id) => !known.has(id));
  if (missing.length) {
    throw new Error(`Seed references unknown ${kind} id(s): ${missing.join(", ")}`);
  }
}

// ─────────────────────────────────────────────────────────────
// 1. Wipe (foreign-key order: children before parents)
// ─────────────────────────────────────────────────────────────

async function wipe() {
  await prisma.$transaction([
    prisma.walletTransaction.deleteMany(), // user relation is onDelete: Restrict
    prisma.contentAccess.deleteMany(),
    prisma.watchHistory.deleteMany(),
    prisma.favorite.deleteMany(),
    prisma.premiumSubscription.deleteMany(),
    prisma.episode.deleteMany(),
    prisma.season.deleteMany(),
    prisma.series.deleteMany(),
    prisma.movie.deleteMany(),
    prisma.premiumPlan.deleteMany(), // after subscriptions (Restrict)
    prisma.pricePreset.deleteMany(), // after movie/series/season/episode (Restrict)
    prisma.user.deleteMany(),
  ]);
}

// ─────────────────────────────────────────────────────────────
// 2. Lookup tables: price presets (/admin/pricing) and premium plans
// ─────────────────────────────────────────────────────────────

async function seedPricing() {
  await prisma.pricePreset.createMany({
    data: [
      { id: "pp1", name: "Default Price 1", amount: 3000, isActive: true },
      { id: "pp2", name: "Default Price 2", amount: 7000, isActive: true },
    ],
  });

  await prisma.premiumPlan.createMany({
    data: [
      { id: "pl1", name: "CineVault Premium", price: 99000, durationDays: 30, isActive: true },
    ],
  });
}

// ─────────────────────────────────────────────────────────────
// 3. Users (demo accounts for Admin, Premium, Standard, and Locked states)
// ─────────────────────────────────────────────────────────────

async function seedUsers() {
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const now = Date.now();
  const DAY_MS = 24 * 3600 * 1000;

  const users: Prisma.UserCreateManyInput[] = [
    { id: "u1", name: "Minh Tran", email: "user@gmail.com", passwordHash, role: "USER", accountStatus: "ACTIVE", walletBalance: 52000, createdAt: d("2025-01-15T10:00:00Z") },
    { id: "u2", name: "Linh Nguyen", email: "premium@gmail.com", passwordHash, role: "USER", accountStatus: "ACTIVE", walletBalance: 120000, createdAt: d("2025-03-20T10:00:00Z") },
    { id: "u3", name: "Admin CineVault", email: "admin@cinevault.vn", passwordHash, role: "ADMIN", accountStatus: "ACTIVE", walletBalance: 500000, createdAt: d("2024-12-01T10:00:00Z") },
    {
      id: "u4",
      name: "Hung Le",
      email: "locked@gmail.com",
      passwordHash,
      role: "USER",
      accountStatus: "LOCKED",
      banReason: "Violation of Terms of Service — suspicious account activity",
      bannedAt: d("2026-09-06T09:00:00Z"),
      walletBalance: 5000,
      createdAt: d("2025-06-10T10:00:00Z"),
    },
  ];

  await prisma.user.createMany({ data: users });

  // Premium: u2 active (30 days remaining), u4 expired
  await prisma.premiumSubscription.createMany({
    data: [
      {
        id: "ps1",
        userId: "u2",
        planId: "pl1",
        startDate: new Date(now - 2 * DAY_MS),
        expirationDate: new Date(now + 28 * DAY_MS),
        pricePaid: 99000,
        createdAt: new Date(now - 2 * DAY_MS),
      },
      {
        id: "ps2",
        userId: "u4",
        planId: "pl1",
        startDate: d("2026-06-01T00:00:00Z"),
        expirationDate: d("2026-07-01T00:00:00Z"),
        pricePaid: 99000,
        createdAt: d("2026-06-01T00:00:00Z"),
      },
    ],
  });
}

// ─────────────────────────────────────────────────────────────
// 4. Movies
// ─────────────────────────────────────────────────────────────

const toMovieRow = (m: MovieSeed): Prisma.MovieCreateManyInput => ({
  id: m.id,
  title: m.title,
  overview: m.overview,
  posterUrl: img(m.poster),
  backdropUrl: m.backdrop ? img(m.backdrop) : null,
  genres: m.genres,
  releaseYear: m.releaseYear,
  runtimeMinutes: m.runtimeMinutes,
  director: m.director,
  cast: castJson(m.cast),
  voteAverage: m.voteAverage,
  popularity: m.popularity,
  isFeatured: m.featured ?? false,
  trailerYoutubeId: m.trailerId ?? null,
  publicationStatus: pubStatus(m.published),
  accessMode: accessMode(m.mode),
  pricePresetId: presetId(m.preset),
  customPrice: m.customPrice ?? null,
  unlockDurationHours: m.unlockHours ?? 48,
});

async function seedMovies() {
  await prisma.movie.createMany({ data: ALL_MOVIES.map(toMovieRow) });
}

// ─────────────────────────────────────────────────────────────
// 5. Series > Season > Episode (flattened, then createMany per table)
// ─────────────────────────────────────────────────────────────

async function seedSeries() {
  const seriesRows: Prisma.SeriesCreateManyInput[] = [];
  const seasonRows: Prisma.SeasonCreateManyInput[] = [];
  const episodeRows: Prisma.EpisodeCreateManyInput[] = [];

  for (const s of ALL_SERIES) {
    seriesRows.push({
      id: s.id,
      title: s.title,
      overview: s.overview,
      posterUrl: img(s.poster),
      backdropUrl: s.backdrop ? img(s.backdrop) : null,
      genres: s.genres,
      releaseYear: s.releaseYear,
      director: s.director,
      cast: castJson(s.cast),
      voteAverage: s.voteAverage,
      popularity: s.popularity,
      isFeatured: s.featured ?? false,
      trailerYoutubeId: s.trailerId ?? null,
      publicationStatus: pubStatus(s.published),
      defaultAccessMode: accessMode(s.mode),
      defaultPricePresetId: presetId(s.preset),
      defaultCustomPrice: s.customPrice ?? null,
      defaultUnlockDurationHours: s.unlockHours ?? 48,
    });

    for (const se of s.seasons) {
      seasonRows.push({
        id: se.id,
        seriesId: s.id,
        seasonNumber: se.no,
        title: se.title,
        publicationStatus: pubStatus(se.published),
        defaultAccessMode: accessMode(se.mode),
        defaultPricePresetId: presetId(se.preset),
        defaultCustomPrice: se.customPrice ?? null,
        defaultUnlockDurationHours: se.unlockHours ?? 48,
      });

      for (const ep of se.episodes) {
        const override = ep.setting === "OVERRIDE";
        episodeRows.push({
          id: ep.id,
          seasonId: se.id,
          episodeNumber: ep.no,
          title: ep.title,
          overview: ep.overview,
          thumbnailUrl: ep.thumb ? img(ep.thumb) : null,
          durationMinutes: ep.minutes,
          publicationStatus: pubStatus(ep.published),
          settingSource: override ? "OVERRIDE" : "SEASON",
          // Only OVERRIDE episodes carry their own access config; SEASON ones inherit
          accessMode: override ? accessMode(ep.mode ?? se.mode) : null,
          pricePresetId: override ? presetId(ep.preset) : null,
          customPrice: override ? (ep.customPrice ?? null) : null,
          unlockDurationHours: override ? (ep.unlockHours ?? se.unlockHours ?? 48) : null,
        });
      }
    }
  }

  await prisma.series.createMany({ data: seriesRows });
  await prisma.season.createMany({ data: seasonRows });
  await prisma.episode.createMany({ data: episodeRows });

  return { seriesRows, seasonRows, episodeRows };
}

// ─────────────────────────────────────────────────────────────
// 6. User activity (frontend/src/mocks/transactions.ts)
// ─────────────────────────────────────────────────────────────

async function seedActivity(movieIds: Set<string>, episodeIds: Set<string>, seriesIds: Set<string>) {
  assertIds("movie", movieIds, ["m1", "m2", "m3", "m6", "m7", "m17"]);
  assertIds("episode", episodeIds, ["ep1", "ep4"]);
  assertIds("series", seriesIds, ["s1"]);

  await prisma.walletTransaction.createMany({
    data: [
      { id: "tx1", userId: "u1", type: "TOP_UP", status: "COMPLETED", amount: 50000, balanceBefore: 2000, balanceAfter: 52000, createdAt: d("2026-09-10T14:30:00Z") },
      { id: "tx2", userId: "u1", type: "MOVIE_UNLOCK", status: "COMPLETED", amount: -3000, balanceBefore: 55000, balanceAfter: 52000, movieId: "m3", contentTitle: "Vigil of Iron", durationHours: 48, createdAt: d("2026-09-11T09:15:00Z") },
      { id: "tx3", userId: "u1", type: "EPISODE_UNLOCK", status: "COMPLETED", amount: -3000, balanceBefore: 52000, balanceAfter: 49000, episodeId: "ep4", contentTitle: "ARCADE ZERO (Signal from Pinewood S2E1)", durationHours: 24, createdAt: d("2026-09-11T20:00:00Z") },
      { id: "tx4", userId: "u2", type: "TOP_UP", status: "COMPLETED", amount: 100000, balanceBefore: 20000, balanceAfter: 120000, createdAt: d("2026-08-28T11:00:00Z") },
      { id: "tx5", userId: "u2", type: "SUBSCRIPTION_PAYMENT", status: "COMPLETED", amount: -99000, balanceBefore: 120000, balanceAfter: 21000, subscriptionId: "ps1", createdAt: d("2026-08-31T10:00:00Z") },
      { id: "tx6", userId: "u1", type: "MOVIE_UNLOCK", status: "FAILED", amount: -7000, balanceBefore: 3000, balanceAfter: 3000, movieId: "m17", contentTitle: "Tides of Aurelia", durationHours: 72, createdAt: d("2026-09-12T08:30:00Z") },
      { id: "tx7", userId: "u4", type: "ADMIN_ADJUSTMENT", status: "COMPLETED", amount: 5000, balanceBefore: 0, balanceAfter: 5000, reason: "Compensation for service disruption", adminId: "u3", createdAt: d("2026-09-05T15:00:00Z") },
      { id: "tx8", userId: "u1", type: "TOP_UP", status: "COMPLETED", amount: 20000, balanceBefore: 0, balanceAfter: 20000, createdAt: d("2026-09-01T12:00:00Z") },
    ],
  });

  const now = Date.now();
  const HOUR_MS = 3600 * 1000;

  await prisma.contentAccess.createMany({
    data: [
      {
        id: "ca1",
        userId: "u1",
        movieId: "m3",
        purchasedAt: new Date(now - 6 * HOUR_MS),
        expiresAt: new Date(now + 42 * HOUR_MS),
        pricePaid: 3000,
        durationHours: 48,
      },
      {
        id: "ca2",
        userId: "u1",
        episodeId: "ep4",
        purchasedAt: new Date(now - 4 * HOUR_MS),
        expiresAt: new Date(now + 20 * HOUR_MS),
        pricePaid: 3000,
        durationHours: 24,
      },
    ],
  });

  await prisma.watchHistory.createMany({
    data: [
      { id: "wh1", userId: "u1", movieId: "m2", progressSeconds: 4320, totalSeconds: 8880, lastWatchedAt: d("2026-09-12T21:00:00Z") },
      { id: "wh2", userId: "u1", episodeId: "ep1", progressSeconds: 1800, totalSeconds: 2940, lastWatchedAt: d("2026-09-11T19:30:00Z") },
      { id: "wh3", userId: "u1", movieId: "m7", progressSeconds: 10620, totalSeconds: 11220, lastWatchedAt: d("2026-09-10T23:00:00Z") },
      { id: "wh4", userId: "u2", movieId: "m1", progressSeconds: 9000, totalSeconds: 9000, lastWatchedAt: d("2026-09-09T18:00:00Z") },
    ],
  });

  await prisma.favorite.createMany({
    data: [
      { id: "fav1", userId: "u1", movieId: "m1", addedAt: d("2026-09-08T10:00:00Z") },
      { id: "fav2", userId: "u1", seriesId: "s1", addedAt: d("2026-09-07T15:00:00Z") },
      { id: "fav3", userId: "u1", movieId: "m2", addedAt: d("2026-09-05T09:00:00Z") },
      { id: "fav4", userId: "u2", movieId: "m6", addedAt: d("2026-09-01T11:00:00Z") },
    ],
  });
}

// ─────────────────────────────────────────────────────────────
// Main
// ─────────────────────────────────────────────────────────────

async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "Refusing to run demo seed in production (NODE_ENV=production). Demo seed wipes all tables and creates hardcoded credentials.",
    );
  }

  console.log("Seeding CineVault...");

  await wipe();
  await seedPricing();
  await seedUsers();
  await seedMovies();
  const { seriesRows, seasonRows, episodeRows } = await seedSeries();

  await seedActivity(
    new Set(ALL_MOVIES.map((m) => m.id)),
    new Set(episodeRows.map((e) => e.id as string)),
    new Set(seriesRows.map((s) => s.id as string)),
  );

  console.log(
    `Done: 4 users, ${ALL_MOVIES.length} movies, ${seriesRows.length} series, ` +
      `${seasonRows.length} seasons, ${episodeRows.length} episodes.`,
  );
  console.log(`Demo login password for all accounts: ${DEMO_PASSWORD}`);
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
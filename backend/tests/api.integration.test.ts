// End-to-end API Integration, Security & Business Logic Test Suite for CineVault
// Run with: npm run test (inside backend/)
// All created test records are isolated by a unique run prefix and cleaned up in after().
import assert from "node:assert/strict";
import crypto from "node:crypto";
import type { AddressInfo } from "node:net";
import type http from "node:http";
import { after, before, describe, it } from "node:test";
import { createApp } from "../src/app";
import { env } from "../src/config/env";
import { prisma } from "../src/config/prisma";
import { SessionEventService } from "../src/services/SessionEventService";
import { hashPassword } from "../src/utils/hash";
import { signAccessToken, signMediaToken } from "../src/utils/jwt";

const RUN_ID = `test_${Date.now()}_${crypto.randomInt(1000, 9999)}`;

let server: http.Server;
let baseUrl = "";

const createdUserIds: string[] = [];
const createdMovieIds: string[] = [];
const createdSeriesIds: string[] = [];

let adminUserId = "";
let adminToken = "";
let normalUserId = "";
let normalUserEmail = "";
let normalToken = "";
let strangerUserId = "";
let strangerToken = "";

async function apiJson<T = Record<string, unknown>>(
  path: string,
  options: {
    method?: string;
    token?: string;
    body?: unknown;
  } = {},
): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = {};
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) headers["Content-Type"] = "application/json";

  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
  const text = await res.text();
  let data: T;
  try {
    data = (text ? JSON.parse(text) : {}) as T;
  } catch {
    data = { raw: text } as unknown as T;
  }
  return { status: res.status, data };
}

function hmacSha256(key: string, data: string): string {
  return crypto.createHmac("sha256", key).update(data).digest("hex");
}

describe("CineVault Backend — SRS, Security & Business Logic Integration Suite", () => {
  before(async () => {
    await prisma.$connect();
    const app = createApp();
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;

    // Seed isolated test admin + stranger users (never touches real accounts)
    const pwHash = await hashPassword("TestPass123!");
    const admin = await prisma.user.create({
      data: {
        name: `Test Admin ${RUN_ID}`,
        email: `${RUN_ID}_admin@cinevault.test`,
        passwordHash: pwHash,
        role: "ADMIN",
        accountStatus: "ACTIVE",
        walletBalance: 0,
      },
    });
    adminUserId = admin.id;
    createdUserIds.push(admin.id);
    adminToken = signAccessToken({ sub: admin.id, role: "ADMIN" });

    const stranger = await prisma.user.create({
      data: {
        name: `Test Stranger ${RUN_ID}`,
        email: `${RUN_ID}_stranger@cinevault.test`,
        passwordHash: pwHash,
        role: "USER",
        accountStatus: "ACTIVE",
        walletBalance: 0,
      },
    });
    strangerUserId = stranger.id;
    createdUserIds.push(stranger.id);
    strangerToken = signAccessToken({ sub: stranger.id, role: "USER" });
  });

  after(async () => {
    SessionEventService.closeAll();
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }

    // Strict FK-safe teardown of ONLY records created by this test run
    if (createdUserIds.length > 0) {
      await prisma.walletTransaction.deleteMany({
        where: {
          OR: [
            { userId: { in: createdUserIds } },
            { adminId: { in: createdUserIds } },
          ],
        },
      });
      await prisma.contentAccess.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
      await prisma.watchHistory.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
      await prisma.favorite.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
      await prisma.premiumSubscription.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
    }
    if (createdSeriesIds.length > 0) {
      await prisma.series.deleteMany({
        where: { id: { in: createdSeriesIds } },
      });
    }
    if (createdMovieIds.length > 0) {
      await prisma.movie.deleteMany({
        where: { id: { in: createdMovieIds } },
      });
    }
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }

    await prisma.$disconnect();
  });

  // ── 1. Health & Not Found ─────────────────────────────────────────────────
  it("TC-01 [FR2]: GET /health returns ok status and storage metadata", async () => {
    const res = await apiJson<{ status: string; service: string }>("/health");
    assert.equal(res.status, 200);
    assert.equal(res.data.status, "ok");
    assert.equal(res.data.service, "CineVault API");
  });

  it("TC-02 [NFR-Perf2]: Non-existent movie and episode return clean 404", async () => {
    const m = await apiJson("/api/movies/nonexistent-movie-id-99999");
    assert.equal(m.status, 404);
    const e = await apiJson("/api/series/episodes/nonexistent-ep-id-99999");
    assert.equal(e.status, 404);
  });

  // ── 2. Authentication, Brute-Force Lockout & Password Flows ───────────────
  it("TC-03 [FR3]: Register succeeds (201) and duplicate email returns 409", async () => {
    normalUserEmail = `${RUN_ID}_user@cinevault.test`;
    const reg = await apiJson<{
      accessToken: string;
      user: { id: string; email: string; role: string };
    }>("/api/auth/register", {
      method: "POST",
      body: {
        name: "Test Viewer",
        email: normalUserEmail,
        password: "Password123!",
      },
    });
    assert.equal(reg.status, 201);
    assert.ok(reg.data.accessToken);
    assert.equal(reg.data.user.email, normalUserEmail);
    assert.equal(reg.data.user.role, "USER");

    normalUserId = reg.data.user.id;
    normalToken = reg.data.accessToken;
    createdUserIds.push(normalUserId);

    const dup = await apiJson("/api/auth/register", {
      method: "POST",
      body: {
        name: "Duplicate Viewer",
        email: normalUserEmail,
        password: "Password123!",
      },
    });
    assert.equal(dup.status, 409);
  });

  it("TC-04 [FR4 + Security NFR]: 3 consecutive wrong passwords trigger HTTP 429 cooldown", async () => {
    const lockoutEmail = `${RUN_ID}_lockout@cinevault.test`;
    const reg = await apiJson<{ user: { id: string } }>("/api/auth/register", {
      method: "POST",
      body: {
        name: "Lockout Test",
        email: lockoutEmail,
        password: "CorrectPassword1!",
      },
    });
    assert.equal(reg.status, 201);
    createdUserIds.push(reg.data.user.id);

    const fail1 = await apiJson("/api/auth/login", {
      method: "POST",
      body: { email: lockoutEmail, password: "wrong1" },
    });
    assert.equal(fail1.status, 401);

    const fail2 = await apiJson("/api/auth/login", {
      method: "POST",
      body: { email: lockoutEmail, password: "wrong2" },
    });
    assert.equal(fail2.status, 401);

    const fail3 = await apiJson("/api/auth/login", {
      method: "POST",
      body: { email: lockoutEmail, password: "wrong3" },
    });
    assert.equal(fail3.status, 429);

    // Even the correct password is blocked during cooldown
    const blocked = await apiJson("/api/auth/login", {
      method: "POST",
      body: { email: lockoutEmail, password: "CorrectPassword1!" },
    });
    assert.equal(blocked.status, 429);
  });

  it("TC-05 [Change & Forgot/Reset Password]: Change password & single-use reset token work cleanly", async () => {
    // Change password rejects wrong current password
    const badChange = await apiJson("/api/auth/change-password", {
      method: "POST",
      token: normalToken,
      body: { currentPassword: "WrongCurrent", newPassword: "NewPassword123!" },
    });
    assert.equal(badChange.status, 401);

    // Change password succeeds with valid current password
    const okChange = await apiJson("/api/auth/change-password", {
      method: "POST",
      token: normalToken,
      body: {
        currentPassword: "Password123!",
        newPassword: "NewPassword123!",
      },
    });
    assert.equal(okChange.status, 200);

    // Forgot password issues single-use devResetToken (outside production)
    const forgot = await apiJson<{ message: string; devResetToken?: string }>(
      "/api/auth/forgot-password",
      {
        method: "POST",
        body: { email: normalUserEmail },
      },
    );
    assert.equal(forgot.status, 200);
    assert.ok(forgot.data.devResetToken, "devResetToken should exist in non-production");

    // Reset password succeeds once
    const reset1 = await apiJson("/api/auth/reset-password", {
      method: "POST",
      body: {
        token: forgot.data.devResetToken,
        newPassword: "FinalPassword123!",
      },
    });
    assert.equal(reset1.status, 200);

    // Replaying the same reset token must fail (single-use fingerprint check)
    const resetReplay = await apiJson("/api/auth/reset-password", {
      method: "POST",
      body: {
        token: forgot.data.devResetToken,
        newPassword: "AnotherPassword123!",
      },
    });
    assert.equal(resetReplay.status, 400);

    // Sign in with the new password succeeds
    const loginRes = await apiJson<{ accessToken: string }>("/api/auth/login", {
      method: "POST",
      body: { email: normalUserEmail, password: "FinalPassword123!" },
    });
    assert.equal(loginRes.status, 200);
    normalToken = loginRes.data.accessToken;
  });

  // ── 3. Catalog, Search, Leaderboard & Recommendation Caching ──────────────
  it("TC-06 [FR1, FR5, FR6, FR16]: Catalog, SciFi genre filter, Leaderboard, and cached Similar Movies work", async () => {
    const list = await apiJson<{ movies: Array<{ id: string; genres: string[] }> }>(
      "/api/movies?genre=SciFi&limit=10",
    );
    assert.equal(list.status, 200);
    assert.ok(Array.isArray(list.data.movies));
    for (const m of list.data.movies) {
      assert.ok(m.genres.includes("SciFi"));
    }

    const lb = await apiJson<{ period: string; items: unknown[] }>(
      "/api/movies/leaderboard?period=week&limit=5",
    );
    assert.equal(lb.status, 200);
    assert.equal(lb.data.period, "week");
    assert.ok(Array.isArray(lb.data.items));

    if (list.data.movies[0]) {
      const targetId = list.data.movies[0].id;
      const sim1 = await apiJson<{ movies: unknown[] }>(
        `/api/movies/${targetId}/similar?limit=5`,
      );
      assert.equal(sim1.status, 200);
      const t0 = performance.now();
      const sim2 = await apiJson<{ movies: unknown[] }>(
        `/api/movies/${targetId}/similar?limit=5`,
      );
      const warmMs = performance.now() - t0;
      assert.equal(sim2.status, 200);
      assert.equal(sim1.data.movies.length, sim2.data.movies.length);
      assert.ok(warmMs < 100, `Cached similar lookup should be fast, got ${warmMs}ms`);
    }
  });

  // ── 4. Video Static Path Security & Locked Account Revocation ─────────────
  it("TC-07 [Security #4]: /uploads/videos blocks unauthenticated, traversal, /tmp, and locked users", async () => {
    // Missing token -> 403
    const noTok = await fetch(`${baseUrl}/uploads/videos/sample.mp4`);
    assert.equal(noTok.status, 403);

    // Path normalization / static bypass attempts -> 404 or 400
    const dotBypass = await fetch(`${baseUrl}/uploads/./videos/sample.mp4`);
    assert.ok(
      dotBypass.status === 400 || dotBypass.status === 403 || dotBypass.status === 404,
      `Expected blocked status for /uploads/./videos/sample.mp4, got ${dotBypass.status}`,
    );

    const tmpBypass = await fetch(`${baseUrl}/uploads/tmp/chunk-0`);
    assert.equal(tmpBypass.status, 404);

    const imgTraversal = await fetch(`${baseUrl}/uploads/images/..%2Fvideos%2Fsample.mp4`);
    assert.equal(imgTraversal.status, 400);

    // Previously issued mediaToken for a LOCKED user must be rejected with 403
    const lockedUser = await prisma.user.create({
      data: {
        name: `Locked Stream User ${RUN_ID}`,
        email: `${RUN_ID}_locked_stream@cinevault.test`,
        passwordHash: await hashPassword("Pass123!"),
        role: "USER",
        accountStatus: "LOCKED",
      },
    });
    createdUserIds.push(lockedUser.id);
    const lockedMediaToken = signMediaToken("videos/sample.mp4", lockedUser.id);
    const lockedRes = await fetch(
      `${baseUrl}/uploads/videos/sample.mp4?token=${encodeURIComponent(lockedMediaToken)}`,
    );
    assert.equal(lockedRes.status, 403);
  });

  // ── 5. Wallet & ZaloPay Security + Idempotency ────────────────────────────
  it("TC-08 [Security #1]: Free demo POST /api/wallet/topup is blocked when ALLOW_DEMO_TOPUP=false", async () => {
    if (!env.ALLOW_DEMO_TOPUP) {
      const res = await apiJson("/api/wallet/topup", {
        method: "POST",
        token: normalToken,
        body: { amount: 50000000 },
      });
      assert.ok(
        res.status === 403 || res.status === 404,
        `Expected 403/404 when ALLOW_DEMO_TOPUP=false, got ${res.status}`,
      );
    }
  });

  it("TC-09 [Security #2 & #5]: ZaloPay callback verifies MAC, rejects tampered amount, recovers FAILED, and is idempotent", async () => {
    // 1) Forged MAC -> return_code -1
    const forged = await apiJson<{ return_code: number }>("/api/wallet/zalopay/callback", {
      method: "POST",
      body: {
        data: JSON.stringify({ app_id: env.ZALOPAY_APP_ID, app_trans_id: "fake_1", amount: 50000 }),
        mac: "0000000000000000000000000000000000000000000000000000000000000000",
      },
    });
    assert.equal(forged.status, 200);
    assert.equal(forged.data.return_code, -1);

    // 2) Valid MAC for non-existent order -> return_code 0 (retry, NOT fake success!)
    const missingData = JSON.stringify({
      app_id: env.ZALOPAY_APP_ID,
      app_trans_id: `990101_${RUN_ID}_missing`,
      amount: 50000,
      zp_trans_id: "999999999",
    });
    const missingRes = await apiJson<{ return_code: number }>("/api/wallet/zalopay/callback", {
      method: "POST",
      body: { data: missingData, mac: hmacSha256(env.ZALOPAY_KEY2, missingData) },
    });
    assert.equal(missingRes.data.return_code, 0);

    // 3) Create a real PENDING/FAILED ZaloPay DB order (simulating a prematurely FAILED order)
    const orderId = `261227_${RUN_ID}_zp`;
    await prisma.walletTransaction.create({
      data: {
        userId: normalUserId,
        type: "TOP_UP",
        status: "FAILED",
        amount: 200000,
        balanceBefore: 0,
        balanceAfter: 0,
        paymentProvider: "ZALOPAY",
        externalOrderId: orderId,
        reason: "Prematurely failed before late callback",
      },
    });

    // 3a) Tampered amount (500,000 != 200,000) -> rejected (-1)
    const tamperedData = JSON.stringify({
      app_id: env.ZALOPAY_APP_ID,
      app_trans_id: orderId,
      amount: 500000,
      zp_trans_id: "123456789",
    });
    const tamperedRes = await apiJson<{ return_code: number }>("/api/wallet/zalopay/callback", {
      method: "POST",
      body: { data: tamperedData, mac: hmacSha256(env.ZALOPAY_KEY2, tamperedData) },
    });
    assert.equal(tamperedRes.data.return_code, -1);

    // 3b) Exact amount -> recovers FAILED -> COMPLETED and credits 200,000 VND exactly once
    const validData = JSON.stringify({
      app_id: env.ZALOPAY_APP_ID,
      app_trans_id: orderId,
      amount: 200000,
      zp_trans_id: "123456789",
    });
    const validMac = hmacSha256(env.ZALOPAY_KEY2, validData);
    const okCb = await apiJson<{ return_code: number }>("/api/wallet/zalopay/callback", {
      method: "POST",
      body: { data: validData, mac: validMac },
    });
    assert.equal(okCb.data.return_code, 1);

    // 3c) Duplicate callback -> still returns 1 but DOES NOT double-credit
    const dupCb = await apiJson<{ return_code: number }>("/api/wallet/zalopay/callback", {
      method: "POST",
      body: { data: validData, mac: validMac },
    });
    assert.equal(dupCb.data.return_code, 1);

    const walletAfter = await apiJson<{ balance: number }>("/api/wallet", {
      token: normalToken,
    });
    assert.equal(walletAfter.data.balance, 200000);
  });

  // ── 6. Purchase, Hidden Content Rental Preservation & Refund Flow ─────────
  it("TC-10 [FR9, Security #6, Refunds]: Unlock movie, preserve access when HIDDEN, refund idempotently & revoke access", async () => {
    // Admin creates a locked test movie (15,000 VND custom price)
    const createdMovieRes = await apiJson<{ movie: { id: string; resolvedPrice: number } }>(
      "/api/admin/movies",
      {
        method: "POST",
        token: adminToken,
        body: {
          title: `Test Locked Movie ${RUN_ID}`,
          overview: "Automated integration test movie",
          posterUrl: "https://example.com/poster.jpg",
          genres: ["SciFi", "Action"],
          releaseYear: 2026,
          runtimeMinutes: 120,
          director: "Test Director",
          accessMode: "LOCKED",
          priceSource: "CUSTOM",
          customPrice: 15000,
          unlockDurationHours: 48,
          publicationStatus: "PUBLISHED",
        },
      },
    );
    assert.equal(createdMovieRes.status, 201);
    const movieId = createdMovieRes.data.movie.id;
    createdMovieIds.push(movieId);
    assert.equal(createdMovieRes.data.movie.resolvedPrice, 15000);

    // Capture net revenue before purchase
    const dashBefore = await apiJson<{ totalRevenue: number }>("/api/admin/dashboard", {
      token: adminToken,
    });
    assert.equal(dashBefore.status, 200);

    // User unlocks the movie -> pays 15,000 VND
    const unlock = await apiJson<{
      balance: number;
      pricePaid: number;
      transaction: { id: string };
    }>("/api/purchases/unlock", {
      method: "POST",
      token: normalToken,
      body: { contentType: "MOVIE", contentId: movieId },
    });
    assert.equal(unlock.status, 201);
    assert.equal(unlock.data.pricePaid, 15000);
    assert.equal(unlock.data.balance, 185000);
    const unlockTxId = unlock.data.transaction.id;

    // Duplicate unlock while still active -> 409 Conflict
    const dupUnlock = await apiJson("/api/purchases/unlock", {
      method: "POST",
      token: normalToken,
      body: { contentType: "MOVIE", contentId: movieId },
    });
    assert.equal(dupUnlock.status, 409);

    // Dashboard revenue increased by 15,000 VND (and did NOT count the 200,000 VND top-up!)
    const dashAfterUnlock = await apiJson<{ totalRevenue: number }>("/api/admin/dashboard", {
      token: adminToken,
    });
    assert.equal(dashAfterUnlock.data.totalRevenue, dashBefore.data.totalRevenue + 15000);

    // Admin hides the movie (HIDDEN)
    const hideRes = await apiJson(`/api/admin/movies/${movieId}`, {
      method: "PATCH",
      token: adminToken,
      body: { publicationStatus: "HIDDEN" },
    });
    assert.equal(hideRes.status, 200);

    // Stranger gets 404 for HIDDEN movie
    const strangerView = await apiJson(`/api/movies/${movieId}`, {
      token: strangerToken,
    });
    assert.equal(strangerView.status, 404);

    // Active renter STILL gets 200 + canWatch=true until rental expires!
    const renterView = await apiJson<{ viewer: { canWatch: boolean } }>(
      `/api/movies/${movieId}`,
      { token: normalToken },
    );
    assert.equal(renterView.status, 200);
    assert.equal(renterView.data.viewer.canWatch, true);

    // Admin refunds the unlock transaction -> credits 15,000 VND back & revokes access
    const refundRes = await apiJson<{ transaction: { amount: number; balanceAfter: number } }>(
      `/api/admin/transactions/${unlockTxId}/refund`,
      {
        method: "POST",
        token: adminToken,
        body: { reason: "Automated test refund" },
      },
    );
    assert.equal(refundRes.status, 201);
    assert.equal(refundRes.data.transaction.amount, 15000);
    assert.equal(refundRes.data.transaction.balanceAfter, 200000);

    // Second refund attempt on the same transaction -> 409 Conflict (idempotent!)
    const dupRefund = await apiJson(`/api/admin/transactions/${unlockTxId}/refund`, {
      method: "POST",
      token: adminToken,
      body: { reason: "Double refund attempt" },
    });
    assert.equal(dupRefund.status, 409);

    // Renter's revoked access can no longer view the HIDDEN movie (now 404)
    const afterRefundView = await apiJson(`/api/movies/${movieId}`, {
      token: normalToken,
    });
    assert.equal(afterRefundView.status, 404);

    // Net revenue returns to pre-unlock level after refund
    const dashAfterRefund = await apiJson<{ totalRevenue: number }>("/api/admin/dashboard", {
      token: adminToken,
    });
    assert.equal(dashAfterRefund.data.totalRevenue, dashBefore.data.totalRevenue);
  });

  // ── 7. Double Premium Purchase Guard ──────────────────────────────────────
  it("TC-11 [Anti-Double-Charge]: Rapid double Premium subscribe within 60s returns 409", async () => {
    const plansRes = await apiJson<{ plans: Array<{ id: string; price: number }> }>(
      "/api/premium/plans",
    );
    assert.equal(plansRes.status, 200);
    const plan = plansRes.data.plans[0];
    assert.ok(plan, "At least one active Premium plan must exist");

    const sub1 = await apiJson<{ balance: number }>("/api/premium/subscribe", {
      method: "POST",
      token: normalToken,
      body: { planId: plan.id },
    });
    assert.equal(sub1.status, 201);
    assert.equal(sub1.data.balance, 200000 - plan.price);

    const sub2 = await apiJson("/api/premium/subscribe", {
      method: "POST",
      token: normalToken,
      body: { planId: plan.id },
    });
    assert.equal(sub2.status, 409);
  });

  // ── 8. Admin RBAC, Pagination, Episode Price Preservation & Series/Season ─
  it("TC-12 [RBAC + Pagination]: Non-admin gets 403 and Admin transactions pagination works", async () => {
    const denied = await apiJson("/api/admin/dashboard", { token: normalToken });
    assert.equal(denied.status, 403);

    const txPage = await apiJson<{
      transactions: Array<{ id: string; isRefunded?: boolean }>;
      pagination: { total: number; page: number; limit: number };
    }>("/api/admin/transactions?page=1&limit=5", { token: adminToken });
    assert.equal(txPage.status, 200);
    assert.ok(txPage.data.transactions.length <= 5);
    assert.equal(txPage.data.pagination.page, 1);
    assert.equal(txPage.data.pagination.limit, 5);
    assert.ok(txPage.data.pagination.total >= txPage.data.transactions.length);
  });

  it("TC-13 [Business #8, #9 & applyMode=future]: Episode customPrice, Season future snapshot, and Series lock cascade", async () => {
    // Create an isolated Series -> Season -> 2 Episodes directly in Prisma
    const series = await prisma.series.create({
      data: {
        title: `Test Series ${RUN_ID}`,
        overview: "Test series overview",
        posterUrl: "https://example.com/series.jpg",
        genres: ["SciFi"],
        releaseYear: 2026,
        director: "Test Director",
        publicationStatus: "PUBLISHED",
        defaultAccessMode: "FREE",
        defaultUnlockDurationHours: 48,
      },
    });
    createdSeriesIds.push(series.id);

    const season = await prisma.season.create({
      data: {
        seriesId: series.id,
        seasonNumber: 1,
        title: "Season 1",
        publicationStatus: "PUBLISHED",
        defaultAccessMode: "LOCKED",
        defaultCustomPrice: 12000,
        defaultUnlockDurationHours: 24,
      },
    });

    const epInherit = await prisma.episode.create({
      data: {
        seasonId: season.id,
        episodeNumber: 1,
        title: "Episode 1 (Inherits Season)",
        overview: "Ep 1",
        durationMinutes: 45,
        publicationStatus: "PUBLISHED",
        settingSource: "SEASON",
      },
    });

    const epOverride = await prisma.episode.create({
      data: {
        seasonId: season.id,
        episodeNumber: 2,
        title: "Episode 2 (Custom Price)",
        overview: "Ep 2",
        durationMinutes: 45,
        publicationStatus: "PUBLISHED",
        settingSource: "OVERRIDE",
        accessMode: "LOCKED",
        customPrice: 25000,
        unlockDurationHours: 48,
      },
    });

    // (a) Update ONLY unlockDurationHours on epOverride -> customPrice MUST remain 25,000 VND!
    const epPatch = await apiJson<{
      episode: { resolvedPrice: number; unlockDurationHours: number; priceSource: string };
    }>(`/api/admin/episodes/${epOverride.id}`, {
      method: "PATCH",
      token: adminToken,
      body: { unlockDurationHours: 72 },
    });
    assert.equal(epPatch.status, 200);
    assert.equal(epPatch.data.episode.resolvedPrice, 25000);
    assert.equal(epPatch.data.episode.unlockDurationHours, 72);
    assert.equal(epPatch.data.episode.priceSource, "CUSTOM");

    // (b) Update Season with applyMode="future" to customPrice=30,000 ->
    //     epInherit (old episode) MUST keep old 12,000 VND snapshot via OVERRIDE!
    const seasonPatch = await apiJson(`/api/admin/seasons/${season.id}`, {
      method: "PATCH",
      token: adminToken,
      body: {
        defaultAccessMode: "LOCKED",
        defaultPriceSource: "CUSTOM",
        defaultCustomPrice: 30000,
        defaultUnlockDurationHours: 48,
        applyMode: "future",
      },
    });
    assert.equal(seasonPatch.status, 200);

    const ep1AfterFuture = await prisma.episode.findUniqueOrThrow({
      where: { id: epInherit.id },
    });
    assert.equal(ep1AfterFuture.settingSource, "OVERRIDE");
    assert.equal(ep1AfterFuture.customPrice, 12000);
    assert.equal(ep1AfterFuture.unlockDurationHours, 24);

    // (c) Series-level defaultAccessMode="FREE" cascades immediately to existing seasons
    const seriesPatch = await apiJson<{
      series: {
        defaultAccessMode: string;
        seasons: Array<{ defaultAccessMode: string }>;
      };
    }>(`/api/admin/series/${series.id}`, {
      method: "PATCH",
      token: adminToken,
      body: { defaultAccessMode: "FREE" },
    });
    assert.equal(seriesPatch.status, 200);
    assert.equal(seriesPatch.data.series.defaultAccessMode, "FREE");
    assert.equal(seriesPatch.data.series.seasons[0]?.defaultAccessMode, "FREE");
  });

  // ── 9. Account Ban Message, Login Block & Real-Time Forced Logout ────────
  it("TC-14 [Account Ban]: Requires ban reason, pushes SSE forced logout, blocks active session & login, and unlocks cleanly", async () => {
    const victimEmail = `${RUN_ID}_ban_victim@cinevault.test`;
    const victimPass = "VictimPass123!";
    const reg = await apiJson<{
      accessToken: string;
      user: { id: string };
    }>("/api/auth/register", {
      method: "POST",
      body: {
        name: "Ban Target User",
        email: victimEmail,
        password: victimPass,
      },
    });
    assert.equal(reg.status, 201);
    const victimId = reg.data.user.id;
    const victimToken = reg.data.accessToken;
    createdUserIds.push(victimId);

    // 1) Locking without a reason (or blank whitespace) must be rejected with 400
    const missingReason = await apiJson(`/api/admin/users/${victimId}/status`, {
      method: "PATCH",
      token: adminToken,
      body: { accountStatus: "LOCKED" },
    });
    assert.equal(missingReason.status, 400);

    const blankReason = await apiJson(`/api/admin/users/${victimId}/status`, {
      method: "PATCH",
      token: adminToken,
      body: { accountStatus: "LOCKED", reason: "   " },
    });
    assert.equal(blankReason.status, 400);

    // 2) Active user opens SSE session-events stream
    const sseController = new AbortController();
    const sseRes = await fetch(`${baseUrl}/api/auth/session-events`, {
      headers: {
        Authorization: `Bearer ${victimToken}`,
        Accept: "text/event-stream",
      },
      signal: sseController.signal,
    });
    assert.equal(sseRes.status, 200);
    assert.ok(sseRes.body, "SSE stream should have a readable body");

    const reader = sseRes.body.getReader();
    const decoder = new TextDecoder();
    let sseBuffer = "";

    // Wait for initial connected event so the server has registered the subscriber
    while (!sseBuffer.includes("event: connected")) {
      const chunk = await reader.read();
      assert.equal(chunk.done, false, "SSE closed before connected event");
      sseBuffer += decoder.decode(chunk.value, { stream: true });
    }

    // 3) Admin locks the account with a mandatory reason -> forces logout via SSE immediately
    const banReason = "Suspicious payment fraud detected";
    const lockRes = await apiJson<{
      accountStatus: string;
      banReason: string;
      bannedAt: string;
      forcedLogoutSessions: number;
    }>(`/api/admin/users/${victimId}/status`, {
      method: "PATCH",
      token: adminToken,
      body: { accountStatus: "LOCKED", reason: banReason },
    });
    assert.equal(lockRes.status, 200);
    assert.equal(lockRes.data.accountStatus, "LOCKED");
    assert.equal(lockRes.data.banReason, banReason);
    assert.ok(lockRes.data.bannedAt);
    assert.equal(lockRes.data.forcedLogoutSessions, 1);

    // Read remaining SSE output until stream ends and verify force_logout payload
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      sseBuffer += decoder.decode(chunk.value, { stream: true });
    }
    sseController.abort();
    assert.ok(
      sseBuffer.includes("event: force_logout"),
      `Expected force_logout SSE frame, got: ${sseBuffer}`,
    );
    assert.ok(sseBuffer.includes(banReason));
    assert.ok(sseBuffer.includes("support@cinevault.vn"));

    // 4) Existing JWT is rejected immediately on both requireAuth and optionalAuth routes
    const meBlocked = await apiJson<{
      code: string;
      banReason: string;
      contactEmail: string;
      message: string;
    }>("/api/auth/me", { token: victimToken });
    assert.equal(meBlocked.status, 403);
    assert.equal(meBlocked.data.code, "ACCOUNT_LOCKED");
    assert.equal(meBlocked.data.banReason, banReason);
    assert.equal(meBlocked.data.contactEmail, "support@cinevault.vn");
    assert.ok(meBlocked.data.message.includes(banReason));

    const publicWithBannedToken = await apiJson<{
      code: string;
      banReason: string;
    }>("/api/movies?limit=1", { token: victimToken });
    assert.equal(publicWithBannedToken.status, 403);
    assert.equal(publicWithBannedToken.data.code, "ACCOUNT_LOCKED");
    assert.equal(publicWithBannedToken.data.banReason, banReason);

    // 5) Attempting to log in again returns 403 ACCOUNT_LOCKED with exact ban reason & contact email
    const loginBlocked = await apiJson<{
      code: string;
      banReason: string;
      contactEmail: string;
      message: string;
    }>("/api/auth/login", {
      method: "POST",
      body: { email: victimEmail, password: victimPass },
    });
    assert.equal(loginBlocked.status, 403);
    assert.equal(loginBlocked.data.code, "ACCOUNT_LOCKED");
    assert.equal(loginBlocked.data.banReason, banReason);
    assert.equal(loginBlocked.data.contactEmail, "support@cinevault.vn");
    assert.ok(
      loginBlocked.data.message.includes(
        `Your account has been banned for ${banReason}`,
      ),
    );

    // 6) Admin unlocks the user -> banReason cleared and user can sign in again
    const unlockRes = await apiJson<{
      accountStatus: string;
      banReason: string | null;
      bannedAt: string | null;
    }>(`/api/admin/users/${victimId}/status`, {
      method: "PATCH",
      token: adminToken,
      body: { accountStatus: "ACTIVE" },
    });
    assert.equal(unlockRes.status, 200);
    assert.equal(unlockRes.data.accountStatus, "ACTIVE");
    assert.equal(unlockRes.data.banReason, null);
    assert.equal(unlockRes.data.bannedAt, null);

    const loginOk = await apiJson<{ accessToken: string }>("/api/auth/login", {
      method: "POST",
      body: { email: victimEmail, password: victimPass },
    });
    assert.equal(loginOk.status, 200);
    assert.ok(loginOk.data.accessToken);
  });

  // ── 10. ZaloPay Expired & Cancelled Pending Orders -> FAILED ─────────────
  it("TC-15 [ZaloPay Expiry & Cancel]: Unpaid PENDING orders >15m auto-fail on wallet fetch, and cancel transitions to FAILED", async () => {
    const expiredOrderId = `261228_${RUN_ID}_exp`;
    const cancelOrderId = `261228_${RUN_ID}_cxl`;
    const twentyMinsAgo = new Date(Date.now() - 20 * 60 * 1000);

    await prisma.walletTransaction.createMany({
      data: [
        {
          userId: strangerUserId,
          type: "TOP_UP",
          status: "PENDING",
          amount: 50000,
          balanceBefore: 0,
          balanceAfter: 0,
          paymentProvider: "ZALOPAY",
          externalOrderId: expiredOrderId,
          reason: `ZaloPay Top-Up (${expiredOrderId})`,
          createdAt: twentyMinsAgo,
        },
        {
          userId: strangerUserId,
          type: "TOP_UP",
          status: "PENDING",
          amount: 30000,
          balanceBefore: 0,
          balanceAfter: 0,
          paymentProvider: "ZALOPAY",
          externalOrderId: cancelOrderId,
          reason: `ZaloPay Top-Up (${cancelOrderId})`,
        },
      ],
    });

    // 1) Loading wallet transactions automatically reconciles the >15m expired PENDING order -> FAILED
    const listRes = await apiJson<{
      transactions: Array<{ externalOrderId?: string; status: string }>;
    }>("/api/wallet/transactions?limit=10", { token: strangerToken });
    assert.equal(listRes.status, 200);
    const expiredTx = listRes.data.transactions.find(
      (t) => t.externalOrderId === expiredOrderId,
    );
    assert.ok(expiredTx, "Expired order should appear in wallet transactions");
    assert.equal(expiredTx.status, "FAILED");

    // 2) Explicitly cancelling the recent unpaid PENDING order transitions it to FAILED immediately
    const cancelRes = await apiJson<{ status: string; transaction: { status: string } }>(
      "/api/wallet/zalopay/cancel",
      {
        method: "POST",
        token: strangerToken,
        body: { appTransId: cancelOrderId },
      },
    );
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.data.status, "FAILED");
    assert.equal(cancelRes.data.transaction.status, "FAILED");
  });
});

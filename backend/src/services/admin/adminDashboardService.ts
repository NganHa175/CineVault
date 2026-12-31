import { prisma } from "../../config/prisma";
import { mapTxDTO } from "../WalletService";
import type { AdminTxDTO } from "./adminFinanceService";

const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

export const adminDashboardService = {
  async dashboard() {
    const now = new Date();
    const sixMonthsStart = new Date(now.getFullYear(), now.getMonth() - 5, 1);

    const [
      totalUsers,
      activePremGrouped,
      totalMovies,
      totalSeries,
      totalEpisodes,
      totalTransactions,
      revenueAgg,
      refundAgg,
      topUpAgg,
      monthlyRows,
      unlockGroups,
      recentRows,
    ] = await Promise.all([
      prisma.user.count(),
      prisma.premiumSubscription.groupBy({
        by: ["userId"],
        where: { expirationDate: { gt: now } },
      }),
      prisma.movie.count(),
      prisma.series.count(),
      prisma.episode.count(),
      prisma.walletTransaction.count(),
      // Recognized net platform revenue = paid unlocks + Premium subscriptions - refunds (DB-side SUM, O(1) memory)
      prisma.walletTransaction.aggregate({
        where: {
          status: "COMPLETED",
          type: {
            in: ["MOVIE_UNLOCK", "EPISODE_UNLOCK", "SUBSCRIPTION_PAYMENT"],
          },
        },
        _sum: { amount: true },
      }),
      prisma.walletTransaction.aggregate({
        where: {
          status: "COMPLETED",
          type: "ADMIN_ADJUSTMENT",
          paymentProvider: "REFUND",
        },
        _sum: { amount: true },
      }),
      prisma.walletTransaction.aggregate({
        where: { status: "COMPLETED", type: "TOP_UP" },
        _sum: { amount: true },
      }),
      prisma.$queryRaw<Array<{ month_start: Date; revenue: bigint | number }>>`
        SELECT date_trunc('month', "createdAt") AS month_start,
               GREATEST(
                 0,
                 COALESCE(
                   SUM(
                     CASE
                       WHEN type::text IN ('MOVIE_UNLOCK', 'EPISODE_UNLOCK', 'SUBSCRIPTION_PAYMENT') THEN ABS(amount)
                       WHEN type::text = 'ADMIN_ADJUSTMENT' AND "paymentProvider" = 'REFUND' THEN -ABS(amount)
                       ELSE 0
                     END
                   ),
                   0
                 )
               )::bigint AS revenue
        FROM wallet_transactions
        WHERE status::text = 'COMPLETED'
          AND "createdAt" >= ${sixMonthsStart}
          AND (
            type::text IN ('MOVIE_UNLOCK', 'EPISODE_UNLOCK', 'SUBSCRIPTION_PAYMENT')
            OR (type::text = 'ADMIN_ADJUSTMENT' AND "paymentProvider" = 'REFUND')
          )
        GROUP BY 1
        ORDER BY 1 ASC
      `,
      prisma.walletTransaction.groupBy({
        by: ["movieId"],
        where: {
          type: "MOVIE_UNLOCK",
          status: "COMPLETED",
          movieId: { not: null },
        },
        _count: { _all: true },
      }),
      prisma.walletTransaction.findMany({
        orderBy: { createdAt: "desc" },
        take: 8,
        include: { user: { select: { name: true, email: true } } },
      }),
    ]);

    const premiumUsers = activePremGrouped.length;
    const grossRevenue = Math.abs(revenueAgg._sum.amount ?? 0);
    const totalRefunds = Math.abs(refundAgg._sum.amount ?? 0);
    const totalRevenue = Math.max(0, grossRevenue - totalRefunds);
    const totalTopUps = topUpAgg._sum.amount ?? 0;

    // Group monthly recognized revenue (last 6 months) from at most 6 aggregated rows
    const monthBuckets = new Map<string, number>();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const label = `${MONTH_NAMES[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`;
      monthBuckets.set(label, 0);
    }
    for (const row of monthlyRows) {
      const d = new Date(row.month_start);
      const label = `${MONTH_NAMES[d.getUTCMonth()]} ${String(d.getUTCFullYear()).slice(2)}`;
      if (monthBuckets.has(label)) {
        monthBuckets.set(label, Number(row.revenue));
      }
    }
    const revenueData = Array.from(monthBuckets.entries()).map(
      ([month, revenue]) => ({ month, revenue }),
    );

    // Top 5 most unlocked movies (combine unlock counts with top popular fallback)
    const unlockCounts = new Map<string, number>();
    for (const g of unlockGroups) {
      if (g.movieId) unlockCounts.set(g.movieId, g._count._all);
    }
    const unlockedIds = Array.from(unlockCounts.keys());
    const [unlockedMovies, popularMovies] = await Promise.all([
      unlockedIds.length > 0
        ? prisma.movie.findMany({
            where: { id: { in: unlockedIds } },
            select: { id: true, title: true, popularity: true },
          })
        : Promise.resolve([]),
      prisma.movie.findMany({
        select: { id: true, title: true, popularity: true },
        orderBy: { popularity: "desc" },
        take: 10,
      }),
    ]);

    const candidateMovies = new Map<
      string,
      { id: string; title: string; popularity: number }
    >();
    for (const m of [...unlockedMovies, ...popularMovies]) {
      candidateMovies.set(m.id, m);
    }

    const topMovies = Array.from(candidateMovies.values())
      .map((m) => ({
        title: m.title,
        unlocks: unlockCounts.get(m.id) ?? 0,
        popularity: m.popularity,
      }))
      .sort((a, b) => b.unlocks - a.unlocks || b.popularity - a.popularity)
      .slice(0, 5)
      .map(({ title, unlocks }) => ({ title, unlocks }));

    const recentTransactions: AdminTxDTO[] = recentRows.map((tx) => ({
      ...mapTxDTO(tx),
      userName: tx.user.name,
      userEmail: tx.user.email,
    }));

    return {
      totalUsers,
      premiumUsers,
      totalMovies,
      totalSeries,
      totalEpisodes,
      totalTransactions,
      totalRevenue,
      totalTopUps,
      revenueData,
      topMovies,
      recentTransactions,
    };
  },
};

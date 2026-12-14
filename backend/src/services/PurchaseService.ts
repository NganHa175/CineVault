// PurchaseService — mua mở khóa phim/tập bằng ví
// Toàn bộ trong 1 transaction: kiểm tra nội dung → trừ ví → ghi giao dịch → cấp quyền xem
import { prisma } from "../config/prisma";
import { badRequest, conflict, notFound } from "../utils/httpError";
import { normalizeMediaUrl } from "../utils/mediaUrl";
import { mapTxDTO } from "./WalletService";
import { resolveEpisodeAccess, resolveMovieAccess } from "../utils/price";
import { lockUserWallet } from "../utils/walletLock";
import { AccessService } from "./AccessService";

export interface UnlockResult {
  balance: number;
  pricePaid: number;
  contentTitle: string;
  durationHours: number;
  expiresAt: string;
  transaction: ReturnType<typeof mapTxDTO>;
}

export const PurchaseService = {
  // POST /api/purchases/unlock { contentType: "MOVIE" | "EPISODE", contentId }
  async unlock(userId: string, input: { contentType: "MOVIE" | "EPISODE"; contentId: string }): Promise<UnlockResult> {
    return prisma.$transaction(async (tx) => {
      // 0) Khóa dòng ví của user ngay từ đầu để chặn double-spend khi gửi nhiều request cùng lúc
      const user = await lockUserWallet(tx, userId);

      // 1) Tải nội dung + tính giá/độ dài theo cấu hình hiện hành (server tự tính, không tin giá client gửi)
      let price: number;
      let durationHours: number;
      let contentTitle: string;
      let movieId: string | undefined;
      let episodeId: string | undefined;

      if (input.contentType === "MOVIE") {
        const movie = await tx.movie.findUnique({
          where: { id: input.contentId },
          include: { pricePreset: true },
        });
        if (!movie || movie.publicationStatus !== "PUBLISHED") {
          throw notFound("Không tìm thấy phim");
        }
        if (await AccessService.hasActivePremium(userId)) {
          throw badRequest("Bạn đang có Premium — có thể xem nội dung này mà không cần mở khóa");
        }
        const access = resolveMovieAccess(movie);
        if (access.accessMode === "FREE") {
          throw badRequest("Nội dung này miễn phí — không cần mở khóa");
        }
        ({ resolvedPrice: price, unlockDurationHours: durationHours } = access);
        contentTitle = movie.title;
        movieId = movie.id;
      } else {
        const episode = await tx.episode.findUnique({
          where: { id: input.contentId },
          include: {
            pricePreset: true,
            season: {
              include: {
                defaultPricePreset: true,
                series: { select: { publicationStatus: true } },
              },
            },
          },
        });
        if (
          !episode ||
          episode.publicationStatus !== "PUBLISHED" ||
          episode.season.publicationStatus !== "PUBLISHED" ||
          episode.season.series.publicationStatus !== "PUBLISHED"
        ) {
          throw notFound("Không tìm thấy tập phim");
        }
        if (await AccessService.hasActivePremium(userId)) {
          throw badRequest("Bạn đang có Premium — có thể xem nội dung này mà không cần mở khóa");
        }
        const access = resolveEpisodeAccess(episode, episode.season);
        if (access.accessMode === "FREE") {
          throw badRequest("Tập này miễn phí — không cần mở khóa");
        }
        ({ resolvedPrice: price, unlockDurationHours: durationHours } = access);
        contentTitle = episode.title;
        episodeId = episode.id;
      }

      // 2) Kiểm tra quyền còn hạn → chặn mua trùng
      const existing = await tx.contentAccess.findFirst({
        where: {
          userId,
          expiresAt: { gt: new Date() },
          ...(movieId ? { movieId } : {}),
          ...(episodeId ? { episodeId } : {}),
        },
      });
      if (existing) {
        throw conflict("Bạn vẫn còn quyền xem nội dung này (chưa hết hạn)");
      }

      if (price <= 0) {
        throw badRequest("Nội dung này chưa được cấu hình giá hợp lệ");
      }

      // 3) Kiểm tra và trừ số dư (dòng ví đã bị khóa ở bước 0)
      if (user.walletBalance < price) {
        throw badRequest(
          `Số dư ví không đủ (cần ${price.toLocaleString("vi-VN")} VND, đang có ${user.walletBalance.toLocaleString("vi-VN")} VND)`,
        );
      }
      const balanceBefore = user.walletBalance;
      const balanceAfter = balanceBefore - price;

      await tx.user.update({
        where: { id: userId },
        data: { walletBalance: { decrement: price } },
      });

      // 4) Ghi giao dịch ví (append-only)
      const txRecord = await tx.walletTransaction.create({
        data: {
          userId,
          type: movieId ? "MOVIE_UNLOCK" : "EPISODE_UNLOCK",
          status: "COMPLETED",
          amount: -price,
          balanceBefore,
          balanceAfter,
          ...(movieId ? { movieId } : {}),
          ...(episodeId ? { episodeId } : {}),
          contentTitle,
          durationHours,
        },
      });

      // 5) Cấp quyền xem có thời hạn — upsert để thuê lại được nội dung đã hết hạn
      const purchasedAt = new Date();
      const expiresAt = new Date(purchasedAt.getTime() + durationHours * 3600 * 1000);
      const accessData = { purchasedAt, expiresAt, pricePaid: price, durationHours };
      if (movieId) {
        await tx.contentAccess.upsert({
          where: { userId_movieId: { userId, movieId } },
          create: { userId, movieId, ...accessData },
          update: accessData,
        });
      } else if (episodeId) {
        await tx.contentAccess.upsert({
          where: { userId_episodeId: { userId, episodeId } },
          create: { userId, episodeId, ...accessData },
          update: accessData,
        });
      }

      return {
        balance: balanceAfter,
        pricePaid: price,
        contentTitle,
        durationHours,
        expiresAt: expiresAt.toISOString(),
        transaction: mapTxDTO(txRecord),
      };
    });
  },

  // GET /api/purchases — thư viện: nội dung còn quyền xem
  async userLibrary(userId: string) {
    const accesses = await prisma.contentAccess.findMany({
      where: { userId, expiresAt: { gt: new Date() } },
      orderBy: { purchasedAt: "desc" },
      include: {
        movie: { select: { id: true, title: true, posterUrl: true } },
        episode: {
          select: {
            id: true,
            title: true,
            episodeNumber: true,
            thumbnailUrl: true,
            season: { select: { series: { select: { id: true, title: true, posterUrl: true } } } },
          },
        },
      },
    });

    return {
      items: accesses.map((a) => {
        if (a.movie) {
          return {
            contentId: a.movie.id,
            contentType: "MOVIE" as const,
            title: a.movie.title,
            posterUrl:
              normalizeMediaUrl(a.movie.posterUrl) ?? a.movie.posterUrl,
            expiresAt: a.expiresAt.toISOString(),
            pricePaid: a.pricePaid,
            durationHours: a.durationHours,
          };
        }
        const ep = a.episode!;
        return {
          contentId: ep.id,
          contentType: "EPISODE" as const,
          title: `${ep.season.series.title} — Tập ${ep.episodeNumber}: ${ep.title}`,
          posterUrl:
            normalizeMediaUrl(ep.thumbnailUrl ?? ep.season.series.posterUrl) ??
            ep.season.series.posterUrl,
          expiresAt: a.expiresAt.toISOString(),
          pricePaid: a.pricePaid,
          durationHours: a.durationHours,
        };
      }),
    };
  },
};

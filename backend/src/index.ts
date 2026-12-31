// Điểm khởi động server (giống vai trò server.js trong bản tham khảo)
import { env } from "./config/env";
import { prisma } from "./config/prisma";
import { createApp } from "./app";
import { StorageService } from "./services/StorageService";
import { ZaloPayService } from "./services/ZaloPayService";

const app = createApp();
const ZALOPAY_RECONCILE_INTERVAL_MS = 2 * 60 * 1000;

async function main() {
  // Kết nối database ngay khi khởi động để phát hiện lỗi sớm
  await prisma.$connect();

  if (StorageService.isS3Enabled()) {
    try {
      await StorageService.ensureBucket();
      console.log(
        `📦 Object Storage (S3) sẵn sàng: ${StorageService.getEndpoint()}/${StorageService.getBucket()}`,
      );
    } catch (err) {
      console.warn(
        `⚠️  Chưa kết nối được S3 Object Storage (${StorageService.getEndpoint()}):`,
        err instanceof Error ? err.message : err,
      );
    }
  }

  const server = app.listen(env.PORT, () => {
    console.log("✅ CineVault API đang chạy tại http://localhost:" + env.PORT);
    console.log("   Health check: http://localhost:" + env.PORT + "/health");
  });
  // Disable HTTP request timeouts so large video uploads and chunk assembly never drop mid-stream
  server.requestTimeout = 0;
  server.headersTimeout = 0;

  // Periodically reconcile stale PENDING ZaloPay top-up orders (recovers payments & expires unpaid >15m orders)
  const runReconcile = () => {
    void ZaloPayService.reconcilePendingOrders()
      .then((stats) => {
        if (stats.credited > 0 || stats.failed > 0) {
          console.log(
            `💳 ZaloPay reconciler: checked=${stats.checked}, credited=${stats.credited}, failed=${stats.failed}`,
          );
        }
      })
      .catch((err) => {
        console.warn(
          "⚠️  ZaloPay reconciler error:",
          err instanceof Error ? err.message : err,
        );
      });
  };
  const initialReconcileTimer = setTimeout(runReconcile, 5_000);
  initialReconcileTimer.unref();
  const reconcileTimer = setInterval(runReconcile, ZALOPAY_RECONCILE_INTERVAL_MS);
  reconcileTimer.unref();
}

main().catch((err) => {
  console.error("❌ Không khởi động được server:", err instanceof Error ? err.message : err);
  console.error("   → Kiểm tra database đã bật chưa (chạy: npx prisma dev ở thư mục backend)");
  process.exit(1);
});

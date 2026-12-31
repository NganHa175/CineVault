// Định nghĩa các đường dẫn API cho ví & cổng thanh toán ZaloPay
import { Router } from "express";
import { env } from "../config/env";
import { WalletController } from "../controllers/WalletController";
import { requireAuth } from "../middlewares/auth";

const router = Router();

router.get("/", requireAuth, WalletController.overview);
router.get("/transactions", requireAuth, WalletController.transactions);
if (env.ALLOW_DEMO_TOPUP) {
  router.post("/topup", requireAuth, WalletController.topUp);
}

// ZaloPay Payment Gateway v2
router.post("/zalopay/create", requireAuth, WalletController.createZaloPayOrder);
router.post("/zalopay/query", requireAuth, WalletController.queryZaloPayOrder);
router.post("/zalopay/cancel", requireAuth, WalletController.cancelZaloPayOrder);
router.post("/zalopay/callback", WalletController.zaloPayCallback);

export default router;

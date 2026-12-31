import { Router } from "express";
import { AuthController } from "../controllers/AuthController";
import { requireAuth } from "../middlewares/auth";

const router = Router();

router.post("/register", AuthController.register);
router.post("/login", AuthController.login);
router.post("/google", AuthController.google);
router.post("/forgot-password", AuthController.forgotPassword);
router.post("/reset-password", AuthController.resetPassword);
router.get("/me", requireAuth, AuthController.me);
router.get("/session-events", requireAuth, AuthController.sessionEvents);
router.patch("/profile", requireAuth, AuthController.updateProfile);
router.post("/change-password", requireAuth, AuthController.changePassword);

export default router;

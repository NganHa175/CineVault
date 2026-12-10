import { Router } from "express";
import { AuthController } from "../controllers/AuthController";
import { requireAuth } from "../middlewares/auth";

const router = Router();

router.post("/register", AuthController.register);
router.post("/login", AuthController.login);
router.post("/google", AuthController.google);
router.get("/me", requireAuth, AuthController.me);
router.patch("/profile", requireAuth, AuthController.updateProfile);

export default router;

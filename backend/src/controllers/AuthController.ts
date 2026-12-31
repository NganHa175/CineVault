// AuthController — register, login, Google OAuth, current user, profile & password flows
import type { Request, Response } from "express";
import { AuthService } from "../services/AuthService";
import { SessionEventService } from "../services/SessionEventService";
import { parse } from "../utils/validate";
import {
  changePasswordSchema,
  forgotPasswordSchema,
  googleAuthSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  updateProfileSchema,
} from "../validators/auth.validator";

export const AuthController = {
  // POST /api/auth/register
  async register(req: Request, res: Response) {
    const data = parse(registerSchema, req.body);
    const result = await AuthService.register(data);
    res.status(201).json({ message: "Account created successfully", ...result });
  },

  // POST /api/auth/login
  async login(req: Request, res: Response) {
    const data = parse(loginSchema, req.body);
    const result = await AuthService.login(data);
    res.json({ message: "Signed in successfully", ...result });
  },

  // POST /api/auth/google
  async google(req: Request, res: Response) {
    const data = parse(googleAuthSchema, req.body);
    const result = await AuthService.googleLogin(data);
    res.json({
      message: result.isNewUser
        ? "Google account registered successfully"
        : "Signed in with Google",
      ...result,
    });
  },

  // GET /api/auth/me
  async me(req: Request, res: Response) {
    const user = await AuthService.me(req.user!.userId);
    res.json(user);
  },

  // GET /api/auth/session-events (SSE stream for real-time forced logout when banned)
  sessionEvents(req: Request, res: Response) {
    SessionEventService.subscribe(req.user!.userId, res);
  },

  // PATCH /api/auth/profile
  async updateProfile(req: Request, res: Response) {
    const data = parse(updateProfileSchema, req.body);
    const user = await AuthService.updateProfile(req.user!.userId, data);
    res.json({ message: "Profile updated", user });
  },

  // POST /api/auth/change-password
  async changePassword(req: Request, res: Response) {
    const data = parse(changePasswordSchema, req.body);
    await AuthService.changePassword(req.user!.userId, data);
    res.json({ message: "Password updated successfully" });
  },

  // POST /api/auth/forgot-password
  async forgotPassword(req: Request, res: Response) {
    const data = parse(forgotPasswordSchema, req.body);
    const result = await AuthService.forgotPassword(data.email);
    res.json(result);
  },

  // POST /api/auth/reset-password
  async resetPassword(req: Request, res: Response) {
    const data = parse(resetPasswordSchema, req.body);
    await AuthService.resetPassword(data);
    res.json({ message: "Password has been reset. You can now sign in." });
  },
};

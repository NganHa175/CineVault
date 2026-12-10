// AuthController — register, login, Google OAuth, current user, profile update
import type { Request, Response } from "express";
import { AuthService } from "../services/AuthService";
import { parse } from "../utils/validate";
import {
  googleAuthSchema,
  loginSchema,
  registerSchema,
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

  // PATCH /api/auth/profile
  async updateProfile(req: Request, res: Response) {
    const data = parse(updateProfileSchema, req.body);
    const user = await AuthService.updateProfile(req.user!.userId, data);
    res.json({ message: "Profile updated", user });
  },
};

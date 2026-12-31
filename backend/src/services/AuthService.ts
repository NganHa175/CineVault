// AuthService — authentication, Google OAuth verification, and UserDTO shaping
import type { User as DbUser, UserRole } from "@prisma/client";
import { env } from "../config/env";
import { prisma } from "../config/prisma";
import { comparePassword, hashPassword } from "../utils/hash";
import {
  accountLocked,
  badRequest,
  conflict,
  HttpError,
  notFound,
  unauthorized,
} from "../utils/httpError";
import {
  buildPasswordFingerprint,
  signAccessToken,
  signPasswordResetToken,
  verifyPasswordResetToken,
} from "../utils/jwt";
import { normalizeMediaUrl } from "../utils/mediaUrl";

export interface PremiumInfo {
  status: "ACTIVE" | "EXPIRED" | "NONE";
  startDate?: string | undefined;
  expirationDate?: string | undefined;
}

export interface UserDTO {
  id: string;
  name: string;
  email: string;
  avatar?: string | undefined;
  role: UserRole;
  accountStatus: "ACTIVE" | "LOCKED";
  banReason?: string | null | undefined;
  bannedAt?: string | null | undefined;
  walletBalance: number;
  premium: PremiumInfo;
  createdAt: string;
}

interface VerifiedGoogleProfile {
  googleId: string;
  email: string;
  name: string;
  picture?: string | undefined;
}

export async function buildPremiumInfo(userId: string): Promise<PremiumInfo> {
  const latest = await prisma.premiumSubscription.findFirst({
    where: { userId },
    orderBy: { expirationDate: "desc" },
  });
  if (!latest) return { status: "NONE" };
  const status = latest.expirationDate > new Date() ? "ACTIVE" : "EXPIRED";
  return {
    status,
    startDate: latest.startDate.toISOString(),
    expirationDate: latest.expirationDate.toISOString(),
  };
}

export function toUserDTO(u: DbUser, premium: PremiumInfo): UserDTO {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    avatar: normalizeMediaUrl(u.avatarUrl),
    role: u.role,
    accountStatus: u.accountStatus,
    banReason: u.banReason ?? null,
    bannedAt: u.bannedAt ? u.bannedAt.toISOString() : null,
    walletBalance: u.walletBalance,
    premium,
    createdAt: u.createdAt.toISOString(),
  };
}

async function verifyGoogleToken(input: {
  credential?: string | undefined;
  accessToken?: string | undefined;
}): Promise<VerifiedGoogleProfile> {
  if (!env.GOOGLE_CLIENT_ID) {
    throw badRequest("Google Sign-In is not configured on this server");
  }

  if (input.credential) {
    const res = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(input.credential)}`,
    );
    if (!res.ok) {
      throw unauthorized("Invalid Google ID token");
    }
    const payload = (await res.json()) as {
      sub?: string;
      email?: string;
      email_verified?: string | boolean;
      name?: string;
      picture?: string;
      aud?: string;
    };

    if (!payload.aud || payload.aud !== env.GOOGLE_CLIENT_ID) {
      throw unauthorized("Google token audience mismatch");
    }

    const emailVerified =
      payload.email_verified === true || payload.email_verified === "true";
    if (!payload.sub || !payload.email || !emailVerified) {
      throw unauthorized("Google account email could not be verified");
    }

    const fallbackName = payload.email.split("@")[0] ?? "CineVault User";
    return {
      googleId: payload.sub,
      email: payload.email.trim().toLowerCase(),
      name: payload.name?.trim() || fallbackName,
      picture: payload.picture,
    };
  }

  if (input.accessToken) {
    const [tokenInfoRes, userInfoRes] = await Promise.all([
      fetch(
        `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(input.accessToken)}`,
      ),
      fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
        headers: { Authorization: `Bearer ${input.accessToken}` },
      }),
    ]);

    if (!tokenInfoRes.ok || !userInfoRes.ok) {
      throw unauthorized("Invalid Google access token");
    }

    const tokenInfo = (await tokenInfoRes.json()) as {
      aud?: string;
      azp?: string;
    };
    if (
      tokenInfo.aud !== env.GOOGLE_CLIENT_ID &&
      tokenInfo.azp !== env.GOOGLE_CLIENT_ID
    ) {
      throw unauthorized("Google access token audience mismatch");
    }

    const payload = (await userInfoRes.json()) as {
      sub?: string;
      email?: string;
      email_verified?: boolean;
      name?: string;
      picture?: string;
    };

    if (!payload.sub || !payload.email || !payload.email_verified) {
      throw unauthorized("Google account email could not be verified");
    }

    const fallbackName = payload.email.split("@")[0] ?? "CineVault User";
    return {
      googleId: payload.sub,
      email: payload.email.trim().toLowerCase(),
      name: payload.name?.trim() || fallbackName,
      picture: payload.picture,
    };
  }

  throw badRequest("Missing Google credential or access token");
}

const MAX_LOGIN_ATTEMPTS = 3;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_LOCKOUT_MS = 5 * 60 * 1000;

interface LoginAttemptState {
  count: number;
  lastFailedAt: number;
  lockedUntil: number;
}

const loginAttempts = new Map<string, LoginAttemptState>();

function assertLoginNotRateLimited(emailKey: string) {
  const state = loginAttempts.get(emailKey);
  if (!state) return;
  const now = Date.now();
  if (state.lockedUntil > now) {
    const remainingSec = Math.ceil((state.lockedUntil - now) / 1000);
    const waitLabel =
      remainingSec >= 60
        ? `${Math.ceil(remainingSec / 60)} phút`
        : `${remainingSec} giây`;
    throw new HttpError(
      429,
      `Bạn đã nhập sai mật khẩu quá ${MAX_LOGIN_ATTEMPTS} lần. Vui lòng thử lại sau ${waitLabel}.`,
      "TOO_MANY_ATTEMPTS",
    );
  }
  if (now - state.lastFailedAt > LOGIN_WINDOW_MS) {
    loginAttempts.delete(emailKey);
  }
}

function recordFailedLogin(emailKey: string) {
  const now = Date.now();
  const prev = loginAttempts.get(emailKey);
  const count =
    prev && now - prev.lastFailedAt <= LOGIN_WINDOW_MS ? prev.count + 1 : 1;
  const lockedUntil =
    count >= MAX_LOGIN_ATTEMPTS ? now + LOGIN_LOCKOUT_MS : 0;
  loginAttempts.set(emailKey, { count, lastFailedAt: now, lockedUntil });

  if (lockedUntil > 0) {
    throw new HttpError(
      429,
      `Bạn đã nhập sai mật khẩu quá ${MAX_LOGIN_ATTEMPTS} lần. Tài khoản tạm thời bị khóa đăng nhập trong 5 phút.`,
      "TOO_MANY_ATTEMPTS",
    );
  }
}

function clearFailedLogins(emailKey: string) {
  loginAttempts.delete(emailKey);
}

export const AuthService = {
  async register(input: {
    name: string;
    email: string;
    password: string;
  }): Promise<{ accessToken: string; user: UserDTO }> {
    const existed = await prisma.user.findUnique({
      where: { email: input.email },
    });
    if (existed) throw conflict("This email is already registered");

    const user = await prisma.user.create({
      data: {
        name: input.name,
        email: input.email,
        passwordHash: await hashPassword(input.password),
      },
    });

    return {
      accessToken: signAccessToken({ sub: user.id, role: user.role }),
      user: toUserDTO(user, { status: "NONE" }),
    };
  },

  async login(input: {
    email: string;
    password: string;
  }): Promise<{ accessToken: string; user: UserDTO }> {
    const emailKey = input.email.trim().toLowerCase();
    assertLoginNotRateLimited(emailKey);

    const user = await prisma.user.findUnique({ where: { email: emailKey } });
    if (!user) {
      recordFailedLogin(emailKey);
      throw unauthorized("Invalid email or password");
    }

    if (!user.passwordHash) {
      throw badRequest(
        "This account was registered with Google. Please continue with Google.",
      );
    }

    const ok = await comparePassword(input.password, user.passwordHash);
    if (!ok) {
      recordFailedLogin(emailKey);
      throw unauthorized("Invalid email or password");
    }

    clearFailedLogins(emailKey);

    if (user.accountStatus === "LOCKED") {
      throw accountLocked(user.banReason);
    }

    const premium = await buildPremiumInfo(user.id);

    return {
      accessToken: signAccessToken({ sub: user.id, role: user.role }),
      user: toUserDTO(user, premium),
    };
  },

  async googleLogin(input: {
    credential?: string | undefined;
    accessToken?: string | undefined;
  }): Promise<{ accessToken: string; user: UserDTO; isNewUser: boolean }> {
    const profile = await verifyGoogleToken(input);

    // 1) Look up strictly by verified Google subject ID first
    let user = await prisma.user.findUnique({
      where: { googleId: profile.googleId },
    });

    let isNewUser = false;

    if (!user) {
      // 2) Never auto-merge Google OAuth into an unverified email/password account
      //    (prevents pre-hijacking where an attacker registers victim's email + password first)
      const existingByEmail = await prisma.user.findUnique({
        where: { email: profile.email },
      });
      if (existingByEmail) {
        if (existingByEmail.passwordHash) {
          throw conflict(
            "Email này đã được đăng ký bằng mật khẩu. Vui lòng đăng nhập bằng email và mật khẩu để đảm bảo an toàn tài khoản.",
          );
        }
        if (existingByEmail.accountStatus === "LOCKED") {
          throw accountLocked(existingByEmail.banReason);
        }
        user = await prisma.user.update({
          where: { id: existingByEmail.id },
          data: {
            googleId: profile.googleId,
            avatarUrl: existingByEmail.avatarUrl ?? profile.picture ?? null,
          },
        });
      } else {
        isNewUser = true;
        user = await prisma.user.create({
          data: {
            name: profile.name,
            email: profile.email,
            googleId: profile.googleId,
            avatarUrl: profile.picture ?? null,
            passwordHash: null,
          },
        });
      }
    } else {
      if (user.accountStatus === "LOCKED") {
        throw accountLocked();
      }
      if (!user.avatarUrl && profile.picture) {
        user = await prisma.user.update({
          where: { id: user.id },
          data: {
            avatarUrl: profile.picture,
          },
        });
      }
    }

    const premium = await buildPremiumInfo(user.id);
    return {
      accessToken: signAccessToken({ sub: user.id, role: user.role }),
      user: toUserDTO(user, premium),
      isNewUser,
    };
  },

  async me(userId: string): Promise<UserDTO> {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw notFound("User not found");
    if (user.accountStatus === "LOCKED") {
      throw accountLocked(user.banReason);
    }
    const premium = await buildPremiumInfo(user.id);
    return toUserDTO(user, premium);
  },

  async updateProfile(
    userId: string,
    input: { name?: string | undefined; avatarUrl?: string | undefined },
  ): Promise<UserDTO> {
    const existing = await prisma.user.findUnique({ where: { id: userId } });
    if (!existing) throw notFound("User not found");
    if (existing.accountStatus === "LOCKED") {
      throw accountLocked(existing.banReason);
    }

    const updated = await prisma.user.update({
      where: { id: userId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.avatarUrl !== undefined ? { avatarUrl: input.avatarUrl } : {}),
      },
    });

    const premium = await buildPremiumInfo(updated.id);
    return toUserDTO(updated, premium);
  },

  async changePassword(
    userId: string,
    input: { currentPassword: string; newPassword: string },
  ): Promise<void> {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw notFound("User not found");
    if (user.accountStatus === "LOCKED") {
      throw accountLocked(user.banReason);
    }
    if (!user.passwordHash) {
      throw badRequest(
        "This account uses Google Sign-In and does not have a local password.",
      );
    }

    const ok = await comparePassword(input.currentPassword, user.passwordHash);
    if (!ok) {
      throw unauthorized("Current password is incorrect");
    }
    if (input.currentPassword === input.newPassword) {
      throw badRequest("New password must be different from current password");
    }

    await prisma.user.update({
      where: { id: userId },
      data: { passwordHash: await hashPassword(input.newPassword) },
    });
    clearFailedLogins(user.email.trim().toLowerCase());
  },

  async forgotPassword(email: string): Promise<{
    message: string;
    devResetToken?: string | undefined;
  }> {
    const emailKey = email.trim().toLowerCase();
    const genericMessage =
      "If an eligible account exists for this email, a password reset token has been generated (valid for 15 minutes).";

    const user = await prisma.user.findUnique({ where: { email: emailKey } });
    if (!user || user.accountStatus === "LOCKED" || !user.passwordHash) {
      return { message: genericMessage };
    }

    const resetToken = signPasswordResetToken(user.id, user.passwordHash);
    return {
      message: genericMessage,
      // Exposed only outside production so students/reviewers can test end-to-end without paid SMTP
      ...(!env.IS_PRODUCTION ? { devResetToken: resetToken } : {}),
    };
  },

  async resetPassword(input: {
    token: string;
    newPassword: string;
  }): Promise<void> {
    const payload = verifyPasswordResetToken(input.token);
    if (!payload) {
      throw badRequest("Invalid or expired password reset token");
    }

    const user = await prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user || !user.passwordHash) {
      throw badRequest("Invalid or expired password reset token");
    }
    if (user.accountStatus === "LOCKED") {
      throw accountLocked(user.banReason);
    }

    // Single-use guarantee: once password changes, fingerprint mismatches immediately
    if (buildPasswordFingerprint(user.passwordHash) !== payload.fp) {
      throw badRequest("This reset token has already been used or expired");
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: await hashPassword(input.newPassword) },
    });
    clearFailedLogins(user.email.trim().toLowerCase());
  },
};

// AuthService — authentication, Google OAuth verification, and UserDTO shaping
import type { User as DbUser, UserRole } from "@prisma/client";
import { env } from "../config/env";
import { prisma } from "../config/prisma";
import { comparePassword, hashPassword } from "../utils/hash";
import {
  accountLocked,
  badRequest,
  conflict,
  notFound,
  unauthorized,
} from "../utils/httpError";
import { signAccessToken } from "../utils/jwt";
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
    const user = await prisma.user.findUnique({ where: { email: input.email } });
    if (!user) throw unauthorized("Invalid email or password");

    if (!user.passwordHash) {
      throw badRequest(
        "This account was registered with Google. Please continue with Google.",
      );
    }

    const ok = await comparePassword(input.password, user.passwordHash);
    if (!ok) throw unauthorized("Invalid email or password");

    if (user.accountStatus === "LOCKED") {
      throw accountLocked();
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

    let user = await prisma.user.findFirst({
      where: {
        OR: [{ googleId: profile.googleId }, { email: profile.email }],
      },
    });

    let isNewUser = false;

    if (!user) {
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
    } else {
      if (user.accountStatus === "LOCKED") {
        throw accountLocked();
      }
      if (!user.googleId || (!user.avatarUrl && profile.picture)) {
        user = await prisma.user.update({
          where: { id: user.id },
          data: {
            googleId: user.googleId ?? profile.googleId,
            avatarUrl: user.avatarUrl ?? profile.picture ?? null,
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
      throw accountLocked();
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
      throw accountLocked();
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
};

// Middleware xác thực người dùng bằng JWT + kiểm tra trạng thái tài khoản trực tiếp trong DB
import type { NextFunction, Request, Response } from "express";
import { prisma } from "../config/prisma";
import { accountLocked, unauthorized } from "../utils/httpError";
import { verifyAccessToken } from "../utils/jwt";

export interface AuthUser {
  userId: string;
  role: "USER" | "ADMIN";
}

// Alias tên thuận tiện cho các service dùng xuyên suốt
export type AccessUser = AuthUser;

// Mở rộng kiểu Request của Express để truy cập req.user ở mọi controller
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

function extractToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) return null;
  const token = header.slice(7).trim();
  return token.length > 0 ? token : null;
}

type ResolvedUser =
  | { status: "ok"; user: AuthUser }
  | { status: "invalid" }
  | { status: "locked"; banReason: string | null };

// Xác thực token rồi đối chiếu DB: tài khoản bị xóa/khóa/đổi quyền có hiệu lực NGAY, không chờ token hết hạn
async function resolveUser(token: string): Promise<ResolvedUser> {
  let userId: string;
  try {
    userId = verifyAccessToken(token).sub;
  } catch {
    return { status: "invalid" };
  }

  const dbUser = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, accountStatus: true, banReason: true },
  });
  if (!dbUser) return { status: "invalid" };
  if (dbUser.accountStatus === "LOCKED") {
    return { status: "locked", banReason: dbUser.banReason };
  }
  return { status: "ok", user: { userId: dbUser.id, role: dbUser.role } };
}

// Bắt buộc đăng nhập — token sai/hết hạn → 401, tài khoản bị khóa → 403 ACCOUNT_LOCKED
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const token = extractToken(req);
  if (!token) return next(unauthorized());

  const result = await resolveUser(token);
  if (result.status === "invalid") {
    return next(unauthorized("Token hết hạn hoặc không hợp lệ"));
  }
  if (result.status === "locked") return next(accountLocked(result.banReason));
  req.user = result.user;
  next();
}

// Tùy chọn: nếu có token hợp lệ (và tài khoản đang hoạt động) thì gắn user; nếu tài khoản đã bị khóa → trả 403 để forced logout ngay
export async function optionalAuth(req: Request, _res: Response, next: NextFunction) {
  const token = extractToken(req);
  if (token) {
    const result = await resolveUser(token);
    if (result.status === "locked") {
      return next(accountLocked(result.banReason));
    }
    if (result.status === "ok") req.user = result.user;
  }
  next();
}

// Lỗi có kèm mã HTTP: ném ở đâu cũng được, errorHandler sẽ bắt và trả về client
export const SUPPORT_CONTACT_EMAIL = "support@cinevault.vn";
const DEFAULT_BAN_REASON = "violating our Terms of Service";

export interface AccountLockedPayload {
  message: string;
  code: "ACCOUNT_LOCKED";
  banReason: string;
  contactEmail: string;
}

export function buildAccountLockedPayload(
  banReason?: string | null,
): AccountLockedPayload {
  const cleanReason = banReason?.trim() || DEFAULT_BAN_REASON;
  return {
    message: `Your account has been banned for ${cleanReason}. Please contact ${SUPPORT_CONTACT_EMAIL} to appeal or request an account review.`,
    code: "ACCOUNT_LOCKED",
    banReason: cleanReason,
    contactEmail: SUPPORT_CONTACT_EMAIL,
  };
}

export class HttpError extends Error {
  status: number;
  code?: string | undefined;
  details?: Record<string, unknown> | undefined;

  constructor(
    status: number,
    message: string,
    code?: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (message: string) => new HttpError(400, message);

export const unauthorized = (message = "Chưa đăng nhập hoặc token không hợp lệ") =>
  new HttpError(401, message, "UNAUTHORIZED");

export const forbidden = (message = "Bạn không có quyền thực hiện thao tác này") =>
  new HttpError(403, message);

export const accountLocked = (banReason?: string | null) => {
  const payload = buildAccountLockedPayload(banReason);
  return new HttpError(403, payload.message, payload.code, {
    banReason: payload.banReason,
    contactEmail: payload.contactEmail,
  });
};

export const notFound = (message = "Không tìm thấy dữ liệu") => new HttpError(404, message);

export const conflict = (message: string) => new HttpError(409, message);

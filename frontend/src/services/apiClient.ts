import axios from "axios";

export const API_BASE_URL = import.meta.env.VITE_API_URL ?? "/api";

const AUTH_TOKEN_KEY = "cinevault_token";

export function getAuthToken(): string | null {
  return localStorage.getItem(AUTH_TOKEN_KEY);
}

export function setAuthToken(token: string): void {
  localStorage.setItem(AUTH_TOKEN_KEY, token);
}

export function clearAuthToken(): void {
  localStorage.removeItem(AUTH_TOKEN_KEY);
}

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15000,
  headers: { "Content-Type": "application/json" },
});

apiClient.interceptors.request.use((config) => {
  const token = getAuthToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

export const SESSION_ENDED_EVENT = "cinevault:session-ended";
export const DEFAULT_SUPPORT_EMAIL = "support@cinevault.vn";
const DEFAULT_BAN_REASON = "violating our Terms of Service";

export interface AccountBannedNotice {
  message: string;
  banReason: string;
  contactEmail: string;
  forcedLogout: boolean;
}

export interface SessionEndedDetail {
  code?: string;
  message?: string;
  banReason?: string | null;
  contactEmail?: string;
}

interface ApiErrorBody {
  code?: string;
  message?: string;
  banReason?: string | null;
  contactEmail?: string;
}

export function buildAccountBannedNotice(input: {
  message?: string;
  banReason?: string | null;
  contactEmail?: string;
  forcedLogout: boolean;
}): AccountBannedNotice {
  const banReason = input.banReason?.trim() || DEFAULT_BAN_REASON;
  const contactEmail = input.contactEmail?.trim() || DEFAULT_SUPPORT_EMAIL;
  const message =
    input.message?.trim() ||
    `Your account has been banned for ${banReason}. Please contact ${contactEmail} to appeal or request an account review.`;
  return {
    message,
    banReason,
    contactEmail,
    forcedLogout: input.forcedLogout,
  };
}

export function extractAccountBannedError(
  error: unknown,
  forcedLogout = false,
): AccountBannedNotice | null {
  if (!axios.isAxiosError(error) || !error.response) return null;
  const { status, data } = error.response;
  const body = data as ApiErrorBody | undefined;
  if (status === 403 && body?.code === "ACCOUNT_LOCKED") {
    return buildAccountBannedNotice({
      message: body.message,
      banReason: body.banReason,
      contactEmail: body.contactEmail,
      forcedLogout,
    });
  }
  return null;
}

/** True when the server says the session itself is no longer valid (expired token or locked account). */
export function isSessionEndedError(error: unknown): boolean {
  if (!axios.isAxiosError(error) || !error.response) return false;
  const { status, data } = error.response;
  const code = (data as ApiErrorBody | undefined)?.code;
  return status === 401 || (status === 403 && code === "ACCOUNT_LOCKED");
}

// Expired token / locked account mid-session → clear token and notify AuthProvider to sign out.
// Network errors, timeouts and 5xx do NOT end the session.
apiClient.interceptors.response.use(
  (response) => response,
  (error: unknown) => {
    if (isSessionEndedError(error) && getAuthToken()) {
      const body = axios.isAxiosError(error)
        ? (error.response?.data as ApiErrorBody | undefined)
        : undefined;
      const detail: SessionEndedDetail = {
        code: body?.code,
        message: body?.message,
        banReason: body?.banReason,
        contactEmail: body?.contactEmail,
      };
      clearAuthToken();
      window.dispatchEvent(
        new CustomEvent<SessionEndedDetail>(SESSION_ENDED_EVENT, { detail }),
      );
    }
    return Promise.reject(error);
  },
);

export function getErrorMessage(
  error: unknown,
  fallback = "Something went wrong. Please try again.",
): string {
  if (axios.isAxiosError(error)) {
    const msg = (error.response?.data as { message?: string } | undefined)
      ?.message;
    if (msg) return msg;
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return fallback;
}

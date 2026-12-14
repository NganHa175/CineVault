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

/** True when the server says the session itself is no longer valid (expired token or locked account). */
export function isSessionEndedError(error: unknown): boolean {
  if (!axios.isAxiosError(error) || !error.response) return false;
  const { status, data } = error.response;
  const code = (data as { code?: string } | undefined)?.code;
  return status === 401 || (status === 403 && code === "ACCOUNT_LOCKED");
}

// Expired token / locked account mid-session → clear token and notify AuthProvider to sign out.
// Network errors, timeouts and 5xx do NOT end the session.
apiClient.interceptors.response.use(
  (response) => response,
  (error: unknown) => {
    if (isSessionEndedError(error) && getAuthToken()) {
      const message = axios.isAxiosError(error)
        ? (error.response?.data as { message?: string } | undefined)?.message
        : undefined;
      clearAuthToken();
      window.dispatchEvent(
        new CustomEvent(SESSION_ENDED_EVENT, { detail: { message } }),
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

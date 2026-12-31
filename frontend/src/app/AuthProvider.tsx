import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type {
  AccessMode,
  ContentAccess,
  PublicationStatus,
  User,
} from "@/types";
import { AccountBannedModal } from "@/components/ui/AccountBannedModal";
import { AuthContext } from "@/hooks/useAuth";
import {
  API_BASE_URL,
  SESSION_ENDED_EVENT,
  buildAccountBannedNotice,
  clearAuthToken,
  extractAccountBannedError,
  getAuthToken,
  isSessionEndedError,
  setAuthToken,
  type AccountBannedNotice,
  type SessionEndedDetail,
} from "@/services/apiClient";
import {
  getMeApi,
  googleLoginApi,
  loginApi,
  registerApi,
} from "@/services/authService";
import { getAccessList, unlockContentApi } from "@/services/purchaseService";
import { topUpWalletApi } from "@/services/walletService";

interface SessionData {
  user: User;
  accesses: ContentAccess[];
}

const EMPTY_ACCESSES: ContentAccess[] = [];

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [token, setTokenState] = useState<string | null>(() => getAuthToken());
  const [banNotice, setBanNotice] = useState<AccountBannedNotice | null>(null);
  const tokenRef = useRef<string | null>(token);

  useEffect(() => {
    tokenRef.current = token;
  }, [token]);

  const handleForcedLogout = useCallback(
    (detail: SessionEndedDetail) => {
      const hadActiveSession = Boolean(getAuthToken() || tokenRef.current);
      clearAuthToken();
      tokenRef.current = null;
      setTokenState(null);
      queryClient.clear();

      if (detail.code === "ACCOUNT_LOCKED") {
        setBanNotice(
          buildAccountBannedNotice({
            message: detail.message,
            banReason: detail.banReason,
            contactEmail: detail.contactEmail,
            forcedLogout: true,
          }),
        );
        return;
      }

      if (hadActiveSession) {
        toast.error(
          detail.message ?? "Your session has ended. Please sign in again.",
        );
      }
    },
    [queryClient],
  );

  const sessionQuery = useQuery<SessionData | null>({
    queryKey: ["auth", "session", token],
    enabled: Boolean(token),
    retry: (failureCount, err) => !isSessionEndedError(err) && failureCount < 2,
    staleTime: 60_000,
    queryFn: async () => {
      try {
        const user = await getMeApi();
        const accesses = await getAccessList(user.id).catch(() => []);
        return { user, accesses };
      } catch (err) {
        // Only sign out when the server rejects the session (401 / locked account).
        // Network blips, timeouts or 5xx keep the token so the user is not logged out by accident.
        if (isSessionEndedError(err)) {
          const banned = extractAccountBannedError(err, true);
          clearAuthToken();
          tokenRef.current = null;
          setTokenState(null);
          if (banned) {
            setBanNotice(banned);
          }
          return null;
        }
        throw err;
      }
    },
  });

  // Interceptor in apiClient fires this when any request reports an ended session
  useEffect(() => {
    function handleSessionEnded(event: Event) {
      const detail =
        (event as CustomEvent<SessionEndedDetail>).detail ?? {};
      handleForcedLogout(detail);
    }
    window.addEventListener(SESSION_ENDED_EVENT, handleSessionEnded);
    return () =>
      window.removeEventListener(SESSION_ENDED_EVENT, handleSessionEnded);
  }, [handleForcedLogout]);

  // Sync logout across browser tabs when cinevault_token is removed in another tab
  useEffect(() => {
    function handleStorage(event: StorageEvent) {
      if (event.key === "cinevault_token" && !event.newValue && tokenRef.current) {
        tokenRef.current = null;
        setTokenState(null);
        queryClient.clear();
      }
    }
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, [queryClient]);

  // Real-time SSE listener: immediately force-logout if an admin bans this account mid-session
  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    let reconnectTimer: number | null = null;
    let active = true;

    async function connect() {
      if (!active) return;
      try {
        const res = await fetch(`${API_BASE_URL}/auth/session-events`, {
          method: "GET",
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "text/event-stream",
          },
          signal: controller.signal,
          cache: "no-store",
        });

        if (res.status === 403 || res.status === 401) {
          const body = (await res.json().catch(() => null)) as
            | SessionEndedDetail
            | null;
          if (!active) return;
          if (res.status === 403 && body?.code === "ACCOUNT_LOCKED") {
            handleForcedLogout({
              code: "ACCOUNT_LOCKED",
              message: body.message,
              banReason: body.banReason,
              contactEmail: body.contactEmail,
            });
          } else if (res.status === 401) {
            handleForcedLogout({
              code: "UNAUTHORIZED",
              message: body?.message,
            });
          }
          return;
        }

        if (!res.ok || !res.body) {
          throw new Error(`Session event stream failed (${res.status})`);
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (active) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer = (buffer + decoder.decode(value, { stream: true })).replace(
            /\r\n/g,
            "\n",
          );
          let sepIdx = buffer.indexOf("\n\n");
          while (sepIdx !== -1) {
            const rawEvent = buffer.slice(0, sepIdx);
            buffer = buffer.slice(sepIdx + 2);

            let eventType = "message";
            const dataLines: string[] = [];
            for (const line of rawEvent.split("\n")) {
              if (line.startsWith("event:")) {
                eventType = line.slice(6).trim();
              } else if (line.startsWith("data:")) {
                dataLines.push(line.slice(5).trim());
              }
            }

            if (eventType === "force_logout") {
              let payload: SessionEndedDetail = { code: "ACCOUNT_LOCKED" };
              if (dataLines.length > 0) {
                try {
                  payload = JSON.parse(dataLines.join("\n")) as SessionEndedDetail;
                } catch {
                  payload = { code: "ACCOUNT_LOCKED" };
                }
              }
              handleForcedLogout(payload);
              return;
            }
            sepIdx = buffer.indexOf("\n\n");
          }
        }
      } catch {
        if (controller.signal.aborted || !active) return;
      }

      if (active && !controller.signal.aborted && getAuthToken() === token) {
        reconnectTimer = window.setTimeout(() => {
          void connect();
        }, 4000);
      }
    }

    void connect();

    return () => {
      active = false;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      controller.abort();
    };
  }, [token, handleForcedLogout]);

  const currentUser = token ? (sessionQuery.data?.user ?? null) : null;
  const contentAccess = token
    ? (sessionQuery.data?.accesses ?? EMPTY_ACCESSES)
    : EMPTY_ACCESSES;
  const isLoading = Boolean(token) && sessionQuery.isLoading;

  const isAuthenticated = currentUser !== null;
  const isAdmin = currentUser?.role === "ADMIN";
  const hasPremium =
    currentUser?.premium.status === "ACTIVE" &&
    (!currentUser.premium.expirationDate ||
      new Date(currentUser.premium.expirationDate) > new Date());

  const applyAuthenticatedSession = useCallback(
    async (accessToken: string, user: User) => {
      setBanNotice(null);
      setAuthToken(accessToken);
      tokenRef.current = accessToken;
      const accesses = await getAccessList(user.id).catch(() => []);
      queryClient.setQueryData<SessionData>(
        ["auth", "session", accessToken],
        { user, accesses },
      );
      setTokenState(accessToken);
      void queryClient.invalidateQueries({
        predicate: (q) => q.queryKey[0] !== "auth",
      });
    },
    [queryClient],
  );

  const login = useCallback(
    async (email: string, password: string): Promise<User> => {
      try {
        const res = await loginApi(email, password);
        await applyAuthenticatedSession(res.accessToken, res.user);
        return res.user;
      } catch (err) {
        const banned = extractAccountBannedError(err, false);
        if (banned) {
          setBanNotice(banned);
        }
        throw err;
      }
    },
    [applyAuthenticatedSession],
  );

  const register = useCallback(
    async (name: string, email: string, password: string): Promise<User> => {
      const res = await registerApi(name, email, password);
      await applyAuthenticatedSession(res.accessToken, res.user);
      return res.user;
    },
    [applyAuthenticatedSession],
  );

  const loginWithGoogle = useCallback(
    async (input: {
      credential?: string;
      accessToken?: string;
    }): Promise<User> => {
      try {
        const res = await googleLoginApi(input);
        await applyAuthenticatedSession(res.accessToken, res.user);
        return res.user;
      } catch (err) {
        const banned = extractAccountBannedError(err, false);
        if (banned) {
          setBanNotice(banned);
        }
        throw err;
      }
    },
    [applyAuthenticatedSession],
  );

  const logout = useCallback(() => {
    clearAuthToken();
    tokenRef.current = null;
    setTokenState(null);
    queryClient.clear();
  }, [queryClient]);

  const refreshUser = useCallback(async () => {
    if (!token) return;
    await queryClient.invalidateQueries({
      queryKey: ["auth", "session", token],
    });
  }, [queryClient, token]);

  const getAccess = useCallback(
    (contentId: string): ContentAccess | undefined => {
      if (!currentUser) return undefined;
      return contentAccess.find(
        (a) =>
          a.contentId === contentId &&
          a.userId === currentUser.id &&
          new Date(a.expiresAt) > new Date(),
      );
    },
    [contentAccess, currentUser],
  );

  const canWatch = useCallback(
    ({
      accessMode,
      publicationStatus,
      contentId,
    }: {
      accessMode: AccessMode;
      publicationStatus: PublicationStatus;
      contentId: string;
    }): boolean => {
      const hasPaidAccess = Boolean(getAccess(contentId));
      if (publicationStatus !== "PUBLISHED") return hasPaidAccess;
      if (accessMode === "FREE") return true;
      if (!currentUser) return false;
      if (hasPremium) return true;
      return hasPaidAccess;
    },
    [currentUser, getAccess, hasPremium],
  );

  const unlockContent = useCallback(
    async (contentId: string, contentType: "MOVIE" | "EPISODE") => {
      if (!currentUser || !token) {
        throw new Error("Please sign in to unlock content");
      }
      const res = await unlockContentApi(contentId, contentType);

      const newAccess: ContentAccess = {
        contentId,
        contentType,
        userId: currentUser.id,
        purchasedAt: new Date().toISOString(),
        expiresAt: res.expiresAt,
        pricePaid: res.pricePaid,
        durationHours: res.durationHours,
      };

      queryClient.setQueryData<SessionData | null>(
        ["auth", "session", token],
        (prev) =>
          prev
            ? {
                user: { ...prev.user, walletBalance: res.balance },
                accesses: [
                  ...prev.accesses.filter((a) => a.contentId !== contentId),
                  newAccess,
                ],
              }
            : prev,
      );
      void queryClient.invalidateQueries({ queryKey: ["wallet"] });
      void queryClient.invalidateQueries({ queryKey: ["admin"] });
      void queryClient.invalidateQueries({ queryKey: ["movies"] });
      void queryClient.invalidateQueries({ queryKey: ["series"] });
      void queryClient.invalidateQueries({ queryKey: ["episodes"] });
    },
    [currentUser, queryClient, token],
  );

  const addFunds = useCallback(
    async (amount: number) => {
      if (!currentUser || !token) {
        throw new Error("Please sign in to top up your wallet");
      }
      const res = await topUpWalletApi(amount);
      queryClient.setQueryData<SessionData | null>(
        ["auth", "session", token],
        (prev) =>
          prev
            ? {
                ...prev,
                user: { ...prev.user, walletBalance: res.balance },
              }
            : prev,
      );
      void queryClient.invalidateQueries({ queryKey: ["wallet"] });
      void queryClient.invalidateQueries({ queryKey: ["admin"] });
      void queryClient.invalidateQueries({ queryKey: ["movies"] });
      void queryClient.invalidateQueries({ queryKey: ["series"] });
      void queryClient.invalidateQueries({ queryKey: ["episodes"] });
    },
    [currentUser, queryClient, token],
  );

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        isLoading,
        isAuthenticated,
        isAdmin,
        hasPremium,
        login,
        register,
        loginWithGoogle,
        logout,
        refreshUser,
        canWatch,
        unlockContent,
        addFunds,
        getAccess,
      }}
    >
      {children}
      <AccountBannedModal
        notice={banNotice}
        onClose={() => setBanNotice(null)}
      />
    </AuthContext.Provider>
  );
}

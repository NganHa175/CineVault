import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type {
  AccessMode,
  ContentAccess,
  PublicationStatus,
  User,
} from "@/types";
import { AuthContext } from "@/hooks/useAuth";
import {
  SESSION_ENDED_EVENT,
  clearAuthToken,
  getAuthToken,
  isSessionEndedError,
  setAuthToken,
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
          clearAuthToken();
          setTokenState(null);
          return null;
        }
        throw err;
      }
    },
  });

  // Interceptor in apiClient fires this when any request reports an ended session
  useEffect(() => {
    function handleSessionEnded(event: Event) {
      const message = (event as CustomEvent<{ message?: string }>).detail
        ?.message;
      setTokenState(null);
      queryClient.removeQueries({ queryKey: ["auth"] });
      toast.error(message ?? "Your session has ended. Please sign in again.");
    }
    window.addEventListener(SESSION_ENDED_EVENT, handleSessionEnded);
    return () =>
      window.removeEventListener(SESSION_ENDED_EVENT, handleSessionEnded);
  }, [queryClient]);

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
      setAuthToken(accessToken);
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
      const res = await loginApi(email, password);
      await applyAuthenticatedSession(res.accessToken, res.user);
      return res.user;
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
      const res = await googleLoginApi(input);
      await applyAuthenticatedSession(res.accessToken, res.user);
      return res.user;
    },
    [applyAuthenticatedSession],
  );

  const logout = useCallback(() => {
    clearAuthToken();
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
    </AuthContext.Provider>
  );
}

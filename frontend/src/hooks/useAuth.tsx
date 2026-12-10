import {
  createContext,
  useCallback,
  useContext,
  useState,
  type ReactNode,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  AccessMode,
  AuthState,
  ContentAccess,
  PublicationStatus,
  User,
} from "@/types";
import {
  clearAuthToken,
  getAuthToken,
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
const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [token, setTokenState] = useState<string | null>(() => getAuthToken());

  const sessionQuery = useQuery<SessionData | null>({
    queryKey: ["auth", "session", token],
    enabled: Boolean(token),
    retry: false,
    staleTime: 60_000,
    queryFn: async () => {
      try {
        const user = await getMeApi();
        const accesses = await getAccessList(user.id).catch(() => []);
        return { user, accesses };
      } catch {
        clearAuthToken();
        setTokenState(null);
        return null;
      }
    },
  });

  const currentUser = token ? (sessionQuery.data?.user ?? null) : null;
  const contentAccess = token
    ? (sessionQuery.data?.accesses ?? EMPTY_ACCESSES)
    : EMPTY_ACCESSES;
  const isLoading = Boolean(token) && sessionQuery.isLoading;

  const isAuthenticated = currentUser !== null;
  const isAdmin = currentUser?.role === "ADMIN";
  const hasPremium = currentUser?.premium.status === "ACTIVE";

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
    await queryClient.invalidateQueries({ queryKey: ["auth", "session", token] });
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
      if (publicationStatus !== "PUBLISHED") return false;
      if (accessMode === "FREE") return true;
      if (!currentUser) return false;
      if (hasPremium) return true;
      return Boolean(getAccess(contentId));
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

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}

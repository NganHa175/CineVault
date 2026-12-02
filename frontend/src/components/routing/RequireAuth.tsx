import { Navigate, Outlet } from "react-router";
import { useAuth } from "@/hooks/useAuth";

/**
 * Route guard: chi cho dung lai khi user da dang nhap.
 * Chua dang nhap -> quay ve Home (moi Home co Dev Switcher de dang nhap mock).
 * Spec muc 2: protected routes cho cac trang user da xac thuc.
 */
export function RequireAuth() {
  const { isAuthenticated } = useAuth();
  if (!isAuthenticated) return <Navigate to="/" replace />;
  return <Outlet />;
}
import { Navigate } from "react-router";
import AdminLayout from "@/layouts/AdminLayout";
import { useAuth } from "@/hooks/useAuth";

/**
 * Route guard + layout cho toan bo /admin:
 * chi ADMIN moi duoc vao, nguoc lai rewrite ve Home.
 * AdminLayout (collapsible sidebar, admin header) chi render sau khi qua guard
 * de khong bao gio lo sidebar cho nguoi khong co quyen.
 */
export function RequireAdmin() {
  const { isAdmin } = useAuth();
  if (!isAdmin) return <Navigate to="/" replace />;
  return <AdminLayout />;
}
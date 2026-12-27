import { Navigate, useLocation } from "react-router";
import { AdminShellSkeleton } from "@/components/ui/Skeleton";
import AdminLayout from "@/layouts/AdminLayout";
import { useAuth } from "@/hooks/useAuth";

export function RequireAdmin() {
  const { isAuthenticated, isAdmin, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return <AdminShellSkeleton />;
  }

  if (!isAuthenticated) {
    return (
      <Navigate
        to="/login"
        state={{ from: location.pathname + location.search }}
        replace
      />
    );
  }

  if (!isAdmin) return <Navigate to="/" replace />;
  return <AdminLayout />;
}

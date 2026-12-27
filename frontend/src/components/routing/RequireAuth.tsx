import { Navigate, Outlet, useLocation } from "react-router";
import { AuthPageSkeleton } from "@/components/ui/Skeleton";
import { useAuth } from "@/hooks/useAuth";

export function RequireAuth() {
  const { isAuthenticated, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return <AuthPageSkeleton />;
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

  return <Outlet />;
}

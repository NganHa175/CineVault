import { RouterProvider } from "react-router";
import { router } from "./routes";
import { AuthProvider } from "@/hooks/useAuth";
import { ErrorBoundary } from "@/components/layout/ErrorBoundary";

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </ErrorBoundary>
  );
}
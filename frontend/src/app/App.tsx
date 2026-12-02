import { RouterProvider } from "react-router";
import { router } from "./routes";
import { Providers } from "./providers";
import { ErrorBoundary } from "@/components/layout/ErrorBoundary";

export default function App() {
  return (
    <ErrorBoundary>
      <Providers>
        <RouterProvider router={router} />
      </Providers>
    </ErrorBoundary>
  );
}
/* eslint-disable react-refresh/only-export-components */
import { lazy, Suspense, type ComponentType, type ReactNode } from "react";
import { createBrowserRouter, Navigate } from "react-router";
import PublicLayout from "@/layouts/PublicLayout";
import { RequireAuth } from "@/components/routing/RequireAuth";
import { RequireAdmin } from "@/components/routing/RequireAdmin";
import {
  AdminDashboardSkeleton,
  AdminEditorSkeleton,
  AuthPageSkeleton,
  DetailPageSkeleton,
  MovieGridSkeleton,
  WatchPageSkeleton,
} from "@/components/ui/Skeleton";

// Keep HomePage eager for fastest initial landing-page load
import HomePage from "@/pages/public/HomePage";

// Route-level code splitting for public, user, and heavy admin pages (recharts, editors, uploaders)
const MoviesPage = lazy(() => import("@/pages/public/MoviesPage"));
const SeriesPage = lazy(() => import("@/pages/public/SeriesPage"));
const LeaderboardPage = lazy(() => import("@/pages/public/LeaderboardPage"));
const SearchPage = lazy(() => import("@/pages/public/SearchPage"));
const MovieDetailPage = lazy(() => import("@/pages/public/MovieDetailPage"));
const SeriesDetailPage = lazy(() => import("@/pages/public/SeriesDetailPage"));
const LoginPage = lazy(() => import("@/pages/public/LoginPage"));
const RegisterPage = lazy(() => import("@/pages/public/RegisterPage"));
const NotFoundPage = lazy(() => import("@/pages/public/NotFoundPage"));

const WatchPage = lazy(() => import("@/pages/user/WatchPage"));
const WalletPage = lazy(() => import("@/pages/user/WalletPage"));
const SubscriptionPage = lazy(() => import("@/pages/user/SubscriptionPage"));
const FavoritesPage = lazy(() => import("@/pages/user/FavoritesPage"));
const HistoryPage = lazy(() => import("@/pages/user/HistoryPage"));
const ProfilePage = lazy(() => import("@/pages/user/ProfilePage"));

const AdminDashboardPage = lazy(
  () => import("@/pages/admin/AdminDashboardPage"),
);
const AdminContentPage = lazy(() => import("@/pages/admin/AdminContentPage"));
const AdminMovieEditorPage = lazy(
  () => import("@/pages/admin/AdminMovieEditorPage"),
);
const AdminMovieUploadPage = lazy(
  () => import("@/pages/admin/AdminMovieUploadPage"),
);
const AdminSeasonEditorPage = lazy(
  () => import("@/pages/admin/AdminSeasonEditorPage"),
);
const AdminPricingPage = lazy(() => import("@/pages/admin/AdminPricingPage"));
const AdminUsersPage = lazy(() => import("@/pages/admin/AdminUsersPage"));
const AdminTransactionsPage = lazy(
  () => import("@/pages/admin/AdminTransactionsPage"),
);

function CatalogFallback() {
  return (
    <div className="max-w-7xl mx-auto px-4 md:px-8 py-10">
      <MovieGridSkeleton count={10} />
    </div>
  );
}

function lazyElement(
  Component: ComponentType,
  fallback: ReactNode = <CatalogFallback />,
) {
  return (
    <Suspense fallback={fallback}>
      <Component />
    </Suspense>
  );
}

export const router = createBrowserRouter([
  {
    path: "/",
    Component: PublicLayout,
    children: [
      { index: true, Component: HomePage },
      { path: "movies", element: lazyElement(MoviesPage) },
      { path: "series", element: lazyElement(SeriesPage) },
      { path: "leaderboard", element: lazyElement(LeaderboardPage) },
      { path: "search", element: lazyElement(SearchPage) },
      {
        path: "movie/:movieId",
        element: lazyElement(MovieDetailPage, <DetailPageSkeleton />),
      },
      {
        path: "series/:seriesId",
        element: lazyElement(SeriesDetailPage, <DetailPageSkeleton />),
      },
      {
        path: "login",
        element: lazyElement(LoginPage, <AuthPageSkeleton />),
      },
      {
        path: "register",
        element: lazyElement(RegisterPage, <AuthPageSkeleton />),
      },
      { path: "subscription", element: lazyElement(SubscriptionPage) },
      {
        path: "watch/movie/:movieId",
        element: lazyElement(WatchPage, <WatchPageSkeleton />),
      },
      {
        path: "watch/episode/:episodeId",
        element: lazyElement(WatchPage, <WatchPageSkeleton />),
      },

      {
        element: <RequireAuth />,
        children: [
          { path: "wallet", element: lazyElement(WalletPage) },
          { path: "favorites", element: lazyElement(FavoritesPage) },
          { path: "history", element: lazyElement(HistoryPage) },
          { path: "profile", element: lazyElement(ProfilePage) },
        ],
      },

      { path: "*", element: lazyElement(NotFoundPage) },
    ],
  },
  {
    path: "/admin",
    element: <RequireAdmin />,
    children: [
      {
        index: true,
        element: lazyElement(AdminDashboardPage, <AdminDashboardSkeleton />),
      },
      { path: "content", element: lazyElement(AdminContentPage) },
      {
        path: "upload",
        element: lazyElement(AdminMovieUploadPage, <AdminEditorSkeleton />),
      },
      {
        path: "movies/:movieId",
        element: lazyElement(AdminMovieEditorPage, <AdminEditorSkeleton />),
      },
      { path: "series/:seriesId", element: lazyElement(AdminContentPage) },
      {
        path: "series/:seriesId/seasons/:seasonId",
        element: lazyElement(AdminSeasonEditorPage, <AdminEditorSkeleton />),
      },
      { path: "pricing", element: lazyElement(AdminPricingPage) },
      { path: "users", element: lazyElement(AdminUsersPage) },
      { path: "transactions", element: lazyElement(AdminTransactionsPage) },
      { path: "*", element: <Navigate to="/admin" replace /> },
    ],
  },
]);

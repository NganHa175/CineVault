import { createBrowserRouter, Navigate } from "react-router";
import PublicLayout from "@/layouts/PublicLayout";
import { RequireAuth } from "@/components/routing/RequireAuth";
import { RequireAdmin } from "@/components/routing/RequireAdmin";

// Public
import HomePage from "@/pages/public/HomePage";
import MoviesPage from "@/pages/public/MoviesPage";
import SeriesPage from "@/pages/public/SeriesPage";
import LeaderboardPage from "@/pages/public/LeaderboardPage";
import SearchPage from "@/pages/public/SearchPage";
import MovieDetailPage from "@/pages/public/MovieDetailPage";
import SeriesDetailPage from "@/pages/public/SeriesDetailPage";
import LoginPage from "@/pages/public/LoginPage";
import RegisterPage from "@/pages/public/RegisterPage";
import NotFoundPage from "@/pages/public/NotFoundPage";

// User (authenticated)
import WatchPage from "@/pages/user/WatchPage";
import WalletPage from "@/pages/user/WalletPage";
import SubscriptionPage from "@/pages/user/SubscriptionPage";
import FavoritesPage from "@/pages/user/FavoritesPage";
import HistoryPage from "@/pages/user/HistoryPage";
import ProfilePage from "@/pages/user/ProfilePage";

// Admin
import AdminDashboardPage from "@/pages/admin/AdminDashboardPage";
import AdminContentPage from "@/pages/admin/AdminContentPage";
import AdminMovieEditorPage from "@/pages/admin/AdminMovieEditorPage";
import AdminMovieUploadPage from "@/pages/admin/AdminMovieUploadPage";
import AdminSeasonEditorPage from "@/pages/admin/AdminSeasonEditorPage";
import AdminPricingPage from "@/pages/admin/AdminPricingPage";
import AdminUsersPage from "@/pages/admin/AdminUsersPage";
import AdminTransactionsPage from "@/pages/admin/AdminTransactionsPage";

export const router = createBrowserRouter([
  {
    path: "/",
    Component: PublicLayout,
    children: [
      { index: true, Component: HomePage },
      { path: "movies", Component: MoviesPage },
      { path: "series", Component: SeriesPage },
      { path: "leaderboard", Component: LeaderboardPage },
      { path: "search", Component: SearchPage },
      { path: "movie/:movieId", Component: MovieDetailPage },
      { path: "series/:seriesId", Component: SeriesDetailPage },
      { path: "login", Component: LoginPage },
      { path: "register", Component: RegisterPage },
      { path: "subscription", Component: SubscriptionPage },
      { path: "watch/movie/:movieId", Component: WatchPage },
      { path: "watch/episode/:episodeId", Component: WatchPage },

      {
        element: <RequireAuth />,
        children: [
          { path: "wallet", Component: WalletPage },
          { path: "favorites", Component: FavoritesPage },
          { path: "history", Component: HistoryPage },
          { path: "profile", Component: ProfilePage },
        ],
      },

      { path: "*", Component: NotFoundPage },
    ],
  },
  {
    path: "/admin",
    element: <RequireAdmin />,
    children: [
      { index: true, Component: AdminDashboardPage },
      { path: "content", Component: AdminContentPage },
      { path: "upload", Component: AdminMovieUploadPage },
      { path: "movies/:movieId", Component: AdminMovieEditorPage },
      { path: "series/:seriesId", Component: AdminContentPage },
      { path: "series/:seriesId/seasons/:seasonId", Component: AdminSeasonEditorPage },
      { path: "pricing", Component: AdminPricingPage },
      { path: "users", Component: AdminUsersPage },
      { path: "transactions", Component: AdminTransactionsPage },
      { path: "*", element: <Navigate to="/admin" replace /> },
    ],
  },
]);

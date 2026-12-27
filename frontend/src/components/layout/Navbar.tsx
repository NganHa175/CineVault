import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router";
import {
  Bell,
  ChevronDown,
  ChevronRight,
  Flame,
  Heart,
  History,
  LogOut,
  Menu,
  Moon,
  Search,
  Shield,
  Star,
  Sun,
  Trophy,
  User,
  Wallet,
  X,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { WalletBalanceBadge, PremiumBadge } from "@/components/ui/Badge";
import { Skeleton, SkeletonImage } from "@/components/ui/Skeleton";
import { useAuth } from "@/hooks/useAuth";
import { resolveMediaUrl } from "@/lib/mediaUrl";
import { getMovieLeaderboard } from "@/services/movieService";

const NAV_LINKS = [
  { label: "Home", to: "/" },
  { label: "Movies", to: "/movies" },
  { label: "TV Series", to: "/series" },
  { label: "Leaderboard", to: "/leaderboard" },
  { label: "Premium", to: "/subscription" },
  { label: "FAQ", to: "/#faq" },
];

const TRENDING_SEEN_KEY = "cinevault_trending_notif_seen";

interface NavbarProps {
  isDark: boolean;
  onToggleDark: () => void;
}

export default function Navbar({ isDark, onToggleDark }: NavbarProps) {
  const { currentUser, isAuthenticated, hasPremium, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifSeen, setNotifSeen] = useState(
    () => sessionStorage.getItem(TRENDING_SEEN_KEY) === "1",
  );
  const userMenuRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const location = useLocation();

  const { data: trendingData, isLoading: loadingTrending } = useQuery({
    queryKey: ["movies", "leaderboard", "day", 5],
    queryFn: () => getMovieLeaderboard("day", 5),
    staleTime: 2 * 60_000,
  });

  const trendingItems = trendingData?.items ?? [];

  useEffect(() => {
    if (!userMenuOpen && !notifOpen) return;
    function handlePointerDown(event: MouseEvent) {
      const target = event.target as Node;
      if (userMenuRef.current && !userMenuRef.current.contains(target)) {
        setUserMenuOpen(false);
      }
      if (notifRef.current && !notifRef.current.contains(target)) {
        setNotifOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setUserMenuOpen(false);
        setNotifOpen(false);
      }
    }
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [notifOpen, userMenuOpen]);

  function handleNavFaq(e: React.MouseEvent) {
    if (location.pathname === "/") {
      e.preventDefault();
      document.getElementById("faq")?.scrollIntoView({ behavior: "smooth" });
    }
  }

  function handleToggleNotif() {
    setNotifOpen((prev) => {
      const next = !prev;
      if (next && !notifSeen) {
        setNotifSeen(true);
        sessionStorage.setItem(TRENDING_SEEN_KEY, "1");
      }
      return next;
    });
    setUserMenuOpen(false);
  }

  function handleSignOut() {
    logout();
    setUserMenuOpen(false);
    setMobileOpen(false);
    toast.success("Signed out");
    navigate("/");
  }

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/90 backdrop-blur-md">
      <div className="max-w-7xl mx-auto px-4 md:px-8 h-16 flex items-center gap-4">
        {/* Logo */}
        <Link to="/" className="flex items-center gap-2 mr-4">
          <span className="text-xl font-black tracking-tight">
            <span className="text-primary">Cine</span>
            <span className="text-foreground">Vault</span>
          </span>
        </Link>

        {/* Desktop nav */}
        <nav className="hidden md:flex items-center gap-1 flex-1 justify-center">
          {NAV_LINKS.map((link) =>
            link.to === "/#faq" ? (
              <a
                key={link.to}
                href="/#faq"
                onClick={handleNavFaq}
                className="px-3 py-1.5 rounded-lg text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
              >
                {link.label}
              </a>
            ) : (
              <NavLink
                key={link.to}
                to={link.to}
                end={link.to === "/"}
                className={({ isActive }) =>
                  `px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                    isActive
                      ? "text-foreground bg-muted"
                      : "text-muted-foreground hover:text-foreground hover:bg-muted"
                  }`
                }
              >
                {link.label}
              </NavLink>
            ),
          )}
        </nav>

        {/* Right actions */}
        <div className="flex items-center gap-2 ml-auto">
          <button
            type="button"
            aria-label="Search"
            onClick={() => navigate("/search")}
            className="w-9 h-9 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
          >
            <Search className="w-4 h-4" />
          </button>
          <button
            type="button"
            aria-label="Toggle theme"
            onClick={onToggleDark}
            className="w-9 h-9 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          {/* Trending Movies Notification Bell */}
          <div ref={notifRef} className="relative">
            <button
              type="button"
              aria-label="Trending movies notifications"
              onClick={handleToggleNotif}
              className="w-9 h-9 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors relative"
            >
              <Bell className="w-4 h-4" />
              {!notifSeen && trendingItems.length > 0 && (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-primary ring-2 ring-background" />
              )}
            </button>

            {notifOpen && (
              <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-2xl bg-card border border-border shadow-2xl overflow-hidden z-50">
                <div className="flex items-center justify-between border-b border-border px-4 py-3">
                  <div className="flex items-center gap-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-primary/15 text-primary">
                      <Flame className="h-3.5 w-3.5" />
                    </span>
                    <div>
                      <p className="text-xs font-bold text-foreground">
                        Trending Today
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        Hot movies people are watching now
                      </p>
                    </div>
                  </div>
                  <Link
                    to="/leaderboard?period=day"
                    onClick={() => setNotifOpen(false)}
                    className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-primary hover:underline"
                  >
                    Charts <ChevronRight className="h-3 w-3" />
                  </Link>
                </div>

                <div className="max-h-80 overflow-y-auto p-2 space-y-1">
                  {loadingTrending ? (
                    Array.from({ length: 4 }).map((_, i) => (
                      <div key={i} className="flex items-center gap-3 p-2">
                        <Skeleton className="h-12 w-9 rounded-md shrink-0" />
                        <div className="flex-1 space-y-1.5">
                          <Skeleton className="h-3.5 w-3/4 rounded" />
                          <Skeleton className="h-3 w-1/2 rounded" />
                        </div>
                      </div>
                    ))
                  ) : trendingItems.length === 0 ? (
                    <p className="py-6 text-center text-xs text-muted-foreground">
                      No trending movies yet.
                    </p>
                  ) : (
                    trendingItems.map((entry) => (
                      <Link
                        key={entry.movie.id}
                        to={`/movie/${entry.movie.id}`}
                        onClick={() => setNotifOpen(false)}
                        className="group flex items-center gap-3 rounded-xl p-2 transition-colors hover:bg-muted/70"
                      >
                        <span
                          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-black ${
                            entry.rank === 1
                              ? "bg-amber-400 text-black"
                              : entry.rank === 2
                                ? "bg-slate-300 text-black"
                                : entry.rank === 3
                                  ? "bg-orange-400 text-black"
                                  : "bg-muted text-muted-foreground"
                          }`}
                        >
                          {entry.rank}
                        </span>
                        <div className="h-12 w-9 shrink-0 overflow-hidden rounded-md border border-border">
                          <SkeletonImage
                            src={
                              resolveMediaUrl(entry.movie.posterUrl) ??
                              entry.movie.posterUrl
                            }
                            alt={entry.movie.title}
                            wrapperClassName="h-full w-full"
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-bold text-foreground group-hover:text-primary transition-colors">
                            {entry.movie.title}
                          </p>
                          <div className="mt-0.5 flex items-center gap-2 text-[11px] text-muted-foreground">
                            <span className="inline-flex items-center gap-0.5 font-semibold text-foreground">
                              <Star className="h-3 w-3 fill-yellow-400 text-yellow-400" />
                              {entry.movie.voteAverage.toFixed(1)}
                            </span>
                            <span>·</span>
                            <span className="truncate text-primary/90 font-medium">
                              {entry.trendLabel}
                            </span>
                          </div>
                        </div>
                        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground group-hover:text-foreground" />
                      </Link>
                    ))
                  )}
                </div>

                <div className="border-t border-border p-2">
                  <Link
                    to="/leaderboard"
                    onClick={() => setNotifOpen(false)}
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-muted/70 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-primary hover:text-white"
                  >
                    <Trophy className="h-3.5 w-3.5" /> View Full Leaderboard
                  </Link>
                </div>
              </div>
            )}
          </div>

          {isAuthenticated && currentUser ? (
            <>
              {hasPremium && <PremiumBadge className="hidden md:flex" />}
              <Link to="/wallet" className="hidden md:flex">
                <WalletBalanceBadge
                  balance={currentUser.walletBalance}
                  className="hover:border-primary/40 transition-colors"
                />
              </Link>
              {/* User menu */}
              <div ref={userMenuRef} className="relative hidden md:block">
                <button
                  type="button"
                  onClick={() => {
                    setUserMenuOpen((o) => !o);
                    setNotifOpen(false);
                  }}
                  className="flex items-center gap-1.5 px-2 py-1.5 rounded-xl bg-muted border border-border hover:bg-muted/70 transition-colors text-foreground"
                >
                  {currentUser.avatar ? (
                    <img
                      src={
                        resolveMediaUrl(currentUser.avatar) ??
                        currentUser.avatar
                      }
                      alt={currentUser.name}
                      className="w-6 h-6 rounded-full object-cover border border-primary/30"
                    />
                  ) : (
                    <div className="w-6 h-6 rounded-full bg-primary/20 border border-primary/30 flex items-center justify-center">
                      <span className="text-primary text-xs font-bold">
                        {currentUser.name[0]}
                      </span>
                    </div>
                  )}
                  <span className="text-sm font-medium max-w-24 truncate">
                    {currentUser.name}
                  </span>
                  <ChevronDown className="w-3 h-3 text-muted-foreground" />
                </button>
                {userMenuOpen && (
                  <div className="absolute right-0 mt-2 w-48 rounded-xl bg-card border border-border shadow-2xl py-1 z-50">
                    {currentUser.role === "ADMIN" && (
                      <Link
                        to="/admin"
                        onClick={() => setUserMenuOpen(false)}
                        className="flex items-center gap-2 px-3 py-2 text-sm text-foreground hover:bg-muted transition-colors"
                      >
                        <Shield className="w-4 h-4 text-primary" /> Admin Panel
                      </Link>
                    )}
                    <Link
                      to="/profile"
                      onClick={() => setUserMenuOpen(false)}
                      className="flex items-center gap-2 px-3 py-2 text-sm text-foreground hover:bg-muted transition-colors"
                    >
                      <User className="w-4 h-4" /> Profile
                    </Link>
                    <Link
                      to="/wallet"
                      onClick={() => setUserMenuOpen(false)}
                      className="flex items-center gap-2 px-3 py-2 text-sm text-foreground hover:bg-muted transition-colors"
                    >
                      <Wallet className="w-4 h-4" /> Wallet
                    </Link>
                    <Link
                      to="/favorites"
                      onClick={() => setUserMenuOpen(false)}
                      className="flex items-center gap-2 px-3 py-2 text-sm text-foreground hover:bg-muted transition-colors"
                    >
                      <Heart className="w-4 h-4" /> Favorites
                    </Link>
                    <Link
                      to="/history"
                      onClick={() => setUserMenuOpen(false)}
                      className="flex items-center gap-2 px-3 py-2 text-sm text-foreground hover:bg-muted transition-colors"
                    >
                      <History className="w-4 h-4" /> Watch History
                    </Link>
                    <div className="border-t border-border my-1" />
                    <button
                      type="button"
                      onClick={handleSignOut}
                      className="flex items-center gap-2 px-3 py-2 text-sm text-red-400 hover:bg-muted transition-colors w-full"
                    >
                      <LogOut className="w-4 h-4" /> Sign Out
                    </button>
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="hidden md:flex items-center gap-2">
              <Link
                to="/login"
                className="px-3 py-1.5 rounded-lg text-sm font-semibold text-foreground hover:bg-muted transition-colors"
              >
                Sign In
              </Link>
              <Link
                to="/register"
                className="px-3 py-1.5 rounded-lg text-sm font-semibold bg-primary text-white hover:bg-red-700 transition-colors"
              >
                Create Account
              </Link>
            </div>
          )}

          {/* Mobile hamburger */}
          <button
            type="button"
            aria-label="Toggle menu"
            onClick={() => setMobileOpen((o) => !o)}
            className="md:hidden w-9 h-9 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile menu */}
      {mobileOpen && (
        <div className="md:hidden border-t border-border bg-card px-4 py-4 flex flex-col gap-2">
          {NAV_LINKS.map((link) =>
            link.to === "/#faq" ? (
              <a
                key={link.to}
                href="/#faq"
                onClick={(e) => {
                  handleNavFaq(e);
                  setMobileOpen(false);
                }}
                className="px-3 py-2 rounded-lg text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
              >
                {link.label}
              </a>
            ) : (
              <NavLink
                key={link.to}
                to={link.to}
                end={link.to === "/"}
                onClick={() => setMobileOpen(false)}
                className={({ isActive }) =>
                  `px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                    isActive
                      ? "text-foreground bg-muted"
                      : "text-muted-foreground hover:text-foreground hover:bg-muted"
                  }`
                }
              >
                {link.label}
              </NavLink>
            ),
          )}
          {isAuthenticated ? (
            <>
              {currentUser?.role === "ADMIN" && (
                <Link
                  to="/admin"
                  onClick={() => setMobileOpen(false)}
                  className="px-3 py-2 rounded-lg text-sm font-medium text-primary hover:bg-muted"
                >
                  Admin Panel
                </Link>
              )}
              <Link
                to="/profile"
                onClick={() => setMobileOpen(false)}
                className="px-3 py-2 rounded-lg text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-muted"
              >
                Profile
              </Link>
              <Link
                to="/wallet"
                onClick={() => setMobileOpen(false)}
                className="px-3 py-2 rounded-lg text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-muted"
              >
                Wallet
              </Link>
              <Link
                to="/favorites"
                onClick={() => setMobileOpen(false)}
                className="px-3 py-2 rounded-lg text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-muted"
              >
                Favorites
              </Link>
              <Link
                to="/history"
                onClick={() => setMobileOpen(false)}
                className="px-3 py-2 rounded-lg text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-muted"
              >
                Watch History
              </Link>
              <button
                type="button"
                onClick={handleSignOut}
                className="px-3 py-2 rounded-lg text-sm font-medium text-red-400 hover:bg-muted text-left"
              >
                Sign Out
              </button>
            </>
          ) : (
            <div className="flex gap-2 pt-1">
              <Link
                to="/login"
                onClick={() => setMobileOpen(false)}
                className="flex-1 px-3 py-2 rounded-lg text-center text-sm font-semibold border border-border text-foreground hover:bg-muted"
              >
                Sign In
              </Link>
              <Link
                to="/register"
                onClick={() => setMobileOpen(false)}
                className="flex-1 px-3 py-2 rounded-lg text-center text-sm font-semibold bg-primary text-white"
              >
                Create Account
              </Link>
            </div>
          )}
        </div>
      )}
    </header>
  );
}

import { useEffect, useState, type FormEvent } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router";
import {
  Crown,
  Eye,
  EyeOff,
  Lock,
  LogIn,
  Mail,
  Shield,
  Sparkles,
  User as UserIcon,
} from "lucide-react";
import { toast } from "sonner";
import Button from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { useAuth } from "@/hooks/useAuth";
import {
  isGoogleOAuthConfigured,
  loadGoogleIdentityScript,
  requestGoogleAccessToken,
} from "@/lib/googleOAuth";
import {
  extractAccountBannedError,
  getErrorMessage,
} from "@/services/apiClient";
import { forgotPasswordApi, resetPasswordApi } from "@/services/authService";

const DEMO_ACCOUNTS = [
  {
    label: "Admin",
    email: "admin@cinevault.vn",
    password: "123456",
    desc: "Full admin panel",
    icon: Shield,
    accent: "text-primary border-primary/25 bg-primary/10 hover:bg-primary/20",
  },
  {
    label: "Premium",
    email: "premium@gmail.com",
    password: "123456",
    desc: "Active Premium",
    icon: Crown,
    accent:
      "text-amber-400 border-amber-500/25 bg-amber-500/10 hover:bg-amber-500/20",
  },
  {
    label: "User",
    email: "user@gmail.com",
    password: "123456",
    desc: "52K VND wallet",
    icon: UserIcon,
    accent:
      "text-emerald-400 border-emerald-500/25 bg-emerald-500/10 hover:bg-emerald-500/20",
  },
] as const;

export function GoogleLogo() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.9-5.5 3.9-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.5 14.6 2.5 12 2.5 6.8 2.5 2.5 6.8 2.5 12s4.3 9.5 9.5 9.5c5.5 0 9.1-3.8 9.1-9.2 0-.6-.1-1.1-.2-1.6H12Z"
      />
      <path
        fill="#34A853"
        d="M3.6 7.4l3.2 2.4C7.7 7.5 9.7 6 12 6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.5 14.6 2.5 12 2.5 8.3 2.5 5.1 4.6 3.6 7.4Z"
      />
      <path
        fill="#FBBC05"
        d="M12 21.5c2.5 0 4.7-.8 6.3-2.3l-2.9-2.4c-.8.6-1.9 1.1-3.4 1.1-3.9 0-5.2-2.6-5.5-3.8l-3.2 2.5c1.6 3 4.8 4.9 8.7 4.9Z"
      />
      <path
        fill="#4285F4"
        d="M21.1 12.3c0-.6-.1-1.1-.2-1.6H12v3.9h5.5c-.3 1.3-1.1 2.4-2.1 3.1l2.9 2.4c1.7-1.6 2.8-4 2.8-7.8Z"
      />
    </svg>
  );
}

export default function LoginPage() {
  const { isAuthenticated, isLoading, login, loginWithGoogle, currentUser } =
    useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const fromPath = (location.state as { from?: string } | null)?.from;

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [resetStep, setResetStep] = useState<"request" | "confirm">("request");
  const [resetEmail, setResetEmail] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [resetNewPassword, setResetNewPassword] = useState("");
  const [resetBusy, setResetBusy] = useState(false);
  const googleConfigured = isGoogleOAuthConfigured();
  const showDemoAccounts = import.meta.env.VITE_SHOW_DEMO_ACCOUNTS === "true";

  useEffect(() => {
    if (googleConfigured) {
      void loadGoogleIdentityScript().catch(() => undefined);
    }
  }, [googleConfigured]);

  if (!isLoading && isAuthenticated) {
    const dest = fromPath ?? (currentUser?.role === "ADMIN" ? "/admin" : "/");
    return <Navigate to={dest} replace />;
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!email.trim() || !password) {
      toast.error("Please enter your email and password");
      return;
    }

    setSubmitting(true);
    try {
      const user = await login(email.trim(), password);
      toast.success(`Welcome back, ${user.name}!`);
      navigate(fromPath ?? (user.role === "ADMIN" ? "/admin" : "/"), {
        replace: true,
      });
    } catch (err) {
      if (extractAccountBannedError(err)) return;
      toast.error(getErrorMessage(err, "Failed to sign in"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGoogleSignIn() {
    setGoogleLoading(true);
    try {
      const accessToken = await requestGoogleAccessToken();
      const user = await loginWithGoogle({ accessToken });
      toast.success(`Signed in as ${user.email}`);
      navigate(fromPath ?? (user.role === "ADMIN" ? "/admin" : "/"), {
        replace: true,
      });
    } catch (err) {
      if (extractAccountBannedError(err)) return;
      toast.error(getErrorMessage(err, "Google sign-in failed"));
    } finally {
      setGoogleLoading(false);
    }
  }

  function fillDemoAccount(demoEmail: string, demoPassword: string) {
    setEmail(demoEmail);
    setPassword(demoPassword);
    toast.info(`Filled ${demoEmail} — click Sign In to continue`);
  }

  async function handleForgotSubmit(e: FormEvent) {
    e.preventDefault();
    if (!resetEmail.trim()) {
      toast.error("Please enter your account email");
      return;
    }
    setResetBusy(true);
    try {
      const res = await forgotPasswordApi(resetEmail.trim());
      toast.success(res.message);
      if (res.devResetToken) {
        setResetToken(res.devResetToken);
        toast.info("Dev mode: reset token auto-filled for testing");
      }
      setResetStep("confirm");
    } catch (err) {
      toast.error(getErrorMessage(err, "Could not request password reset"));
    } finally {
      setResetBusy(false);
    }
  }

  async function handleResetConfirm(e: FormEvent) {
    e.preventDefault();
    if (!resetToken.trim() || resetNewPassword.length < 6) {
      toast.error("Enter a valid reset token and a password of at least 6 characters");
      return;
    }
    setResetBusy(true);
    try {
      const res = await resetPasswordApi({
        token: resetToken.trim(),
        newPassword: resetNewPassword,
      });
      toast.success(res.message);
      if (resetEmail.trim()) setEmail(resetEmail.trim());
      setPassword("");
      setForgotOpen(false);
      setResetStep("request");
      setResetToken("");
      setResetNewPassword("");
    } catch (err) {
      toast.error(getErrorMessage(err, "Could not reset password"));
    } finally {
      setResetBusy(false);
    }
  }

  return (
    <div className="mx-auto flex min-h-[calc(100vh-8rem)] max-w-md flex-col justify-center px-4 py-10">
      <div className="rounded-3xl border border-border bg-card p-7 shadow-2xl sm:p-8">
        <div className="mb-6 text-center">
          <Link to="/" className="inline-block text-2xl font-black tracking-tight">
            <span className="text-primary">Cine</span>
            <span className="text-foreground">Vault</span>
          </Link>
          <h1 className="mt-3 text-2xl font-bold text-foreground">
            Sign in to your account
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Watch free titles, unlock movies, or stream with Premium
          </p>
        </div>

        {googleConfigured && (
          <>
            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={submitting || googleLoading}
              className="flex w-full items-center justify-center gap-2.5 rounded-xl border border-border bg-muted/60 px-4 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-muted disabled:opacity-50"
            >
              <GoogleLogo />
              {googleLoading
                ? "Connecting to Google..."
                : "Continue with Google"}
            </button>

            <div className="my-5 flex items-center gap-3">
              <div className="h-px flex-1 bg-border" />
              <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                or with email
              </span>
              <div className="h-px flex-1 bg-border" />
            </div>
          </>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
              Email or Gmail
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@gmail.com"
                className="w-full rounded-xl border border-border bg-muted py-2.5 pl-10 pr-4 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary/60 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="block text-xs font-semibold text-muted-foreground">
                Password
              </label>
              <button
                type="button"
                onClick={() => {
                  setResetEmail(email);
                  setResetStep("request");
                  setResetToken("");
                  setResetNewPassword("");
                  setForgotOpen(true);
                }}
                className="text-xs font-medium text-primary hover:underline"
              >
                Forgot password?
              </button>
            </div>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl border border-border bg-muted py-2.5 pl-10 pr-10 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary/60 focus:outline-none"
              />
              <button
                type="button"
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword((visible) => !visible)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground transition-colors hover:text-foreground"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          <Button
            type="submit"
            fullWidth
            size="lg"
            loading={submitting}
            disabled={googleLoading}
          >
            <LogIn className="h-4 w-4" />
            Sign In
          </Button>
        </form>

        <p className="mt-5 text-center text-sm text-muted-foreground">
          Don&apos;t have an account?{" "}
          <Link
            to="/register"
            className="font-semibold text-primary hover:underline"
          >
            Create account
          </Link>
        </p>
      </div>

      {/* Compact Demo Accounts helper card (hidden by default; set VITE_SHOW_DEMO_ACCOUNTS=true to show) */}
      {showDemoAccounts && (
        <div className="mt-4 rounded-2xl border border-border bg-card/70 p-4">
          <div className="mb-2.5 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
              <Sparkles className="h-3.5 w-3.5 text-primary" />
              Demo Accounts
            </span>
            <span className="text-[11px] text-muted-foreground">
              Tap to auto-fill (pw: <code className="text-foreground">123456</code>)
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {DEMO_ACCOUNTS.map((demo) => {
              const Icon = demo.icon;
              return (
                <button
                  key={demo.email}
                  type="button"
                  onClick={() => fillDemoAccount(demo.email, demo.password)}
                  className={`flex flex-col items-start rounded-xl border p-2.5 text-left transition-colors ${demo.accent}`}
                >
                  <span className="flex items-center gap-1 text-xs font-bold">
                    <Icon className="h-3.5 w-3.5" />
                    {demo.label}
                  </span>
                  <span className="mt-0.5 w-full truncate text-[10px] opacity-80">
                    {demo.desc}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
      {/* Forgot / Reset Password modal */}
      <Modal
        open={forgotOpen}
        onClose={() => !resetBusy && setForgotOpen(false)}
        title={
          resetStep === "request" ? "Forgot Password" : "Set a New Password"
        }
        size="sm"
      >
        {resetStep === "request" ? (
          <form onSubmit={handleForgotSubmit} className="space-y-4">
            <p className="text-xs text-muted-foreground leading-relaxed">
              Enter the email address associated with your CineVault account to
              receive a 15-minute single-use password reset token.
            </p>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
                Account Email
              </label>
              <input
                type="email"
                value={resetEmail}
                onChange={(e) => setResetEmail(e.target.value)}
                placeholder="you@gmail.com"
                className="w-full rounded-xl border border-border bg-muted px-3.5 py-2.5 text-sm text-foreground focus:border-primary/60 focus:outline-none"
              />
            </div>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="ghost"
                fullWidth
                onClick={() => setForgotOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" fullWidth loading={resetBusy}>
                Send Reset Token
              </Button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleResetConfirm} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
                Reset Token
              </label>
              <input
                type="text"
                value={resetToken}
                onChange={(e) => setResetToken(e.target.value)}
                placeholder="Paste your reset token"
                className="w-full rounded-xl border border-border bg-muted px-3.5 py-2 text-xs font-mono text-foreground focus:border-primary/60 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
                New Password (min 6 characters)
              </label>
              <input
                type="password"
                autoComplete="new-password"
                value={resetNewPassword}
                onChange={(e) => setResetNewPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl border border-border bg-muted px-3.5 py-2.5 text-sm text-foreground focus:border-primary/60 focus:outline-none"
              />
            </div>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="ghost"
                fullWidth
                onClick={() => setResetStep("request")}
              >
                Back
              </Button>
              <Button type="submit" fullWidth loading={resetBusy}>
                Reset Password
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

import { useEffect, useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate } from "react-router";
import {
  Eye,
  EyeOff,
  Lock,
  Mail,
  User as UserIcon,
  UserPlus,
} from "lucide-react";
import { toast } from "sonner";
import Button from "@/components/ui/Button";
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
import { GoogleLogo } from "./LoginPage";

export default function RegisterPage() {
  const { isAuthenticated, isLoading, register, loginWithGoogle } = useAuth();
  const navigate = useNavigate();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const googleConfigured = isGoogleOAuthConfigured();

  useEffect(() => {
    if (googleConfigured) {
      void loadGoogleIdentityScript().catch(() => undefined);
    }
  }, [googleConfigured]);

  if (!isLoading && isAuthenticated) {
    return <Navigate to="/" replace />;
  }

  function appendGmailDomain() {
    const trimmed = email.trim();
    if (!trimmed) {
      setEmail("@gmail.com");
      return;
    }
    const localPart = trimmed.split("@")[0];
    setEmail(`${localPart}@gmail.com`);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();

    if (cleanName.length < 2) {
      toast.error("Name must be at least 2 characters");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      toast.error("Please enter a valid Gmail or email address");
      return;
    }
    if (password.length < 6) {
      toast.error("Password must be at least 6 characters");
      return;
    }
    if (password !== confirmPassword) {
      toast.error("Passwords do not match");
      return;
    }

    setSubmitting(true);
    try {
      const user = await register(cleanName, cleanEmail, password);
      toast.success(`Welcome to CineVault, ${user.name}!`);
      navigate("/", { replace: true });
    } catch (err) {
      toast.error(getErrorMessage(err, "Registration failed"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGoogleRegister() {
    setGoogleLoading(true);
    try {
      const accessToken = await requestGoogleAccessToken();
      const user = await loginWithGoogle({ accessToken });
      toast.success(`Signed in with Gmail as ${user.email}`);
      navigate("/", { replace: true });
    } catch (err) {
      if (extractAccountBannedError(err)) return;
      toast.error(getErrorMessage(err, "Google sign-up failed"));
    } finally {
      setGoogleLoading(false);
    }
  }

  const showGmailHelper = email.trim().length > 0 && !email.includes("@");

  return (
    <div className="mx-auto flex min-h-[calc(100vh-8rem)] max-w-md flex-col justify-center px-4 py-10">
      <div className="rounded-3xl border border-border bg-card p-7 shadow-2xl sm:p-8">
        <div className="mb-6 text-center">
          <Link to="/" className="inline-block text-2xl font-black tracking-tight">
            <span className="text-primary">Cine</span>
            <span className="text-foreground">Vault</span>
          </Link>
          <h1 className="mt-3 text-2xl font-bold text-foreground">
            Create your account
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Register with your Gmail account to start streaming
          </p>
        </div>

        {googleConfigured && (
          <>
            <button
              type="button"
              onClick={handleGoogleRegister}
              disabled={submitting || googleLoading}
              className="flex w-full items-center justify-center gap-2.5 rounded-xl border border-border bg-muted/60 px-4 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-muted disabled:opacity-50"
            >
              <GoogleLogo />
              {googleLoading
                ? "Connecting to Google..."
                : "Sign up with Google"}
            </button>

            <div className="my-5 flex items-center gap-3">
              <div className="h-px flex-1 bg-border" />
              <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                or register with Gmail
              </span>
              <div className="h-px flex-1 bg-border" />
            </div>
          </>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
              Full Name
            </label>
            <div className="relative">
              <UserIcon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                autoComplete="name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Nguyen Van A"
                className="w-full rounded-xl border border-border bg-muted py-2.5 pl-10 pr-4 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary/60 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-xs font-semibold text-muted-foreground">
                Gmail Address
              </label>
              {showGmailHelper && (
                <button
                  type="button"
                  onClick={appendGmailDomain}
                  className="text-[11px] font-semibold text-primary hover:underline"
                >
                  Use {email.trim()}@gmail.com
                </button>
              )}
            </div>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="yourname@gmail.com"
                className="w-full rounded-xl border border-border bg-muted py-2.5 pl-10 pr-4 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary/60 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
              Password
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="At least 6 characters"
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

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
              Confirm Password
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                placeholder="Repeat your password"
                className="w-full rounded-xl border border-border bg-muted py-2.5 pl-10 pr-4 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary/60 focus:outline-none"
              />
            </div>
          </div>

          <Button
            type="submit"
            fullWidth
            size="lg"
            loading={submitting}
            disabled={googleLoading}
          >
            <UserPlus className="h-4 w-4" />
            Create Account
          </Button>
        </form>

        <p className="mt-5 text-center text-sm text-muted-foreground">
          Already have an account?{" "}
          <Link
            to="/login"
            className="font-semibold text-primary hover:underline"
          >
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}

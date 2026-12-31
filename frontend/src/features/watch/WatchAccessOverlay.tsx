import { useNavigate } from "react-router";
import { Crown, Lock, Play, Plus } from "lucide-react";
import Button from "@/components/ui/Button";
import { formatVND } from "@/lib/format";
import type { ResolvedContent } from "./watchTypes";
import { formatDurationHours } from "./watchUtils";

interface WatchAccessOverlayProps {
  content: ResolvedContent;
  requiresSignIn: boolean;
  isAuthenticated: boolean;
  onUnlock: () => void;
}

export default function WatchAccessOverlay({
  content,
  requiresSignIn,
  isAuthenticated,
  onUnlock,
}: WatchAccessOverlayProps) {
  const navigate = useNavigate();
  const durationLabel = formatDurationHours(content.unlockDurationHours);

  if (requiresSignIn) {
    return (
      <div className="absolute inset-0 flex items-center justify-center p-6">
        <div className="max-w-md text-center">
          <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full border border-white/15 bg-black/40 backdrop-blur-md">
            <Play className="ml-0.5 h-7 w-7 text-primary" />
          </div>
          <p className="mb-2 text-xs font-bold uppercase tracking-[0.18em] text-primary">
            {content.accessMode === "FREE"
              ? "Free to watch · Account required"
              : "Members only"}
          </p>
          <h1 className="mb-2 text-2xl font-bold md:text-3xl">
            {content.title}
          </h1>
          <p className="mx-auto mb-6 max-w-sm text-sm leading-relaxed text-white/65">
            {content.accessMode === "FREE"
              ? "Sign in or create a free CineVault account to watch this title and save your watch progress."
              : `Sign in to unlock this title for ${formatVND(content.resolvedPrice)} or watch with Premium.`}
          </p>
          <div className="flex flex-col justify-center gap-3 sm:flex-row">
            <Button
              onClick={() =>
                navigate("/login", {
                  state: { from: window.location.pathname },
                })
              }
              size="lg"
            >
              Sign In to Watch
            </Button>
            <Button
              onClick={() =>
                navigate("/register", {
                  state: { from: window.location.pathname },
                })
              }
              variant="secondary"
              size="lg"
            >
              Create Free Account
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="absolute inset-0 flex items-center justify-center p-6">
      <div className="max-w-md text-center">
        <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full border border-white/15 bg-black/40 backdrop-blur-md">
          <Lock className="h-7 w-7 text-primary" />
        </div>
        <p className="mb-2 text-xs font-bold uppercase tracking-[0.18em] text-primary">
          Premium title
        </p>
        <h1 className="mb-2 text-2xl font-bold md:text-3xl">{content.title}</h1>
        <p className="mx-auto mb-6 max-w-sm text-sm leading-relaxed text-white/60">
          Unlock this title for {formatVND(content.resolvedPrice)} and enjoy
          uninterrupted access for {durationLabel}.
        </p>
        <div className="flex flex-col justify-center gap-3 sm:flex-row">
          <Button onClick={onUnlock} size="lg">
            <Lock className="h-4 w-4" />
            Unlock now
          </Button>
          <Button
            onClick={() => navigate("/subscription")}
            variant="secondary"
            size="lg"
          >
            <Crown className="h-4 w-4 text-amber-400" />
            Get Premium
          </Button>
        </div>
        {isAuthenticated && (
          <button
            type="button"
            onClick={() => navigate("/wallet")}
            className="mt-4 inline-flex items-center gap-1.5 text-xs font-medium text-white/60 transition-colors hover:text-white"
          >
            <Plus className="h-3.5 w-3.5" />
            Add wallet funds
          </button>
        )}
      </div>
    </div>
  );
}

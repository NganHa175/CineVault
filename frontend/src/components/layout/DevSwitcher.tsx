import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import type { MockUserState } from "@/types";

const DEV_STATES: { label: string; value: MockUserState }[] = [
  { label: "Guest", value: "GUEST" },
  { label: "User (Normal)", value: "USER" },
  { label: "User (Premium)", value: "PREMIUM" },
  { label: "Admin", value: "ADMIN" },
];

/**
 * Cong cu dev: doi nhanh trang thai mock user (spec muc 2).
 * Tu dong an trong production build (import.meta.env.DEV).
 */
export default function DevSwitcher() {
  const { mockState, setMockState } = useAuth();
  const [devMenuOpen, setDevMenuOpen] = useState(false);

  if (!import.meta.env.DEV) return null;

  return (
    <div className="fixed bottom-4 left-4 z-50">
      <div className="relative">
        <button onClick={() => setDevMenuOpen((o) => !o)} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-card border border-border shadow-lg text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors">
          Dev: {mockState}
          <ChevronDown className="w-3 h-3" />
        </button>
        {devMenuOpen && (
          <div className="absolute bottom-full mb-2 left-0 w-44 rounded-xl bg-card border border-border shadow-2xl py-1">
            {DEV_STATES.map((s) => (
              <button key={s.value} onClick={() => { setMockState(s.value); setDevMenuOpen(false); }}
                className={`flex items-center gap-2 w-full px-3 py-2 text-xs font-medium transition-colors ${mockState === s.value ? "text-primary" : "text-foreground hover:bg-muted"}`}>
                {mockState === s.value && <span className="w-1.5 h-1.5 rounded-full bg-primary" />}
                {s.label}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
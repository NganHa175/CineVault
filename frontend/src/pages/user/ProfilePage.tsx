import { useState } from "react";
import { User, Mail, Shield, Clock, Edit, Check, X } from "lucide-react";
import { Link } from "react-router";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { PremiumBadge } from "@/components/ui/Badge";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { getErrorMessage } from "@/services/apiClient";
import { updateProfileApi } from "@/services/authService";

export default function ProfilePage() {
  const { currentUser, isAuthenticated, hasPremium, refreshUser } = useAuth();
  const [editing, setEditing] = useState(false);
  const [nameInput, setNameInput] = useState("");
  const [saving, setSaving] = useState(false);

  if (!isAuthenticated || !currentUser) {
    return (
      <div className="max-w-xl mx-auto px-4 py-20 text-center">
        <h1 className="text-2xl font-bold text-foreground mb-4">
          Sign in to view your Profile
        </h1>
      </div>
    );
  }

  function startEdit() {
    setNameInput(currentUser!.name);
    setEditing(true);
  }

  async function saveName() {
    const clean = nameInput.trim();
    if (clean.length < 2) {
      toast.error("Name must be at least 2 characters");
      return;
    }
    setSaving(true);
    try {
      await updateProfileApi({ name: clean });
      await refreshUser();
      toast.success("Profile updated");
      setEditing(false);
    } catch (err) {
      toast.error(getErrorMessage(err, "Could not update profile"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="max-w-2xl mx-auto px-4 md:px-8 py-8">
      <h1 className="text-2xl md:text-3xl font-bold text-foreground mb-8">
        My Profile
      </h1>

      {/* Avatar card */}
      <div className="rounded-2xl border border-border bg-card p-8 mb-6 flex flex-col items-center text-center">
        {currentUser.avatar ? (
          <img
            src={currentUser.avatar}
            alt={currentUser.name}
            className="w-20 h-20 rounded-full object-cover border-2 border-primary/30 mb-4"
          />
        ) : (
          <div className="w-20 h-20 rounded-full bg-primary/20 border-2 border-primary/30 flex items-center justify-center mb-4">
            <span className="text-3xl font-black text-primary">
              {currentUser.name[0]}
            </span>
          </div>
        )}

        {editing ? (
          <div className="flex items-center gap-2 mb-2">
            <input
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              className="rounded-xl border border-border bg-muted px-3 py-1.5 text-sm font-semibold text-foreground focus:border-primary/60 focus:outline-none"
            />
            <button
              type="button"
              disabled={saving}
              onClick={saveName}
              className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-white hover:bg-red-700"
            >
              <Check className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="flex h-8 w-8 items-center justify-center rounded-lg bg-muted text-muted-foreground hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2 mb-1">
            <h2 className="text-xl font-bold text-foreground">
              {currentUser.name}
            </h2>
            <button
              type="button"
              onClick={startEdit}
              title="Edit name"
              className="text-muted-foreground hover:text-foreground transition-colors"
            >
              <Edit className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <p className="text-muted-foreground text-sm mb-3">
          {currentUser.email}
        </p>
        <div className="flex items-center gap-2">
          {hasPremium && <PremiumBadge />}
          <StatusBadge
            variant={
              currentUser.accountStatus === "ACTIVE" ? "success" : "danger"
            }
          >
            {currentUser.accountStatus}
          </StatusBadge>
        </div>
      </div>

      {/* Info grid */}
      <div className="grid sm:grid-cols-2 gap-4 mb-6">
        {[
          { icon: User, label: "Full Name", value: currentUser.name },
          { icon: Mail, label: "Email", value: currentUser.email },
          { icon: Shield, label: "Role", value: currentUser.role },
          {
            icon: Clock,
            label: "Member Since",
            value: new Date(currentUser.createdAt).toLocaleDateString(),
          },
        ].map(({ icon: Icon, label, value }) => (
          <div
            key={label}
            className="p-4 rounded-2xl border border-border bg-card"
          >
            <div className="flex items-center gap-2 mb-1">
              <Icon className="w-4 h-4 text-muted-foreground" />
              <span className="text-xs text-muted-foreground">{label}</span>
            </div>
            <p className="text-foreground font-medium text-sm">{value}</p>
          </div>
        ))}
      </div>

      {/* Quick links */}
      <div className="rounded-2xl border border-border bg-card p-4">
        <h3 className="text-sm font-semibold text-foreground mb-3">
          Quick Links
        </h3>
        <div className="grid grid-cols-2 gap-2">
          {[
            { label: "My Wallet", href: "/wallet" },
            { label: "Favorites", href: "/favorites" },
            { label: "Watch History", href: "/history" },
            { label: "Premium", href: "/subscription" },
          ].map(({ label, href }) => (
            <Link
              key={href}
              to={href}
              className="px-3 py-2 rounded-xl bg-muted text-sm font-medium text-foreground hover:bg-muted/70 transition-colors text-center"
            >
              {label}
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}

import { useState } from "react";
import { Link, NavLink, Outlet, useNavigate } from "react-router";
import { ChevronLeft, ChevronRight, Home, Menu, X, LogOut } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { Toaster, toast } from "sonner";
import { SidebarNav } from "@/components/layout/SidebarNav";

export default function AdminLayout() {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const { currentUser, logout } = useAuth();
  const navigate = useNavigate();

  function handleSignOut() {
    logout();
    toast.success("Signed out");
    navigate("/login");
  }

  const sidebar = (
    <aside
      className={`flex flex-col h-full bg-card border-r border-border transition-all duration-300 ${
        collapsed ? "w-16" : "w-56"
      }`}
    >
      <div className="flex items-center justify-between p-4 border-b border-border min-h-[65px]">
        {!collapsed && (
          <Link to="/admin" className="text-lg font-black">
            <span className="text-primary">Cine</span>
            <span className="text-foreground">Vault</span>
            <span className="text-xs font-medium text-muted-foreground ml-1.5">
              Admin
            </span>
          </Link>
        )}
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          className="w-8 h-8 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
        >
          {collapsed ? (
            <ChevronRight className="w-4 h-4" />
          ) : (
            <ChevronLeft className="w-4 h-4" />
          )}
        </button>
      </div>

      <SidebarNav collapsed={collapsed} />

      <div className="p-3 border-t border-border space-y-1">
        <NavLink
          to="/"
          className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
        >
          <Home className="w-4 h-4 flex-shrink-0" />
          {!collapsed && <span>Back to CineVault</span>}
        </NavLink>
        {currentUser && (
          <button
            type="button"
            onClick={handleSignOut}
            className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-red-400 hover:bg-muted transition-colors w-full"
          >
            <LogOut className="w-4 h-4 flex-shrink-0" />
            {!collapsed && <span>Sign Out</span>}
          </button>
        )}
      </div>
    </aside>
  );

  return (
    <div className="min-h-screen bg-background font-[Manrope,sans-serif] flex flex-col">
      <Toaster position="top-right" theme="dark" richColors />

      {/* Mobile top bar */}
      <header className="md:hidden sticky top-0 z-40 h-14 flex items-center justify-between px-4 border-b border-border bg-background/90 backdrop-blur-md">
        <Link to="/admin" className="text-lg font-black">
          <span className="text-primary">Cine</span>
          <span className="text-foreground">Vault</span>
          <span className="text-xs text-muted-foreground ml-1">Admin</span>
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen((o) => !o)}
          className="w-9 h-9 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted"
        >
          {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </header>

      <div className="flex flex-1 min-h-0">
        {/* Desktop sidebar */}
        <div className="hidden md:flex flex-shrink-0">{sidebar}</div>

        {/* Mobile drawer */}
        {mobileOpen && (
          <div className="md:hidden fixed inset-0 z-50 flex">
            <div className="w-56 bg-card border-r border-border flex flex-col">
              <div className="flex items-center justify-between p-4 border-b border-border">
                <span className="font-black text-lg">
                  <span className="text-primary">Cine</span>
                  <span className="text-foreground">Vault</span>
                </span>
                <button type="button" onClick={() => setMobileOpen(false)}>
                  <X className="w-5 h-5 text-muted-foreground" />
                </button>
              </div>
              <SidebarNav onNavigate={() => setMobileOpen(false)} />
            </div>
            <div
              className="flex-1 bg-black/50"
              onClick={() => setMobileOpen(false)}
            />
          </div>
        )}

        {/* Main content */}
        <div className="flex-1 min-w-0 overflow-auto">
          <header className="h-[65px] border-b border-border px-6 flex items-center justify-end gap-3">
            {currentUser && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <div className="w-7 h-7 rounded-full bg-primary/20 border border-primary/30 flex items-center justify-center">
                  <span className="text-primary text-xs font-bold">
                    {currentUser.name[0]}
                  </span>
                </div>
                <span className="font-medium text-foreground">
                  {currentUser.name}
                </span>
                <span className="text-xs px-2 py-0.5 rounded-full bg-primary/15 text-primary border border-primary/20">
                  Admin
                </span>
              </div>
            )}
          </header>

          <div className="p-6">
            <Outlet />
          </div>
        </div>
      </div>
    </div>
  );
}

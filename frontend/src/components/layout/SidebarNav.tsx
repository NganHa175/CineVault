import { NavLink } from "react-router";
import { LayoutDashboard, Film, Upload, DollarSign, Users, Receipt } from "lucide-react";

const ADMIN_NAV = [
  { label: "Dashboard", to: "/admin", icon: LayoutDashboard, end: true },
  { label: "Content", to: "/admin/content", icon: Film },
  { label: "Upload Content", to: "/admin/upload", icon: Upload },
  { label: "Pricing", to: "/admin/pricing", icon: DollarSign },
  { label: "Users", to: "/admin/users", icon: Users },
  { label: "Transactions", to: "/admin/transactions", icon: Receipt },
];

interface SidebarNavProps {
  collapsed?: boolean;
  onNavigate?: () => void;
}

/**
 * Danh sach nav admin dung chung cho sidebar desktop va drawer mobile
 * (truoc day AdminLayout copy-paste markup nay 2 lan).
 */
export function SidebarNav({ collapsed = false, onNavigate }: SidebarNavProps) {
  return (
    <nav className="flex-1 p-3 space-y-1">
      {ADMIN_NAV.map(({ label, to, icon: Icon, end }) => (
        <NavLink key={to} to={to} end={end} onClick={onNavigate}
          className={({ isActive }) => `flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 ${isActive ? "bg-primary/15 text-primary border border-primary/20" : "text-muted-foreground hover:text-foreground hover:bg-muted"} ${collapsed ? "justify-center" : ""}`}>
          <Icon className="w-4 h-4 flex-shrink-0" />
          {!collapsed && <span>{label}</span>}
        </NavLink>
      ))}
    </nav>
  );
}
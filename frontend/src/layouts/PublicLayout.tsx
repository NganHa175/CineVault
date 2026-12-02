import { useState, useEffect } from "react";
import { Outlet, useLocation } from "react-router";
import { Toaster } from "sonner";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import DevSwitcher from "@/components/layout/DevSwitcher";

/** Layout cong cong: Navbar + noi dung trang (Outlet) + Footer + DevSwitcher. */
export default function PublicLayout() {
  const [isDark, setIsDark] = useState(true);
  const location = useLocation();

  useEffect(() => {
    document.documentElement.classList.toggle("dark", isDark);
  }, [isDark]);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [location.pathname]);

  return (
    <div className="min-h-screen bg-background font-[Manrope,sans-serif]">
      <Toaster position="top-right" theme={isDark ? "dark" : "light"} richColors />

      <Navbar isDark={isDark} onToggleDark={() => setIsDark((d) => !d)} />

      <main>
        <Outlet />
      </main>

      <Footer />

      <DevSwitcher />
    </div>
  );
}
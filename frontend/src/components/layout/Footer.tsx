import { Link, useLocation, useNavigate } from "react-router";
import { Mail } from "lucide-react";

type FooterLink =
  | { label: string; to: string; kind?: "route" }
  | { label: string; href: string; kind: "external" };

const FOOTER_COLS: { title: string; links: FooterLink[] }[] = [
  {
    title: "Explore",
    links: [
      { label: "Home", to: "/" },
      { label: "Leaderboard", to: "/leaderboard" },
      { label: "Movies", to: "/movies" },
      { label: "TV Series", to: "/series" },
    ],
  },
  {
    title: "Browse",
    links: [
      { label: "Action", to: "/movies?genre=Action" },
      { label: "Sci-Fi", to: "/movies?genre=SciFi" },
      { label: "Drama", to: "/movies?genre=Drama" },
      { label: "Search Catalog", to: "/search" },
    ],
  },
  {
    title: "Account",
    links: [
      { label: "Wallet", to: "/wallet" },
      { label: "Favorites", to: "/favorites" },
      { label: "Watch History", to: "/history" },
      { label: "Premium", to: "/subscription" },
    ],
  },
  {
    title: "Support",
    links: [
      { label: "FAQ", to: "/#faq" },
      { label: "Profile & Security", to: "/profile" },
      { label: "Contact Support", href: "mailto:support@cinevault.vn", kind: "external" },
    ],
  },
];

/** Public footer with real internal navigation routes & support contact. */
export default function Footer() {
  const location = useLocation();
  const navigate = useNavigate();

  function handleFaqClick(e: React.MouseEvent<HTMLAnchorElement>) {
    e.preventDefault();
    if (location.pathname === "/") {
      document.getElementById("faq")?.scrollIntoView({ behavior: "smooth" });
      return;
    }
    navigate("/#faq");
  }

  return (
    <footer className="border-t border-border bg-card mt-16">
      <div className="max-w-7xl mx-auto px-4 md:px-8 py-12">
        <div className="grid grid-cols-2 md:grid-cols-5 gap-8 mb-8">
          <div className="col-span-2 md:col-span-1">
            <Link to="/" className="inline-block text-xl font-black mb-3">
              <span className="text-primary">Cine</span>
              <span className="text-foreground">Vault</span>
            </Link>
            <p className="text-muted-foreground text-xs leading-relaxed">
              Your next story starts here. Stream free titles, rent movies &amp; episodes, or go Premium.
            </p>
            <a
              href="mailto:support@cinevault.vn"
              className="mt-4 inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
            >
              <Mail className="h-3.5 w-3.5 text-primary" />
              support@cinevault.vn
            </a>
          </div>
          {FOOTER_COLS.map((col) => (
            <div key={col.title}>
              <p className="text-foreground font-semibold text-sm mb-3">
                {col.title}
              </p>
              <ul className="space-y-2">
                {col.links.map((item) => (
                  <li key={item.label}>
                    {item.kind === "external" ? (
                      <a
                        href={item.href}
                        className="text-muted-foreground text-xs hover:text-foreground transition-colors"
                      >
                        {item.label}
                      </a>
                    ) : item.to === "/#faq" ? (
                      <a
                        href="/#faq"
                        onClick={handleFaqClick}
                        className="text-muted-foreground text-xs hover:text-foreground transition-colors"
                      >
                        {item.label}
                      </a>
                    ) : (
                      <Link
                        to={item.to}
                        className="text-muted-foreground text-xs hover:text-foreground transition-colors"
                      >
                        {item.label}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="border-t border-border pt-6 flex flex-col md:flex-row items-center justify-between gap-4 text-xs text-muted-foreground">
          <span>{"\u00A9"} 2026 CineVault. All rights reserved.</span>
          <div className="flex items-center gap-4">
            <a
              href="/#faq"
              onClick={handleFaqClick}
              className="hover:text-foreground transition-colors"
            >
              Help &amp; FAQ
            </a>
            <a
              href="mailto:support@cinevault.vn"
              className="hover:text-foreground transition-colors"
            >
              support@cinevault.vn
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
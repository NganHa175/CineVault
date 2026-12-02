const FOOTER_COLS = [
  { title: "Home", links: ["Categories", "Trending", "Popular", "New Releases"] },
  { title: "Movies", links: ["Genres", "Recently Added", "Recommended"] },
  { title: "TV Series", links: ["Genres", "Seasons", "New Episodes"] },
  { title: "Account", links: ["Wallet", "Favorites", "Watch History", "Premium"] },
  { title: "Support", links: ["FAQ", "Contact", "Terms of Use", "Privacy Policy"] },
];

/** Footer cong cong: logo, cot link, social, copyright. Tach tu PublicLayout. */
export default function Footer() {
  return (
    <footer className="border-t border-border bg-card mt-16">
      <div className="max-w-7xl mx-auto px-4 md:px-8 py-12">
        <div className="grid grid-cols-2 md:grid-cols-5 gap-8 mb-8">
          <div className="col-span-2 md:col-span-1">
            <p className="text-xl font-black mb-3">
              <span className="text-primary">Cine</span>
              <span className="text-foreground">Vault</span>
            </p>
            <p className="text-muted-foreground text-xs leading-relaxed">Your next story starts here.</p>
            <div className="flex gap-3 mt-4">
              {[{ icon: "F", label: "Facebook" }, { icon: "T", label: "Twitter" }, { icon: "I", label: "Instagram" }].map((s) => (
                <button key={s.label} aria-label={s.label} className="w-8 h-8 rounded-full bg-muted border border-border flex items-center justify-center text-muted-foreground hover:text-foreground hover:border-primary/50 transition-colors text-xs font-bold">
                  {s.icon}
                </button>
              ))}
            </div>
          </div>
          {FOOTER_COLS.map((col) => (
            <div key={col.title}>
              <p className="text-foreground font-semibold text-sm mb-3">{col.title}</p>
              <ul className="space-y-2">
                {col.links.map((l) => (
                  <li key={l}><a href="#" className="text-muted-foreground text-xs hover:text-foreground transition-colors">{l}</a></li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="border-t border-border pt-6 flex flex-col md:flex-row items-center justify-between gap-4 text-xs text-muted-foreground">
          <span>{"\u00A9"} 2026 CineVault. All rights reserved.</span>
          <div className="flex gap-4">
            {["Terms of Use", "Privacy Policy", "Cookie Policy"].map((t) => (
              <a key={t} href="#" className="hover:text-foreground transition-colors">{t}</a>
            ))}
          </div>
        </div>
      </div>
    </footer>
  );
}
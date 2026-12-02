import { Link } from "react-router";
import { Film, Home, Search } from "lucide-react";

/** 404: catch-all cua nhanh public - phong style cinematic giong cac trang khac. */
export default function NotFoundPage() {
  return (
    <div className="max-w-xl mx-auto px-4 py-24 text-center flex flex-col items-center gap-4">
      <div className="w-16 h-16 rounded-full bg-primary/15 border border-primary/30 flex items-center justify-center">
        <Film className="w-8 h-8 text-primary" />
      </div>
      <h1 className="text-3xl md:text-4xl font-black text-foreground">404 - Page not found</h1>
      <p className="text-muted-foreground text-sm max-w-sm">
        The page you are looking for does not exist or has been moved.
      </p>
      <div className="flex gap-3 mt-2">
        <Link to="/" className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary text-white text-sm font-semibold hover:bg-red-700 transition-colors">
          <Home className="w-4 h-4" /> Back Home
        </Link>
        <Link to="/search" className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-muted border border-border text-foreground text-sm font-semibold hover:bg-muted/70 transition-colors">
          <Search className="w-4 h-4" /> Search movies
        </Link>
      </div>
    </div>
  );
}
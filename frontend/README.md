# CineVault Frontend

Web xem phim CineVault: trang public, kho nguoi dung (Wallet/Premium) va admin dashboard trong mot app React + TypeScript + Vite + Tailwind CSS v4.

Hien tai du lieu lai o mock (thu muc `src/mocks`); tang `src/services` da chuan async va san sang noi backend Express + Prisma o `../backend`.

## Lenh

| Lenh | Tac dong |
|---|---|
| `npm install` | Cai dependencies |
| `npm run dev` | Dev server (http://localhost:5173) |
| `npm run build` | Type-check (strict) + build production |
| `npm run lint` | ESLint |
| `npm run preview` | Xem ban build |

## Cau truc thu muc

```
src/
  app/            App.tsx, providers.tsx (QueryClient + Auth), routes.tsx (React Router)
  components/
    layout/       Navbar, Footer, DevSwitcher, SidebarNav, ErrorBoundary
    routing/     RequireAuth, RequireAdmin (route guards)
    ui/           Button, Badge, Modal/ConfirmDialog, Select, SearchInput,
                  StatusBadge, Skeleton/MovieCardSkeleton/EmptyState
  features/       Component theo domain: home (PosterMosaic...), movies (MovieCard, UnlockModal...)
  layouts/        PublicLayout, AdminLayout
  pages/
    public/       Home, Movies, Series, Search, chi tiet phim/series, 404
    user/         Watch, Wallet, Subscription, Favorites, History, Profile
    admin/        Dashboard, Content, Pricing, Users, Transactions, Movie/Season Editor
  services/       apiClient (axios) + authService, movieService, walletService,
                  purchaseService, subscriptionService, adminService,
                  recommendationService, collectionService (async mock)
  mocks/          movies, users, wallet, pricing, collections, homeData, images
  hooks/          useAuth (auth context mock + role)
  types/          Interface dung chung
  styles/         index.css -> fonts.css + tailwind.css + theme.css
```

## Dev Switcher (mock login)

Khi chay `npm run dev`, mot cong cu o goc duoi ben trai cho doi nhanh trang thai user:
Guest / User / Premium / Admin. Production build tu dong an cong cu nay.

Cac route trong `/admin` va cac trang user deu co guard tuong ung (`RequireAdmin`, `RequireAuth`).

## Bien moi truong

Copy `.env.example` thanh `.env` roi dat:

- `VITE_API_URL`: base URL cua backend (mac dinh `http://localhost:3000`).

## Convention

- TypeScript strict, alias `@/*` cho `src/*`.
- UI components dung `cn()` tu `lib/utils`; tien te hien qua `formatVND()` tu `lib/format`.
- Trang moi: them vao `pages/<vung>` va dang ky trong `app/routes.tsx`;
  route can dang nhap boc trong `<RequireAuth />`, admin boc `<RequireAdmin />`.
- Du lieu mock them vao `mocks/` theo domain va truy cap qua `services/` tuong ung.
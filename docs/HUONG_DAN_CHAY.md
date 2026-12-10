# 🎬 CineVault — Hướng dẫn chạy dự án

## 1. Kiến trúc dự án

| Thư mục | Vai trò | Công nghệ |
|---|---|---|
| `frontend/` | Giao diện người dùng & trang quản trị | React 19 + TypeScript + Vite 8 + Tailwind CSS v4 + React Router 7 + TanStack Query |
| `backend/` | REST API + xác thực JWT / Google OAuth + Database | Express 5 + TypeScript + Prisma ORM + PostgreSQL + Zod |
| `docs/` | Tài liệu hướng dẫn & đặc tả | — |

## 2. Chuẩn bị môi trường

- **Node.js 22+** (máy hiện tại v24 — OK) và **PostgreSQL** chạy tại `localhost:5432`.
- Nếu PowerShell chặn chạy `npm.ps1`, dùng `npm.cmd ...` hoặc chạy 1 lần:
  ```powershell
  Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser
  ```

## 3. Khởi chạy Backend & Seed tài khoản mẫu

1. Cấu hình `backend/.env`:
   ```env
   DATABASE_URL="postgresql://postgres:789654@localhost:5432/cinevault?schema=public"
   PORT=3000
   CLIENT_URL=http://localhost:5173
   JWT_SECRET=cinevault_jwt_dev_secret_2026
   GOOGLE_CLIENT_ID=""
   ```
2. Đồng bộ schema, seed dữ liệu & chạy server:
   ```cmd
   cd backend
   npm install
   npx prisma db push
   npm run seed
   npm run dev
   ```
   Backend chạy tại: **http://localhost:3000** (kiểm tra nhanh: `http://localhost:3000/health`).

## 4. Khởi chạy Frontend

1. (Tuỳ chọn) Tạo `frontend/.env` nếu dùng Google OAuth thật:
   ```env
   VITE_API_URL=http://localhost:3000/api
   VITE_GOOGLE_CLIENT_ID=your_google_oauth_client_id.apps.googleusercontent.com
   ```
2. Chạy dev server:
   ```cmd
   cd frontend
   npm install
   npm run dev
   ```
   Mở trình duyệt tại: **http://localhost:5173**

## 5. Tài khoản mẫu (Demo Accounts)

Nút Dev Role Switcher đã được gỡ bỏ và thay bằng xác thực JWT + Google/Gmail thực tế tại `/login` và `/register` (trên màn hình `/login` có thẻ **Demo Accounts** để điền nhanh 1 chạm):

| Vai trò | Email | Mật khẩu | Ghi chú |
|---|---|---|---|
| **Admin** | `admin@cinevault.vn` | `123456` | Toàn quyền `/admin` (Dashboard, Content, Upload Movie, Pricing, Users, Transactions) |
| **Premium User** | `premium@gmail.com` | `123456` | Gói Premium đang hoạt động, xem toàn bộ phim khóa, ví `120.000 VND` |
| **Standard User** | `user@gmail.com` | `123456` | Ví `52.000 VND`, có sẵn phim đã mở khóa, lịch sử xem & danh sách yêu thích |
| **Locked User** | `locked@gmail.com` | `123456` | Tài khoản bị khóa (dùng để kiểm thử chặn đăng nhập & mở khóa ở Admin Users) |

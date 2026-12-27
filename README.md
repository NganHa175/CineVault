# CineVault

Nền tảng xem phim trực tuyến (movie & series streaming) gồm giao diện người dùng, trang quản trị nội dung/upload video dung lượng lớn (hỗ trợ chia khúc 10 MB, lưu trữ S3/local, phát HTTP Range 206) và hệ thống ví/mở khóa phim.

## 1. Cấu trúc dự án

| Thư mục / Tệp | Vai trò | Công nghệ chính |
|---|---|---|
| `frontend/` | Giao diện người dùng & trang quản trị Admin | React 19, TypeScript, Vite 8, Tailwind CSS v4, React Router 7, TanStack Query |
| `backend/` | REST API, xác thực JWT / Google OAuth, streaming video & DB | Express 5, TypeScript, Prisma ORM, PostgreSQL, AWS S3 SDK, Zod |
| `docker-compose.yml` | Object Storage tương thích S3 cục bộ (RustFS) | Docker Compose |

## 2. Yêu cầu môi trường

- **Node.js** 20+ (khuyến nghị Node.js 22+)
- **PostgreSQL** đang chạy (mặc định tại `localhost:5432`)
- **Docker** *(tùy chọn)* — dùng để chạy RustFS S3 cục bộ khi `STORAGE_DRIVER="s3"`
- **FFmpeg** *(tùy chọn)* — hỗ trợ tự động tối ưu `faststart` cho MP4 và remux MKV/MOV sang MP4 + AAC khi upload

> **Lưu ý trên Windows PowerShell:** Nếu PowerShell chặn chạy `npm.ps1` / `npx.ps1`, hãy dùng `npm.cmd` và `npx.cmd`, hoặc mở quyền 1 lần:
> ```powershell
> Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser
> ```

## 3. Khởi chạy RustFS (Object Storage S3 cục bộ)

Dự án dùng **RustFS** làm Object Storage tương thích S3 khi `STORAGE_DRIVER="s3"` trong `backend/.env`. Bạn có thể chọn **1 trong 3 cách** dưới đây:

### Cách A: Chạy trực tiếp `rustfs.exe` trên Windows (Không cần Docker)

Nếu bạn đã đặt `rustfs.exe` tại `C:\CineVaultData\bin\rustfs.exe` và thư mục dữ liệu tại `C:\CineVaultData\s3-data`:

**Trong PowerShell:**
```powershell
$env:RUSTFS_ACCESS_KEY="cinevaultadmin"
$env:RUSTFS_SECRET_KEY="cinevaultsecret123"
& "C:\CineVaultData\bin\rustfs.exe" server "C:\CineVaultData\s3-data" --address 127.0.0.1:9000 --console-enable --console-address 127.0.0.1:9001
```

**Hoặc trong Command Prompt (CMD):**
```cmd
set RUSTFS_ACCESS_KEY=cinevaultadmin
set RUSTFS_SECRET_KEY=cinevaultsecret123
C:\CineVaultData\bin\rustfs.exe server C:\CineVaultData\s3-data --address 127.0.0.1:9000 --console-enable --console-address 127.0.0.1:9001
```

> Lưu ý: Giữ cửa sổ terminal này mở trong suốt thời gian chạy Backend. Nhấn `Ctrl + C` để dừng RustFS. (Đảm bảo `RUSTFS_ACCESS_KEY` / `RUSTFS_SECRET_KEY` khớp với `S3_ACCESS_KEY` / `S3_SECRET_KEY` trong `backend/.env`.)

### Cách B: Chạy RustFS bằng Docker Compose

Nếu máy chưa có Docker trên Windows (yêu cầu WSL 2):
```powershell
winget install -e --id Docker.DockerDesktop
```
Sau khi cài xong, mở **Docker Desktop** (đợi biểu tượng Docker ở khay hệ thống báo *Running*), rồi chạy tại thư mục gốc dự án:

```bash
# Khởi chạy RustFS chạy nền (tạo container cinevault-s3)
docker compose up -d

# Kiểm tra trạng thái container RustFS
docker compose ps

# Xem log RustFS
docker compose logs -f object-storage

# Dừng RustFS (dữ liệu vẫn được giữ trong volume cinevault_s3_data)
docker compose down
```

### Cách C: Không dùng RustFS (Lưu trực tiếp trên ổ đĩa local)

Mở `backend/.env` và đổi `STORAGE_DRIVER="local"`, sau đó khởi động lại Backend. Toàn bộ ảnh/video sẽ được lưu và stream trực tiếp từ `UPLOAD_DIR`.

### Kiểm tra RustFS đã chạy thành công

- **S3 API Endpoint:** `http://localhost:9000`
- **RustFS Web Console:** `http://localhost:9001` (đăng nhập bằng `S3_ACCESS_KEY` / `S3_SECRET_KEY`, mặc định `cinevaultadmin` / `cinevaultsecret123`)
- Kiểm tra cổng `9000` trong PowerShell:
  ```powershell
  Get-NetTCPConnection -LocalPort 9000
  ```

**Di chuyển file đã upload ở ổ đĩa local lên RustFS (tùy chọn):**

```bash
cd backend
npx tsx src/scripts/migrateLocalToS3.ts
# Hoặc thêm --delete-local để xóa file local sau khi đẩy xong lên RustFS:
npx tsx src/scripts/migrateLocalToS3.ts --delete-local
```

## 4. Cài đặt & chạy Backend

1. Tạo file môi trường từ file mẫu và điền thông tin kết nối PostgreSQL:
   ```bash
   cd backend
   cp .env.example .env
   ```
   *(Trên Windows PowerShell: `Copy-Item .env.example .env`)*

   Các biến chính trong `backend/.env`:
   ```env
   DATABASE_URL="postgresql://postgres:your_password@localhost:5432/cinevault?schema=public"
   JWT_SECRET="change-this-to-a-long-random-secret"
   PORT=3000
   CLIENT_URL="http://localhost:5173"
   OMDB_API_KEY="" # Tùy chọn: lấy điểm IMDb thật qua OMDb API (omdbapi.com)
   UPLOAD_DIR="C:/CineVaultData/uploads"

   # "s3" (RustFS / MinIO / AWS S3 / R2) hoặc "local"
   STORAGE_DRIVER="s3"
   S3_ENDPOINT="http://localhost:9000"
   S3_REGION="us-east-1"
   S3_BUCKET="cinevault"
   S3_ACCESS_KEY="cinevaultadmin"
   S3_SECRET_KEY="cinevaultsecret123"
   S3_FORCE_PATH_STYLE="true"
   ```

2. Cài đặt dependencies, đồng bộ database, seed dữ liệu mẫu và chạy server:
   ```bash
   npm install
   npx prisma generate
   npx prisma db push
   npm run seed
   npm run dev
   ```

- Backend API: `http://localhost:3000`
- Kiểm tra trạng thái server: `http://localhost:3000/health`

## 5. Cài đặt & chạy Frontend

Mở một terminal mới tại thư mục gốc dự án:

1. Tạo file môi trường (tùy chọn, cần thiết nếu cấu hình Google OAuth hoặc đổi URL API):
   ```bash
   cd frontend
   cp .env.example .env
   ```
   ```env
   VITE_API_URL=http://localhost:3000/api
   VITE_GOOGLE_CLIENT_ID=
   ```

2. Cài đặt dependencies và chạy dev server:
   ```bash
   npm install
   npm run dev
   ```

- Frontend Web App: `http://localhost:5173`

## 6. Chạy chế độ Production (Single-port)

Backend có sẵn khả năng phục vụ trực tiếp bản build của `frontend/dist` trên cùng 1 cổng `3000` (tiện cho triển khai hoặc chạy qua Cloudflare Tunnel):

```bash
# 1. Build Frontend
cd frontend
npm run build

# 2. Build & Start Backend (tự động serve frontend/dist)
cd ../backend
npm run build
npm start
```

Truy cập ứng dụng tại: `http://localhost:3000`

## 7. Các lệnh kiểm tra nhanh

```bash
# Kiểm tra TypeScript Backend
cd backend && npx tsc --noEmit

# Kiểm tra TypeScript, ESLint & Build Frontend
cd frontend && npm run lint && npm run build
```

## 8. Tài khoản mẫu (sau khi chạy `npm run seed`)

| Vai trò | Email | Mật khẩu | Ghi chú |
|---|---|---|---|
| **Admin** | `admin@cinevault.vn` | `123456` | Toàn quyền truy cập `/admin` (Dashboard, Content, Upload, Edit Movie, Pricing, Users, Transactions) |
| **Premium User** | `premium@gmail.com` | `123456` | Đang có gói Premium, xem được toàn bộ phim khóa |
| **Standard User** | `user@gmail.com` | `123456` | Tài khoản thường kèm số dư ví, lịch sử xem và danh sách yêu thích mẫu |
| **Locked User** | `locked@gmail.com` | `123456` | Tài khoản bị khóa (dùng kiểm thử đăng nhập & mở khóa ở Admin) |

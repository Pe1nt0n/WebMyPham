# Lumière Cosmetics — E-Commerce & Retail Operations Platform

![Node.js](https://img.shields.io/badge/Node.js-%3E%3D18.x-339933?logo=nodedotjs&logoColor=white)
![Express](https://img.shields.io/badge/Express-4.x-000000?logo=express&logoColor=white)
![React](https://img.shields.io/badge/React-18.3-61DAFB?logo=react&logoColor=black)
![Vite](https://img.shields.io/badge/Vite-5.x-646CFF?logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-3.4-06B6D4?logo=tailwindcss&logoColor=white)
![MySQL](https://img.shields.io/badge/MySQL-8.0-4479A1?logo=mysql&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)

**Lumière Cosmetics** là nền tảng thương mại điện tử và quản trị vận hành bán lẻ mỹ phẩm full-stack, được thiết kế theo kiến trúc đa phân hệ (**Storefront**, **Sales & Operations**, **System Administration**) trên nền RESTful API và cơ sở dữ liệu quan hệ MySQL 8.0 tuân thủ chuẩn ACID.

---

## Điểm nhấn Kỹ thuật (Engineering Highlights)

- **Giao dịch Tồn kho & Hóa đơn chuẩn ACID:** Sử dụng cơ chế khóa dòng bi quan (`SELECT ... FOR UPDATE`) trong MySQL Transaction để chống bán vượt tồn kho (overselling) khi xử lý đồng thời. Quy trình duyệt đơn tự động trừ kho nguyên tử, phát hành hóa đơn bán lẻ (`HD-YYYYMMDD-XXXX`), và hoàn trả tồn kho chính xác khi hủy đơn.
- **Cô lập Phiên Đa Phân hệ (Multi-Portal Session Isolation):** Tách biệt hoàn toàn ngữ cảnh xác thực và Axios Interceptor cho 3 cổng (`Customer`, `Sales Staff`, `Admin`), cho phép vận hành đồng thời nhiều vai trò trên cùng trình duyệt mà không xung đột JWT.
- **Kiểm soát Truy cập RBAC Đa tầng & Toàn vẹn Tham chiếu:** Xác thực trạng thái tài khoản theo thời gian thực tại tầng middleware, giới hạn tần suất đăng nhập (Rate Limiting), khóa đăng nhập chéo cổng, chặn tự hạ quyền/khóa tài khoản quản trị đang hoạt động, và cơ chế xóa lai (hard-delete hoặc tự động soft-lock khi phát sinh dữ liệu giao dịch lịch sử).
- **Kiểm thử Đơn vị & Tích hợp Tự động (Unit & Integration Test Suites):** Tích hợp bộ **36 unit tests** tốc độ cao (`node:test`) kiểm chứng `pricing.js`, `csv.js`, `validators.js`, `dateParser.js` cùng **57 kịch bản tích hợp tự động** kiểm chứng toàn diện: phân trang, khóa lạc quan (optimistic locking), chống bán vượt tồn kho đồng thời, khách tự hủy đơn `PENDING` (tự động hoàn tiền `REFUNDED` nếu đơn đã `PAID`), vòng đời giao hàng & thanh toán (`APPROVED → SHIPPING → DELIVERED`, hoàn tiền `REFUNDED`, kiểm soát chuyển trạng thái thanh toán), CRUD danh mục/thương hiệu/mã giảm giá (kèm giới hạn lượt mỗi khách `per_user_limit`), đánh giá sản phẩm đã mua hàng (`DELIVERED`), tính phí vận chuyển ngưỡng 499.000₫ & hoàn lượt voucher khi hủy đơn, danh sách yêu thích (wishlist), giỏ hàng lưu trữ máy chủ (server cart) & xóa giỏ nguyên tử khi đặt hàng, sổ cái biến động tồn kho (`stock_movements`), nhật ký kiểm toán (`audit_logs`), kết xuất CSV an toàn chống formula injection (UTF-8 BOM, kèm header `X-CSV-Truncated` / `X-CSV-Limit`), tải ảnh sản phẩm cục bộ (Magic Bytes), đăng xuất thu hồi JWT (`revoked_tokens`), quên/đặt lại mật khẩu (khóa mã sau 5 lần sai), giới hạn tần suất `429 RATE_LIMIT_EXCEEDED` và rollback giao dịch trực tiếp trên MySQL.

---

## Kiến trúc Hệ thống (System Architecture)

```mermaid
flowchart LR
    subgraph Client["Frontend SPA (React 18 + Vite)"]
        C["Customer Storefront (/)"]
        S["Sales & Operations (/staff)"]
        A["System Admin (/admin)"]
    end

    subgraph Server["Backend API (Node.js + Express)"]
        MW["Auth / Rate Limit / RBAC Middleware"]
        CTRL["Domain Controllers & Services"]
    end

    subgraph Data["Persistence Layer"]
        DB[("MySQL 8.0 (InnoDB / 3NF)")]
    end

    C -->|Bearer JWT| MW
    S -->|Bearer JWT| MW
    A -->|Bearer JWT| MW
    MW --> CTRL
    CTRL -->|Connection Pool & ACID Tx| DB
```

---

## Công nghệ Sử dụng (Tech Stack)

| Phân tầng | Công nghệ & Thư viện | Vai trò chính |
| :--- | :--- | :--- |
| **Frontend** | React 18, Vite 5, React Router v6 | Kiến trúc SPA đa phân hệ, định tuyến bảo vệ theo vai trò (`ProtectedRoute`) |
| **UI & Biểu đồ** | Tailwind CSS 3, Lucide Icons, Recharts | Giao diện responsive, trực quan hóa báo cáo doanh thu & vận hành |
| **HTTP Client** | Axios | Quản lý request/response interceptors tách biệt cho từng phân hệ |
| **Backend** | Node.js, Express 4 | Xây dựng RESTful API, xử lý lỗi tập trung, middleware bảo mật & rate limit |
| **Bảo mật** | JSON Web Token (`jsonwebtoken`), `bcryptjs` | Xác thực stateless, mã hóa mật khẩu một chiều, phân quyền RBAC |
| **Cơ sở dữ liệu** | MySQL 8.0 (`mysql2/promise`) | Lưu trữ chuẩn hóa 3NF (16 bảng InnoDB, `utf8mb4`), Connection Pool & Transaction |
| **Hạ tầng** | Docker, Docker Compose, Adminer | Đóng gói môi trường cơ sở dữ liệu và công cụ quản trị DB trực quan |

---

## Các Phân hệ Chức năng (Platform Modules)

### 1. Customer Storefront (`/`)
- Tra cứu danh mục mỹ phẩm đa tiêu chí kèm điểm đánh giá trung bình (`avg_rating`, `review_count`) từ khách hàng đã nhận hàng thành công (`DELIVERED`).
- Kiểm tra tồn kho theo thời gian thực; tự động vô hiệu hóa đặt mua với sản phẩm hết hàng hoặc tạm ẩn.
- Danh sách yêu thích (Wishlist), giỏ hàng đồng bộ phía máy chủ (Server Cart tự động đối soát tồn kho), áp dụng mã giảm giá (Voucher) & miễn phí vận chuyển từ 499.000₫ (dưới ngưỡng 30.000₫), theo dõi tiến độ giao hàng, tự hủy đơn `PENDING`, viết đánh giá sản phẩm đã mua và quên/đặt lại mật khẩu.

### 2. Sales & Operations Portal (`/staff`)
- **Dashboard Doanh thu & Xuất CSV:** Thống kê doanh thu thực tế (tính trên các đơn đã xác nhận `APPROVED / SHIPPING / DELIVERED`), biểu đồ xu hướng và kết xuất sổ cái doanh thu / danh sách đơn hàng ra tệp CSV (UTF-8 BOM tương thích Excel).
- **Quản trị Danh mục, Thương hiệu, Mã giảm giá & Kho:** CRUD danh mục, thương hiệu, mã giảm giá (`vouchers`), sản phẩm, tải ảnh trực tiếp (`/uploads/products/`), điều chỉnh tồn kho nguyên tử và theo dõi sổ cái biến động tồn kho (`stock_movements`).
- **Xử lý Đơn hàng & Vận chuyển:** Duyệt đơn (trừ kho tự động + ghi sổ cái kho + sinh hóa đơn), cập nhật tiến độ giao hàng (`SHIPPING`, `DELIVERED`) & thanh toán (`UNPAID`, `PAID`, `REFUNDED`), hoặc hủy đơn (hoàn kho, hoàn lượt voucher & hoàn tiền tự động).
- **Quản lý Hóa đơn:** Tra cứu hóa đơn theo khoảng thời gian, lọc theo trạng thái đơn và kết xuất biểu mẫu hóa đơn chuẩn in A4 / PDF đầy đủ tạm tính, phí ship & giảm giá voucher.

### 3. System Administration Portal (`/admin`)
- Quản lý vòng đời tài khoản người dùng (khách hàng, nhân viên bán hàng, quản trị viên).
- Phân quyền RBAC, khóa/mở khóa tài khoản tức thời (hiệu lực ngay ở request kế tiếp).
- Tra cứu nhật ký kiểm toán hệ thống (`audit_logs`) và giám sát trạng thái kết nối dịch vụ API & cơ sở dữ liệu (`/admin/system`).

---

## Cấu trúc Dự án (Project Structure)

```text
WebMyPham/
├── backend/
│   ├── scripts/
│   │   ├── initDb.js              # Khởi tạo / đồng bộ lại schema & seed data
│   │   └── verifyBackend.js       # Bộ kiểm thử tích hợp tự động 57 kịch bản API
│   ├── src/
│   │   ├── config/                # Cấu hình biến môi trường & MySQL Connection Pool
│   │   ├── controllers/           # Xử lý nghiệp vụ theo miền (Auth, Catalog, Order, Staff, Admin)
│   │   ├── middlewares/           # JWT Auth, RBAC, Rate Limiter & Error Handler tập trung
│   │   ├── routes/                # Định tuyến RESTful API (/api/*)
│   │   ├── services/              # Dịch vụ dùng chung (productRating.service, orderQuery.service)
│   │   ├── utils/                 # AppError, Validators, Pricing, Audit, CSV & JSON response
│   │   ├── app.js                 # Khởi tạo Express pipeline & phục vụ tĩnh /uploads
│   │   └── server.js              # Entry point máy chủ HTTP
│   ├── tests/
│   │   └── unit/                  # Bộ 36 unit tests (node:test): pricing, csv, validators, dateParser
│   ├── uploads/
│   │   └── products/              # Thư mục lưu trữ ảnh sản phẩm tải lên cục bộ
│   ├── .env.example               # Mẫu cấu hình biến môi trường
│   └── package.json
├── frontend/
│   ├── src/
│   │   ├── api/                   # Axios instances cô lập token theo từng cổng
│   │   ├── components/            # UI components dùng chung & chuyên biệt theo phân hệ
│   │   ├── contexts/              # Quản lý trạng thái Auth, Giỏ hàng, Yêu thích (Wishlist) & Toast
│   │   ├── pages/                 # Các trang thuộc 3 cổng: customer/, staff/, admin/
│   │   └── utils/                 # Định dạng tiền tệ, ngày giờ, mua lại & custom hooks
│   ├── vite.config.js
│   └── package.json
├── database/
│   └── database.sql               # Schema chuẩn hóa 3NF (16 bảng) & dữ liệu khởi tạo
└── docker-compose.yml             # Khởi chạy MySQL 8.0 & Adminer
```

---

## Cài đặt & Khởi chạy (Getting Started)

### Yêu cầu hệ thống
- **Node.js** `>= 18.x` và **npm**
- **Docker Desktop** (khuyến nghị) hoặc **MySQL 8.0+ / MariaDB 10.4+** cài đặt trực tiếp

### Bước 1: Sao chép mã nguồn

```bash
git clone https://github.com/Pe1nt0n/WebMyPham.git
cd WebMyPham
```

### Bước 2: Khởi tạo Cơ sở dữ liệu

**Cách A — Sử dụng Docker Compose (Khuyến nghị):**

```bash
docker compose up -d
```
Lệnh trên tự động khởi chạy container `mysql:8.0` (bind nội bộ `127.0.0.1:3306`), nạp toàn bộ schema từ `database/database.sql` và mở giao diện quản trị **Adminer** tại `http://127.0.0.1:8080`.

**Cách B — Sử dụng MySQL có sẵn trên máy:**
1. Đảm bảo dịch vụ MySQL đang chạy tại cổng `3306`.
2. Cấu hình thông tin kết nối trong `backend/.env`, sau đó chạy lệnh khởi tạo tự động ở Bước 3 (`npm run db:init`).

### Bước 3: Cấu hình & Khởi chạy Backend API

```bash
cd backend
cp .env.example .env
npm install

# (Tùy chọn) Khởi tạo hoặc đặt lại cơ sở dữ liệu khi không dùng Docker entrypoint
npm run db:init

# Chạy máy chủ ở chế độ development (port 5000)
npm run dev
```
- API Base URL: `http://localhost:5000/api`
- Healthcheck: `http://localhost:5000/api/health`

### Bước 4: Khởi chạy Frontend Client

Mở một cửa sổ terminal mới:

```bash
cd frontend
npm install
npm run dev
```
- Customer Storefront: `http://localhost:5173/`
- Sales & Operations Portal: `http://localhost:5173/staff`
- System Admin Portal: `http://localhost:5173/admin`

---

## Biến Môi trường (Environment Variables)

Tệp cấu hình đặt tại `backend/.env` (tham khảo mẫu `backend/.env.example`):

| Biến | Giá trị mặc định (Dev) | Mô tả |
| :--- | :--- | :--- |
| `NODE_ENV` | `development` | Môi trường thực thi (`development` / `production`) |
| `PORT` | `5000` | Cổng lắng nghe của máy chủ Backend |
| `DB_HOST` | `127.0.0.1` | Địa chỉ máy chủ MySQL |
| `DB_PORT` | `3306` | Cổng kết nối MySQL |
| `DB_USER` | `root` | Tài khoản kết nối cơ sở dữ liệu |
| `DB_PASSWORD` | `123456` | Mật khẩu cơ sở dữ liệu *(bắt buộc khai báo khác rỗng trên Production)* |
| `DB_NAME` | `cosmetic_store` | Tên cơ sở dữ liệu |
| `JWT_SECRET` | `lumiere_cosmetics_sgu_secret_2026` | Khóa bí mật ký xác thực JWT *(trên Production bắt buộc ≥ 32 ký tự và khác giá trị mặc định)* |
| `JWT_EXPIRES_IN` | `7d` | Thời hạn hiệu lực của Access Token |
| `CORS_ORIGIN` | `http://localhost:5173,http://127.0.0.1:5173` | Danh sách origin được phép gọi API (phân tách bằng dấu phẩy) |
| `TRUST_PROXY` | *(trống / `1` ở Prod)* | Cấu hình Express `trust proxy` (`true`, `false`, số hop hoặc IP) khi chạy sau Reverse Proxy |
| `AUTH_RATE_LIMIT_MAX` | `30` | Số request tối đa cho các endpoint xác thực trong một chu kỳ |
| `AUTH_RATE_LIMIT_WINDOW_MS` | `900000` | Chu kỳ giới hạn tần suất request (mặc định 15 phút) |

---

## Tóm tắt API Chính (API Overview)

| Nhóm | Phương thức & Đường dẫn | Quyền truy cập | Chức năng |
| :--- | :--- | :--- | :--- |
| **System** | `GET /api/health` | Public | Kiểm tra trạng thái máy chủ API và kết nối MySQL |
| **Auth** | `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/forgot-password`, `POST /api/auth/reset-password` | Public (Rate-limited) | Đăng ký khách hàng, đăng nhập theo phân hệ và quên/đặt lại mật khẩu bằng mã 6 số |
| **Profile** | `GET /api/auth/me`, `PUT /api/auth/profile`, `PUT /api/auth/change-password`, `POST /api/auth/logout` | Authenticated | Truy vấn thông tin phiên, cập nhật hồ sơ, đổi mật khẩu & đăng xuất thu hồi JWT |
| **Catalog & Reviews** | `GET /api/categories`, `GET /api/brands`, `GET /api/products`, `GET /api/products/:id`, `GET/POST /api/products/:id/reviews` | Public / `CUSTOMER` | Tra cứu danh mục, thương hiệu, sản phẩm kèm điểm đánh giá & gửi đánh giá đã xác thực mua hàng |
| **Vouchers** | `GET /api/vouchers/public`, `POST /api/vouchers/validate` | Public | Tra cứu mã giảm giá khả dụng và tính thử giảm giá + phí vận chuyển ngưỡng 499.000₫ |
| **Wishlist & Cart** | `GET/POST/DELETE /api/wishlist`, `GET/PUT/DELETE /api/cart` | `CUSTOMER` | Quản lý danh sách yêu thích và đồng bộ giỏ hàng bền vững phía máy chủ |
| **Orders** | `POST /api/orders`, `GET /api/orders/my-orders`, `GET /api/orders/my-orders/:id`, `PATCH /api/orders/my-orders/:id/cancel` | `CUSTOMER` | Tạo đơn đặt hàng mới (áp dụng voucher & phí ship), tra cứu lịch sử và tự hủy đơn `PENDING` |
| **Staff** | `CRUD /api/staff/{categories,brands,products,vouchers}`, `POST /api/staff/uploads/product-image`, `PATCH /api/staff/products/:id/stock`, `GET /api/staff/stock-movements`, `PATCH /api/staff/orders/:id/{approve,status,cancel}`, `GET /api/staff/invoices`, `GET /api/staff/reports/summary`, `GET /api/staff/{reports,orders}/export-csv` | `SALES_STAFF` | Quản lý danh mục/thương hiệu/sản phẩm/voucher/kho, sổ cái tồn kho, xử lý đơn hàng (ACID), hóa đơn, báo cáo doanh thu & xuất CSV |
| **Admin** | `GET /api/admin/roles`, `CRUD /api/admin/users`, `PATCH /api/admin/users/:id/{role,status}`, `GET /api/admin/audit-logs` | `ADMIN` | Quản trị tài khoản, phân quyền RBAC, khóa/mở khóa tức thời và tra cứu nhật ký kiểm toán |

---

## Kiểm thử & Lệnh Tiện ích (Testing & Scripts)

| Thư mục | Lệnh | Mô tả |
| :--- | :--- | :--- |
| `backend/` | `npm run dev` | Khởi chạy API server với chế độ tự động tải lại (`node --watch`) |
| `backend/` | `npm start` | Khởi chạy API server ở chế độ chuẩn |
| `backend/` | `npm run db:init` | Tái khởi tạo schema và nạp lại bộ dữ liệu chuẩn từ `database/database.sql` |
| `backend/` | `npm run test:unit` | Thực thi nhanh 36 kiểm thử đơn vị (`pricing`, `csv`, `validators`, `dateParser`) với `node:test` |
| `backend/` | `npm run test:api` | Thực thi bộ kiểm thử tích hợp tự động 57 kịch bản nghiệp vụ & giao dịch kho |
| `frontend/` | `npm run dev` | Khởi chạy Vite dev server tại cổng `5173` |
| `frontend/` | `npm run build` | Đóng gói bản build tối ưu cho môi trường Production (`dist/`) |
| `frontend/` | `npm run preview` | Xem trước bản build Production cục bộ tại cổng `5173` (kèm proxy `/api` & `/uploads`) |

<details>
<summary><strong>Tài khoản & Mã giảm giá Môi trường Phát triển (Seeded Sandbox Data)</strong></summary>

Dữ liệu khởi tạo trong `database/database.sql` cung cấp sẵn **7 tài khoản** mẫu phục vụ kiểm thử cục bộ (mật khẩu mặc định: `123456`):

| Tài khoản (`username`) | Vai trò (`role`) | Trạng thái | Phân hệ truy cập |
| :--- | :--- | :--- | :--- |
| `admin` | `ADMIN` | `ACTIVE` | `/admin` |
| `nhanvien` | `SALES_STAFF` | `ACTIVE` | `/staff` |
| `nhanvien2` | `SALES_STAFF` | `ACTIVE` | `/staff` |
| `khachhang` | `CUSTOMER` | `ACTIVE` | `/` |
| `minhanh` | `CUSTOMER` | `ACTIVE` | `/` |
| `quocbao` | `CUSTOMER` | `ACTIVE` | `/` |
| `khachbikhoa` | `CUSTOMER` | `LOCKED` | `/` *(dùng kiểm thử chặn tài khoản bị khóa)* |

**Mã giảm giá mẫu (Seeded Vouchers):** *(phí vận chuyển mặc định `30.000₫`, miễn phí cho đơn từ `499.000₫`)*

| Mã (`code`) | Loại giảm | Mức giảm | Đơn tối thiểu | Giảm tối đa |
| :--- | :--- | :--- | :--- | :--- |
| `LUMIERE10` | `PERCENT` | `10%` | `300.000₫` | `150.000₫` |
| `GIAM50K` | `FIXED` | `50.000₫` | `400.000₫` | — |
| `WELCOME20` | `PERCENT` | `20%` | `500.000₫` | `200.000₫` |

</details>

---

## License

Dự án được phân phối phục vụ mục đích phát triển và nghiên cứu kỹ thuật phần mềm. Vui lòng cập nhật khóa bảo mật (`JWT_SECRET`, thông tin xác thực cơ sở dữ liệu) trước khi triển khai lên môi trường Production.

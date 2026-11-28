/**
 * Kịch bản Kiểm thử Tích hợp Tự động Toàn diện (End-to-End API, Security Hardening & MySQL Transaction Verification)
 * Chạy trực tiếp trên cơ sở dữ liệu MySQL 8.0 thật để kiểm chứng 100% yêu cầu nghiệp vụ & API_CONTRACT.md
 */
const assert = require('assert');
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

// Mở rộng hạn mức Rate Limit trong môi trường chạy kiểm thử tự động liên hoàn
process.env.AUTH_RATE_LIMIT_MAX = '500';
process.env.CHANGE_PASSWORD_RATE_LIMIT_MAX = '500';
process.env.ORDER_RATE_LIMIT_MAX = '500';

const app = require('../src/app');
const { pool } = require('../src/config/db');

let baseUrl = '';
let passedTests = 0;

async function apiRequest(endpoint, { method = 'GET', token = null, body = undefined, extraHeaders = {} } = {}) {
  const headers = { 'Content-Type': 'application/json', ...extraHeaders };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${baseUrl}${endpoint}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const json = await res.json();
  return { status: res.status, headers: res.headers, json };
}

function logPass(stepName) {
  passedTests += 1;
  console.log(`  [PASS #${String(passedTests).padStart(2, '0')}] ${stepName}`);
}

async function runVerification() {
  console.log('=========================================================================');
  console.log(' BẮT ĐẦU KIỂM THỬ TÍCH HỢP BACKEND LUMIÈRE COSMETICS TRÊN MYSQL 8.0 THẬT');
  console.log('=========================================================================\n');

  // Bước 0: Khôi phục CSDL sạch trước khi chạy kiểm thử
  execSync('node scripts/initDb.js', {
    cwd: path.resolve(__dirname, '..'),
    stdio: 'inherit',
  });

  // Khởi chạy HTTP Server thật
  const server = await new Promise((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  const port = server.address().port;
  baseUrl = `http://127.0.0.1:${port}/api`;
  console.log(`\n[TEST SERVER] Đang chạy tại ${baseUrl}\n`);

  try {
    // -------------------------------------------------------------------------
    // PHẦN 1: HEALTH CHECK, SECURITY HEADERS, XÁC THỰC ĐA CỔNG & HARDENING AUTH
    // -------------------------------------------------------------------------
    console.log('--- 1. Kiểm thử Health Check, Security Headers, Đăng nhập 3 phân hệ & Bảo mật Auth ---');

    const healthRes = await apiRequest('/health');
    assert.strictEqual(healthRes.status, 200);
    assert.strictEqual(healthRes.json.data.database, 'CONNECTED');
    assert.strictEqual(healthRes.headers.get('x-content-type-options'), 'nosniff');
    assert.strictEqual(healthRes.headers.get('x-frame-options'), 'DENY');
    assert.strictEqual(healthRes.headers.get('x-powered-by'), null);
    logPass('GET /api/health kết nối MySQL 8.0 ổn định & gắn đầy đủ Security Headers');

    const adminLogin = await apiRequest('/auth/login', {
      method: 'POST',
      body: { username: 'admin', password: '123456', portal: 'ADMIN' },
    });
    assert.strictEqual(adminLogin.status, 200);
    assert.strictEqual(adminLogin.json.data.user.role_name, 'ADMIN');
    assert.strictEqual(adminLogin.json.data.user.password_hash, undefined);
    assert.ok(adminLogin.headers.get('ratelimit-limit'), 'Phải có header RateLimit-Limit');
    const adminToken = adminLogin.json.data.token;
    logPass('Đăng nhập cổng ADMIN (admin / 123456) thành công & có Rate Limiter');

    const staffLogin = await apiRequest('/auth/login', {
      method: 'POST',
      body: { username: 'nhanvien', password: '123456', portal: 'STAFF' },
    });
    assert.strictEqual(staffLogin.status, 200);
    assert.strictEqual(staffLogin.json.data.user.role_name, 'SALES_STAFF');
    const staffToken = staffLogin.json.data.token;
    logPass('Đăng nhập cổng STAFF (nhanvien / 123456) thành công');

    const customerLogin = await apiRequest('/auth/login', {
      method: 'POST',
      body: { username: 'khachhang', password: '123456', portal: 'CUSTOMER' },
    });
    assert.strictEqual(customerLogin.status, 200);
    assert.strictEqual(customerLogin.json.data.user.role_name, 'CUSTOMER');
    const customerToken = customerLogin.json.data.token;
    logPass('Đăng nhập cổng CUSTOMER (khachhang / 123456) thành công');

    // Chặn sai mật khẩu & mật khẩu > 72 byte (chống DoS CPU bcrypt)
    const wrongPwd = await apiRequest('/auth/login', {
      method: 'POST',
      body: { username: 'khachhang', password: 'wrongpassword', portal: 'CUSTOMER' },
    });
    assert.strictEqual(wrongPwd.status, 401);
    assert.strictEqual(wrongPwd.json.code, 'INVALID_CREDENTIALS');

    const over72Login = await apiRequest('/auth/login', {
      method: 'POST',
      body: { username: 'khachhang', password: 'a'.repeat(80), portal: 'CUSTOMER' },
    });
    assert.strictEqual(over72Login.status, 401);
    assert.strictEqual(over72Login.json.code, 'INVALID_CREDENTIALS');
    logPass('Chặn sai mật khẩu & mật khẩu > 72 byte trả 401 INVALID_CREDENTIALS an toàn');

    // Chặn đăng ký với password phi chuỗi ({}), password > 72 byte, hoặc username chứa '@'
    const badObjPwdReg = await apiRequest('/auth/register', {
      method: 'POST',
      body: {
        username: 'bad_pwd_obj',
        password: { hack: true },
        full_name: 'Test User',
        email: 'badpwdobj@gmail.com',
      },
    });
    assert.strictEqual(badObjPwdReg.status, 400);
    assert.strictEqual(badObjPwdReg.json.code, 'VALIDATION_ERROR');

    const over72Reg = await apiRequest('/auth/register', {
      method: 'POST',
      body: {
        username: 'over72_user',
        password: 'x'.repeat(73),
        full_name: 'Test User',
        email: 'over72@gmail.com',
      },
    });
    assert.strictEqual(over72Reg.status, 400);
    assert.strictEqual(over72Reg.json.code, 'VALIDATION_ERROR');

    const emailAsUsernameReg = await apiRequest('/auth/register', {
      method: 'POST',
      body: {
        username: 'thaovy.nguyen@gmail.com',
        password: '123456',
        full_name: 'Fake Username',
        email: 'other@gmail.com',
      },
    });
    assert.strictEqual(emailAsUsernameReg.status, 400);
    assert.strictEqual(emailAsUsernameReg.json.code, 'VALIDATION_ERROR');
    logPass("Chặn đăng ký password không phải string, password > 72 byte và username chứa '@'");

    // Chặn đăng nhập sai cổng (WRONG_PORTAL)
    const wrongPortal1 = await apiRequest('/auth/login', {
      method: 'POST',
      body: { username: 'khachhang', password: '123456', portal: 'STAFF' },
    });
    assert.strictEqual(wrongPortal1.status, 403);
    assert.strictEqual(wrongPortal1.json.code, 'WRONG_PORTAL');

    const wrongPortal2 = await apiRequest('/auth/login', {
      method: 'POST',
      body: { username: 'nhanvien', password: '123456', portal: 'ADMIN' },
    });
    assert.strictEqual(wrongPortal2.status, 403);
    assert.strictEqual(wrongPortal2.json.code, 'WRONG_PORTAL');
    logPass('Chặn đăng nhập sai cổng phân hệ trả 403 WRONG_PORTAL');

    // Chặn tài khoản bị khóa khachbikhoa
    const lockedLogin = await apiRequest('/auth/login', {
      method: 'POST',
      body: { username: 'khachbikhoa', password: '123456', portal: 'CUSTOMER' },
    });
    assert.strictEqual(lockedLogin.status, 403);
    assert.strictEqual(lockedLogin.json.code, 'ACCOUNT_LOCKED');
    logPass('Chặn tài khoản bị khóa (khachbikhoa) trả 403 ACCOUNT_LOCKED');

    // Đăng ký tài khoản mới + Hồ sơ cá nhân + Đổi mật khẩu thu hồi JWT cũ
    const regRes = await apiRequest('/auth/register', {
      method: 'POST',
      body: {
        username: 'khachmoi_test',
        password: '123456',
        full_name: 'Lê Ngọc Bảo Trân',
        email: 'baotran.test@gmail.com',
        phone: '0908112233',
        address: '128 Hai Bà Trưng, Quận 1, TP.HCM',
      },
    });
    assert.strictEqual(regRes.status, 201);
    const oldCustomerToken = regRes.json.data.token;
    const newCustomerId = regRes.json.data.user.id;
    logPass('Đăng ký tài khoản khách hàng mới trả 201 Created');

    const dupReg = await apiRequest('/auth/register', {
      method: 'POST',
      body: {
        username: 'khachmoi_test',
        password: '123456',
        full_name: 'Trùng Tên',
        email: 'khac@gmail.com',
      },
    });
    assert.strictEqual(dupReg.status, 409);
    assert.strictEqual(dupReg.json.code, 'DUPLICATE_ENTRY');
    logPass('Chặn trùng username/email trả 409 DUPLICATE_ENTRY');

    const meRes = await apiRequest('/auth/me', { token: oldCustomerToken });
    assert.strictEqual(meRes.status, 200);
    assert.strictEqual(meRes.json.data.username, 'khachmoi_test');
    assert.strictEqual(meRes.json.data.password_hash, undefined);

    const updateProfRes = await apiRequest('/auth/profile', {
      method: 'PUT',
      token: oldCustomerToken,
      body: {
        full_name: 'Lê Ngọc Bảo Trân (Đã cập nhật)',
        email: 'baotran.test@gmail.com',
        phone: '0908999888',
        address: '88 Đồng Khởi, Quận 1, TP.HCM',
      },
    });
    assert.strictEqual(updateProfRes.status, 200);
    assert.strictEqual(updateProfRes.json.data.phone, '0908999888');

    const changeSamePwdRes = await apiRequest('/auth/change-password', {
      method: 'PUT',
      token: oldCustomerToken,
      body: { current_password: '123456', new_password: '123456' },
    });
    assert.strictEqual(changeSamePwdRes.status, 400);
    assert.strictEqual(changeSamePwdRes.json.code, 'VALIDATION_ERROR');
    assert.ok(changeSamePwdRes.headers.get('ratelimit-limit'), 'PUT /change-password phải có RateLimit-Limit');

    const changePwdRes = await apiRequest('/auth/change-password', {
      method: 'PUT',
      token: oldCustomerToken,
      body: { current_password: '123456', new_password: '654321' },
    });
    assert.strictEqual(changePwdRes.status, 200);
    assert.ok(changePwdRes.json.data && changePwdRes.json.data.token, 'Phải trả về token mới');
    const newCustomerToken = changePwdRes.json.data.token;

    // Kiểm chứng JWT cũ lập tức bị vô hiệu hóa, JWT mới hoạt động bình thường
    const revokedOldTokenRes = await apiRequest('/auth/me', { token: oldCustomerToken });
    assert.strictEqual(revokedOldTokenRes.status, 401);
    assert.strictEqual(revokedOldTokenRes.json.code, 'UNAUTHORIZED');

    const activeNewTokenRes = await apiRequest('/auth/me', { token: newCustomerToken });
    assert.strictEqual(activeNewTokenRes.status, 200);
    logPass('PUT /change-password có Rate Limit, chặn trùng mật khẩu cũ, cấp token mới & thu hồi JWT cũ');

    // Kiểm tra validate số điện thoại nghiêm ngặt & chặn ID dạng hex (0x1)
    const badPhoneReg1 = await apiRequest('/auth/register', {
      method: 'POST',
      body: {
        username: 'badphone_abc',
        password: '123456',
        full_name: 'Bad Phone',
        email: 'badphone1@gmail.com',
        phone: 'abc',
      },
    });
    assert.strictEqual(badPhoneReg1.status, 400);
    assert.strictEqual(badPhoneReg1.json.code, 'VALIDATION_ERROR');

    const badPhoneReg2 = await apiRequest('/auth/register', {
      method: 'POST',
      body: {
        username: 'badphone_dash',
        password: '123456',
        full_name: 'Bad Phone Dash',
        email: 'badphone2@gmail.com',
        phone: '--------',
      },
    });
    assert.strictEqual(badPhoneReg2.status, 400);
    assert.strictEqual(badPhoneReg2.json.code, 'VALIDATION_ERROR');

    const hexIdRes = await apiRequest('/products/0x1');
    assert.strictEqual(hexIdRes.status, 404);
    assert.strictEqual(hexIdRes.json.code, 'NOT_FOUND');
    logPass('Validate số điện thoại chặn chuỗi rác (abc / --------) & chặn ID dạng hex (/products/0x1)');

    // Kiểm tra RBAC chéo giữa 3 phân hệ
    const rbac1 = await apiRequest('/staff/orders', { token: customerToken });
    assert.strictEqual(rbac1.status, 403);
    assert.strictEqual(rbac1.json.code, 'FORBIDDEN');

    const rbac2 = await apiRequest('/admin/users', { token: staffToken });
    assert.strictEqual(rbac2.status, 403);
    assert.strictEqual(rbac2.json.code, 'FORBIDDEN');
    logPass('Middleware RBAC chặn truy cập trái quyền giữa CUSTOMER / SALES_STAFF / ADMIN (403 FORBIDDEN)');

    // -------------------------------------------------------------------------
    // PHẦN 2: CATALOG CÔNG KHAI, ESCAPE LIKE WILDCARD & CHẶN INFINITY
    // -------------------------------------------------------------------------
    console.log('\n--- 2. Kiểm thử Catalog Công khai, Lọc giá, Escape LIKE % & Chặn Infinity ---');

    const catRes = await apiRequest('/categories');
    assert.strictEqual(catRes.status, 200);
    assert.strictEqual(catRes.json.data.length, 5);
    assert.strictEqual(typeof catRes.json.data[0].product_count, 'number');

    const brandRes = await apiRequest('/brands');
    assert.strictEqual(brandRes.status, 200);
    assert.strictEqual(brandRes.json.data.length, 10);
    logPass('GET /api/categories (5) & GET /api/brands (10) trả đúng số lượng sản phẩm');

    const filterRes = await apiRequest(
      '/products?category_id=3&min_price=300000&max_price=500000&sort=price_asc'
    );
    assert.strictEqual(filterRes.status, 200);
    assert.ok(filterRes.json.data.length >= 2);
    for (let i = 0; i < filterRes.json.data.length; i++) {
      const p = filterRes.json.data[i];
      assert.strictEqual(typeof p.price, 'number', 'Trường price phải là kiểu number chuẩn');
      assert.strictEqual(p.category_id, 3);
      assert.ok(p.price >= 300000 && p.price <= 500000);
      if (i > 0) {
        assert.ok(p.price >= filterRes.json.data[i - 1].price, 'Sắp xếp price_asc phải tăng dần');
      }
    }

    const infinityPriceRes = await apiRequest('/products?min_price=Infinity');
    assert.strictEqual(infinityPriceRes.status, 400);
    assert.strictEqual(infinityPriceRes.json.code, 'VALIDATION_ERROR');

    // Tìm kiếm '10%' phải escape ký tự '%' (chỉ khớp SP thực sự chứa chuỗi '10%', không trả cả 20 SP)
    const percentSearchRes = await apiRequest('/products?search=10%25');
    assert.strictEqual(percentSearchRes.status, 200);
    assert.ok(percentSearchRes.json.data.length >= 1 && percentSearchRes.json.data.length < 20);

    const searchRes = await apiRequest('/products?search=La%20Roche-Posay');
    assert.strictEqual(searchRes.status, 200);
    assert.strictEqual(searchRes.json.data.length, 2);
    assert.strictEqual(searchRes.json.pagination.total, 2);
    logPass('Lọc sản phẩm chuẩn xác, chặn min_price=Infinity (400) & escape an toàn ký tự % trong LIKE');

    // Kiểm thử phân trang server-side trên tất cả 6 list endpoints (tương thích ngược)
    const prodPageRes = await apiRequest('/products?page=2&limit=5');
    assert.strictEqual(prodPageRes.status, 200);
    assert.strictEqual(prodPageRes.json.data.length, 5);
    assert.deepStrictEqual(prodPageRes.json.pagination, {
      page: 2,
      limit: 5,
      total: 20,
      total_pages: 4,
    });
    assert.strictEqual(typeof prodPageRes.json.data[0].version, 'number');

    const staffProdPageRes = await apiRequest('/staff/products?page=1&limit=6', { token: staffToken });
    assert.strictEqual(staffProdPageRes.status, 200);
    assert.strictEqual(staffProdPageRes.json.data.length, 6);
    assert.strictEqual(staffProdPageRes.json.pagination.total, 20);

    const staffOrderPageRes = await apiRequest('/staff/orders?page=1&limit=3', { token: staffToken });
    assert.strictEqual(staffOrderPageRes.status, 200);
    assert.strictEqual(staffOrderPageRes.json.data.length, 3);
    assert.strictEqual(staffOrderPageRes.json.pagination.total, 8);
    assert.ok(staffOrderPageRes.json.data[0].item_count >= 1);

    const staffInvPageRes = await apiRequest('/staff/invoices?page=1&limit=2', { token: staffToken });
    assert.strictEqual(staffInvPageRes.status, 200);
    assert.strictEqual(staffInvPageRes.json.data.length, 2);
    assert.strictEqual(staffInvPageRes.json.pagination.total, 4);

    const adminUsersPageRes = await apiRequest('/admin/users?page=1&limit=3', { token: adminToken });
    assert.strictEqual(adminUsersPageRes.status, 200);
    assert.strictEqual(adminUsersPageRes.json.data.length, 3);
    assert.ok(adminUsersPageRes.json.pagination.total >= 7);

    const myOrdersPageRes = await apiRequest('/orders/my-orders?page=1&limit=2', { token: customerToken });
    assert.strictEqual(myOrdersPageRes.status, 200);
    assert.strictEqual(myOrdersPageRes.json.data.length, 2);
    assert.strictEqual(myOrdersPageRes.json.pagination.limit, 2);
    logPass('Phân trang server-side (?page=&limit=) hoạt động chuẩn xác trên cả 6 list endpoints');

    // -------------------------------------------------------------------------
    // PHẦN 3: KHÁCH ĐẶT HÀNG (PENDING - CHƯA TRỪ KHO) & CHẶN VƯỢT TỒN KHO
    // -------------------------------------------------------------------------
    console.log('\n--- 3. Kiểm thử Khách hàng Tạo đơn (PENDING) & Chặn đặt vượt tồn kho ---');

    // Đặt hàng với SĐT rác phải bị chặn 400 VALIDATION_ERROR
    const badPhoneOrder = await apiRequest('/orders', {
      method: 'POST',
      token: customerToken,
      body: {
        recipient_name: 'Nguyễn Thảo Vy',
        recipient_phone: '---abc---',
        shipping_address: '45 Lê Lợi, Quận 1, TP.HCM',
        payment_method: 'COD',
        items: [{ product_id: 1, quantity: 1 }],
      },
    });
    assert.strictEqual(badPhoneOrder.status, 400);
    assert.strictEqual(badPhoneOrder.json.code, 'VALIDATION_ERROR');
    assert.ok(badPhoneOrder.headers.get('ratelimit-limit'), 'POST /orders phải có RateLimit-Limit');

    // Đặt vượt tồn kho SP #8 (tồn = 2, đặt = 5) -> 400 INSUFFICIENT_STOCK
    const overStockOrder = await apiRequest('/orders', {
      method: 'POST',
      token: customerToken,
      body: {
        recipient_name: 'Nguyễn Thảo Vy',
        recipient_phone: '0912345678',
        shipping_address: '45 Lê Lợi, Quận 1, TP.HCM',
        payment_method: 'COD',
        items: [{ product_id: 8, quantity: 5 }],
      },
    });
    assert.strictEqual(overStockOrder.status, 400);
    assert.strictEqual(overStockOrder.json.code, 'INSUFFICIENT_STOCK');
    logPass('Chặn khách đặt vượt tồn kho (SP #8 tồn 2 đặt 5) trả 400 INSUFFICIENT_STOCK');

    // Kiểm tra tồn kho trước khi đặt của SP #1 (35) và SP #7 (45)
    const prod1Before = (await apiRequest('/products/1')).json.data;
    const prod7Before = (await apiRequest('/products/7')).json.data;
    assert.strictEqual(prod1Before.stock_quantity, 35);
    assert.strictEqual(prod7Before.stock_quantity, 45);

    // Khách tạo đơn hợp lệ (2 x SP #1 [485,000] + 1 x SP #7 [295,000] = 1,265,000)
    const createOrderRes = await apiRequest('/orders', {
      method: 'POST',
      token: customerToken,
      body: {
        recipient_name: 'Nguyễn Thảo Vy',
        recipient_phone: '0912345678',
        shipping_address: '45 Lê Lợi, Phường Bến Nghé, Quận 1, TP.HCM',
        payment_method: 'BANK_TRANSFER',
        note: 'Giao giờ hành chính',
        items: [
          { product_id: 1, quantity: 2 },
          { product_id: 7, quantity: 1 },
        ],
      },
    });
    assert.strictEqual(createOrderRes.status, 201);
    assert.strictEqual(createOrderRes.json.data.status, 'PENDING');
    assert.strictEqual(createOrderRes.json.data.total_amount, 1265000);
    const createdOrderId = createOrderRes.json.data.id;

    // Kiểm tra tồn kho KHÔNG bị trừ khi đơn đang ở PENDING
    const prod1AfterPending = (await apiRequest('/products/1')).json.data;
    const prod7AfterPending = (await apiRequest('/products/7')).json.data;
    assert.strictEqual(prod1AfterPending.stock_quantity, 35);
    assert.strictEqual(prod7AfterPending.stock_quantity, 45);
    logPass(`Tạo đơn mới #${createdOrderId} -> PENDING (total = 1.265.000đ) và chưa trừ tồn kho`);

    const myOrdersRes = await apiRequest('/orders/my-orders', { token: customerToken });
    assert.strictEqual(myOrdersRes.status, 200);
    assert.ok(myOrdersRes.json.data.some((o) => o.id === createdOrderId));

    const myOrderDetailRes = await apiRequest(`/orders/my-orders/${createdOrderId}`, {
      token: customerToken,
    });
    assert.strictEqual(myOrderDetailRes.status, 200);
    assert.strictEqual(myOrderDetailRes.json.data.items.length, 2);

    // Kiểm tra chống IDOR: khách #4 không xem được đơn #2 của khách #5
    const idorOrderRes = await apiRequest('/orders/my-orders/2', { token: customerToken });
    assert.strictEqual(idorOrderRes.status, 404);
    assert.strictEqual(idorOrderRes.json.code, 'NOT_FOUND');
    logPass('GET /api/orders/my-orders, /my-orders/:id & chống IDOR đơn hàng khách khác chuẩn xác');

    // -------------------------------------------------------------------------
    // PHẦN 4: TRANSACTION DUYỆT ĐƠN - XUẤT HÓA ĐƠN - HỦY HOÀN KHO - ROLLBACK THIẾU KHO
    // -------------------------------------------------------------------------
    console.log('\n--- 4. Kiểm thử Transaction Duyệt đơn, Xuất hóa đơn, Hủy hoàn kho & Rollback ---');

    // 4.1. Kiểm tra báo cáo doanh thu gốc (hỗ trợ DD/MM/YYYY & ?group_by= rỗng mặc định 'month')
    const initialReport = await apiRequest(
      '/staff/reports/summary?from_date=01/09/2026&to_date=30/12/2026&group_by=month',
      { token: staffToken }
    );
    assert.strictEqual(initialReport.status, 200);
    assert.strictEqual(initialReport.json.data.kpis.total_revenue, 7500000);
    assert.strictEqual(initialReport.json.data.kpis.approved_orders_count, 4);

    const emptyGroupByReport = await apiRequest('/staff/reports/summary?group_by=', {
      token: staffToken,
    });
    assert.strictEqual(emptyGroupByReport.status, 200);
    assert.strictEqual(emptyGroupByReport.json.data.filters.group_by, 'month');
    logPass('Báo cáo doanh thu gốc khớp 7.500.000đ (SARGable, hỗ trợ DD/MM/YYYY & group_by= mặc định month)');

    // 4.2. Thử duyệt đơn #8 (đặt 3 SP #8 khi kho chỉ còn 2, kèm 1 SP #13 kho đang 60) -> Phải ROLLBACK toàn bộ!
    const approveInsufficient = await apiRequest('/staff/orders/8/approve', {
      method: 'PATCH',
      token: staffToken,
    });
    assert.strictEqual(approveInsufficient.status, 400);
    assert.strictEqual(approveInsufficient.json.code, 'INSUFFICIENT_STOCK');

    const prod8Check = (await apiRequest('/products/8')).json.data;
    const prod13Check = (await apiRequest('/products/13')).json.data;
    const order8Check = (await apiRequest('/staff/orders/8', { token: staffToken })).json.data;
    assert.strictEqual(prod8Check.stock_quantity, 2);
    assert.strictEqual(prod13Check.stock_quantity, 60, 'SP #13 phải giữ nguyên 60 nhờ ROLLBACK');
    assert.strictEqual(order8Check.status, 'PENDING');
    logPass('Duyệt đơn #8 thiếu tồn kho trả 400 INSUFFICIENT_STOCK và ROLLBACK an toàn 100%');

    // 4.3. Nhân viên duyệt đơn mới tạo (PENDING -> APPROVED)
    const approveSuccess = await apiRequest(`/staff/orders/${createdOrderId}/approve`, {
      method: 'PATCH',
      token: staffToken,
      body: { note: 'Đã gọi xác nhận SĐT khách hàng và xuất kho' },
    });
    assert.strictEqual(approveSuccess.status, 200);
    assert.strictEqual(approveSuccess.json.data.status, 'APPROVED');
    assert.ok(approveSuccess.json.data.invoice.invoice_code.startsWith('HD-'));
    const generatedInvoiceId = approveSuccess.json.data.invoice.id;

    // Tồn kho giảm đúng số lượng: SP #1 (35 -> 33), SP #7 (45 -> 44)
    const prod1AfterApprove = (await apiRequest('/products/1')).json.data;
    const prod7AfterApprove = (await apiRequest('/products/7')).json.data;
    assert.strictEqual(prod1AfterApprove.stock_quantity, 33);
    assert.strictEqual(prod7AfterApprove.stock_quantity, 44);
    logPass(
      `Duyệt đơn #${createdOrderId} thành công: trừ tồn kho chính xác (35->33, 45->44) & tự sinh hóa đơn ${approveSuccess.json.data.invoice.invoice_code}`
    );

    // Kiểm tra chi tiết phiếu in hóa đơn & doanh thu tăng lên
    const invoiceDetailRes = await apiRequest(`/staff/invoices/${generatedInvoiceId}`, {
      token: staffToken,
    });
    assert.strictEqual(invoiceDetailRes.status, 200);
    assert.strictEqual(invoiceDetailRes.json.data.invoice.total_amount, 1265000);
    assert.strictEqual(invoiceDetailRes.json.data.items.length, 2);

    const reportAfterApprove = await apiRequest('/staff/reports/summary?group_by=day', {
      token: staffToken,
    });
    assert.strictEqual(reportAfterApprove.json.data.kpis.total_revenue, 7500000 + 1265000);
    logPass('Phiếu in hóa đơn đầy đủ thông tin & Doanh thu cộng thêm đúng 1.265.000đ (8.765.000đ)');

    // 4.4. Chặn hủy đơn APPROVED khi lý do trống / chỉ có khoảng trắng -> 400 VALIDATION_ERROR
    const blankCancelApproved = await apiRequest(`/staff/orders/${createdOrderId}/cancel`, {
      method: 'PATCH',
      token: staffToken,
      body: { reason: '   ' },
    });
    assert.strictEqual(blankCancelApproved.status, 400);
    assert.strictEqual(blankCancelApproved.json.code, 'VALIDATION_ERROR');
    logPass('Chặn hủy đơn APPROVED không có lý do kiểm toán (400 VALIDATION_ERROR)');

    // Nhân viên HỦY ĐƠN ĐÃ DUYỆT (APPROVED -> CANCELLED) -> Hoàn kho + Lưu audit cancelled_by/cancelled_at/cancel_reason
    const cancelApprovedRes = await apiRequest(`/staff/orders/${createdOrderId}/cancel`, {
      method: 'PATCH',
      token: staffToken,
      body: { reason: 'Khách liên hệ xin hủy trước khi shipper lấy hàng' },
    });
    assert.strictEqual(cancelApprovedRes.status, 200);
    assert.strictEqual(cancelApprovedRes.json.data.previous_status, 'APPROVED');
    assert.strictEqual(cancelApprovedRes.json.data.status, 'CANCELLED');
    assert.strictEqual(cancelApprovedRes.json.data.restocked, true);
    assert.strictEqual(cancelApprovedRes.json.data.cancelled_by, 2);

    const cancelledOrderDetail = (
      await apiRequest(`/staff/orders/${createdOrderId}`, { token: staffToken })
    ).json.data;
    assert.strictEqual(cancelledOrderDetail.cancelled_by, 2);
    assert.ok(cancelledOrderDetail.cancelled_by_name);
    assert.ok(cancelledOrderDetail.cancelled_at);
    assert.strictEqual(
      cancelledOrderDetail.cancel_reason,
      'Khách liên hệ xin hủy trước khi shipper lấy hàng'
    );
    assert.strictEqual(cancelledOrderDetail.note, 'Giao giờ hành chính');

    const prod1AfterRestock = (await apiRequest('/products/1')).json.data;
    const prod7AfterRestock = (await apiRequest('/products/7')).json.data;
    assert.strictEqual(prod1AfterRestock.stock_quantity, 35);
    assert.strictEqual(prod7AfterRestock.stock_quantity, 45);

    const invoiceAfterCancel = (
      await apiRequest(`/staff/invoices/${generatedInvoiceId}`, { token: staffToken })
    ).json.data;
    assert.ok(
      invoiceAfterCancel.invoice.note.includes('[ĐÃ HỦY ĐƠN - HOÀN KHO]'),
      'Ghi chú hóa đơn phải gắn nhãn [ĐÃ HỦY ĐƠN - HOÀN KHO]'
    );

    const reportAfterCancel = await apiRequest('/staff/reports/summary', { token: staffToken });
    assert.strictEqual(
      reportAfterCancel.json.data.kpis.total_revenue,
      7500000,
      'Doanh thu báo cáo tuyệt đối không tính đơn đã hủy'
    );
    logPass(
      'Hủy đơn APPROVED -> CANCELLED: hoàn trả tồn kho (33->35, 44->45), lưu audit cancelled_by/cancel_reason & loại trừ khỏi doanh thu'
    );

    // 4.4b. Kiểm thử Race Condition duyệt đồng thời 2 đơn tranh nhau 2 SP #8 cuối cùng (Promise.all)
    const raceOrderA = await apiRequest('/orders', {
      method: 'POST',
      token: customerToken,
      body: {
        recipient_name: 'Race Test A',
        recipient_phone: '0912345678',
        shipping_address: '45 Lê Lợi, Quận 1, TP.HCM',
        payment_method: 'COD',
        items: [{ product_id: 8, quantity: 2 }],
      },
    });
    const raceOrderB = await apiRequest('/orders', {
      method: 'POST',
      token: customerToken,
      body: {
        recipient_name: 'Race Test B',
        recipient_phone: '0912345678',
        shipping_address: '45 Lê Lợi, Quận 1, TP.HCM',
        payment_method: 'COD',
        items: [{ product_id: 8, quantity: 2 }],
      },
    });
    assert.strictEqual(raceOrderA.status, 201);
    assert.strictEqual(raceOrderB.status, 201);

    const [raceResA, raceResB] = await Promise.all([
      apiRequest(`/staff/orders/${raceOrderA.json.data.id}/approve`, {
        method: 'PATCH',
        token: staffToken,
      }),
      apiRequest(`/staff/orders/${raceOrderB.json.data.id}/approve`, {
        method: 'PATCH',
        token: staffToken,
      }),
    ]);

    const raceStatuses = [raceResA.status, raceResB.status].sort((a, b) => a - b);
    assert.deepStrictEqual(
      raceStatuses,
      [200, 400],
      'Duyệt đồng thời 2 đơn tranh cùng tồn kho: đúng 1 đơn thành công (200), 1 đơn bị chặn thiếu kho (400)'
    );
    const failedRace = raceResA.status === 400 ? raceResA : raceResB;
    const wonOrderId = raceResA.status === 200 ? raceOrderA.json.data.id : raceOrderB.json.data.id;
    assert.strictEqual(failedRace.json.code, 'INSUFFICIENT_STOCK');
    const prod8AfterRace = (await apiRequest('/products/8')).json.data;
    assert.strictEqual(prod8AfterRace.stock_quantity, 0, 'Tồn kho SP #8 sau cuộc đua phải là 0, không âm');

    // Hủy hoàn kho đơn thắng cuộc để trả lại dữ liệu sạch
    const cleanupRaceCancel = await apiRequest(`/staff/orders/${wonOrderId}/cancel`, {
      method: 'PATCH',
      token: staffToken,
      body: { reason: 'Hoàn kho sau kịch bản kiểm thử race condition' },
    });
    assert.strictEqual(cleanupRaceCancel.status, 200);
    assert.strictEqual((await apiRequest('/products/8')).json.data.stock_quantity, 2);
    logPass('Promise.all Concurrent Oversell Race: SELECT FOR UPDATE chặn oversell tuyệt đối (1 thắng, 1 bị chặn 400)');

    // 4.5. Nhân viên HỦY ĐƠN CHỜ DUYỆT #6 (PENDING -> CANCELLED) -> Tồn kho giữ nguyên không đổi
    const prod15Before = (await apiRequest('/products/15')).json.data.stock_quantity;
    const cancelPendingRes = await apiRequest('/staff/orders/6/cancel', {
      method: 'PATCH',
      token: staffToken,
      body: { reason: 'Khách đặt nhầm địa chỉ' },
    });
    assert.strictEqual(cancelPendingRes.status, 200);
    assert.strictEqual(cancelPendingRes.json.data.previous_status, 'PENDING');
    assert.strictEqual(cancelPendingRes.json.data.restocked, false);

    const prod1AfterPendingCancel = (await apiRequest('/products/1')).json.data.stock_quantity;
    const prod15AfterPendingCancel = (await apiRequest('/products/15')).json.data.stock_quantity;
    assert.strictEqual(prod1AfterPendingCancel, 35);
    assert.strictEqual(prod15AfterPendingCancel, prod15Before);
    logPass('Hủy đơn PENDING -> CANCELLED (#6): tồn kho giữ nguyên không thay đổi');

    // -------------------------------------------------------------------------
    // PHẦN 5: QUẢN LÝ KHO SẢN PHẨM, CHẶN GIÁ RỖNG/NULL/JAVASCRIPT URL & XÓA AN TOÀN
    // -------------------------------------------------------------------------
    console.log('\n--- 5. Kiểm thử CRUD Sản phẩm, Validate nghiêm ngặt & Bảo toàn Khóa ngoại ---');

    const badNullPriceProd = await apiRequest('/staff/products', {
      method: 'POST',
      token: staffToken,
      body: {
        name: 'SP Giá Null',
        category_id: 1,
        brand_id: 1,
        price: null,
        stock_quantity: 10,
      },
    });
    assert.strictEqual(badNullPriceProd.status, 400);

    const badJsUrlProd = await apiRequest('/staff/products', {
      method: 'POST',
      token: staffToken,
      body: {
        name: 'SP Ảnh XSS',
        category_id: 1,
        brand_id: 1,
        price: 150000,
        stock_quantity: 10,
        image_url: 'javascript:alert(1)',
      },
    });
    assert.strictEqual(badJsUrlProd.status, 400);
    logPass('Chặn price=null/"" và image_url giao thức javascript: tại /api/staff/products');

    const newProdRes = await apiRequest('/staff/products', {
      method: 'POST',
      token: staffToken,
      body: {
        name: 'Xịt Khoáng Làm Dịu Da La Roche-Posay Thermal Spring Water',
        category_id: 1,
        brand_id: 1,
        price: 285000,
        stock_quantity: 25,
        volume: '150ml',
        skin_type: 'Da nhạy cảm',
        description: 'Xịt khoáng làm dịu kích ứng tức thì.',
      },
    });
    assert.strictEqual(newProdRes.status, 201);
    const newProdId = newProdRes.json.data.id;

    // Gửi price: "" khi update phải báo lỗi 400 thay vì ghi đè giá thành 0
    const badEmptyPriceUpdate = await apiRequest(`/staff/products/${newProdId}`, {
      method: 'PUT',
      token: staffToken,
      body: { price: '' },
    });
    assert.strictEqual(badEmptyPriceUpdate.status, 400);

    const updProdRes = await apiRequest(`/staff/products/${newProdId}`, {
      method: 'PUT',
      token: staffToken,
      body: { stock_quantity: 50, price: 275000, version: newProdRes.json.data.version },
    });
    assert.strictEqual(updProdRes.status, 200);
    assert.strictEqual(updProdRes.json.data.stock_quantity, 50);
    assert.strictEqual(updProdRes.json.data.version, newProdRes.json.data.version + 1);

    // Kiểm thử Optimistic Locking: gửi version cũ -> 409 CONFLICT
    const staleVersionRes = await apiRequest(`/staff/products/${newProdId}`, {
      method: 'PUT',
      token: staffToken,
      body: { price: 260000, version: newProdRes.json.data.version },
    });
    assert.strictEqual(staleVersionRes.status, 409);
    assert.strictEqual(staleVersionRes.json.code, 'CONFLICT');

    // Kiểm thử PATCH /staff/products/:id/stock điều chỉnh tồn kho nguyên tử theo delta
    const stockAddRes = await apiRequest(`/staff/products/${newProdId}/stock`, {
      method: 'PATCH',
      token: staffToken,
      body: { delta: 15, reason: 'Nhập bổ sung lô mới' },
    });
    assert.strictEqual(stockAddRes.status, 200);
    assert.strictEqual(stockAddRes.json.data.previous_stock, 50);
    assert.strictEqual(stockAddRes.json.data.stock_quantity, 65);
    assert.strictEqual(stockAddRes.json.data.version, updProdRes.json.data.version + 1);

    const stockNegFail = await apiRequest(`/staff/products/${newProdId}/stock`, {
      method: 'PATCH',
      token: staffToken,
      body: { delta: -100, reason: 'Kiểm thử âm kho' },
    });
    assert.strictEqual(stockNegFail.status, 400);
    assert.strictEqual(stockNegFail.json.code, 'INSUFFICIENT_STOCK');
    logPass('Optimistic Locking (409 CONFLICT trên version cũ) & PATCH /staff/products/:id/stock nguyên tử');

    // Xóa SP mới chưa có đơn hàng -> DELETED
    const delCleanProd = await apiRequest(`/staff/products/${newProdId}`, {
      method: 'DELETE',
      token: staffToken,
    });
    assert.strictEqual(delCleanProd.status, 200);
    assert.strictEqual(delCleanProd.json.data.action, 'DELETED');

    // Xóa SP #1 đã có trong order_details -> SOFT_HIDDEN
    const delUsedProd = await apiRequest('/staff/products/1', {
      method: 'DELETE',
      token: staffToken,
    });
    assert.strictEqual(delUsedProd.status, 200);
    assert.strictEqual(delUsedProd.json.data.action, 'SOFT_HIDDEN');
    assert.strictEqual(delUsedProd.json.data.status, 'HIDDEN');

    // Khách hàng truy cập SP #1 đã ẩn -> 404 NOT_FOUND
    const hiddenCheckPublic = await apiRequest('/products/1');
    assert.strictEqual(hiddenCheckPublic.status, 404);
    logPass('CRUD Sản phẩm (Transaction FOR UPDATE) & Xóa an toàn (DELETED vs SOFT_HIDDEN)');

    // -------------------------------------------------------------------------
    // PHẦN 5B (PHASE 2): SELF-CANCEL, FULFILLMENT & PAYMENT, TAXONOMY CRUD, IMAGE UPLOAD, FORGOT/RESET PASSWORD
    // -------------------------------------------------------------------------
    console.log('\n--- 5B. Kiểm thử Phase 2 (Self-Cancel, Fulfillment, Taxonomy CRUD, Upload Ảnh, Quên Mật khẩu) ---');

    // 5B.1. Khách hàng tự hủy đơn PENDING (PATCH /api/orders/my-orders/:id/cancel)
    const prod2StockBefore = (await apiRequest('/products/2')).json.data.stock_quantity;
    const selfCancelOrderCreate = await apiRequest('/orders', {
      method: 'POST',
      token: customerToken,
      body: {
        recipient_name: 'Nguyễn Thảo Vy',
        recipient_phone: '0912345678',
        shipping_address: '45 Lê Lợi, Quận 1, TP.HCM',
        payment_method: 'COD',
        items: [{ product_id: 2, quantity: 1 }],
      },
    });
    assert.strictEqual(selfCancelOrderCreate.status, 201);
    assert.strictEqual(selfCancelOrderCreate.json.data.payment_status, 'UNPAID');
    assert.strictEqual(selfCancelOrderCreate.json.data.subtotal_amount, 435000);
    assert.strictEqual(selfCancelOrderCreate.json.data.shipping_fee, 30000);
    assert.strictEqual(selfCancelOrderCreate.json.data.total_amount, 465000);
    const selfCancelOrderId = selfCancelOrderCreate.json.data.id;

    // Chặn tự hủy đơn của khách khác (IDOR -> 404) & chặn tự hủy đơn đã duyệt #5 (400 INVALID_ORDER_STATUS)
    const idorCancelRes = await apiRequest('/orders/my-orders/7/cancel', {
      method: 'PATCH',
      token: customerToken,
      body: { reason: 'Thử hủy đơn người khác' },
    });
    assert.strictEqual(idorCancelRes.status, 404);

    const nonPendingSelfCancel = await apiRequest('/orders/my-orders/5/cancel', {
      method: 'PATCH',
      token: customerToken,
      body: { reason: 'Đổi ý' },
    });
    assert.strictEqual(nonPendingSelfCancel.status, 400);
    assert.strictEqual(nonPendingSelfCancel.json.code, 'INVALID_ORDER_STATUS');

    const selfCancelOk = await apiRequest(`/orders/my-orders/${selfCancelOrderId}/cancel`, {
      method: 'PATCH',
      token: customerToken,
      body: { reason: 'Đặt nhầm dung tích sản phẩm' },
    });
    assert.strictEqual(selfCancelOk.status, 200);
    assert.strictEqual(selfCancelOk.json.data.status, 'CANCELLED');
    assert.strictEqual(selfCancelOk.json.data.cancelled_by, 4);
    assert.strictEqual(selfCancelOk.json.data.cancel_reason, 'Đặt nhầm dung tích sản phẩm');
    assert.strictEqual((await apiRequest('/products/2')).json.data.stock_quantity, prod2StockBefore);
    logPass('PATCH /orders/my-orders/:id/cancel tự hủy đơn PENDING, chặn IDOR & chặn hủy đơn không phải PENDING');

    // 5B.2. Vòng đời Fulfillment (APPROVED -> SHIPPING -> DELIVERED + auto-PAID) & Thanh toán & Hủy SHIPPING hoàn kho + REFUNDED
    const phase2ReportBefore = await apiRequest('/staff/reports/summary', { token: staffToken });
    assert.strictEqual(phase2ReportBefore.status, 200);
    assert.strictEqual(phase2ReportBefore.json.data.kpis.confirmed_orders, 4);
    assert.strictEqual(phase2ReportBefore.json.data.kpis.approved_orders, 1);
    assert.strictEqual(phase2ReportBefore.json.data.kpis.shipping_orders, 1);
    assert.strictEqual(phase2ReportBefore.json.data.kpis.delivered_orders, 2);

    // Chuyển đơn #5 (APPROVED / UNPAID) -> SHIPPING -> DELIVERED (tự động set PAID)
    const shipOrder5 = await apiRequest('/staff/orders/5/status', {
      method: 'PATCH',
      token: staffToken,
      body: { status: 'SHIPPING' },
    });
    assert.strictEqual(shipOrder5.status, 200);
    assert.strictEqual(shipOrder5.json.data.status, 'SHIPPING');
    assert.strictEqual(shipOrder5.json.data.payment_status, 'UNPAID');

    const deliverOrder5 = await apiRequest('/staff/orders/5/status', {
      method: 'PATCH',
      token: staffToken,
      body: { status: 'DELIVERED' },
    });
    assert.strictEqual(deliverOrder5.status, 200);
    assert.strictEqual(deliverOrder5.json.data.status, 'DELIVERED');
    assert.strictEqual(deliverOrder5.json.data.payment_status, 'PAID');

    // Chặn hủy đơn đã DELIVERED (#5)
    const cancelDeliveredRes = await apiRequest('/staff/orders/5/cancel', {
      method: 'PATCH',
      token: staffToken,
      body: { reason: 'Thử hủy đơn đã giao' },
    });
    assert.strictEqual(cancelDeliveredRes.status, 400);
    assert.strictEqual(cancelDeliveredRes.json.code, 'INVALID_ORDER_STATUS');

    // Cập nhật payment_status độc lập trên đơn #7 (PENDING): UNPAID -> PAID hợp lệ, REFUNDED bị chặn
    const badRefundOnPending = await apiRequest('/staff/orders/7/status', {
      method: 'PATCH',
      token: staffToken,
      body: { payment_status: 'REFUNDED' },
    });
    assert.strictEqual(badRefundOnPending.status, 400);
    assert.strictEqual(badRefundOnPending.json.code, 'INVALID_PAYMENT_STATUS');

    const markPaidOrder7 = await apiRequest('/staff/orders/7/status', {
      method: 'PATCH',
      token: staffToken,
      body: { payment_status: 'PAID' },
    });
    assert.strictEqual(markPaidOrder7.status, 200);
    assert.strictEqual(markPaidOrder7.json.data.payment_status, 'PAID');

    // Hủy đơn #3 đang SHIPPING + PAID -> hoàn kho SP #20 & #7 và tự động chuyển payment_status -> REFUNDED
    const prod20BeforeCancel3 = (await apiRequest('/products/20')).json.data.stock_quantity;
    const prod7BeforeCancel3 = (await apiRequest('/products/7')).json.data.stock_quantity;
    const cancelShipping3 = await apiRequest('/staff/orders/3/cancel', {
      method: 'PATCH',
      token: staffToken,
      body: { reason: 'Khách không nhận hàng sau 3 lần giao thất bại' },
    });
    assert.strictEqual(cancelShipping3.status, 200);
    assert.strictEqual(cancelShipping3.json.data.previous_status, 'SHIPPING');
    assert.strictEqual(cancelShipping3.json.data.status, 'CANCELLED');
    assert.strictEqual(cancelShipping3.json.data.payment_status, 'REFUNDED');
    assert.strictEqual(cancelShipping3.json.data.restocked, true);
    assert.strictEqual((await apiRequest('/products/20')).json.data.stock_quantity, prod20BeforeCancel3 + 1);
    assert.strictEqual((await apiRequest('/products/7')).json.data.stock_quantity, prod7BeforeCancel3 + 1);
    logPass('Fulfillment APPROVED->SHIPPING->DELIVERED (auto-PAID), chặn hủy DELIVERED & hủy SHIPPING hoàn kho + REFUNDED');

    // 5B.3. Lọc hóa đơn theo ?order_status=ACTIVE / CANCELLED / DELIVERED + payment_status
    const activeInvRes = await apiRequest('/staff/invoices?order_status=ACTIVE', { token: staffToken });
    assert.strictEqual(activeInvRes.status, 200);
    assert.ok(activeInvRes.json.data.length >= 3);
    assert.ok(activeInvRes.json.data.every((inv) => ['APPROVED', 'SHIPPING', 'DELIVERED'].includes(inv.order_status)));
    assert.ok(activeInvRes.json.data.every((inv) => ['UNPAID', 'PAID', 'REFUNDED'].includes(inv.payment_status)));

    const cancelledInvRes = await apiRequest('/staff/invoices?order_status=CANCELLED', { token: staffToken });
    assert.strictEqual(cancelledInvRes.status, 200);
    assert.ok(cancelledInvRes.json.data.some((inv) => inv.order_id === 3 && inv.payment_status === 'REFUNDED'));
    logPass('GET /staff/invoices?order_status=ACTIVE|CANCELLED lọc chuẩn xác & trả về payment_status');

    // 5B.4. CRUD Danh mục & Thương hiệu (/api/staff/categories, /api/staff/brands) + chặn xóa 409 CONFLICT
    const staffCatsRes = await apiRequest('/staff/categories', { token: staffToken });
    assert.strictEqual(staffCatsRes.status, 200);
    assert.strictEqual(staffCatsRes.json.data.length, 5);

    const createCatRes = await apiRequest('/staff/categories', {
      method: 'POST',
      token: staffToken,
      body: { name: 'Dụng cụ làm đẹp', description: 'Cọ trang điểm, bông mút và phụ kiện' },
    });
    assert.strictEqual(createCatRes.status, 201);
    const createdCatId = createCatRes.json.data.id;

    const dupCatRes = await apiRequest('/staff/categories', {
      method: 'POST',
      token: staffToken,
      body: { name: 'Dụng cụ làm đẹp' },
    });
    assert.strictEqual(dupCatRes.status, 409);
    assert.strictEqual(dupCatRes.json.code, 'DUPLICATE_ENTRY');

    const updCatRes = await apiRequest(`/staff/categories/${createdCatId}`, {
      method: 'PUT',
      token: staffToken,
      body: { name: 'Phụ kiện làm đẹp', description: 'Cập nhật mô tả phụ kiện' },
    });
    assert.strictEqual(updCatRes.status, 200);
    assert.strictEqual(updCatRes.json.data.name, 'Phụ kiện làm đẹp');

    const delUsedCatRes = await apiRequest('/staff/categories/1', {
      method: 'DELETE',
      token: staffToken,
    });
    assert.strictEqual(delUsedCatRes.status, 409);
    assert.strictEqual(delUsedCatRes.json.code, 'CONFLICT');

    const delUnusedCatRes = await apiRequest(`/staff/categories/${createdCatId}`, {
      method: 'DELETE',
      token: staffToken,
    });
    assert.strictEqual(delUnusedCatRes.status, 200);

    const createBrandRes = await apiRequest('/staff/brands', {
      method: 'POST',
      token: staffToken,
      body: { name: 'CeraVe', origin: 'Mỹ', description: 'Dược mỹ phẩm phục hồi hàng rào da' },
    });
    assert.strictEqual(createBrandRes.status, 201);
    const createdBrandId = createBrandRes.json.data.id;

    const dupBrandRes = await apiRequest('/staff/brands', {
      method: 'POST',
      token: staffToken,
      body: { name: 'CeraVe', origin: 'Mỹ' },
    });
    assert.strictEqual(dupBrandRes.status, 409);

    const updBrandRes = await apiRequest(`/staff/brands/${createdBrandId}`, {
      method: 'PUT',
      token: staffToken,
      body: { name: 'CeraVe Official', origin: 'Hoa Kỳ', description: 'Dược mỹ phẩm chuẩn Mỹ' },
    });
    assert.strictEqual(updBrandRes.status, 200);
    assert.strictEqual(updBrandRes.json.data.origin, 'Hoa Kỳ');

    const delUsedBrandRes = await apiRequest('/staff/brands/1', {
      method: 'DELETE',
      token: staffToken,
    });
    assert.strictEqual(delUsedBrandRes.status, 409);
    assert.strictEqual(delUsedBrandRes.json.code, 'CONFLICT');

    const delUnusedBrandRes = await apiRequest(`/staff/brands/${createdBrandId}`, {
      method: 'DELETE',
      token: staffToken,
    });
    assert.strictEqual(delUnusedBrandRes.status, 200);
    logPass('CRUD Danh mục & Thương hiệu (/staff/categories, /staff/brands) + chặn trùng 409 & chặn xóa còn SP 409');

    // 5B.5. Tải ảnh sản phẩm trực tiếp (/api/staff/uploads/product-image), kiểm tra Magic Bytes & phục vụ tĩnh /uploads
    const spoofedUpload = await apiRequest('/staff/uploads/product-image', {
      method: 'POST',
      token: staffToken,
      body: {
        filename: 'fake.png',
        data_url: `data:image/png;base64,${Buffer.from('not-a-real-png-file-payload').toString('base64')}`,
      },
    });
    assert.strictEqual(spoofedUpload.status, 400);
    assert.strictEqual(spoofedUpload.json.code, 'VALIDATION_ERROR');

    // 1x1 PNG hợp lệ (magic bytes 89 50 4E 47 0D 0A 1A 0A)
    const tinyPngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const validUpload = await apiRequest('/staff/uploads/product-image', {
      method: 'POST',
      token: staffToken,
      body: {
        filename: 'sample.png',
        data_url: `data:image/png;base64,${tinyPngBase64}`,
      },
    });
    assert.strictEqual(validUpload.status, 201);
    const uploadedImageUrl = validUpload.json.data.image_url;
    assert.ok(uploadedImageUrl.startsWith('/uploads/products/') && uploadedImageUrl.endsWith('.png'));
    assert.strictEqual(validUpload.json.data.mime_type, 'image/png');

    // Kiểm tra tải trực tiếp file tĩnh qua /uploads/products/...
    const staticImgRes = await fetch(`http://127.0.0.1:${port}${uploadedImageUrl}`);
    assert.strictEqual(staticImgRes.status, 200);
    assert.ok(staticImgRes.headers.get('content-type').includes('image/png'));

    // Tạo sản phẩm mới dùng chính đường dẫn ảnh local /uploads/products/...
    const localImgProd = await apiRequest('/staff/products', {
      method: 'POST',
      token: staffToken,
      body: {
        name: 'Sản Phẩm Test Ảnh Local Upload',
        category_id: 1,
        brand_id: 1,
        price: 199000,
        stock_quantity: 10,
        image_url: uploadedImageUrl,
      },
    });
    assert.strictEqual(localImgProd.status, 201);
    assert.strictEqual(localImgProd.json.data.image_url, uploadedImageUrl);

    // Dọn dẹp SP test & file ảnh test
    await apiRequest(`/staff/products/${localImgProd.json.data.id}`, {
      method: 'DELETE',
      token: staffToken,
    });
    const uploadedFileDiskPath = path.resolve(__dirname, '..', uploadedImageUrl.replace(/^\//, ''));
    if (fs.existsSync(uploadedFileDiskPath)) {
      fs.unlinkSync(uploadedFileDiskPath);
    }
    logPass('Upload ảnh sản phẩm trực tiếp (Magic Bytes check), truy cập tĩnh /uploads & gán vào sản phẩm mới');

    // 5B.6. Luồng Quên mật khẩu & Đặt lại mật khẩu (POST /api/auth/forgot-password & /reset-password)
    const unknownForgot = await apiRequest('/auth/forgot-password', {
      method: 'POST',
      body: { identifier: 'khong_ton_tai_xyz@gmail.com' },
    });
    assert.strictEqual(unknownForgot.status, 200);
    assert.strictEqual(unknownForgot.json.data.dev_reset_code, undefined);

    const validForgot = await apiRequest('/auth/forgot-password', {
      method: 'POST',
      body: { identifier: 'minhanh' },
    });
    assert.strictEqual(validForgot.status, 200);
    const devResetCode = validForgot.json.data.dev_reset_code;
    assert.ok(/^\d{6}$/.test(devResetCode), 'Môi trường non-production phải trả về dev_reset_code 6 chữ số');

    const wrongResetCode = await apiRequest('/auth/reset-password', {
      method: 'POST',
      body: {
        identifier: 'minhanh',
        reset_code: devResetCode === '000000' ? '111111' : '000000',
        new_password: 'newpassword2026',
      },
    });
    assert.strictEqual(wrongResetCode.status, 400);
    assert.strictEqual(wrongResetCode.json.code, 'INVALID_RESET_CODE');

    const okReset = await apiRequest('/auth/reset-password', {
      method: 'POST',
      body: {
        identifier: 'minhanh',
        reset_code: devResetCode,
        new_password: 'newpassword2026',
      },
    });
    assert.strictEqual(okReset.status, 200);

    // Mã đã dùng không được phép dùng lại
    const reuseReset = await apiRequest('/auth/reset-password', {
      method: 'POST',
      body: {
        identifier: 'minhanh',
        reset_code: devResetCode,
        new_password: 'anotherpassword2026',
      },
    });
    assert.strictEqual(reuseReset.status, 400);
    assert.strictEqual(reuseReset.json.code, 'INVALID_RESET_CODE');

    // Đăng nhập lại minhanh với mật khẩu cũ thất bại & mật khẩu mới thành công
    const oldPwdLogin = await apiRequest('/auth/login', {
      method: 'POST',
      body: { username: 'minhanh', password: '123456', portal: 'CUSTOMER' },
    });
    assert.strictEqual(oldPwdLogin.status, 401);

    const newPwdLogin = await apiRequest('/auth/login', {
      method: 'POST',
      body: { username: 'minhanh', password: 'newpassword2026', portal: 'CUSTOMER' },
    });
    assert.strictEqual(newPwdLogin.status, 200);
    logPass('POST /auth/forgot-password (chống enumeration) & /auth/reset-password (mã 6 số 1 lần) + đăng nhập mật khẩu mới');

    // -------------------------------------------------------------------------
    // PHẦN 5C (PHASE 3): REVIEWS, VOUCHERS + SHIPPING 499K, WISHLIST, SERVER CART, STOCK MOVEMENTS & CSV
    // -------------------------------------------------------------------------
    console.log('\n--- 5C. Kiểm thử Phase 3 (Reviews, Vouchers & Ship 499K, Wishlist, Server Cart, Stock Ledger, CSV) ---');

    // 5C.1. Product Reviews & Real Ratings (403 unpurchased + 201 verified purchase + avg_rating)
    const prod2ReviewsRes = await apiRequest('/products/2/reviews');
    assert.strictEqual(prod2ReviewsRes.status, 200);
    assert.strictEqual(prod2ReviewsRes.json.data.summary.review_count, 1);
    assert.strictEqual(prod2ReviewsRes.json.data.summary.avg_rating, 5);
    assert.strictEqual(prod2ReviewsRes.json.data.reviews[0].verified_purchase, true);

    const prod2CatalogRes = await apiRequest('/products/2');
    assert.strictEqual(prod2CatalogRes.status, 200);
    assert.strictEqual(prod2CatalogRes.json.data.avg_rating, 5);
    assert.strictEqual(prod2CatalogRes.json.data.review_count, 1);

    const prod3CatalogRes = await apiRequest('/products/3');
    assert.strictEqual(prod3CatalogRes.json.data.avg_rating, 0);
    assert.strictEqual(prod3CatalogRes.json.data.review_count, 0);

    // Chặn đánh giá sản phẩm chưa mua giao thành công (khachhang chưa có đơn DELIVERED chứa SP #3)
    const unpurchasedReview = await apiRequest('/products/3/reviews', {
      method: 'POST',
      token: customerToken,
      body: { rating: 5, comment: 'Thử đánh giá khi chưa mua' },
    });
    assert.strictEqual(unpurchasedReview.status, 403);
    assert.strictEqual(unpurchasedReview.json.code, 'FORBIDDEN');

    // Đơn #5 của khachhang vừa chuyển DELIVERED ở bước 5B.2 (chứa SP #5) -> đánh giá thành công 201
    const createReviewRes = await apiRequest('/products/5/reviews', {
      method: 'POST',
      token: customerToken,
      body: { rating: 5, comment: 'Serum trà xanh cấp ẩm rất tốt, thấm nhanh không nhờn rít!' },
    });
    assert.strictEqual(createReviewRes.status, 201);
    assert.strictEqual(createReviewRes.json.data.summary.avg_rating, 5);
    assert.strictEqual(createReviewRes.json.data.summary.review_count, 1);

    const prod5AfterReview = await apiRequest('/products/5');
    assert.strictEqual(prod5AfterReview.json.data.avg_rating, 5);
    assert.strictEqual(prod5AfterReview.json.data.review_count, 1);

    // Upsert cập nhật lại đánh giá của chính mình (rating: 4) -> 200
    const updateReviewRes = await apiRequest('/products/5/reviews', {
      method: 'POST',
      token: customerToken,
      body: { rating: 4, comment: 'Cập nhật đánh giá sau 2 tuần sử dụng.' },
    });
    assert.strictEqual(updateReviewRes.status, 200);
    assert.strictEqual(updateReviewRes.json.data.summary.avg_rating, 4);
    assert.strictEqual(updateReviewRes.json.data.summary.review_count, 1);
    logPass('Đánh giá sản phẩm: chặn chưa mua (403), tạo mới đã nhận hàng (201), upsert (200) & đồng bộ avg_rating');

    // 5C.2. Vouchers, 499K Shipping Engine, Usage Increment & Decrement on Cancel, Staff Voucher CRUD
    const publicVouchersRes = await apiRequest('/vouchers/public');
    assert.strictEqual(publicVouchersRes.status, 200);
    assert.ok(publicVouchersRes.json.data.length >= 3);
    assert.ok(publicVouchersRes.json.data.some((v) => v.code === 'LUMIERE10'));

    const validVoucherCheck = await apiRequest('/vouchers/validate', {
      method: 'POST',
      body: { code: 'lumiere10', subtotal: 400000 },
    });
    assert.strictEqual(validVoucherCheck.status, 200);
    assert.strictEqual(validVoucherCheck.json.data.shipping_fee, 30000);
    assert.strictEqual(validVoucherCheck.json.data.discount_amount, 40000);
    assert.strictEqual(validVoucherCheck.json.data.total_amount, 390000);

    const belowMinVoucher = await apiRequest('/vouchers/validate', {
      method: 'POST',
      body: { code: 'LUMIERE10', subtotal: 200000 },
    });
    assert.strictEqual(belowMinVoucher.status, 400);
    assert.strictEqual(belowMinVoucher.json.code, 'VALIDATION_ERROR');

    // Đặt đơn dưới 499K (1 x SP #2 = 435,000) áp dụng LUMIERE10 -> ship 30K, giảm 43,500, tổng 421,500
    const voucherOrderRes = await apiRequest('/orders', {
      method: 'POST',
      token: customerToken,
      body: {
        recipient_name: 'Nguyễn Thảo Vy',
        recipient_phone: '0912345678',
        shipping_address: '45 Lê Lợi, Quận 1, TP.HCM',
        payment_method: 'COD',
        voucher_code: 'lumiere10',
        items: [{ product_id: 2, quantity: 1 }],
      },
    });
    assert.strictEqual(voucherOrderRes.status, 201);
    assert.strictEqual(voucherOrderRes.json.data.subtotal_amount, 435000);
    assert.strictEqual(voucherOrderRes.json.data.shipping_fee, 30000);
    assert.strictEqual(voucherOrderRes.json.data.discount_amount, 43500);
    assert.strictEqual(voucherOrderRes.json.data.voucher_code, 'LUMIERE10');
    assert.strictEqual(voucherOrderRes.json.data.total_amount, 421500);

    const staffVouchersAfterUse = await apiRequest('/staff/vouchers?search=LUMIERE10', {
      token: staffToken,
    });
    assert.strictEqual(staffVouchersAfterUse.status, 200);
    assert.strictEqual(staffVouchersAfterUse.json.data[0].used_count, 1);

    // Hủy đơn -> used_count của LUMIERE10 phải hoàn về 0
    const cancelVoucherOrder = await apiRequest(
      `/orders/my-orders/${voucherOrderRes.json.data.id}/cancel`,
      {
        method: 'PATCH',
        token: customerToken,
        body: { reason: 'Kiểm thử hoàn lượt voucher' },
      }
    );
    assert.strictEqual(cancelVoucherOrder.status, 200);

    const staffVouchersAfterCancel = await apiRequest('/staff/vouchers?search=LUMIERE10', {
      token: staffToken,
    });
    assert.strictEqual(staffVouchersAfterCancel.json.data[0].used_count, 0);

    // Đơn >= 499K (1 x SP #5 = 560,000) -> miễn phí vận chuyển (shipping_fee = 0)
    const freeShipOrder = await apiRequest('/orders', {
      method: 'POST',
      token: customerToken,
      body: {
        recipient_name: 'Nguyễn Thảo Vy',
        recipient_phone: '0912345678',
        shipping_address: '45 Lê Lợi, Quận 1, TP.HCM',
        payment_method: 'COD',
        items: [{ product_id: 5, quantity: 1 }],
      },
    });
    assert.strictEqual(freeShipOrder.status, 201);
    assert.strictEqual(freeShipOrder.json.data.shipping_fee, 0);
    assert.strictEqual(freeShipOrder.json.data.total_amount, 560000);
    await apiRequest(`/orders/my-orders/${freeShipOrder.json.data.id}/cancel`, {
      method: 'PATCH',
      token: customerToken,
      body: { reason: 'Dọn dẹp đơn test free ship' },
    });

    // Staff Voucher CRUD + chặn trùng code 409
    const createVoucherRes = await apiRequest('/staff/vouchers', {
      method: 'POST',
      token: staffToken,
      body: {
        code: 'flash30k',
        description: 'Giảm nhanh 30K',
        discount_type: 'FIXED',
        discount_value: 30000,
        min_order_amount: 250000,
        usage_limit: 50,
      },
    });
    assert.strictEqual(createVoucherRes.status, 201);
    assert.strictEqual(createVoucherRes.json.data.code, 'FLASH30K');
    const createdVoucherId = createVoucherRes.json.data.id;

    const dupVoucherRes = await apiRequest('/staff/vouchers', {
      method: 'POST',
      token: staffToken,
      body: {
        code: 'FLASH30K',
        discount_type: 'FIXED',
        discount_value: 30000,
      },
    });
    assert.strictEqual(dupVoucherRes.status, 409);

    const updVoucherRes = await apiRequest(`/staff/vouchers/${createdVoucherId}`, {
      method: 'PUT',
      token: staffToken,
      body: { discount_value: 35000, status: 'INACTIVE' },
    });
    assert.strictEqual(updVoucherRes.status, 200);
    assert.strictEqual(updVoucherRes.json.data.discount_value, 35000);
    assert.strictEqual(updVoucherRes.json.data.status, 'INACTIVE');

    const delVoucherRes = await apiRequest(`/staff/vouchers/${createdVoucherId}`, {
      method: 'DELETE',
      token: staffToken,
    });
    assert.strictEqual(delVoucherRes.status, 200);
    logPass('Vouchers & Phí vận chuyển 499K (30K vs 0K), tăng/hoàn lượt used_count khi hủy & Staff Voucher CRUD');

    // 5C.3. Wishlist (Add idempotent / List / Remove)
    const addWish1 = await apiRequest('/wishlist/2', { method: 'POST', token: customerToken });
    assert.strictEqual(addWish1.status, 200);
    assert.ok(addWish1.json.data.product_ids.includes(2));

    const addWish1Again = await apiRequest('/wishlist/2', { method: 'POST', token: customerToken });
    assert.strictEqual(addWish1Again.status, 200);
    assert.strictEqual(addWish1Again.json.data.product_ids.filter((id) => id === 2).length, 1);

    await apiRequest('/wishlist/5', { method: 'POST', token: customerToken });
    const getWishRes = await apiRequest('/wishlist', { token: customerToken });
    assert.strictEqual(getWishRes.status, 200);
    assert.strictEqual(getWishRes.json.data.items.length, 2);
    assert.strictEqual(typeof getWishRes.json.data.items[0].avg_rating, 'number');

    const delWishRes = await apiRequest('/wishlist/2', { method: 'DELETE', token: customerToken });
    assert.strictEqual(delWishRes.status, 200);
    assert.ok(!delWishRes.json.data.product_ids.includes(2));
    logPass('Wishlist API (POST idempotent, GET kèm avg_rating & DELETE) hoạt động chuẩn xác');

    // 5C.4. Server-Side Persistent Cart (PUT clamp/drop + GET + DELETE)
    const syncCartRes = await apiRequest('/cart', {
      method: 'PUT',
      token: customerToken,
      body: {
        items: [
          { product_id: 2, quantity: 2 },
          { product_id: 8, quantity: 99 }, // tồn kho = 2 -> clamp xuống 2
          { product_id: 12, quantity: 1 }, // tồn kho = 0 -> loại bỏ
        ],
      },
    });
    assert.strictEqual(syncCartRes.status, 200);
    assert.strictEqual(syncCartRes.json.data.items.length, 2);
    const cartItem8 = syncCartRes.json.data.items.find((i) => i.product_id === 8);
    assert.strictEqual(cartItem8.quantity, 2);
    assert.ok(syncCartRes.json.data.warnings.length >= 2);

    const getCartRes = await apiRequest('/cart', { token: customerToken });
    assert.strictEqual(getCartRes.status, 200);
    assert.strictEqual(getCartRes.json.data.items.length, 2);

    const clearCartRes = await apiRequest('/cart', { method: 'DELETE', token: customerToken });
    assert.strictEqual(clearCartRes.status, 200);
    assert.strictEqual((await apiRequest('/cart', { token: customerToken })).json.data.items.length, 0);
    logPass('Server Cart API (PUT clamp tồn kho & lọc hết hàng, GET, DELETE) hoạt động chuẩn xác');

    // 5C.5. Stock Movements Ledger
    const stockMovementsRes = await apiRequest('/staff/stock-movements?page=1&limit=10', {
      token: staffToken,
    });
    assert.strictEqual(stockMovementsRes.status, 200);
    assert.ok(stockMovementsRes.json.data.length >= 4);
    assert.ok(stockMovementsRes.json.data[0].product_name);
    assert.ok(stockMovementsRes.json.data[0].actor_name);
    assert.strictEqual(typeof stockMovementsRes.json.data[0].change_amount, 'number');
    logPass('GET /api/staff/stock-movements ghi nhận đầy đủ biến động tồn kho kèm product_name & actor_name');

    // 5C.6. CSV Exports (UTF-8 BOM \uFEFF + text/csv + X-CSV-Truncated / X-CSV-Limit + CORS exposedHeaders)
    const revenueCsvRes = await fetch(`${baseUrl}/staff/reports/export-csv`, {
      headers: {
        Authorization: `Bearer ${staffToken}`,
        Origin: 'http://localhost:5173',
      },
    });
    assert.strictEqual(revenueCsvRes.status, 200);
    assert.ok(revenueCsvRes.headers.get('content-type').includes('text/csv'));
    assert.ok(revenueCsvRes.headers.get('content-disposition').includes('attachment'));
    assert.strictEqual(revenueCsvRes.headers.get('x-csv-truncated'), 'false');
    assert.strictEqual(revenueCsvRes.headers.get('x-csv-limit'), '5000');
    const exposedHeaders = (revenueCsvRes.headers.get('access-control-expose-headers') || '').toLowerCase();
    assert.ok(exposedHeaders.includes('x-csv-truncated'), 'CORS phải expose X-CSV-Truncated');
    assert.ok(exposedHeaders.includes('x-csv-limit'), 'CORS phải expose X-CSV-Limit');
    const revenueCsvBuf = Buffer.from(await revenueCsvRes.arrayBuffer());
    assert.strictEqual(revenueCsvBuf[0], 0xef, 'CSV phải bắt đầu bằng UTF-8 BOM (EF BB BF)');
    assert.strictEqual(revenueCsvBuf[1], 0xbb);
    assert.strictEqual(revenueCsvBuf[2], 0xbf);
    const revenueCsvText = revenueCsvBuf.slice(3).toString('utf8');
    assert.ok(revenueCsvText.includes('Mã hóa đơn'));

    const ordersCsvRes = await fetch(`${baseUrl}/staff/orders/export-csv?status=DELIVERED`, {
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    assert.strictEqual(ordersCsvRes.status, 200);
    assert.ok(ordersCsvRes.headers.get('content-type').includes('text/csv'));
    assert.strictEqual(ordersCsvRes.headers.get('x-csv-truncated'), 'false');
    assert.strictEqual(ordersCsvRes.headers.get('x-csv-limit'), '5000');
    const ordersCsvBuf = Buffer.from(await ordersCsvRes.arrayBuffer());
    assert.strictEqual(ordersCsvBuf[0], 0xef, 'CSV đơn hàng phải bắt đầu bằng UTF-8 BOM (EF BB BF)');
    assert.strictEqual(ordersCsvBuf[1], 0xbb);
    assert.strictEqual(ordersCsvBuf[2], 0xbf);
    const ordersCsvText = ordersCsvBuf.slice(3).toString('utf8');
    assert.ok(ordersCsvText.includes('DELIVERED'));
    logPass('CSV Exports (/staff/reports/export-csv & /staff/orders/export-csv) trả UTF-8 BOM, X-CSV-Truncated & CORS exposedHeaders');

    // -------------------------------------------------------------------------
    // PHẦN 6: QUẢN TRỊ ADMIN, CHẶN SELF-ACTION & SOFT_LOCKED USER
    // -------------------------------------------------------------------------
    console.log('\n--- 6. Kiểm thử Quản trị Admin, Chặn Self-Action & Khóa mềm User ---');

    const rolesRes = await apiRequest('/admin/roles', { token: adminToken });
    assert.strictEqual(rolesRes.status, 200);
    assert.strictEqual(rolesRes.json.data.length, 3);

    // Chặn Admin tự khóa, tự hạ quyền, tự xóa, tự đặt lại mật khẩu chính mình (user id = 1)
    const selfLock = await apiRequest('/admin/users/1/status', {
      method: 'PATCH',
      token: adminToken,
      body: { status: 'LOCKED' },
    });
    assert.strictEqual(selfLock.status, 400);
    assert.strictEqual(selfLock.json.code, 'SELF_ACTION_FORBIDDEN');

    const selfActive = await apiRequest('/admin/users/1/status', {
      method: 'PATCH',
      token: adminToken,
      body: { status: 'ACTIVE' },
    });
    assert.strictEqual(selfActive.status, 400);
    assert.strictEqual(selfActive.json.code, 'SELF_ACTION_FORBIDDEN');
    assert.ok(
      !selfActive.json.message.includes('tự khóa'),
      'Gửi { status: ACTIVE } cho chính mình không được báo sai là "tự khóa"'
    );

    const selfRole = await apiRequest('/admin/users/1/role', {
      method: 'PATCH',
      token: adminToken,
      body: { role_name: 'CUSTOMER' },
    });
    assert.strictEqual(selfRole.status, 400);
    assert.strictEqual(selfRole.json.code, 'SELF_ACTION_FORBIDDEN');

    const selfPwdPut = await apiRequest('/admin/users/1', {
      method: 'PUT',
      token: adminToken,
      body: { password: 'newadminpassword' },
    });
    assert.strictEqual(selfPwdPut.status, 400);
    assert.strictEqual(selfPwdPut.json.code, 'SELF_ACTION_FORBIDDEN');

    const conflictRolePut = await apiRequest(`/admin/users/${newCustomerId}`, {
      method: 'PUT',
      token: adminToken,
      body: { role_id: 1, role_name: 'CUSTOMER' },
    });
    assert.strictEqual(conflictRolePut.status, 400);
    assert.strictEqual(conflictRolePut.json.code, 'VALIDATION_ERROR');

    const selfDelete = await apiRequest('/admin/users/1', {
      method: 'DELETE',
      token: adminToken,
    });
    assert.strictEqual(selfDelete.status, 400);
    assert.strictEqual(selfDelete.json.code, 'SELF_ACTION_FORBIDDEN');
    logPass('Chặn Admin tự khóa / tự hạ quyền / tự đổi mật khẩu / tự xóa & chặn xung đột role_id-role_name');

    // Phân quyền & Khóa tức thời tài khoản đang có JWT hoạt động
    const changeRoleRes = await apiRequest(`/admin/users/${newCustomerId}/role`, {
      method: 'PATCH',
      token: adminToken,
      body: { role_name: 'SALES_STAFF' },
    });
    assert.strictEqual(changeRoleRes.status, 200);
    assert.strictEqual(changeRoleRes.json.data.role_name, 'SALES_STAFF');

    const lockUserRes = await apiRequest(`/admin/users/${newCustomerId}/status`, {
      method: 'PATCH',
      token: adminToken,
      body: { status: 'LOCKED' },
    });
    assert.strictEqual(lockUserRes.status, 200);
    assert.strictEqual(lockUserRes.json.data.status, 'LOCKED');

    // Kiểm tra token mới của user lập tức bị chặn bởi Auth Middleware (403 ACCOUNT_LOCKED)!
    const blockedRealtime = await apiRequest('/auth/me', { token: newCustomerToken });
    assert.strictEqual(blockedRealtime.status, 403);
    assert.strictEqual(blockedRealtime.json.code, 'ACCOUNT_LOCKED');
    logPass('Admin phân quyền & Khóa tài khoản có hiệu lực chặn JWT tức thời (Real-time Lockout)');

    // Xóa user chưa có đơn hàng -> DELETED
    const delCleanUser = await apiRequest(`/admin/users/${newCustomerId}`, {
      method: 'DELETE',
      token: adminToken,
    });
    assert.strictEqual(delCleanUser.status, 200);
    assert.strictEqual(delCleanUser.json.data.action, 'DELETED');

    // Xóa user đã có đơn hàng (khachhang id = 4) -> SOFT_LOCKED
    const delOrderUser = await apiRequest('/admin/users/4', {
      method: 'DELETE',
      token: adminToken,
    });
    assert.strictEqual(delOrderUser.status, 200);
    assert.strictEqual(delOrderUser.json.data.action, 'SOFT_LOCKED');
    assert.strictEqual(delOrderUser.json.data.status, 'LOCKED');
    logPass('Xóa User an toàn khóa ngoại (chưa có đơn -> DELETED, đã có đơn -> SOFT_LOCKED)');

    // 6B. Kiểm tra Nhật ký kiểm toán hệ thống (GET /api/admin/audit-logs)
    const auditLogsRes = await apiRequest('/admin/audit-logs?page=1&limit=50', {
      token: adminToken,
    });
    assert.strictEqual(auditLogsRes.status, 200);
    assert.ok(auditLogsRes.json.data.length >= 5);
    assert.ok(auditLogsRes.json.data.some((l) => l.action === 'ORDER_APPROVE'));
    assert.ok(auditLogsRes.json.data.some((l) => l.action === 'USER_ROLE_CHANGE'));
    assert.ok(auditLogsRes.json.data.some((l) => l.action === 'USER_SOFT_LOCK'));
    assert.ok(auditLogsRes.json.data[0].actor_username);

    const orderAuditRes = await apiRequest('/admin/audit-logs?target_type=ORDER&action=ORDER_CANCEL', {
      token: adminToken,
    });
    assert.strictEqual(orderAuditRes.status, 200);
    assert.ok(orderAuditRes.json.data.length >= 1);
    logPass('GET /api/admin/audit-logs ghi nhận đầy đủ thao tác Staff/Admin & lọc theo target_type/action');

    // -------------------------------------------------------------------------
    // PHẦN 6B (PHASE 4): SECURITY HARDENING, CSV INJECTION, PER-USER VOUCHER, CART CLEAR, HIDDEN REVIEWS, LOCKOUT
    // -------------------------------------------------------------------------
    console.log('\n--- 6B. Kiểm thử Phase 4 (JWT Logout Revoke, CSV Formula, Voucher Limit, Cart Clear, Hidden Review, Lockout) ---');

    // 6B.1. Security headers (CSP & Permissions-Policy)
    const secHealth = await apiRequest('/health');
    assert.strictEqual(secHealth.headers.get('content-security-policy'), "default-src 'none'");
    assert.strictEqual(secHealth.headers.get('permissions-policy'), 'camera=(), microphone=(), geolocation=()');
    logPass('Security Headers (Content-Security-Policy & Permissions-Policy) hoạt động trên API');

    // 6B.2. POST /api/auth/logout thu hồi JWT jti (401 TOKEN_REVOKED khi tái sử dụng)
    const quocbaoLogin = await apiRequest('/auth/login', {
      method: 'POST',
      body: { username: 'quocbao', password: '123456', portal: 'CUSTOMER' },
    });
    assert.strictEqual(quocbaoLogin.status, 200);
    const quocbaoToken1 = quocbaoLogin.json.data.token;

    const logoutRes = await apiRequest('/auth/logout', {
      method: 'POST',
      token: quocbaoToken1,
    });
    assert.strictEqual(logoutRes.status, 200);
    assert.strictEqual(logoutRes.json.data.logged_out, true);

    const revokedUseRes = await apiRequest('/auth/me', { token: quocbaoToken1 });
    assert.strictEqual(revokedUseRes.status, 401);
    assert.strictEqual(revokedUseRes.json.code, 'TOKEN_REVOKED');

    const quocbaoRelogin = await apiRequest('/auth/login', {
      method: 'POST',
      body: { username: 'quocbao', password: '123456', portal: 'CUSTOMER' },
    });
    assert.strictEqual(quocbaoRelogin.status, 200);
    const quocbaoToken = quocbaoRelogin.json.data.token;
    logPass('POST /api/auth/logout thu hồi JWT jti tức thời (401 TOKEN_REVOKED khi dùng lại)');

    // 6B.3. CSV Formula Injection neutralization & Export ?search=
    const formulaOrderRes = await apiRequest('/orders', {
      method: 'POST',
      token: quocbaoToken,
      body: {
        recipient_name: "=CMD|'/C calc'!A0",
        recipient_phone: '0938112233',
        shipping_address: '+SUM(1,2) Lê Lợi, Q1',
        payment_method: 'COD',
        items: [{ product_id: 2, quantity: 1 }],
      },
    });
    assert.strictEqual(formulaOrderRes.status, 201);
    const formulaCsvRes = await fetch(`${baseUrl}/staff/orders/export-csv?search=CMD`, {
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    assert.strictEqual(formulaCsvRes.status, 200);
    const formulaCsvText = Buffer.from(await formulaCsvRes.arrayBuffer()).slice(3).toString('utf8');
    assert.ok(formulaCsvText.includes("'=CMD|'/C calc'!A0"), 'Chuỗi công thức =CMD phải được prefix dấu nháy đơn');
    assert.ok(formulaCsvText.includes("'+SUM(1,2)"), 'Chuỗi bắt đầu bằng + phải được prefix dấu nháy đơn');
    await apiRequest(`/orders/my-orders/${formulaOrderRes.json.data.id}/cancel`, {
      method: 'PATCH',
      token: quocbaoToken,
      body: { reason: 'Dọn dẹp đơn test CSV injection' },
    });
    logPass('CSV Formula Injection (=CMD, +SUM -> \'=CMD, \'+SUM) & export-csv ?search= hoạt động chuẩn xác');

    // 6B.4. Payment state machine guards (CANCELLED+UNPAID -> REFUNDED bị chặn, DELIVERED+PAID -> UNPAID bị chặn)
    const refundUnpaidCancelled = await apiRequest('/staff/orders/4/status', {
      method: 'PATCH',
      token: staffToken,
      body: { payment_status: 'REFUNDED' },
    });
    assert.strictEqual(refundUnpaidCancelled.status, 400);
    assert.strictEqual(refundUnpaidCancelled.json.code, 'INVALID_PAYMENT_STATUS');

    const revertDeliveredPaid = await apiRequest('/staff/orders/5/status', {
      method: 'PATCH',
      token: staffToken,
      body: { payment_status: 'UNPAID' },
    });
    assert.strictEqual(revertDeliveredPaid.status, 400);
    assert.strictEqual(revertDeliveredPaid.json.code, 'INVALID_PAYMENT_STATUS');
    logPass('updateOrderStatus chặn REFUNDED trên đơn UNPAID & chặn hoàn tác DELIVERED+PAID về UNPAID (400 INVALID_PAYMENT_STATUS)');

    // 6B.5. Voucher per_user_limit (WELCOME20 = 1 lần/khách) & chặn usage_limit < used_count
    const welcomeOrder1 = await apiRequest('/orders', {
      method: 'POST',
      token: quocbaoToken,
      body: {
        recipient_name: 'Đặng Trần Quốc Bảo',
        recipient_phone: '0938112233',
        shipping_address: '102 Nguyễn Văn Linh, Q7, TP.HCM',
        payment_method: 'COD',
        voucher_code: 'WELCOME20',
        items: [{ product_id: 5, quantity: 1 }],
      },
    });
    assert.strictEqual(welcomeOrder1.status, 201);

    const welcomeValidateAgain = await apiRequest('/vouchers/validate', {
      method: 'POST',
      token: quocbaoToken,
      body: { code: 'WELCOME20', subtotal: 560000 },
    });
    assert.strictEqual(welcomeValidateAgain.status, 400);
    assert.strictEqual(welcomeValidateAgain.json.code, 'VALIDATION_ERROR');

    const welcomeOrder2 = await apiRequest('/orders', {
      method: 'POST',
      token: quocbaoToken,
      body: {
        recipient_name: 'Đặng Trần Quốc Bảo',
        recipient_phone: '0938112233',
        shipping_address: '102 Nguyễn Văn Linh, Q7, TP.HCM',
        payment_method: 'COD',
        voucher_code: 'WELCOME20',
        items: [{ product_id: 5, quantity: 1 }],
      },
    });
    assert.strictEqual(welcomeOrder2.status, 400);
    assert.strictEqual(welcomeOrder2.json.code, 'VALIDATION_ERROR');

    // Minh Anh dùng WELCOME20 để used_count = 2 -> thử PUT usage_limit = 1 phải bị chặn 400
    const minhanhToken = newPwdLogin.json.data.token;
    const welcomeMinhAnh = await apiRequest('/orders', {
      method: 'POST',
      token: minhanhToken,
      body: {
        recipient_name: 'Võ Ngọc Minh Anh',
        recipient_phone: '0918765432',
        shipping_address: '215 Điện Biên Phủ, Bình Thạnh',
        payment_method: 'COD',
        voucher_code: 'WELCOME20',
        items: [{ product_id: 5, quantity: 1 }],
      },
    });
    assert.strictEqual(welcomeMinhAnh.status, 201);

    const badUsageLimitUpd = await apiRequest('/staff/vouchers/3', {
      method: 'PUT',
      token: staffToken,
      body: { usage_limit: 1 },
    });
    assert.strictEqual(badUsageLimitUpd.status, 400);
    assert.strictEqual(badUsageLimitUpd.json.code, 'VALIDATION_ERROR');
    logPass('Voucher per_user_limit (WELCOME20 chỉ dùng 1 lần/user) & chặn usage_limit < used_count (400)');

    // 6B.6. Concurrent PUT /api/cart (no deadlock + full metadata) & atomic clear_cart: true on POST /api/orders
    const [cartConcA, cartConcB] = await Promise.all([
      apiRequest('/cart', {
        method: 'PUT',
        token: quocbaoToken,
        body: { items: [{ product_id: 2, quantity: 1 }] },
      }),
      apiRequest('/cart', {
        method: 'PUT',
        token: quocbaoToken,
        body: { items: [{ product_id: 5, quantity: 1 }] },
      }),
    ]);
    assert.strictEqual(cartConcA.status, 200);
    assert.strictEqual(cartConcB.status, 200);
    assert.ok(cartConcB.json.data.items[0].volume !== undefined);
    assert.ok(cartConcB.json.data.items[0].skin_type !== undefined);
    assert.ok(cartConcB.json.data.items[0].category_id !== undefined);
    assert.ok(cartConcB.json.data.items[0].category_name !== undefined);

    const clearCartOrder = await apiRequest('/orders', {
      method: 'POST',
      token: quocbaoToken,
      body: {
        recipient_name: 'Đặng Trần Quốc Bảo',
        recipient_phone: '0938112233',
        shipping_address: '102 Nguyễn Văn Linh, Q7, TP.HCM',
        payment_method: 'COD',
        clear_cart: true,
        items: [{ product_id: 2, quantity: 1 }],
      },
    });
    assert.strictEqual(clearCartOrder.status, 201);
    const cartAfterCheckout = await apiRequest('/cart', { token: quocbaoToken });
    assert.strictEqual(cartAfterCheckout.status, 200);
    assert.strictEqual(cartAfterCheckout.json.data.items.length, 0);
    logPass('Concurrent PUT /api/cart an toàn deadlock + đủ metadata & POST /api/orders (clear_cart: true) xóa giỏ hàng nguyên tử');

    // 6B.7. HIDDEN product review guard (404) & paginated reviews
    const hiddenReviewGet = await apiRequest('/products/1/reviews');
    assert.strictEqual(hiddenReviewGet.status, 404);
    const hiddenReviewPost = await apiRequest('/products/1/reviews', {
      method: 'POST',
      token: quocbaoToken,
      body: { rating: 5, comment: 'Thử đánh giá sản phẩm ẩn' },
    });
    assert.strictEqual(hiddenReviewPost.status, 404);

    const pagedReviewRes = await apiRequest('/products/2/reviews?page=1&limit=1');
    assert.strictEqual(pagedReviewRes.status, 200);
    assert.strictEqual(pagedReviewRes.json.data.reviews.length, 1);
    assert.strictEqual(pagedReviewRes.json.data.summary.review_count, 1);
    assert.strictEqual(pagedReviewRes.json.pagination.page, 1);
    assert.strictEqual(pagedReviewRes.json.pagination.limit, 1);
    logPass('Chặn đọc/ghi đánh giá sản phẩm HIDDEN (404) & hỗ trợ phân trang GET /products/:id/reviews');

    // 6B.8. Password reset 5-attempt lockout
    const quocbaoForgot = await apiRequest('/auth/forgot-password', {
      method: 'POST',
      body: { identifier: 'quocbao' },
    });
    assert.strictEqual(quocbaoForgot.status, 200);
    const qbResetCode = quocbaoForgot.json.data.dev_reset_code;
    const wrongCode = qbResetCode === '000000' ? '111111' : '000000';

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const attemptRes = await apiRequest('/auth/reset-password', {
        method: 'POST',
        body: {
          identifier: 'quocbao',
          reset_code: wrongCode,
          new_password: 'lockedoutpassword123',
        },
      });
      assert.strictEqual(attemptRes.status, 400);
      assert.strictEqual(attemptRes.json.code, 'INVALID_RESET_CODE');
    }

    const lockedCorrectCodeRes = await apiRequest('/auth/reset-password', {
      method: 'POST',
      body: {
        identifier: 'quocbao',
        reset_code: qbResetCode,
        new_password: 'lockedoutpassword123',
      },
    });
    assert.strictEqual(lockedCorrectCodeRes.status, 400);
    assert.strictEqual(lockedCorrectCodeRes.json.code, 'INVALID_RESET_CODE');
    logPass('Password reset tự động khóa mã sau 5 lần nhập sai liên tiếp');

    // 6B.9. Kiểm tra audit_logs Phase 4 đã ghi nhận đầy đủ PRODUCT/CATEGORY/BRAND/VOUCHER/AUTH
    const phase4AuditRes = await apiRequest('/admin/audit-logs?page=1&limit=100', {
      token: adminToken,
    });
    assert.strictEqual(phase4AuditRes.status, 200);
    const auditActions = new Set(phase4AuditRes.json.data.map((row) => row.action));
    for (const expectedAction of [
      'PRODUCT_CREATE',
      'PRODUCT_UPDATE',
      'PRODUCT_DELETE',
      'PRODUCT_STOCK_ADJUST',
      'CATEGORY_CREATE',
      'BRAND_CREATE',
      'VOUCHER_CREATE',
      'PRODUCT_IMAGE_UPLOAD',
      'PASSWORD_RESET',
    ]) {
      assert.ok(auditActions.has(expectedAction), `audit_logs phải chứa action ${expectedAction}`);
    }
    logPass('audit_logs ghi nhận đầy đủ PRODUCT_*/CATEGORY_*/BRAND_*/VOUCHER_*/PRODUCT_IMAGE_UPLOAD/PASSWORD_RESET');

    // 6B.10. Phase 5 — Khách tự hủy đơn PENDING đã thanh toán (PAID) -> tự động chuyển payment_status = REFUNDED
    const paidPendingOrderRes = await apiRequest('/orders', {
      method: 'POST',
      token: quocbaoToken,
      body: {
        recipient_name: 'Đặng Trần Quốc Bảo',
        recipient_phone: '0938112233',
        shipping_address: '102 Nguyễn Văn Linh, Q7, TP.HCM',
        payment_method: 'BANK_TRANSFER',
        items: [{ product_id: 2, quantity: 1 }],
      },
    });
    assert.strictEqual(paidPendingOrderRes.status, 201);
    const paidPendingOrderId = paidPendingOrderRes.json.data.id;

    const markPaidPendingRes = await apiRequest(`/staff/orders/${paidPendingOrderId}/status`, {
      method: 'PATCH',
      token: staffToken,
      body: { payment_status: 'PAID' },
    });
    assert.strictEqual(markPaidPendingRes.status, 200);
    assert.strictEqual(markPaidPendingRes.json.data.payment_status, 'PAID');

    const selfCancelPaidRes = await apiRequest(`/orders/my-orders/${paidPendingOrderId}/cancel`, {
      method: 'PATCH',
      token: quocbaoToken,
      body: { reason: 'Hủy đơn đã chuyển khoản trước khi duyệt' },
    });
    assert.strictEqual(selfCancelPaidRes.status, 200);
    assert.strictEqual(selfCancelPaidRes.json.data.status, 'CANCELLED');
    assert.strictEqual(selfCancelPaidRes.json.data.payment_status, 'REFUNDED');
    logPass('PATCH /orders/my-orders/:id/cancel trên đơn PENDING đã PAID tự động cập nhật payment_status = REFUNDED');

    // 6C. Kiểm thử Rate Limit 429 RATE_LIMIT_EXCEEDED thực tế trên /api/auth/login
    const prevAuthLimit = process.env.AUTH_RATE_LIMIT_MAX;
    process.env.AUTH_RATE_LIMIT_MAX = '1';
    try {
      const rateLimitRes = await apiRequest('/auth/login', {
        method: 'POST',
        body: { username: 'admin', password: 'wrong', portal: 'ADMIN' },
      });
      assert.strictEqual(rateLimitRes.status, 429);
      assert.strictEqual(rateLimitRes.json.code, 'RATE_LIMIT_EXCEEDED');
      assert.ok(rateLimitRes.headers.get('retry-after'), 'Phải có header Retry-After khi 429');
    } finally {
      process.env.AUTH_RATE_LIMIT_MAX = prevAuthLimit;
    }
    logPass('Rate Limiter trả 429 RATE_LIMIT_EXCEEDED kèm Retry-After khi vượt ngưỡng');

    console.log('\n=========================================================================');
    console.log(` TẤT CẢ ${passedTests}/${passedTests} KỊCH BẢN KIỂM THỬ BACKEND ĐỀU VƯỢT QUA 100%!`);
    console.log('=========================================================================\n');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await pool.end();
  }
}

runVerification().catch((err) => {
  console.error('\n[TEST FAILED] Kiểm thử thất bại:', err);
  process.exit(1);
});

# Orbit

Ứng dụng cá nhân để quản lý thời gian, sau này thêm tiền bạc và kiến thức.
Next.js, PostgreSQL (Drizzle), Better Auth.

## Chạy trên máy

Cần Node 24 và Docker.

```sh
npm install
cp .env.example .env.local   # rồi điền BETTER_AUTH_SECRET
docker compose up -d --wait
npm run db:migrate
npm run user:create -- you@example.com
npm run dev
```

Không có trang đăng ký. Tài khoản chỉ được tạo bằng `npm run user:create`.

## Kiểm tra

```sh
npm test
npm run lint
npm run typecheck
```

## Đổi cấu trúc database

Sửa `src/db/schema.ts`, chạy `npm run db:generate`, rồi `npm run db:migrate`.

## Deploy

Database production là project Neon (PostgreSQL 18, Singapore). Trên máy, file `.env.neon.local` (đã gitignore) lưu `DATABASE_URL` (pooled) và `DATABASE_URL_UNPOOLED` (direct). Không dán secret vào chat hay gõ trực tiếp vào lệnh shell có lưu lịch sử.

Thực hiện từ thư mục gốc của repo theo đúng thứ tự **migration → tạo tài khoản → deploy**:

1. **Chạy migration trên Neon:**

```sh
node --env-file=.env.neon.local node_modules/drizzle-kit/bin.cjs migrate
```

2. **Tạo tài khoản trên Neon** (file đặt sau ghi đè `DATABASE_URL` của `.env.local`; mật khẩu được ẩn khi nhập, tối thiểu 12 ký tự):

```sh
node --env-file=.env.local --env-file=.env.neon.local scripts/create-user.ts you@example.com
```

3. **Tạo project Vercel và đặt biến môi trường Production:** import repo GitHub vào Vercel (vùng `sin1` được cấu hình sẵn trong `vercel.json`). Chỉ đặt các biến sau cho **Production** (không cấp cho **Preview**):
   - `DATABASE_URL`: chuỗi kết nối **pooled** trong `.env.neon.local`.
   - `BETTER_AUTH_SECRET`: khóa mới tạo bằng `openssl rand -base64 32` (khác với máy local).
   - `VAPID_PUBLIC_KEY` và `VAPID_PRIVATE_KEY`: một cặp khóa tạo một lần bằng `npx web-push generate-vapid-keys`, giữ nguyên không đổi.
   - `QSTASH_TOKEN`, `QSTASH_CURRENT_SIGNING_KEY`, `QSTASH_NEXT_SIGNING_KEY`: lấy cùng một project QStash.
4. **Deploy và đặt `BETTER_AUTH_URL`:** deploy lần đầu để Vercel cấp tên miền công khai. Sau đó thêm biến Production `BETTER_AUTH_URL` là đúng địa chỉ `https://...` công khai (không kèm đường dẫn con), rồi **Redeploy** Production.
5. **Mở đường dẫn cho QStash / kiểm thử:** đảm bảo `/api/probe` và `/api/push/receipt` truy cập được mà không bị chặn bởi Vercel Deployment Protection (hai endpoint này tự kiểm tra chữ ký và token).
6. **Thiết lập trên iPhone:** mở trang bằng Safari, chọn thêm vào màn hình chính (**Thêm vào MH chính**), mở app từ biểu tượng ngoài màn hình chính, đăng nhập, vào **Cài đặt**, bật thông báo, gửi thông báo thử, rồi bắt đầu bài test 2 ngày.

Migration không tự chạy khi deploy: luôn chạy lệnh migration ở bước 1 trước khi push code cần cấu trúc mới.

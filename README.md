# NCore API

Smart Payment. Seamless Integration.

แพลตฟอร์ม Payment API รุ่น Sandbox สำหรับ Cloudflare Workers + D1 ใช้ Next.js / TypeScript, Prisma D1 Adapter และ SQLite triggers พัฒนาจาก repository ว่างตามคำขอ

**LINE Reader เป็น UNAVAILABLE และการรับเงินจริงปิดอยู่** ไม่มี QR/PIN/Session LINE จำลอง ไม่มีบิล Production ที่อนุมัติจากเหตุการณ์ Sandbox อ่าน [ผลประเมิน LINE](docs/LINE-READER-ASSESSMENT.md) และ [ขอบเขตฟีเจอร์](docs/SCOPE.md)

## เริ่มในเครื่อง

ใช้ Node.js 24 LTS ขึ้นไป และ npm:

```sh
npm ci
npm run setup
npm run db:generate
npm run db:migrate
npm run dev
```

เปิด `http://localhost:3317` ฐานข้อมูล D1 ในเครื่องแยกจาก Cloudflare จริง `npm run setup` สร้าง Secret สุ่มและไม่ทับไฟล์เดิม ห้าม commit `.env`, `.dev.vars`, `.local`, `.wrangler`

หากต้องการทดสอบ runtime ของ Cloudflare:

```sh
npm run cf:build
npm run cf:preview
```

เปิด `http://localhost:3318` และใช้ `npm run worker` ใน Terminal แยกสำหรับงานบำรุงรักษา D1 ในเครื่อง โหมด development ที่ไม่ตั้ง SMTP เขียนอีเมลไป `.local/mail` เท่านั้น ไม่อ้างว่าส่งอีเมลจริงแล้ว

Windows ที่ขาด Microsoft C++ Runtime อาจเริ่ม workerd ไม่ได้ ดู [Deployment Guide](docs/DEPLOYMENT.md) เครื่องพัฒนานี้ใช้ Microsoft runtime แบบ app-local ที่ตรวจลายมือชื่อแล้ว

## Deploy

Worker ชื่อ `nocoreapi` และ D1 ชื่อ `nocoreapi` อยู่ใน `wrangler.jsonc` ไม่ต้องมี PostgreSQL หรือ Redis การจองยอด/จับคู่/คิว Webhook ใช้ D1 ทั้งหมด

```sh
npm run db:migrate:remote
npm run cf:deploy
```

ต้องมีสิทธิ์ Cloudflare ผ่าน Wrangler หรือ Workers Builds ที่เชื่อม GitHub คำสั่ง Deploy เรียก Build จากไฟล์ตั้งค่าอัตโนมัติ Secret ของเว็บจริงตั้งแยกใน Cloudflare ได้แก่ `MASTER_KEY`, `SMTP_URL`, `MAIL_FROM` และกำหนด `APP_URL` เมื่อใช้โดเมนถาวร หากไม่ได้กำหนด APP_URL บน Worker จะใช้ HTTPS origin ของคำขอ

`MASTER_KEY` ต้องสุ่ม 32 bytes เข้ารหัส hex ห้ามเปลี่ยนตรง ๆ หลังมีข้อมูลเข้ารหัส ต้องออกแบบการย้าย ciphertext/ดัชนีบัญชีก่อน Build wrapper กันไฟล์ Secret ในเครื่องออกจาก OpenNext bundle

## เส้นทาง

- `/` หน้าแนะนำ ไทย/อังกฤษ และ Light/Dark
- `/auth` สมัคร ยืนยันอีเมล ลืม/ตั้งรหัสผ่าน
- `/dashboard` ร้านค้า บัญชี บิล Sandbox API Keys Webhooks แพ็กเกจ ความปลอดภัย Support และ Admin ตามสิทธิ์
- `/docs` เอกสาร ตัวอย่างหลายภาษา Playground และ AI Prompt Generator
- `/api/openapi` OpenAPI 3.1 JSON
- `/checkout/{token}` หน้าบิล Token สุ่ม พร้อม PromptPay QR และ Countdown
- `/status`, `/api/health` สถานะจริง รวมการตั้งค่าอีเมล
- `/legal/terms`, `/legal/privacy` ฉบับร่าง ต้องเติมข้อมูลผู้ดำเนินการก่อนใช้เชิงพาณิชย์

## ทดสอบบิล

ยืนยันอีเมล สร้างร้านค้าและบัญชีทดสอบ สร้าง API Key แล้วสร้างบิลผ่าน Dashboard หรือ `/v1/payment-create` ด้วย `X-Client-Id`, `X-Client-Secret`, `Idempotency-Key` ยอดเงินแนะนำสตริง เช่น `"100.00"`

บิลบวกยอดเฉพาะ 1–50 สตางค์ หมดอายุใน 5 นาที และสงวนยอดต่อ 24 ชั่วโมง ป้องกันการชนข้ามร้านค้าที่ตั้งค่าบัญชีเดียวกัน คำขอเดิมใช้ Idempotency-Key เดิม การแก้เนื้อหาคำขอด้วย Key เดิมตอบ 409

**ห้ามโอนเงินจริงไปยัง QR Sandbox** ใช้ปุ่ม “ทดสอบเงินเข้า” สร้าง `SYNTHETIC_SANDBOX` เพื่อทดสอบการจับคู่ ข้อมูลไม่ตรง/ซ้ำ/ล่าช้าจะไม่อนุมัติบิล เหตุการณ์ที่จับคู่ไม่ชัดเจนมีผล `MANUAL_REVIEW`

## ธุรกรรม D1

ไม่ใช้ Prisma interactive transactions เพราะ adapter D1 ไม่รองรับ การเลือกยอด บันทึกบิล สงวนยอด ตรวจโควตา และสร้าง outbox ใช้ SQL statement เดียวร่วมกับ triggers ส่วนการจับคู่ บันทึก transaction และ outbox เป็น statement/triggers เดียว การสมัคร การใช้ Token และหมุน Key ใช้ D1 `batch()` ที่ rollback ทั้งชุดเมื่อคำสั่งใดล้มเหลว

Worker Cron ทำงานบำรุงรักษาทุกนาที: หมดอายุบิล ส่ง Webhook/อีเมล และลบ Auth data ที่หมดอายุ คิวมี lease รองรับ worker หยุดกลางงาน การส่งเป็น at-least-once ผู้รับต้องกัน Delivery ID ซ้ำในฐานข้อมูลของตนเอง

## ความปลอดภัย

Session HttpOnly/SameSite/Secure ใน Production, Origin+CSRF, password scrypt, TOTP พร้อม replay guard, เพิกถอน Session/Key, tenant/store checks และ composite foreign keys, AES-256-GCM แยก Tenant ผ่าน HKDF, hash ของ API Secret, rate limits, quota และ audit logs

Webhook ใช้ HMAC-SHA256 พร้อม timestamp/body binding ตรวจ public HTTPS และ DNS ก่อนตรึง IP ไม่ตาม Redirect และไม่อนุญาต private/loopback addresses มี retry/dead-letter และประวัติการส่ง

ไม่มี Admin รหัสผ่านเริ่มต้น ผู้ควบคุมสามารถโปรโมตบัญชีที่ยืนยันอีเมลแล้วในฐานข้อมูลที่ตนควบคุมได้ สคริปต์ `npm run admin -- email` ใช้ **D1 ในเครื่องเท่านั้น** การโปรโมตบน Cloudflare ต้องทำผ่าน D1 Console ของผู้ควบคุมอย่างเจาะจง ไม่มี Public API โปรโมตสิทธิ์

## ตรวจสอบ

```sh
npm run check
npm test
npm run cf:build
npm audit
```

Tests สร้าง D1 fixture ใน Miniflare แยกจากฐานข้อมูลจริง ทดสอบ [21 กรณี](docs/VERIFICATION.md) รวม rollback, concurrency, amount collisions, duplicate events, quota, tenancy และการปิด Production ไม่ได้พิสูจน์รับเงินจริงหรือ LINE interoperability

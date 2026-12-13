# Microservices LAB (Node.js + MySQL)

ร้านค้าออนไลน์ขนาดเล็กแบบ Microservices โดยมี API Gateway (`:8080`) เป็นทางเข้าเดียว

| Service | Port | ฐานข้อมูล |
| --- | --- | --- |
| gateway | 8080 | ไม่มี |
| product-service | 3001 | product_db |
| cart-service | 3002 | cart_db |
| order-service | 3003 | order_db |

## รันด้วย Docker Compose

ต้องมี Docker Desktop และ Node.js 20 ขึ้นไป

```bash
docker compose up -d --build
docker compose ps          # รอจนทุกตัวเป็น healthy
node tests/e2e.mjs         # 26 passed = ครบทุก Level
```

## รันบน Windows ด้วยการดับเบิลคลิก

`run-lab.bat` จะเปิดระบบ รัน `tests/e2e.mjs` แล้วทดลอง Step 5.6 ทั้ง 5 ข้อ ผลถูกเก็บในโฟลเดอร์ `results/`

- ถ้า Docker เปิดอยู่ จะรันด้วย Docker Compose
- ถ้าไม่มี Docker จะรันบนเครื่องโดยตรงและใช้ MySQL ในเครื่อง (ครั้งแรกจะถามรหัส root เพื่อสร้างฐานข้อมูล)

## สิ่งที่ปรับจาก starter kit

- พอร์ต MySQL ฝั่งเครื่องเปลี่ยนจาก 3307 เป็น 13306 เพื่อไม่ให้ชนกับโปรแกรมอื่น
- เพิ่ม `allowPublicKeyRetrieval: true` ใน `db.js` เพราะ mysql2 3.26 ขึ้นไปต้องระบุเองเมื่อไม่ใช้ TLS (ใช้เฉพาะเครือข่าย Docker ภายใน)
- Cart เรียก Product ด้วย timeout 600 ms และ retry 1 ครั้ง เพื่อให้ตอบ `degraded: true` ได้ทันก่อน Order และ Gateway หมดเวลา

## บัญชีทดสอบ

`alice / alice123`, `bob / bob123` (user) และ `admin / admin123` (admin)

ตัวอย่างคำขอทั้งหมดอยู่ใน `postman_collection.json`

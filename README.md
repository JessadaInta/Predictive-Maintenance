<!--
  แม่แบบ README.md ของ repo ทีม · ENGSE601 · ฉบับ 1.0 · 1 ธ.ค. 2569
  คัดลอกไฟล์นี้ไปเป็น README.md ที่ root ของ repo ทีม (ชั้นเดียวกับโฟลเดอร์ docs) แล้วกรอกให้ครบ 5 หัวข้อ
  คงเลขหัวข้อ ## 1 ถึง ## 5 ไว้ ระบบตรวจการส่งใช้เลขนี้ ชื่อหัวข้อปรับได้
  README เดิมของทีมที่มีเนื้อหาดีอยู่แล้ว ย้ายไปไว้ในหัวข้อที่ตรงกัน ไม่ต้องทิ้ง
  ข้อความในกรอบคอมเมนต์แบบนี้ไม่แสดงบน GitHub จะลบหรือเก็บไว้ก็ได้
  ตัวอย่างที่กรอกแล้ว: readme-example.md (ทีมสมมุติ T00 ระบบ SE LabBook)
-->

# ชื่อระบบ Development of a Predictive Maintenance System for Air Compressors in a Cotton Candy Production Facility 

คำอธิบาย 1 ประโยค: ระบบนี้ช่วยเจ้าของโรงงานขนมสายไหม โดยการพยากรณ์การเสียหายของเครื่องปั๊มลมก่อนการเสียหายจริงเพื่อลดค่าใช้จ่าย

## 1. ภาพรวมโครงงาน

- รหัสทีม ENGSE601: T03
- ระบบทำอะไร : อุปกรณ์ ESP32 วัดกระแสไฟฟ้า (CT) และอุณหภูมิ (PT100) ของปั๊มลมแล้วส่งเข้า Firebase ทุกวินาที ข้อมูลย้อนหลังถูกนำไปทำ Data Mining เพื่อพยากรณ์แนวโน้มกระแสและอุณหภูมิล่วงหน้า และใช้ขีดจำกัดควบคุมแบบ 3-Sigma ตรวจจับค่าที่ผิดปกติ 
  เว็บแอปแสดงค่าเรียลไทม์ ผลการพยากรณ์ และแจ้งเตือนเมื่อค่าปัจจุบันหรือค่าที่พยากรณ์ออกนอกเกณฑ์ เพื่อให้ตรวจสอบเครื่องก่อนเสียจริง
- ผู้ใช้หลัก: เจ้าของโรงงาน และทีมบำรุงรักษา
- หน่วยงานหรือผู้ใช้จริงที่ร่วมโครงงาน (ไม่ใส่ชื่อบุคคล): เจ้าของโรงงาน และทีมบำรุงรักษา
- สถานะตอนนี้ (Sprint และส่วนที่ทำเสร็จแล้ว): ส่วน IOT และ หน้าเว็บแสดงผล
- ระบบที่ deploy แล้ว (URL ถ้ายังไม่มี เขียนว่ายังไม่มี): https://pdm-data.web.app/#dash

## 2. ทีมและหน้าที่

<!--
  repo นี้เปิดให้ทุกคนอ่าน ใส่ชื่อจริงหรือชื่อเล่นกับบัญชี GitHub เท่านั้น
  ห้ามใส่รหัสนักศึกษา อีเมล เบอร์โทร หรือข้อมูลส่วนบุคคลของผู้ใช้จริง
  ใช้ชื่อเดียวกับที่ระบุผู้รับผิดชอบในทุกจุดตรวจ ถ้าเปลี่ยนหน้าที่ แก้ตารางนี้ด้วย
-->

| สมาชิก | GitHub | บทบาทในโครงงาน | ฟีเจอร์หรือโมดูลที่รับผิดชอบ | งาน V&V ที่รับผิดชอบ |
|---|---|---|---|---|
| เจษฎา อินตา | 	JessadaInta | หัวหน้าโครงงาน | IOT ,Datamning, เอกสาร |  |
| นัฐพงศ์ รอดอินทร์ | NattapongRodin | สมาชิก | Web App ,Datamning, เอกสาร |  |

- อาจารย์ที่ปรึกษาโครงงาน: ผู้ช่วยศาสตราจารย์ ดร.รุจิพันธ์ โกษารัตน์
- อาจารย์ที่ปรึกษาร่วม : ผู้ช่วยศาสตราจารย์ ดร.อนันต์ วงษ์จันทร์

## 3. เทคโนโลยีและการรันระบบ

- ภาษา เฟรมเวิร์ก และฐานข้อมูล:
  - เว็บแอป: HTML, CSS, JavaScript + Firebase JS SDK 12
  - ฐานข้อมูล: Firebase Realtime Database (region asia-southeast1)
  - อุปกรณ์: ESP32 (Arduino) กับเซนเซอร์ CT และ PT100
  - Data Mining: Python 3 (pandas, firebase-admin)
- บริการภายนอกที่ระบบใช้: Firebase Authentication (เข้าสู่ระบบด้วยอีเมล/รหัสผ่าน และอีเมลรีเซ็ตรหัสผ่าน), Firebase Realtime Database, Firebase Hosting 
- สิ่งที่ต้องติดตั้งก่อน: Node.js LTS, Firebase CLI (`npm install -g firebase-tools`), Python 3.12 (สำหรับ Data Mining)

ติดตั้งและรันเว็บแอปบนเครื่องตัวเอง

```bash
cd pdm-web
firebase login
firebase emulators:start --only hosting
# เปิด http://localhost:5000
# ตัวจำลองข้อมูลจาก ESP32: http://localhost:5000/simulator.html
```

Deploy

```bash
firebase deploy                    # หน้าเว็บ + Security Rules
firebase deploy --only database    # เฉพาะ Security Rules
```

รันชุดทดสอบ: ยังไม่มีชุดทดสอบอัตโนมัติ ทดสอบด้วยมือผ่านตัวจำลองข้อมูล (simulator.html)

<!-- ไม่ commit: init.json (มีอีเมลผู้ใช้), service account key ของ Firebase, รหัส Wi-Fi และรหัสผ่านบัญชีอุปกรณ์ในโค้ด ESP32 -->

## 4. เอกสารของโครงงาน

| เอกสาร | ไฟล์ใน repo | ฉบับหรือสถานะ |
|---|---|---|
| แบบเสนอโครงงาน | [docs/srs/proposal.pdf](docs/srs/proposal.pdf) | ล่าสุด |
| SRS และ RTM | [docs/srs/](docs/srs/) | ล่าสุด |
| เอกสารออกแบบ | [docs/design/](docs/design/) | - |
| V&V Profile | [docs/vv/00-vv-profile.md](docs/vv/00-vv-profile.md) | ล่าสุด |
| V&V Strategy | [docs/vv/02-vv-strategy.md](docs/vv/02-vv-strategy.md) | ล่าสุด |
| จุดตรวจ CP1–CP5 | [docs/vv/](docs/vv/) | - |

<!--
  ช่องฉบับหรือสถานะ เช่น 1.0 (tag srs-v1.0) · ร่าง · ยังไม่ถึงกำหนด
  เพิ่มแถวเมื่อมีเอกสารใหม่ เช่น กรณีทดสอบ แผน UAT รายงานการทดสอบ
-->

## 5. การทำงานร่วมกันและการแจ้งข้อบกพร่อง

- branch หลัก: `main`
- วิธีรวมโค้ด:
  - ห้าม push ตรงเข้า `main` ให้สร้าง branch ใหม่ (เช่น `feature/alerts-page`) แล้วเปิด Pull Request
  - PR ต้องผ่าน Lint (GitHub Actions) และมีเพื่อนรีวิว Approve อย่างน้อย 1 คนก่อน merge
  - คนเปิด PR ไม่ merge PR ของตัวเองจนกว่าจะได้ Approve
- CI ที่รันทุก pull request: ESLint ผ่าน GitHub Actions ([.github/workflows/lint.yml](.github/workflows/lint.yml)) รันในเครื่องด้วย `npm install` แล้ว `npm run lint`
- แจ้งข้อบกพร่อง: เปิด issue ติดป้าย `type:defect` กับป้ายความรุนแรงหนึ่งป้าย `severity:critical`, `severity:major` หรือ `severity:minor`
- รุ่นของเอกสาร: ใช้ git tag เช่น `srs-v1.0`, `srs-v1.1`

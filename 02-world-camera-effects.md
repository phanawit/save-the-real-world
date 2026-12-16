# เครื่อง 2: เมือง แสง กล้อง และเอฟเฟกต์

> ไฟล์นี้สำหรับเครื่อง 2 เท่านั้น ให้ Claude ในเครื่องนี้อ่านทั้งไฟล์ก่อนเริ่ม

## ภารกิจ

สร้างโลกที่หุ่นสู้กัน: เมือง low-poly รอบลานกลางเมือง แสงและท้องฟ้า 4 แบบ กล้องที่ผู้เล่นคุม และเอฟเฟกต์ (กระสุน ระเบิด ควัน ประกาย กระดาษสี)
ทั้งหมดสร้างด้วยโค้ดจากรูปทรงพื้นฐานก่อน ของประกอบเมืองจากไฟล์ glTF เป็นงานเสริมทีหลัง (ท้ายไฟล์)

## ไฟล์ที่ต้องส่ง

| ไฟล์ | เนื้อหา |
|---|---|
| `src/view/viewConfig.ts` | `CAMERA` (ย้ายมาจาก `config.ts`) และ `LOOKS` ค่าแสงแต่ละบรรยากาศ |
| `src/view/city.ts` | คลาส `City` ตามสัญญา |
| `src/view/camera.ts` | คลาส `CameraController` ตามสัญญา |
| `src/view/effects.ts` | คลาส `Effects` ตามสัญญา |
| `src/sandbox/world.ts` | หน้าทดสอบ `?sandbox=world` |
| `public/models/city/**` | (งานเสริม) ของประกอบเมืองจาก glTF |

ใช้จากเครื่อง 1: `SIM`, `PLACE_ZONE`, `Mood`, `makeRng`, `Projectile`, `HitCause` (import แบบ `type` ได้ยกเว้น `makeRng`)
ระหว่างที่เครื่อง 1 ยังไม่เสร็จ ใช้ค่าจากส่วนกลางของไฟล์นี้ได้เลย (สนาม ±12 × ±16, เขตวาง x ±11.2 z 2..15.2)

## งบประสิทธิภาพ (สำคัญ วัดจริงแล้วบน Intel UHD)

- **ห้ามใช้ PointLight / SpotLight** ไฟเสาไฟทำด้วยวัสดุ `MeshBasicMaterial` สีสว่างแทน (PointLight 4 ดวงทำให้เฟรมช้าจาก 32 ms เป็น 59 ms แม้ตั้ง intensity 0)
- ใช้ `MeshLambertMaterial` (ไม่ใช่ Standard) และ `MeshBasicMaterial` สำหรับของที่สว่างเอง
- ของที่ซ้ำกันใช้ `InstancedMesh` ทั้งหมด (ตึก หลังคา หน้าต่าง ต้นไม้ เสาไฟ รถ เส้นถนน ม้านั่ง กันสาด)
- เงา: `DirectionalLight` ดวงเดียว `castShadow`, shadow map 2048, `PCFShadowMap`, กล้องเงา ±24 รอบลาน near 1 far 120, bias -0.0008, normalBias 0.03
  ตึกไม่ทิ้งเงา ต้นไม้และรถทิ้งเงาได้ พื้นรับเงา
- เป้าหมาย: เมือง + หุ่น 25 ตัว เรนเดอร์ ≤ 14 ms ต่อเฟรมที่ 1366×768 pixel ratio 1 (ค่าที่วัดได้ตอนนี้ 13–14 ms)
- วัดด้วย `gl.readPixels` หลังเรนเดอร์ 20 ครั้ง (ไม่ใช่นับ requestAnimationFrame เพราะแท็บที่ซ่อนอยู่จะถูกลดเฟรม)

## เมือง `City`

ใช้ `makeRng(2025)` สุ่มทุกอย่างในเมือง เพื่อให้หน้าตาเมืองเหมือนเดิมทุกครั้ง

### พื้นและลาน

| ชิ้น | ขนาด/ตำแหน่ง | วัสดุ |
|---|---|---|
| พื้นถนนรวม | plane 400×400 ที่ y -0.04 | `#4a4e56` รับเงา |
| ทางเท้ารอบลาน | plane 29×37 ที่ y -0.02 | `#b9b5ad` |
| ลาน (สนามสู้) | plane 24×32 ที่ y 0 | CanvasTexture 384×512 กระเบื้อง 16px สีครีมสุ่มอ่อนแก่, เส้นประกลางแนว z=0, วงกลมรัศมี 60px ตรงกลาง |
| ขอบลาน | กล่องสูง 0.18 หนา 0.3 สี่ด้าน | `#8d8a84` |
| ทางเท้าบล็อกตึก | กล่องสูง 0.12: (x -60, w 78, d 200), (x 60 ...), (z -62, w 42, d 76), (z 62 ...) | `#a9a59d` |
| เส้นประถนน | ทุก 4 หน่วยตามแนว x = ±17.5 และ z = ±21.5 เว้นตรงสี่แยก | ขาว `#f2f0e8` |
| ทางม้าลาย | 7 แถบ ที่ (0, ±18.8) ขวาง x และ (±15.2, 0) ขวาง z | ขาว |

### ตึก (InstancedMesh กล่องเดียว ใส่สีรายตัว)

- ฝั่งตะวันตก/ตะวันออก: 4 คอลัมน์ x = ±(25 + col*8.5), z จาก -50 ถึง 50 ทุก 8.5 (สั่นเล็กน้อย) กว้าง 5–7 ลึก 5.5–7.5
  คอลัมน์แรกสูง 7–19 คอลัมน์ถัดไปสูง 10–36
- ฝั่งเหนือ (หลังศัตรู ฉากหลัง): 3 แถว z = -30, -39, -48 คอลัมน์ x = -16..16 ทุก 8 สูง 12–42 (+6 ต่อแถว)
  **ตึกจอข่าว** ที่ (0, -30) กว้าง 13 ลึก 8 สูง 24 (แทนช่องกลางแถวแรก)
- ฝั่งใต้ (หลังกล้อง): ร้านเตี้ย 3 แถว z = 30, 39, 48 x = -16..16 ทุก 8 กว้าง 6.5 ลึก 6 สูง 3–5.5 (+3 ต่อแถว) มีกันสาดสี (แดง ฟ้า เหลือง เขียว) เอียง 0.25 rad ที่สูง 2.4
- หลังคา: กล่องเทาเข้ม `#6d7380` ขนาด 35% ของตึก สูง 0.8–1.8 วางบนดาดฟ้า
- สีตึก: `d9d4c7 b8c4d0 9fb1c2 e8d6b9 c9b5a5 8e9aab f0e6d2 a7b8a8 c7cdd6 e2c9b0`
- **ห้ามมีตึกหรือสิ่งกีดขวางในลาน และตึกต้องไม่บังมุมกล้องเริ่มต้น**

### หน้าต่าง (InstancedMesh plane เดียว `MeshBasicMaterial` ใส่สีราย instance)

- ทุกตึกมีหน้าต่างบนด้านที่หันเข้าสนาม + ด้านข้างอีกหนึ่งด้าน ขนาด 0.8×1.1 ห่างแนวนอน 1.4 แนวตั้ง 2 เริ่มที่ y 2 (ร้านค้าเริ่ม 3.4) ยื่นจากผนัง 0.02
- แต่ละหน้าต่างมีค่าสุ่มคงที่ `v` ∈ [0,1) ถ้า `v < litWindows` = เปิดไฟสี `litColor` ไม่งั้นเป็นกระจกสี `glass` คูณ 0.85–1.05

### ของประกอบ

- ต้นไม้ (ลำต้นทรงกระบอก + พุ่มทรง icosahedron flatShading สีเขียวสุ่ม HSL 0.27–0.33): สองข้างลาน x = ±13.6 z = -16..12 ทุก 5.6, ขอบเหนือ z = -17.8 x = -10..10 ทุก 5, ริมบล็อก x = ±21.3
  **ห้ามมีแถวต้นไม้ฝั่งใต้ของลาน** (บังหุ่นเราจากมุมกล้อง)
- เสาไฟ: เสาสูง 4 + หัวโคม (กล่อง 0.5×0.18×0.3) ที่ x = ±14.2 z = -14..14 ทุก 7 และ (±8, ±18.2) หัวโคมใช้วัสดุเดียว เปลี่ยนสีตามบรรยากาศ
- รถจอด: ตัวรถ 1.7×0.6×3.6 + หลังคา + ล้อ (3 InstancedMesh) ริมถนน x = ±20 และ z = -19.2 / 23.8 สีสุ่ม `d94a4a 3d6fd1 f2f2f2 2b2b2b f0c43c 7a8a99 46a36b`
- ม้านั่ง 4 ตัวริมลาน

### จอข่าวปลอม

- plane 12×6 ที่ (0, 14, -25.85) หันเข้าสนาม กรอบดำ 12.6×6.6 ข้างหลัง
- CanvasTexture 512×256 โหมด:
  - `news` (ด่าน 1): พื้นแดงกะพริบ 3 ครั้ง/วิ (`#c8102e` / `#8f0b20`) ข้อความใหญ่วนทุก 1.6 วิ จาก `S.fakeNews` (`'ข่าวด่วน!!'`, `'เขาเกลียดเรา!'`, `'อย่าเชื่อใคร!'`) แถบเหลืองล่างมีข้อความวิ่ง 120 px/วิ วาดใหม่ 20 ครั้ง/วิ
  - `off`: ดำ `#0d1016`
  - `peace` (ฉากจบ): พื้นฟ้า `#2f8de0` ข้อความ `♥ PEACE ♥`
- ฟอนต์ใน canvas: `'Noto Sans Thai', 'Leelawadee UI', Tahoma, sans-serif` ตัวหนา

### ควันไกลๆ และดาว

- ควัน 4 กลุ่ม ที่ (-38,-62) (34,-70) (-70,-20) (62,-40) กลุ่มละ 12 ก้อน icosahedron สีเทา `#555a62` โปร่ง 0.55 ลอยขึ้นวนรอบ: ความสูง 4→44 ขนาด 2→9 ใช้ 1/0.06 วินาทีต่อรอบ ลอยเฉออกด้านข้าง
- ดาว: `Points` 500 จุด บนทรงกลมรัศมี 280 ขนาด 1.4 px ไม่ถูกหมอก

### ท้องฟ้า

ทรงกลมรัศมี 300 `BackSide` ไม่ถูกหมอก ไม่เขียน depth ใช้ CanvasTexture 2×256 ไล่สี `skyTop` (บน) → `skyHorizon` (ที่ 48% ลงไป)

### บรรยากาศ `setMood(m: Atmosphere)` — ค่าใน `LOOKS`

| ค่า | `day` (ด่าน 1, หน้าแรก) | `evening` (ด่าน 2) | `night` (ด่าน 3) | `ending` (ฉากจบ) |
|---|---|---|---|---|
| ฟ้าบน → ขอบฟ้า | `4f9fe0` → `cfe8f7` | `5b4f98` → `ffa465` | `050817` → `1b2647` | `4aa8f0` → `e4f4ff` |
| หมอก สี / ใกล้ / ไกล | `c6e0f0` 70 190 | `e3a27f` 55 160 | `121a30` 50 140 | `d2ebfa` 80 210 |
| Hemisphere ฟ้า/ดิน/ความแรง | `ffffff`/`8a8070`/1.5 | `ffd2a8`/`5a4038`/1.2 | `6677bb`/`15152a`/1.0 | `ffffff`/`9a8f78`/1.7 |
| ดวงอาทิตย์ สี/ความแรง/ตำแหน่ง | `fff1d8` 2.6 (25,40,18) | `ffad6a` 2.2 (-38,16,-30) | `a8bcff` 1.3 (18,40,12) | `fff4de` 2.8 (20,45,25) |
| หน้าต่างเปิดไฟ | 0% | 35% | 0% (ไฟเมืองดับ) | 75% (ไฟกลับมา) |
| สีไฟหน้าต่าง / กระจก | `ffe2a0` / `8fb0c8` | `ffcf7a` / `4d5670` | `ffcf7a` / `1a2030` | `ffe29a` / `9ab8cc` |
| หัวโคมเสาไฟ | ดับ `555a60` | ติด `ffe6a8` | ดับ | ติด |
| ดาว / ควัน | ไม่ / ไม่ | ไม่ / มี | มี / มี | ไม่ / ไม่ |
| จอข่าว | `news` | `off` | `off` | `peace` |
| toneMappingExposure | 1.0 | 1.0 | 1.1 | 1.05 |

ตั้ง `scene.fog` และ `scene.background` (สีหมอก) ทุกครั้งที่เปลี่ยน
กลางคืนต้องยังมองเห็นหุ่นและตาสีชัด (ทดสอบใน sandbox พร้อมหุ่นจำลองกล่องสีฟ้า/แดง)

### เขตวางหุ่น `showZone(on)`

plane ขนาดตาม `PLACE_ZONE` ที่ y 0.025 สี `#3aa8ff` โปร่ง กะพริบ `0.22 + sin(t*3)*0.08` ขอบเส้น `#9fdcff` แสดงเฉพาะตอนวางหุ่น

## กล้อง `CameraController`

ค่าใน `CAMERA` (`viewConfig.ts`):

```ts
fov: 56, startPos: { x: 0, y: 23, z: 29.5 }, startYaw: 0, startPitch: -0.76,
minPitch: -1.35, maxPitch: -0.12, moveSpeed: 16, rotateSpeed: 0.005, zoomStep: 2.2,
minY: 2.5, maxY: 45,
bounds: { x: 19, minZ: -22, maxZ: 40, shopsZ: 25.5, shopsMinY: 13 }
```

- กล้องเก็บ `pos`, `yaw`, `pitch` ทิศหน้า = `(-sin(yaw)cos(pitch), sin(pitch), -cos(yaw)cos(pitch))`
- **W A S D** เลื่อนขนานพื้นตามทิศที่มอง (หน้า = `(-sin yaw, -cos yaw)`, ขวา = `(cos yaw, -sin yaw)`) ความเร็ว `moveSpeed` ทแยงไม่เร็วกว่าตรง
- ใช้ `KeyboardEvent.code` (`KeyW` ฯลฯ) **ห้ามใช้ `key`** เพื่อให้ทำงานตอนแป้นพิมพ์เป็นภาษาไทย
- **คลิกขวาค้างลาก** หมุน: `yaw -= dx*rotateSpeed`, `pitch = clamp(pitch - dy*rotateSpeed, minPitch, maxPitch)` ใช้ `setPointerCapture`
- **ล้อเมาส์** ซูม: เลื่อนตามทิศหน้า `zoomStep` ถ้าจะต่ำกว่า `minY` หรือสูงกว่า `maxY` ให้ตัดระยะพอดีขอบ (`wheel` แบบ `passive: false` แล้ว `preventDefault`)
- **R** รีเซ็ตกลับมุมเริ่มต้น
- ขอบเขต: `|x| ≤ 19`, `-22 ≤ z ≤ 40`, ถ้า `z > 25.5` (เหนือร้านฝั่งใต้) `y ≥ 13` ไม่งั้น `y ≥ 2.5` — กล้องจะไม่เข้าไปในตึกหรือออกนอกเมือง
- ปิดเมนูคลิกขวาบน canvas (`contextmenu` → `preventDefault`)
- ล้างปุ่มที่กดค้างและการลากเมื่อ `window blur` และ `visibilitychange` กันกล้องไหลเอง
- `setEnabled(false)` ไม่รับอินพุตและล้างสถานะปุ่ม
- `orbit = true`: หมุนรอบ `orbitLook` ช้าๆ (0.08 rad/วิ) รัศมี `orbitRadius` สูง `orbitHeight` (หน้าแรกใช้ 30/13, ฉากจบใช้ 20/8)
- `focusOn(x, z)`: เลื่อนนุ่มไปที่ `(x, 11, z+14)` yaw 0 pitch -0.62 ด้วย lerp `min(1, dt*1.5)` (yaw ใช้มุมที่สั้นที่สุด) หยุดทันทีเมื่อผู้เล่นกด WASD ลาก หรือซูม
- มุมเริ่มต้นต้องเห็นทั้งเขตวางเหนือแถบการ์ดด้านล่าง (สูง ~150 px) และเห็นทัพศัตรูทั้งหมดรวมโดรนที่ y 6 z -13 ใต้แถบบน ที่จอ 1366×768

## เอฟเฟกต์ `Effects`

- pool อนุภาค 420 ตัว แต่ละตัวมี `MeshBasicMaterial` ของตัวเอง (โปร่ง ไม่เขียน depth สองหน้า) ไม่สร้างใหม่ระหว่างเล่น
- อนุภาคมี อายุ ความเร็ว แรงโน้มถ่วง แรงต้าน การหมุน ขนาดเริ่ม→จบ (ease-out) จางแบบ `1 - t²`
- **กระสุน** (`syncProjectiles`): แคปซูลเล็ก รัศมี 0.07 ยาว 0.3 หันตามทิศไปเป้า ฝั่งฟ้าสี `8ff0ff` ฝั่งแดงสี `ffa04d`
  **ระเบิด**: ทรงกลมดำ 0.2 ทิ้งเงา สร้าง/ลบตาม id ของ projectile
- **hit**: ดาวเล็ก 5 อัน (3 อันถ้าเป็น smash/bomb) กระจาย อายุ 0.28 วิ สีขาว/เหลืองอ่อน (block = ฟ้า `8fd8ff`) ต่อยมีวงขาวขยาย 0.15 วิ
- **explosion**: แสงวาบเหลือง `ffd36b` ขยายถึง 0.9r, ลูกไฟส้ม `ff7a3d`, วงแหวนพื้น, ควันเทา 9 ก้อนพุ่งออกแล้วลอยขึ้น อายุ 1.1–1.6 วิ
- **smash**: วงแหวนพื้นขาวขยายถึง r+0.4 และฝุ่นสีทราย `d9c7a7` 10 ก้อน
- **dust**: ฝุ่น 4 ก้อน (หุ่นตกพื้นหลังกระเด็น)
- **sparkle**: ดาวฟ้า/ขาว 8 อัน พุ่งขึ้นแล้วตก (ตอนหุ่นแดงเปลี่ยนตาเป็นฟ้า)
- **confetti**: กระดาษสี 70 ชิ้น/วิ ตกจาก y 14–18 ทั่วลาน หมุน ไม่จาง สี `ff5a5f ffc93c 4fd18b 4f9cf0 b57cff ffffff`
- `clear()` ซ่อนทุกอย่างและปิด confetti
- **ห้าม** มีเลือด ศพ หรือชิ้นส่วนแตก ระเบิดเป็นควันการ์ตูนเท่านั้น

## Sandbox `?sandbox=world`

`start(app)` สร้าง renderer (ค่าเดียวกับเกม: antialias, pixel ratio 1, เงา PCF, ACESFilmic, sRGB) + `City` + `CameraController` (เปิดใช้) + `Effects`
ปุ่ม HTML มุมจอ: เปลี่ยนบรรยากาศ 4 แบบ, เปิด/ปิดเขตวาง, ยิงเอฟเฟกต์แต่ละแบบที่กลางลาน, เปิด confetti, วางกล่องหุ่นจำลอง 25 กล่อง (ฟ้า/แดง), แสดงเวลาเรนเดอร์ต่อเฟรม

## งานเสริม: ของประกอบเมืองจาก glTF (ทำหลังเกมเล่นได้ครบแล้วเท่านั้น)

- ใช้ท่อเดียวกับเครื่อง 3 (`src/view/assets.ts` และ `npm run assets:check`) แต่ไฟล์อยู่ `public/models/city/` และมีรายการใน `public/models/manifest.json` ส่วน `"city"`
- ชิ้นที่แทนได้: `tree`, `lamp`, `car`, `bench` (ทำเป็น InstancedMesh จาก geometry ของไฟล์ ถ้าไฟล์มีหลาย mesh ให้รวมเป็น mesh เดียวต่อวัสดุ)
- ถ้าไม่มีไฟล์ ใช้รูปทรงพื้นฐานแบบเดิม
- งบ: ชิ้นละ ≤ 2,000 สามเหลี่ยม เพราะซ้ำหลายสิบชิ้น
- ห้ามแทนตึกด้วยโมเดล (จำนวนเยอะ หน้าต่างต้องเปลี่ยนสีตามบรรยากาศ)

## ห้ามทำ

- ห้ามใส่สิ่งกีดขวางกลางสนาม เมืองเป็นฉากเท่านั้น ไม่มีผลต่อการสู้
- ห้ามใช้ธง ประเทศจริง หรือสงครามจริงในของตกแต่ง
- ห้ามแก้ไฟล์ของเครื่องอื่น (ต้องการ API เพิ่มจากเครื่อง 3 หรือ 4 ให้ขอ)
---

## ส่วนกลาง (เหมือนกันทั้ง 4 ไฟล์ ห้ามแก้ที่ไฟล์เดียว ถ้าจะแก้ให้แก้ทั้ง 4 ไฟล์พร้อมกัน)

### เกมนี้คืออะไร

**SAVE THE REAL WORLD** เกมเว็บ 3D เล่นบนคอมด้วยเมาส์และคีย์บอร์ด
กติกา: วางหุ่นในงบ กดสู้ หุ่นสู้กันเอง ฝั่งไหนเหลือรอดชนะ
เรื่อง: มีคนใช้ AI ผิดทางเพื่อก่อสงคราม ผู้เล่นคุมฝั่งฟ้า (AI ดี) ไปหยุดฝั่งแดง หุ่นสองฝั่งเป็นรุ่นเดียวกัน ต่างกันที่คนใช้
ฉากสำคัญที่ห้ามตัด: ฉากคนสั่ง AI ก่อนแต่ละด่าน และฉากหุ่นแดงเปลี่ยนตาเป็นฟ้าแล้วลุกมาเต้นเมื่อเราชนะ

เทคโนโลยี: TypeScript (strict) + Three.js + Vite, HUD เป็น HTML/CSS ทับ canvas, ไม่ใช้ game engine ไม่ใช้ไลบรารีฟิสิกส์
ฟอนต์ `@fontsource/noto-sans-thai` (400/700/800) ตัวอักษรบนจอไม่เล็กกว่า 16px ข้อความในเกมเป็นภาษาไทย

### หลักการทำงานรอบนี้

1. **ขึ้นทุกอย่างด้วยสคริปต์ก่อน** หุ่น เมือง เอฟเฟกต์ สร้างจากรูปทรงพื้นฐานของ Three.js ทั้งหมด เกมต้องเล่นได้ครบโดยไม่มีไฟล์โมเดลเลย
2. **โมเดล 3D มาทีหลัง** ส่งออกจาก Tripo เป็น `.glb` หรือ `.gltf` ใส่ใน `public/models/` แล้วให้ Claude ใน VS Code ตรวจและ push ขึ้น Git เกมจะโหลดโมเดลจริงแทนรูปทรงพื้นฐานโดยอัตโนมัติ ถ้าไฟล์ไหนไม่มีหรือเสีย ให้ใช้รูปทรงพื้นฐานแทน ห้ามเกมพัง
3. แต่ละเครื่องแก้เฉพาะไฟล์ของตัวเอง ถ้าต้องการให้ไฟล์ของเครื่องอื่นเปลี่ยน ให้เปิด issue หรือบอกเจ้าของ ห้ามแก้เอง

### แบ่งเครื่องและไฟล์ที่เป็นเจ้าของ

| เครื่อง | หน้าที่ | ไฟล์ที่เป็นเจ้าของ (แก้ได้คนเดียว) | branch |
|---|---|---|---|
| 1 | ตรรกะการต่อสู้ + สมดุล | `src/config.ts`, `src/sim/**`, `scripts/balance.ts`, `tests/sim/**` | `m1/sim` |
| 2 | เมือง แสง กล้อง เอฟเฟกต์ | `src/view/city.ts`, `src/view/camera.ts`, `src/view/effects.ts`, `src/view/viewConfig.ts`, `src/sandbox/world.ts`, `public/models/city/**` | `m2/world` |
| 3 | หุ่น ท่าทาง + ท่อโมเดล glTF | `src/view/models.ts`, `src/view/units.ts`, `src/view/assets.ts`, `src/sandbox/units.ts`, `public/models/units/**`, `public/models/manifest.json` (ส่วน `"city"` เครื่อง 2 แก้ได้), `scripts/check-assets.ts`, `docs/ASSETS.md` | `m3/units` |
| 4 | ลำดับเกม HUD เสียง รวมงาน Git | `index.html`, `package.json`, `tsconfig.json`, `vite.config.ts`, `.gitattributes`, `.github/**`, `src/main.ts`, `src/game.ts`, `src/strings.ts`, `src/audio.ts`, `src/ui/**`, `README.md` | `m4/game` |

เครื่อง 4 เป็นผู้รวมงาน (merge เข้า `main`) และเป็นเจ้าของ `package.json` ถ้าเครื่องอื่นต้องการ dependency หรือ npm script เพิ่ม ให้ขอเครื่อง 4

### ระบบพิกัดและหน่วย (ทุกเครื่องต้องใช้ตรงกัน)

- แกน y ชี้ขึ้น 1 หน่วย = ประมาณ 1 เมตร
- สนาม: x ตั้งแต่ -12 ถึง 12 (กว้าง 24), z ตั้งแต่ -16 ถึง 16 (ยาว 32)
- ฝั่งเรา (ฟ้า, team 0) อยู่ z > 0 ใกล้กล้อง ฝั่งศัตรู (แดง, team 1) อยู่ z < 0
- `facing` เป็นมุมรอบแกน y หน่วยเรเดียน `0` = หันไป +z ใช้ตรงๆ เป็น `object.rotation.y`
  (ทิศหน้า = `(sin(facing), 0, cos(facing))`)
- เขตวางหุ่นของเรา: x -11.2..11.2, z 2..15.2
- โดรนบินที่ y = 6
- เวลาใน sim ใช้ timestep คงที่ 1/60 วินาที

### สัญญาระหว่างเครื่อง (interface ที่ห้ามเปลี่ยนเองฝ่ายเดียว)

```ts
// ===== เครื่อง 1 เป็นเจ้าของ: src/config.ts =====
export type UnitKind = 'puncher' | 'shield' | 'gunner' | 'drone' | 'giant';
export const UNIT_KINDS: UnitKind[];           // ลำดับนี้ = ลำดับการ์ด และปุ่ม 1–5
export interface UnitStats {
  cost: number; hp: number; damage: number; interval: number; range: number; speed: number;
  radius: number; splash: number; canHitAir: boolean; flying: boolean; knockback: number; knockResist: number;
}
export const UNITS: Record<UnitKind, UnitStats>;
export const SIM: { dt: number; timeLimit: number; arenaHalfWidth: number; arenaHalfLength: number; droneHeight: number; /* ... */ };
export const PLACE_ZONE: { minX: number; maxX: number; minZ: number; maxZ: number };
export type Mood = 'day' | 'evening' | 'night';
export interface EnemySpawn { kind: UnitKind; x: number; z: number }
export interface LevelDef { budget: number; enemies: EnemySpawn[]; mood: Mood }
export const LEVELS: LevelDef[];               // 3 ด่าน

// ===== เครื่อง 1 เป็นเจ้าของ: src/sim/battle.ts (ห้าม import three) =====
export type Team = 0 | 1;                      // 0 = เรา ฟ้า, 1 = ศัตรู แดง
export type Outcome = 'blue' | 'red' | 'draw';
export interface SpawnSpec { kind: UnitKind; team: Team; x: number; z: number }
export interface SimUnit {
  id: number; kind: UnitKind; team: Team; stats: UnitStats;
  x: number; y: number; z: number; vx: number; vy: number; vz: number;
  hp: number; maxHp: number; alive: boolean; facing: number; moving: boolean; airborne: boolean;
  sinceAttack: number; sinceHit: number; hitDirX: number; hitDirZ: number; everHit: boolean;
  /* ฟิลด์ภายในอื่นๆ ของ sim เพิ่มได้ */
}
export interface Projectile { id: number; kind: 'bullet' | 'bomb'; team: Team; x: number; y: number; z: number; tx: number; ty: number; tz: number; /* ... */ }
export type HitCause = 'punch' | 'bullet' | 'smash' | 'bomb' | 'block';
export type SimEvent =
  | { type: 'attack'; id: number }
  | { type: 'hit'; id: number; x: number; y: number; z: number; cause: HitCause }
  | { type: 'explode'; x: number; z: number; r: number }
  | { type: 'smash'; x: number; z: number; r: number }
  | { type: 'die'; id: number };
export function makeRng(seed: number): () => number;   // mulberry32
export class Battle {
  units: SimUnit[]; projectiles: Projectile[]; time: number; outcome: Outcome | null;
  constructor(spawns: SpawnSpec[], seed: number);
  step(): void;                    // เดิน 1 ก้าว (1/60 วินาที)
  takeEvents(): SimEvent[];        // ดึงเหตุการณ์ตั้งแต่ครั้งก่อน
  getUnit(id: number): SimUnit | undefined;
  aliveCount(team: Team): number;
  hpRatio(team: Team): number;
  runToEnd(): Outcome;
}

// ===== เครื่อง 2 เป็นเจ้าของ =====
export type Atmosphere = Mood | 'ending';
export class City {               // src/view/city.ts
  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer);
  setMood(m: Atmosphere): void; showZone(on: boolean): void; update(dt: number): void;
}
export class CameraController {   // src/view/camera.ts
  readonly camera: THREE.PerspectiveCamera;
  orbit: boolean; orbitRadius: number; orbitHeight: number; orbitLook: THREE.Vector3;
  constructor(dom: HTMLElement);
  setEnabled(on: boolean): void; reset(): void; focusOn(x: number, z: number): void;
  resize(w: number, h: number): void; update(dt: number): void;
}
export class Effects {            // src/view/effects.ts
  constructor(scene: THREE.Scene);
  syncProjectiles(list: Projectile[]): void;
  hit(x: number, y: number, z: number, cause: HitCause): void;
  explosion(x: number, z: number, r: number): void; smash(x: number, z: number, r: number): void;
  dust(x: number, z: number): void; sparkle(x: number, y: number, z: number): void;
  setConfetti(on: boolean): void; update(dt: number): void; clear(): void;
}

// ===== เครื่อง 3 เป็นเจ้าของ =====
export interface UnitState {       // src/view/units.ts — SimUnit ใช้แทนได้ตรงๆ
  id: number; kind: UnitKind; team: Team; x: number; y: number; z: number; facing: number;
  hp: number; maxHp: number; alive: boolean; moving: boolean; airborne: boolean;
  sinceAttack: number; sinceHit: number; hitDirX: number; hitDirZ: number; everHit: boolean;
}
export class UnitViews {
  constructor(scene: THREE.Scene, fx: { dust(x: number, z: number): void; sparkle(x: number, y: number, z: number): void });
  sync(states: UnitState[]): void; clear(): void;
  onHit(id: number): void; onDie(id: number): void;
  startCelebration(convertRed: boolean): void; danceAll(): void;
  update(dt: number, camera: THREE.Camera): void;
}
export function preloadUnitAssets(): Promise<void>;                     // src/view/assets.ts ไม่ throw
export function renderThumbnails(kinds: UnitKind[]): Record<string, string>; // src/view/models.ts คืน data URL

// ===== เครื่อง 4 เป็นเจ้าของ =====
export class Sfx { unlock(): void; setMuted(m: boolean): void; muted: boolean;
  click(): void; place(): void; remove(): void; hit(): void; shoot(): void; explode(): void;
  smash(): void; boing(): void; win(): void; lose(): void; alarm(): void; }
// src/strings.ts: S (ข้อความทั้งหมด), UNIT_TEXT: Record<UnitKind, { name: string; desc: string }>
```

กฎเปลี่ยนสัญญา: เจ้าของไฟล์เปิด PR ที่ชื่อขึ้นต้นด้วย `[contract]` บอกทุกเครื่อง แล้วเครื่อง 4 merge ก่อนงานอื่น
เพิ่มฟิลด์หรือฟังก์ชันใหม่ได้โดยไม่ต้องขอ แต่ห้ามลบหรือเปลี่ยนความหมายของของเดิม

### ลำดับงานรวม

```text
ขั้น 0 (เครื่อง 4, ทำก่อน ~1 ชม.)  สร้าง repo + โครงไฟล์ทุกไฟล์ + stub ที่ compile ผ่าน → push main
ขั้น 1 (ทุกเครื่องพร้อมกัน)        แต่ละเครื่องทำส่วนของตัวเองบน branch ตัวเอง ทดสอบด้วย sandbox/สคริปต์ของตัวเอง
ขั้น 2 (เครื่อง 4 นำ)              merge ตามลำดับ 1 → 2 → 3 → 4 แล้วเล่นครบรอบด้วยรูปทรงพื้นฐาน
ขั้น 3 (เครื่อง 3 นำ)              ใส่โมเดลจาก Tripo ทีละตัว ตรวจด้วย npm run assets:check แล้ว push
ขั้น 4 (เครื่อง 4)                 ตรวจรายการก่อนบอกว่าเสร็จ แล้วติด tag v0.2.0
```

ถ้ามีโค้ด prototype เดิมอยู่แล้ว ขั้น 0 คือ push โค้ดเดิมเป็น `main` แล้วแต่ละเครื่องปรับส่วนของตัวเองตามไฟล์นี้

### กติกา Git

- ทำงานบน branch ของตัวเอง push บ่อย เปิด PR เข้า `main` เมื่อส่วนหนึ่งเสร็จและผ่าน `npm run build`
- ข้อความ commit: `m<เลขเครื่อง>: <ทำอะไร>` เช่น `m3: load puncher.glb with fallback`
- ก่อนเริ่มงานทุกวัน `git pull origin main` แล้ว merge เข้า branch ตัวเอง
- ห้าม commit `node_modules/`, `dist/`, ไฟล์ต้นฉบับจาก Tripo ที่ยังไม่ผ่าน `assets:check`
- ไฟล์โมเดลเป็น binary (`.gitattributes` กำหนด `*.glb binary`, `*.bin binary`, `*.png binary`, `*.jpg binary`) ไม่ใช้ Git LFS เพราะ GitHub Pages ไม่เสิร์ฟไฟล์ LFS จึงต้องคุมขนาดไฟล์แทน (ดูไฟล์เครื่อง 3)

### หน้า sandbox สำหรับทำงานแยก

`src/main.ts` (เครื่อง 4) อ่าน `?sandbox=...` จาก URL แล้ว import แบบ dynamic:
- `http://localhost:5173/?sandbox=world` → `src/sandbox/world.ts` (เครื่อง 2) เมือง แสง 4 แบบ กล้อง เอฟเฟกต์ ไม่มีหุ่น
- `http://localhost:5173/?sandbox=units` → `src/sandbox/units.ts` (เครื่อง 3) หุ่นทุกชนิดทั้งสองทีม กดปุ่มดูท่าทาง
- ไม่มี query → เกมจริง

แต่ละ sandbox export `export function start(app: HTMLElement): void` และสร้าง renderer เอง

### ตรวจก่อนบอกว่าเสร็จ (ทั้งโปรเจกต์)

- [ ] `npm run build` ผ่าน ไม่มี error
- [ ] `npm run balance` ผ่านเป้าหมายสมดุลทุกข้อ
- [ ] `npm run assets:check` ผ่าน (หรือแจ้งว่ายังไม่มีโมเดลตัวไหน)
- [ ] เล่นจากหน้าแรกถึงฉากจบได้ ไม่มี error ใน console ทั้งแบบมีและไม่มีไฟล์โมเดล
- [ ] WASD, คลิกขวาลากหมุน, ล้อซูม ใช้ได้ทั้งตอนวางและตอนสู้ รวมถึงแป้นภาษาไทย
- [ ] วางเกินงบหรือนอกเขตไม่ได้ เอาออกแล้วได้งบคืน แพ้แล้วทีมเดิมยังอยู่
- [ ] หมดเวลาและเสมอทำงานถูก รวมถึงกรณีเหลือแต่โดรนทั้งสองฝั่ง
- [ ] ลื่นราว 60 FPS บนโน้ตบุ๊กทั่วไป เมื่อมีหุ่น 25 ตัว (ทั้งแบบรูปทรงพื้นฐานและโมเดลจริง)
- [ ] จอ 1366×768 HUD ไม่บังสนาม และเห็นทัพศัตรูครบตอนวางหุ่น (รวมโดรน)

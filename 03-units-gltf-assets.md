# เครื่อง 3: หุ่น ท่าทาง และท่อโมเดล glTF

> ไฟล์นี้สำหรับเครื่อง 3 เท่านั้น ให้ Claude ในเครื่องนี้อ่านทั้งไฟล์ก่อนเริ่ม
> เครื่องนี้คือเครื่องที่รับไฟล์โมเดลจาก Tripo แล้วให้ Claude ใน VS Code ตรวจและ push ขึ้น Git

## ภารกิจ

1. **ขั้น A (ทำก่อน):** สร้างหุ่น 5 ชนิด × 2 ทีมจากรูปทรงพื้นฐานด้วยโค้ด พร้อมท่าทางทั้งหมด เกมต้องเล่นได้ครบด้วยหุ่นแบบนี้
2. **ขั้น B:** สร้างท่อโหลดโมเดล glTF: ถ้ามีไฟล์ใน `public/models/units/` ให้ใช้โมเดลจริง ถ้าไม่มีหรือเสียให้ใช้หุ่นจากขั้น A
3. **ขั้น C:** รับไฟล์จาก Tripo ทีละตัว ตรวจด้วยสคริปต์ แล้ว commit และ push

ท่าทางทั้งหมดเป็นแบบ procedural (ขยับด้วยโค้ด) ใช้ได้ทั้งกับหุ่นรูปทรงพื้นฐานและโมเดลจริง ไม่ต้องมี animation ในไฟล์

## ไฟล์ที่ต้องส่ง

| ไฟล์ | เนื้อหา |
|---|---|
| `src/view/models.ts` | `createUnitModel(kind, team): UnitModel` และ `renderThumbnails(kinds)` |
| `src/view/units.ts` | `UnitViews` ท่าทาง หลอดเลือด ฉากเปลี่ยนฝั่งและเต้น |
| `src/view/assets.ts` | `preloadUnitAssets()` โหลด manifest และไฟล์ glTF เก็บไว้ใน cache |
| `src/sandbox/units.ts` | หน้าทดสอบ `?sandbox=units` |
| `public/models/manifest.json` | รายการโมเดล (ส่วน `"units"` เป็นของเครื่องนี้ ส่วน `"city"` ของเครื่อง 2) |
| `public/models/units/*.glb` | ไฟล์โมเดลหุ่นที่ผ่านการตรวจแล้ว |
| `scripts/check-assets.ts` | `npm run assets:check` |
| `docs/ASSETS.md` | คู่มือสั้นๆ สำหรับคนส่งออกจาก Tripo (สรุปจากหัวข้อ "กติกาโมเดล" ด้านล่าง) |

ขอเครื่อง 4 ให้เพิ่มใน `package.json`: script `"assets:check": "tsx scripts/check-assets.ts"` และ devDependency `@gltf-transform/core`, `@gltf-transform/extensions`

## สัญญา `UnitModel` (ภายในเครื่องนี้ แต่ต้องคงไว้ทั้งขั้น A และ B)

```ts
export interface UnitModel {
  root: THREE.Group;          // วางที่ตำแหน่งหุ่น หมุนหันหน้า/ล้ม scale = VISUAL_SCALE
  body: THREE.Group;          // ส่วนที่เด้ง เอียง พุ่ง (ลูกของ root)
  height: number;             // ความสูงรวม (คูณ scale แล้ว) ใช้วางหลอดเลือด
  eyeMat: THREE.MeshLambertMaterial;       // ตา: เปลี่ยนสี emissive ได้
  paintMats: THREE.MeshLambertMaterial[];  // กะพริบขาวตอนโดนตี (ตั้ง emissive)
  symbolCircle: THREE.Object3D;            // สัญลักษณ์ฟ้า (วงแหวน)
  symbolTriangle: THREE.Object3D;          // สัญลักษณ์แดง (สามเหลี่ยม)
  rotors: THREE.Object3D[];   // ใบพัดโดรน หมุนรอบ y
  arms: THREE.Object3D[];     // แขน/โล่/ปืน ใช้ตอนต่อย เดิน เต้น
  setEyes(look: 'blue' | 'red', intensity?: number): void;
  setSymbol(look: 'blue' | 'red'): void;
}
```

`UnitViews` ใช้แค่ interface นี้ ดังนั้นโมเดลจริงต้องถูกแปลงให้มีครบทุกช่อง (ช่องที่หาไม่ได้ให้ใส่ array ว่าง หรือสร้างของแทน เช่นแถบตา)

## ขั้น A: หุ่นจากรูปทรงพื้นฐาน

### สีและสไตล์

- ทีมฟ้า: ตัว `#4f9cf0` ตา emissive `#6fe3ff` · ทีมแดง: ตัว `#e2564f` ตา emissive `#ff3b30` (ความแรง 1.6)
- ส่วนเข้ม `#3b4150`, ส่วนอ่อน `#e9edf2`, สัญลักษณ์สีขาวอ่อน emissive `#666666`
- รูปทรง `RoundedBoxGeometry` (segments 2) เหลี่ยมมนแบบของเล่น cache geometry ใช้ซ้ำทุกตัว แต่ **วัสดุตัว (paint/accent/eye) สร้างใหม่ทุกตัว** เพราะต้องกะพริบแยกกัน
- ตาเป็น **แถบ visor สี่เหลี่ยมยาว** ห้ามเป็นตากลมโปน ห้ามเหมือนตัวละคร TABS หรือเกมอื่น
- แยกชนิดได้จากเงารูปร่างแม้มองไกล
- `VISUAL_SCALE = 1.3` ตั้งที่ `root.scale` (ภาพใหญ่ขึ้นให้อ่านง่าย ไม่มีผลกับ sim)

### รูปร่างแต่ละชนิด (หน่วยก่อนคูณ scale, หันหน้า +z, เท้าที่ y 0)

| ชนิด | รูปร่าง | สูง | จุดสัญลักษณ์ (scale) |
|---|---|---:|---|
| `puncher` นักต่อย | ขาสั้น 2 ข้าง, ตัวป้อม 0.62×0.55×0.46 ที่ y 0.55, หัว 0.44×0.34×0.4 ที่ y 1.0, **กำปั้นใหญ่ 0.3³ สองข้าง** บนแขนที่ (±0.42, 0.62) ยื่นหน้า | 1.25 | (0, 0.6, 0.235) ×1 |
| `shield` โล่ | ขา 2, ตัวเตี้ยกว้าง 0.95×0.7×0.62, หัวเล็ก, **แผ่นโล่ 1.15×1.05×0.12 สีเข้ม คาดแถบสีทีม 2 เส้น** ด้านหน้า z 0.45 (นับเป็น arms[0]) | 1.35 | (0, 0.62, 0.53) ×1.5 บนโล่ |
| `gunner` มือปืน | ขายาว, ตัวผอมสูง 0.44×0.7×0.36, หัว + **เสาอากาศมีไฟตา**, **ลำกล้องยาว 0.6 ที่แขนขวา** (arms[0] = ปืน, arms[1] = แขนซ้าย) | 1.85 | (0, 0.82, 0.185) ×1 |
| `drone` โดรน | จานแบน (cylinder r 0.42–0.48 สูง 0.2) + โดมสีเข้ม, **แขน 4 ข้างเฉียง 45° มีใบพัด** (rotors) ที่ระยะ 0.62, ระเบิดทรงกลมห้อยใต้ท้อง, แถบตาด้านหน้า | 0.6 | (0, 0.245, 0) ×1.3 นอนราบบนหลัง |
| `giant` ยักษ์ | ขาหนา 0.5×0.7×0.55, ตัวใหญ่ 1.5×1.3×1.05, **ไหล่กว้าง 1.75**, หัวเล็กจมไหล่, **แขนยาวปลายกำปั้นค้อน 0.65³** ที่ (±1.05, 1.9) | 2.7 | (0, 1.45, 0.53) ×2.2 |

### สัญลักษณ์ทีม (เผื่อคนตาบอดสี)

- ฟ้า = วงแหวน (Torus r 0.1 หนา 0.032) · แดง = สามเหลี่ยม (Circle 3 เหลี่ยม r 0.14 หมุน z 90° ให้ปลายชี้ขึ้น)
- สร้างทั้งสองอันในทุกตัว แล้ว `setSymbol` สลับ `visible`

### รูปการ์ด `renderThumbnails(kinds)`

renderer แยก 160×160 พื้นโปร่ง แสง hemisphere 2.2 + directional 2.2 กล้อง fov 30
หุ่นทีมฟ้าหมุน y 0.55 ระยะกล้อง = `(รัศมีกล่องครอบ / sin(fov/2)) * 0.92` ตามทิศ (0.35, 0.35, 1) คืน data URL แล้ว dispose renderer
**ต้องเรียกหลัง `preloadUnitAssets()`** เพื่อให้รูปการ์ดเป็นโมเดลจริงเมื่อมีไฟล์

## ท่าทาง `UnitViews` (`src/view/units.ts`)

`sync(states)` สร้าง/ลบภาพตาม id, `update(dt, camera)` ทุกเฟรม แต่ละตัวมี `phase` สุ่ม และ `freq = 9 + rand*3 - radius*2`

| สถานะ | ท่า |
|---|---|
| หันหน้า | `yaw` เข้าหา `facing` ด้วยมุมสั้นสุด `min(1, dt*10)` |
| เดิน (`moving`) | body เด้ง `|sin(t)|*0.13` (ยักษ์ ×1.6), เอียงซ้ายขวา `sin(t)*0.13`, ก้มหน้า 0.08, แขนแกว่งสลับ `sin(t ± π)*0.5` จังหวะแต่ละตัวไม่ตรงกัน |
| ยืน | หายใจ `sin(time*2+phase)*0.02` |
| โดรน | ลอยขึ้นลง `sin(time*2.5+phase)*0.15`, เอียงหน้า 0.18 ตอนบิน, ใบพัดหมุน 35 rad/วิ |
| โจมตี (`sinceAttack < 0.3`) `k = sin(a/0.3·π)` | นักต่อย: ตัวพุ่ง +0.35k กำปั้นสลับซ้ายขวายื่น +0.3k · โล่: พุ่ง +0.4k ก้ม · มือปืน: **สะท้อนถอยหลัง** -0.15k เงยหน้า · ยักษ์: ยกแขนฟาดลง (แขน x = -2.2 + 2.6k) ตัวโน้มหน้า · โดรน: ดีดขึ้น 0.25k |
| โดนตี | กะพริบขาว (emissive ของ paintMats = 1) เมื่อ `sinceHit < 0.1`; `onHit` ใส่แรงสปริงเอียงตามทิศโดนตี (แปลงเป็นแกนตัวหุ่น) แรง 5 (ยักษ์/โดรน 1.5) |
| สปริงเอียง | `v += (-60·tilt - 7·v)·dt` แล้วเด้งกลับตั้งเอง |
| กระเด็นลอย (`airborne`) | ตัวหมุนตีลังกา 9 rad/วิ พอลงพื้นเรียก `fx.dust` |
| หมดเลือด (`onDie`) | ล้มไปทางที่โดนตีรอบแกนแนวราบ `(hitDirZ, 0, -hitDirX)` มุม `p·(π/2 + 2π·รอบ)` ใช้ 0.9 วิ (ease-out) กลิ้ง 1 รอบ (ยักษ์ 0 รอบ) ยกตัวระหว่างกลิ้ง `sin(pπ)*0.6` แล้ว**นอนนิ่ง** ตาหรี่ (0.25) ล้างการกะพริบ **ห้ามระเบิดเป็นชิ้น** |
| หลอดเลือด | เหนือหัว `height + 0.35` หันหากล้องเสมอ แสดงเมื่อเคยโดนตีและยังมีชีวิต สีเขียว > 50% เหลือง > 25% แดง, ไม่ทดสอบ depth (renderOrder 10/11) |

### ฉากเปลี่ยนฝั่ง `startCelebration(true)` (ห้ามตัด เป็นตัวสื่อธีม)

- ทุกตัวที่ยังยืนอยู่เริ่มเต้นทันที
- ตัวที่ล้มอยู่: รอ `0.6 + (ถ้าเป็นทีมแดง 0.5) + ลำดับ*0.08` วินาที แล้ว
  - ทีมแดง: **ตาเปลี่ยนจากแดงเป็นฟ้า** (ความแรง 3 ช่วงลุก แล้วกลับเป็น 1.6) **สัญลักษณ์เปลี่ยนเป็นวงแหวน** และเรียก `fx.sparkle` ที่ตัว
  - ลุกขึ้นช้าๆ (ย้อนท่าล้ม ease-in-out ความเร็ว 1.6/วิ) โดรนที่ร่วงลอยขึ้นมาที่ y 1.8
  - ลุกเสร็จแล้วเต้น
- เต้น: กระโดด `|sin(d)|*0.45`, โยกตัว z `sin(d/2)*0.25`, บิดตัว y, ชูแขนโบก `-1.6 + sin(d ± π)*0.8`, หันหน้าหากล้อง (`d = danceT*6 + phase`)
- สีตัวยังเป็นสีทีมเดิม (หุ่นตัวเดียวกัน ต่างแค่คนใช้) เปลี่ยนแค่ตาและสัญลักษณ์

`danceAll()` (ฉากจบ): ทุกตัวลุกและเต้นทันที ตาฟ้า สัญลักษณ์วงแหวนทั้งหมด

## ขั้น B: ท่อโหลดโมเดล glTF

### โครงไฟล์

```text
public/models/
  manifest.json
  units/
    puncher.glb      (หรือ puncher/puncher.gltf + .bin + textures)
    shield.glb
    gunner.glb
    drone.glb
    giant.glb
  city/              (ของเครื่อง 2)
```

### `manifest.json`

```json
{
  "units": {
    "puncher": { "file": "units/puncher.glb", "height": 1.25, "rotateY": 0, "yOffset": 0, "tint": "Paint" },
    "shield":  { "file": "units/shield.glb",  "height": 1.35, "rotateY": 0, "yOffset": 0, "tint": "Paint" },
    "gunner":  { "file": "units/gunner.glb",  "height": 1.85, "rotateY": 0, "yOffset": 0, "tint": "Paint" },
    "drone":   { "file": "units/drone.glb",   "height": 0.6,  "rotateY": 0, "yOffset": 0, "tint": "Paint" },
    "giant":   { "file": "units/giant.glb",   "height": 2.7,  "rotateY": 0, "yOffset": 0, "tint": "Paint" }
  },
  "city": {}
}
```

- ชนิดที่ไม่อยู่ใน manifest หรือ `"file": null` = ใช้หุ่นรูปทรงพื้นฐาน
- `height`: เกมย่อ/ขยายโมเดลให้สูงเท่านี้ (ก่อนคูณ VISUAL_SCALE) ไม่ต้องสนใจขนาดที่ Tripo ส่งออกมา
- `rotateY`: แก้ทิศถ้าโมเดลไม่ได้หันหน้า +z (เรเดียน เช่น 3.14159)
- `yOffset`: ยกขึ้น/ลงถ้าเท้าไม่อยู่ที่ y 0 หลังวางอัตโนมัติ
- `tint`: ชื่อวัสดุที่เกมจะย้อมสีทีม (ดู "กติกาโมเดล")
- ทางเลือก: `"fileBlue"` และ `"fileRed"` ถ้าส่งออกเป็นสองไฟล์แยกสีทีม (ใช้แทน `file` + `tint`)

### `preloadUnitAssets()` (`src/view/assets.ts`)

1. `fetch(import.meta.env.BASE_URL + 'models/manifest.json')` ถ้าไม่มีไฟล์หรือ JSON เสีย → จบเงียบๆ (ใช้รูปทรงพื้นฐานทั้งหมด)
2. โหลดทุกไฟล์ขนาน ด้วย `GLTFLoader` (รองรับ `.glb` และ `.gltf`) ใส่ `MeshoptDecoder` เผื่อไฟล์ถูกบีบอัด
3. ไฟล์ไหนโหลดไม่ได้: `console.warn('[assets] ...')` แล้วข้ามตัวนั้น **ห้าม throw ห้ามค้าง** ตั้ง timeout รวม 15 วินาที
4. เตรียมแต่ละโมเดลครั้งเดียวแล้วเก็บใน cache:
   - หมุน `rotateY` แล้ววัดกล่องครอบ ย่อให้สูง `height` วางจุดกลางฐานที่ (0, 0, 0) บวก `yOffset`
   - แปลงวัสดุทุกชิ้นเป็น `MeshLambertMaterial` (คง `map`, `color`, `emissive`, `emissiveMap`) เพื่อความเร็ว
   - เปิด `castShadow` ทุก mesh
5. นับจำนวนสามเหลี่ยมรวมต่อชนิด ถ้าเกินงบ ×2 ให้ warn

### `createUnitModel(kind, team)` เมื่อมีโมเดลใน cache

1. clone ด้วย `SkeletonUtils.clone` (รองรับโมเดลที่มี skin) แล้ว **clone วัสดุทุกชิ้น** (แต่ละตัวต้องกะพริบแยกกัน)
2. หาโหนดตามชื่อ (ไม่สนตัวพิมพ์เล็กใหญ่ ใช้คำขึ้นต้น):
   - `Body` → ถ้ามี ใช้เป็นราก body ถ้าไม่มี ห่อทั้งโมเดลเป็น body
   - `Arm_L`, `Arm_R`, `Shield`, `Gun` → ใส่ใน `arms` (ลำดับ: ปืน/โล่ก่อน แล้ว L, R)
   - `Rotor*` → `rotors`
   - `Eye*` (โหนดหรือวัสดุชื่อ `Eye`) → ใช้เป็น `eyeMat` ตั้ง emissive ตามทีม
   - `Symbol` → จุดวางสัญลักษณ์ (ถ้าไม่มี ใช้ตำแหน่งจากตารางขั้น A)
3. ย้อมสีทีม: วัสดุที่ชื่อตรง `tint` → `color` = สีทีม (คูณกับ texture) และใส่ใน `paintMats` · วัสดุอื่นใส่ใน `paintMats` ด้วยแต่ไม่ย้อม
4. **ถ้าไม่มีตา** ในโมเดล: สร้างแถบตา (กล่องแบน emissive) ติดหน้าหัวที่ระดับ 82% ของความสูงอัตโนมัติ — เพราะฉากเปลี่ยนตาแดงเป็นฟ้าต้องเห็นเสมอ
5. ใส่สัญลักษณ์ทีม (วงแหวน/สามเหลี่ยม) ทุกครั้ง
6. ถ้าไม่มีแขน/ใบพัด ท่าเดิน เด้ง เอียง ล้ม เต้น ยังทำงานกับ body ทั้งตัว (แค่ไม่แกว่งแขน)

## กติกาโมเดลจาก Tripo (ใส่ไว้ใน `docs/ASSETS.md` ด้วย)

| เรื่อง | กติกา |
|---|---|
| รูปแบบไฟล์ | `.glb` (แนะนำ ไฟล์เดียว) หรือ `.gltf` พร้อม `.bin` และรูป texture ในโฟลเดอร์เดียวกัน |
| ชื่อไฟล์ | `puncher.glb`, `shield.glb`, `gunner.glb`, `drone.glb`, `giant.glb` (ตัวเล็ก ไม่มีช่องว่าง) |
| ทิศ | หันหน้าไป +Z, แกน Y ชี้ขึ้น, เท้าแตะพื้น (ถ้าไม่ตรงแก้ใน manifest ได้ ไม่ต้องแก้ไฟล์) |
| ขนาด | อะไรก็ได้ เกมย่อขยายตาม `height` เอง |
| ท่าตั้งต้น | ยืนตรง แขนกางเล็กน้อย (ไม่ T-pose กว้าง) โดรนวางราบ |
| สามเหลี่ยม | ≤ 15,000 ต่อตัว (ยักษ์ ≤ 25,000) — Tripo ให้เลือก face limit ตอนส่งออก หรือ decimate ใน Blender |
| Texture | 1 ชุด ขนาด ≤ 1024² (ยักษ์ ≤ 2048²) |
| ขนาดไฟล์ | ≤ 3 MB ต่อตัว รวมทุกโมเดล ≤ 20 MB (ไม่ใช้ Git LFS) |
| สีทีม | วิธีแนะนำ: ส่วนสีตัวทำเป็นสีขาว/เทาอ่อน แยกวัสดุชื่อ `Paint` เกมจะย้อมฟ้า/แดงเอง · ถ้าแยกวัสดุไม่ได้ ส่งสองไฟล์ `puncher_blue.glb` / `puncher_red.glb` แล้วใช้ `fileBlue`/`fileRed` |
| ตา | แถบ visor แยกเป็นวัสดุหรือโหนดชื่อ `Eye` (ไม่มีก็ได้ เกมสร้างให้) ห้ามเป็นตากลมโปน |
| ชิ้นที่ขยับ (ไม่บังคับ) | แยกโหนด `Body`, `Arm_L`, `Arm_R`, `Shield`, `Gun`, `Rotor_1`..`Rotor_4` ทำให้ต่อย/โบกแขน/ใบพัดหมุนได้ จุดหมุนแขนอยู่ที่ไหล่ |
| Animation ในไฟล์ | ไม่ใช้ (ถ้ามีจะถูกข้าม) |
| ห้าม | เลือด ธง สัญลักษณ์ประเทศจริง อาวุธสมจริง หน้าตาเหมือน TABS หรือตัวละครเกม/แบรนด์อื่น |

ขั้นตอนถ้าต้องแยกชิ้นหรือแก้ไฟล์ (Blender ไม่บังคับ): Import glTF → แยกแขน/โล่/ปืน/ใบพัดเป็นวัตถุแยก ตั้งชื่อตามตาราง → แยกวัสดุ `Paint`/`Eye` → Apply All Transforms → Decimate ถ้าเกิน → Export glTF Binary (+Y Up)

## ขั้น C: รับไฟล์จาก Tripo แล้ว push

### `npm run assets:check` (`scripts/check-assets.ts`)

อ่าน `manifest.json` แล้วตรวจทุกไฟล์ด้วย `@gltf-transform/core` (ใน Node ไม่ต้องเปิดเบราว์เซอร์):

| ตรวจ | ไม่ผ่าน = |
|---|---|
| ไฟล์มีจริง อ่านได้ ไม่มี texture/bin หาย | ✘ error |
| ขนาดไฟล์ ≤ 3 MB, รวม ≤ 20 MB | ✘ error |
| สามเหลี่ยม ≤ งบ | ✘ error |
| texture ≤ 1024² (ยักษ์ 2048²) | ⚠ warn |
| สัดส่วนกล่องครอบ (กว้าง/สูง) ห่างจากหุ่นขั้น A เกิน 2 เท่า | ⚠ warn (อาจหันผิดแกน) |
| มีวัสดุชื่อตาม `tint` (หรือมี fileBlue/fileRed) | ⚠ warn (สีทีมจะไม่ขึ้น) |
| มีโหนด/วัสดุ `Eye` | ℹ info (เกมจะสร้างแถบตาให้) |
| ไฟล์ใน `public/models/units/` ที่ไม่อยู่ใน manifest | ⚠ warn |

พิมพ์ตารางสรุปต่อชนิด และ exit code 1 ถ้ามี error

### ขั้นตอนทุกครั้งที่ได้โมเดลใหม่

1. ส่งออกจาก Tripo ตามกติกา แล้ววางไฟล์ใน `public/models/units/` ตั้งชื่อตามชนิด
2. แก้ `manifest.json` ให้ชี้ไฟล์ (ครั้งแรกเท่านั้น)
3. `npm run assets:check` ต้องไม่มี ✘
4. `npm run dev` แล้วเปิด `?sandbox=units` ดูทั้งสองทีม ท่าเดิน ต่อย โดนตี ล้ม ลุกเต้น และเปลี่ยนตา
5. เปิดเกมจริง เล่นด่านที่มีหุ่นตัวนั้น ดูว่าไม่มี error ใน console
6. commit และ push (ด้านล่าง)

### คำสั่งให้ Claude ใน VS Code (คัดลอกไปวางได้เลย)

```text
มีโมเดลใหม่ใน public/models/units/ ช่วย:
1. รัน npm run assets:check ถ้ามี ✘ ให้บอกปัญหาและวิธีแก้ ห้าม commit
2. ถ้าผ่าน ตรวจว่า manifest.json ชี้ไฟล์ถูก แล้วรัน npm run build
3. สร้าง branch m3/assets-<ชื่อหุ่น> จาก main, commit เฉพาะไฟล์ใน public/models/ และ manifest.json
   ข้อความ commit: "m3: add <ชื่อหุ่น> model from Tripo (<จำนวนสามเหลี่ยม> tris, <ขนาด> MB)"
4. push แล้วเปิด PR เข้า main แนบผล assets:check ในคำอธิบาย
ห้าม commit ไฟล์ต้นฉบับอื่นจาก Tripo หรือไฟล์ .blend
```

## Sandbox `?sandbox=units`

`start(app)`: renderer + แสงกลางวัน + พื้นเรียบ + กล้อง orbit ง่ายๆ (ไม่ต้องใช้ `City` ของเครื่อง 2)
`await preloadUnitAssets()` แล้ววางหุ่นทุกชนิด 2 แถว (ฟ้า/แดง) พร้อมป้ายบอกว่าใช้ "glTF" หรือ "primitive"
ปุ่ม: เดิน, โจมตี, โดนตี, กระเด็น, ล้ม, ฉลอง (ทดสอบเปลี่ยนตา), เต้นทั้งหมด, สลับ primitive/glTF, แสดงจำนวนสามเหลี่ยมและเวลาเรนเดอร์
ใช้ `UnitState` ปลอมที่ตั้งค่าเอง ไม่ต้องใช้ `Battle`

## เกณฑ์เสร็จของเครื่องนี้

- [ ] ขั้น A: หุ่น 5 ชนิดแยกจากเงารูปร่างได้ ท่าทางครบตามตาราง ฉากเปลี่ยนฝั่งทำงาน
- [ ] ขั้น B: ไม่มี manifest → เกมเล่นได้ปกติ ไม่มี error · manifest ชี้ไฟล์ที่ไม่มี → warn แล้วใช้ primitive
- [ ] ขั้น B: โมเดลที่ไม่มีโหนดแยกชิ้นเลย (mesh เดียวจาก Tripo) ยังเดิน เด้ง ล้ม เต้น เปลี่ยนตาได้
- [ ] หุ่น 25 ตัวแบบโมเดลจริง เรนเดอร์ไม่ช้ากว่าแบบ primitive เกิน 3 ms ต่อเฟรม
- [ ] รูปการ์ดเป็นโมเดลจริงเมื่อมีไฟล์
- [ ] `npm run assets:check` ทำงานและ `docs/ASSETS.md` พร้อมส่งให้คนส่งออกโมเดล

## ห้ามทำ

- ห้ามแก้ `src/sim/**` หรือค่าใน `config.ts` (ขนาดภาพไม่เกี่ยวกับ sim ใช้ VISUAL_SCALE / manifest แทน)
- ห้ามใช้ `MeshStandardMaterial` หรือแสงเพิ่มในหุ่น
- ห้ามให้การโหลดโมเดลบล็อกเกมนานกว่า 15 วินาที หรือทำให้เกมพังเมื่อไฟล์เสีย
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

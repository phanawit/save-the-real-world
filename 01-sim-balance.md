# เครื่อง 1: ตรรกะการต่อสู้และสมดุล

> ไฟล์นี้สำหรับเครื่อง 1 เท่านั้น ให้ Claude ในเครื่องนี้อ่านทั้งไฟล์ก่อนเริ่ม
> งานของเครื่องนี้ไม่มีภาพเลย รันและทดสอบใน Node ได้ทั้งหมด

## ภารกิจ

สร้างและดูแล "สมอง" ของเกม: ค่าหุ่น ด่าน การจำลองการต่อสู้ และสคริปต์ปรับสมดุล
โค้ดในไฟล์ของเครื่องนี้ **ห้าม import `three` หรืออะไรที่เกี่ยวกับภาพ/DOM** เพื่อให้รันใน Node ได้

## ไฟล์ที่ต้องส่ง

| ไฟล์ | เนื้อหา |
|---|---|
| `src/config.ts` | ค่าหุ่น ด่าน สนาม เขตวาง (ตัวเลขเกมทั้งหมดที่ไม่เกี่ยวกับภาพ) |
| `src/sim/battle.ts` | คลาส `Battle` และชนิดข้อมูลตามสัญญา |
| `scripts/balance.ts` | `npm run balance` จำลองทุกทีมของแต่ละด่าน แล้วรายงานผ่าน/ไม่ผ่าน |
| `tests/sim/battle.test.ts` | `npm run test:sim` (ใช้ `node:test` ผ่าน `tsx`) ทดสอบกรณีขอบ |

ขอเครื่อง 4 ให้เพิ่มใน `package.json`: `"balance": "tsx scripts/balance.ts"`, `"test:sim": "tsx --test tests/sim/*.test.ts"` และ devDependency `tsx`

หมายเหตุ: ค่ากล้อง (`CAMERA`) ย้ายไปอยู่ `src/view/viewConfig.ts` ของเครื่อง 2 แล้ว ห้ามใส่ใน `config.ts`

## ค่าปัจจุบัน (ผ่าน balance แล้ว ใช้เป็นจุดเริ่ม)

### หุ่น `UNITS`

ระยะ (`range`) วัดจาก **จุดกลางตัวผู้ตีถึงขอบตัวเป้า** คือถึงระยะเมื่อ `ระยะแนวราบระหว่างจุดกลาง <= range + radius ของเป้า`
ยกเว้นโดรน: ถึงระยะเมื่อ `ระยะแนวราบ <= range` (คืออยู่เหนือเป้า)

| id | ราคา | เลือด | ดาเมจ | ทุกกี่วิ | ระยะ | ความเร็ว | รัศมีตัว | วงกว้าง | ยิงฟ้าได้ | บิน | แรงกระเด็น | ต้านกระเด็น |
|---|---:|---:|---:|---:|---:|---:|---:|---:|:-:|:-:|---:|---:|
| `puncher` | 1 | 100 | 5 | 0.5 | 1.2 | 3.5 | 0.4 | 0 | | | 1.2 | 0 |
| `shield` | 2 | 400 | 8 | 1.0 | 1.2 | 2.2 | 0.6 | 0 | | | 2.0 | 0.5 |
| `gunner` | 3 | 120 | 15 | 0.6 | 11 | 2.5 | 0.4 | 0 | ✔ | | 0.6 | 0 |
| `drone` | 4 | 100 | 70 | 2.0 | 0.8 | 3.0 | 0.5 | 2.0 | | ✔ | 4.0 | 1 |
| `giant` | 6 | 900 | 80 | 2.0 | 2.4 | 1.5 | 1.0 | 1.8 | | | 7.0 | 0.9 |

`UNIT_KINDS = ['puncher', 'shield', 'gunner', 'drone', 'giant']`

### ค่าการจำลอง `SIM`

```ts
dt: 1/60, timeLimit: 45, arenaHalfWidth: 12, arenaHalfLength: 16, droneHeight: 6,
bulletSpeed: 30, bombFallSpeed: 12, shieldBlockRadius: 1.0, gravity: 22,
knockFriction: 6, getUpTime: 0.35, pushStrength: 6, retargetInterval: 0.4
```

`PLACE_ZONE = { minX: -11.2, maxX: 11.2, minZ: 2, maxZ: 15.2 }`

### ด่าน `LEVELS`

| ด่าน | งบ | mood | ศัตรู (kind x z) |
|---|---:|---|---|
| 1 | 7 | `day` | puncher (-4,-6) (-2,-6) (0,-6) (2,-6) (4,-6) |
| 2 | 11 | `evening` | shield (0,-5), puncher (-2.5,-5.5) (2.5,-5.5) (-4.5,-6), gunner (-2.5,-11) (2.5,-11) |
| 3 | 17 | `night` | giant (0,-6), gunner (-4,-11) (4,-11), drone (-2,-13) (2,-13) |

ตำแหน่งศัตรูตายตัว: โล่และนักต่อยอยู่หน้า มือปืนและโดรนอยู่หลัง

### ค่าที่ปรับไปจากสเปกต้นฉบับ (เก็บไว้อ้างอิง)

| อะไร | สเปก | ตอนนี้ | เหตุผล |
|---|---|---|---|
| มือปืน ดาเมจ/ทุกกี่วิ/ระยะ | 20/0.5/12 | 15/0.6/11 | ยิงแรงเกิน การสู้จบเร็วเกิน |
| โดรน ดาเมจ | 90 | 70 | ด่าน 3 แทบชนะไม่ได้ |
| งบด่าน 1/2/3 | 6/10/16 | 7/11/17 | ให้ผ่านเป้าหมาย "ด่าน 1 ง่าย" และ "อย่างน้อย 3 ทีมชนะ" |

## การจำลอง `Battle` (สร้างใหม่ได้จากหัวข้อนี้)

### สร้าง

- `constructor(spawns, seed)` สร้างหุ่นตามลำดับใน `spawns` id เริ่มที่ 1 เพิ่มทีละ 1 (กระสุนใช้ตัวนับเดียวกัน)
- หุ่นบินเริ่มที่ `y = droneHeight` หุ่นพื้นเริ่ม `y = 0`
- `cooldown` เริ่มต้น = `rng() * interval * 0.6` (ให้จังหวะแต่ละตัวไม่ตรงกัน)
- `facing` เริ่มต้น: ทีม 0 = π (หันไป -z), ทีม 1 = 0
- `sinceAttack = sinceHit = 99`, `everHit = false`, `deathTime = -1`
- `startHp[team]` สะสมเลือดเต็มของแต่ละทีม (ใช้ตอนหมดเวลา)
- สุ่มทุกอย่างผ่าน `makeRng(seed)` (mulberry32) เท่านั้น ห้ามใช้ `Math.random` ใน sim

### ลำดับใน `step()` หนึ่งก้าว

1. ถ้ามี `outcome` แล้วไม่ทำอะไร
2. `time += dt`
3. อัปเดตหุ่นทุกตัวตามลำดับใน `units` (หัวข้อถัดไป)
4. ผลักหุ่นที่ซ้อนกันออก (separation)
5. อัปเดตกระสุนและระเบิด แล้วลบตัวที่จบแล้ว
6. เช็กแพ้ชนะ

### อัปเดตหุ่นหนึ่งตัว

1. `sinceAttack += dt`, `sinceHit += dt`
2. ฟิสิกส์ (ทำกับหุ่นที่ตายแล้วด้วย เพื่อให้ร่างไถลและเด้ง)
3. ถ้าตายแล้ว: หยุด **ยกเว้น** ตายในก้าวนี้ (`deathTime === time`) ให้ยังลงมือได้อีกครั้ง
   เพื่อไม่ให้ลำดับในอาเรย์เข้าข้างฝั่งใด และให้ "หมดพร้อมกัน = เสมอ" เกิดได้จริง
4. `cooldown -= dt`, `retarget -= dt`, `moving = false`
5. ถ้ายังมึน (`stun > 0` และยังมีชีวิต): `stun -= dt` แล้วหยุด
6. หาเป้า: ถ้าเป้าเดิมตาย หรือ `retarget <= 0` → หาใหม่ แล้วตั้ง `retarget = retargetInterval`
   - เป้า = ศัตรูที่ยังมีชีวิต **ที่ตัวเองตีได้** ใกล้ที่สุด (ระยะแนวราบ)
   - ตีได้: ศัตรูบิน → ต้อง `canHitAir`, ศัตรูพื้น → ทุกตัวตีได้ (โดรนตีโดรนไม่ได้เพราะ canHitAir = false)
7. ไม่มีเป้า → เดินวน: สุ่มจุดใน `x ∈ ±(halfWidth-2)`, `z ∈ ±(halfLength-2)` เดินด้วยความเร็ว 0.6 เท่า ถึงแล้ว (< 0.8) สุ่มใหม่ ห้ามค้าง
8. มีเป้า: หันหน้า `facing = atan2(dx, dz)`
   - ถึงระยะแล้ว: ถ้า `cooldown <= 0` → โจมตี แล้ว `cooldown = interval`
   - ยังไม่ถึง: เดินเข้าหา `step = min(speed*dt, dist - reach*0.9)`, `moving = true`

### ฟิสิกส์และการกระเด็น

- หุ่นบิน: ไม่กระเด็น ถ้าตายให้ร่วงด้วยแรงโน้มถ่วงจนถึงพื้น
- หุ่นพื้น: ถ้าไม่ลอยและความเร็วเกือบ 0 → ตั้ง 0 แล้วจบ
  - เลื่อนตาม `vx, vz`
  - ลอยอยู่: `y += vy*dt`, `vy -= gravity*dt` ถึงพื้นแล้วถ้า `vy < -4` เด้งด้วย `-vy*0.3` ไม่งั้นหยุดลอย และถ้ายังมีชีวิต `stun = max(stun, getUpTime)`
  - อยู่พื้น: คูณความเร็วแนวราบด้วย `max(0, 1 - knockFriction*dt)`
- ทุกตัว clamp ให้อยู่ในสนาม (หักรัศมีตัว) ชนขอบแล้วเด้งกลับด้วย 0.3 เท่า

### การโจมตีแต่ละชนิด

ทุกครั้งที่โจมตี: `sinceAttack = 0` และส่ง event `{ type: 'attack', id }`

- **นักต่อย / โล่**: ทำดาเมจเป้าทันที แรงกระเด็นตาม `knockback` ของผู้ตี cause `punch`
- **มือปืน**: ยิงกระสุนจากหน้าตัว (`x + sin(facing)*0.5`, y 1.1, `z + cos(facing)*0.5`) ตามเป้า
- **โดรน**: ปล่อยระเบิดจาก `y - 0.5` ตกตรงลงด้วยความเร็ว `bombFallSpeed`
- **ยักษ์**: ทุบพื้นที่จุด `ตัวยักษ์ + ทิศไปเป้า * min(ระยะถึงเป้า, radius + 0.9)`
  ส่ง event `smash` แล้วทำดาเมจวงกว้างรัศมี `splash` ใส่ศัตรูพื้นทุกตัว (กระเด็นออกจากตัวยักษ์)
- ดาเมจวงกว้างโดนหุ่นที่ `ระยะ <= splash + radius ของเป้า` เฉพาะศัตรู ไม่โดนพวกเดียวกัน ไม่โดนหุ่นบิน

### กระสุนและระเบิด

- **กระสุน**: ตามเป้าที่ยังมีชีวิต (เล็งที่ `y + 0.8` สำหรับหุ่นพื้น, `y` สำหรับโดรน) ถ้าเป้าตายบินไปจุดสุดท้ายแล้วหายไป
  ถึงเป้าเมื่อระยะ 3 มิติ `<= bulletSpeed*dt + 0.05` → ดาเมจ cause `bullet`
- **โล่รับกระสุน**: ทุกก้าวที่กระสุนต่ำกว่า y 2.6 ถ้ามีโล่ของฝั่งตรงข้ามกระสุน (ที่ไม่ใช่เป้าเอง) อยู่ในระยะแนวราบ `shieldBlockRadius` → กระสุนโดนโล่แทน cause `block` ไม่กันระเบิดโดรน
- **ระเบิด**: ตกถึง y ≤ 0.2 → event `explode` แล้วดาเมจวงกว้างรัศมี `UNITS.drone.splash` cause `bomb`

### ทำดาเมจ `damage(target, amount, fromX, fromZ, kb, cause)`

1. ถ้าเป้าตายแล้ว ไม่ทำอะไร
2. ลดเลือด `sinceHit = 0`, `everHit = true`
3. ทิศโดนตี = จาก (fromX, fromZ) ไปเป้า ทำให้เป็นหน่วย (ถ้าทับกันพอดี สุ่มทิศ) เก็บใน `hitDirX/Z`
4. ส่ง event `hit` ที่ตำแหน่ง `(x, y+0.8, z)`
5. เลือด ≤ 0: `hp = 0`, `alive = false`, `deathTime = time`, ส่ง event `die`
6. หุ่นบินไม่กระเด็น จบ
7. แรง `k = kb * (1 - knockResist) + (ตาย ? 2.5 : 0)`
   `v += ทิศ * k` ถ้า `k > 1.5` ให้ลอย `vy = max(vy, k*0.7)` และ `stun = max(stun, 0.12 + k*0.05)`

### ผลักกันไม่ให้ซ้อน

ทุกคู่ที่ยังมีชีวิตและอยู่ชั้นเดียวกัน (บินกับบิน พื้นกับพื้น) ถ้าระยะ < รัศมีรวม
ผลักออกด้วย `(รัศมีรวม - ระยะ) * min(1, pushStrength*dt)` แบ่งตามน้ำหนัก (รัศมี²) ตัวใหญ่ขยับน้อย
ถ้าทับกันพอดี ให้ผลักตามแกน x โดยใช้ลำดับ id ตัดสินทิศ (ห้ามสุ่มด้วย Math.random)

### แพ้ชนะ

- ทั้งสองฝั่งหมด → `draw`
- ศัตรูหมด → `blue`, เราหมด → `red`
- ครบ `timeLimit`: เทียบ `hpRatio` (เลือดรวมที่เหลือ / เลือดรวมตอนเริ่ม) มากกว่าชนะ ต่างกันไม่ถึง 1e-9 = `draw`

## สคริปต์สมดุล `npm run balance`

1. ไล่ทุกทีมที่ใช้งบเหลือไม่เกิน 1 และไม่เกิน 20 ตัว ของแต่ละด่าน
2. ทุกทีม × รูปแบบการวาง 4 แบบ × seed 4 ค่า (1,2,3,4) seed ของ Battle = `seed*101 + เลขด่าน`
   - `lines`: โล่/ยักษ์แถวหน้า z 3.5 ห่าง 2.4, นักต่อยแถวกลาง z 6 แถวละ 8 ตัว ห่าง 1.2, มือปืน/โดรนแถวหลัง z 11 ห่าง 2
   - `blob`: กองกลาง z 8 เป็นตาราง ห่าง 1.5
   - `wide`: สองแถว z 5 และ 9 กระจายเต็มความกว้าง 20
   - `random`: สุ่มในเขตวาง (rng จาก seed)
   ทุกตำแหน่ง clamp เข้าเขตวาง
3. รายงาน: อัตราชนะเฉลี่ย, 8 ทีมดีสุด, ทีมแย่สุด (`--verbose` แสดงทุกทีม)
4. เช็กเป้าหมาย (✔/✘) และ exit code 1 ถ้าไม่ผ่าน:
   - ทุกด่านมีทีมต่างแบบที่ชนะเกิน 70% อย่างน้อย 3 ทีม
   - ด่าน 1 ง่าย: ≥ 70% ของทุกทีมชนะ ≥ 50% และเฉลี่ย ≥ 60%
   - ด่าน 3 ทีมหุ่นชนิดเดียวล้วน (ซื้อเต็มงบ) ชนะไม่เกิน 50%
   - ไม่มีหุ่นตัวไหนอยู่ในทุกทีมที่ชนะเกิน 70% ของทั้ง 3 ด่าน
   - การสู้ส่วนใหญ่ (> 50%) จบใน 10–35 วินาที
5. ตารางตัวต่อตัว 5×5: ตัวแพงต้องชนะตัวถูก ยกเว้นคู่แพ้ทาง `shield>gunner`, `drone>puncher`, `drone>shield`, `drone>giant`, `gunner>drone`

ผลล่าสุดที่ต้องได้ใกล้เคียง: ด่าน 1 มี 20 ทีมชนะ > 70%, ด่าน 2 มี 8, ด่าน 3 มี 9, มัธยฐานเวลาสู้ 12.7 วิ, 76% จบใน 10–35 วิ ทั้งหมดใช้เวลารันไม่ถึง 10 วินาที

ถ้าไม่ผ่าน: ปรับตัวเลขใน `config.ts` ก่อนเพิ่มกลไกใหม่ คงลำดับ "ตัวแพงเก่งกว่าตัวถูกเมื่อสู้ตัวต่อตัว" และจดสิ่งที่ปรับในตาราง "ค่าที่ปรับไปจากสเปก"

## ทดสอบที่ต้องมี `npm run test:sim`

| กรณี | ผลที่ต้องได้ |
|---|---|
| โดรน 1 vs โดรน 1 | `draw` ที่ ~45 วิ (โจมตีกันไม่ได้ ไม่ error ไม่ค้าง) |
| โดรน 2 vs โดรน 1 | `draw` (สัดส่วนเลือดเท่ากัน 1.0 ทั้งคู่) |
| นักต่อย + มือปืน vs โดรน | `blue` (มือปืนยิงโดรนได้) |
| นักต่อยเลือด 1 สองตัวต่อยกันพร้อมกัน | `draw` (หมดพร้อมกัน) |
| seed เดียวกันรัน 2 ครั้ง | เวลาและเลือดทุกตัวเท่ากันทุกตำแหน่ง (ผลซ้ำได้) |
| ศัตรูหมดสนาม | `blue` ทันที |
| ไม่เหลือเป้าที่ตีได้ (นักต่อยล้วน vs โดรน) | นักต่อยเดินวน ไม่ throw โดรนชนะหรือหมดเวลา |
| 25 ตัวรันจนจบ | ใช้เวลา CPU < 1 ms ต่อก้าวโดยเฉลี่ย |

## สิ่งที่เครื่องอื่นต้องการจากเครื่องนี้

- เครื่อง 4: `Battle`, `LEVELS`, `UNITS`, `PLACE_ZONE`, `SIM.dt`, `SIM.timeLimit` ใช้ในลำดับเกมและการวาง
- เครื่อง 3: `SimUnit` ต้องมีฟิลด์ครบตาม `UnitState` (ใช้ส่งเข้า `UnitViews.sync` ตรงๆ) และ `UNITS[k].radius / flying / knockResist`
- เครื่อง 2: `Projectile` และ `HitCause` ใช้วาดกระสุนและประกาย, `PLACE_ZONE` ใช้วาดพื้นสีฟ้า, `SIM.arenaHalfWidth/Length` ใช้วาดลาน

## ห้ามทำ

- ห้าม import `three`, DOM, `window` ในไฟล์ของเครื่องนี้
- ห้ามใช้ `Math.random()` หรือเวลาจริงใน sim
- ห้ามเปลี่ยนชื่อ/ความหมายของ event หรือฟิลด์ในสัญญาโดยไม่เปิด PR `[contract]`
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

# เครื่อง 4: ลำดับเกม HUD เสียง และรวมงาน

> ไฟล์นี้สำหรับเครื่อง 4 เท่านั้น ให้ Claude ในเครื่องนี้อ่านทั้งไฟล์ก่อนเริ่ม
> เครื่องนี้เริ่มก่อนทุกเครื่อง (ขั้น 0) และเป็นผู้ merge เข้า `main`

## ภารกิจ

1. **ขั้น 0:** สร้าง repo และโครงโปรเจกต์ที่ compile ผ่าน พร้อม stub ของทุกไฟล์ตามสัญญา ให้อีก 3 เครื่องเริ่มงานได้ทันที
2. ทำลำดับเกมทั้งหมด (หน้าแรก → ฉากคนสั่ง AI → วางหุ่น → สู้ → ผล → ด่านถัดไป / ฉากจบ), HUD, ข้อความ, เสียง
3. รวมงานทุกเครื่อง ดูแล `package.json` CI และการปล่อยเวอร์ชัน

## ไฟล์ที่เป็นเจ้าของ

| ไฟล์ | เนื้อหา |
|---|---|
| `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `.gitignore`, `.gitattributes` | โครงโปรเจกต์ |
| `.github/workflows/ci.yml`, `.github/workflows/pages.yml` | ตรวจทุก PR และ deploy |
| `src/main.ts` | renderer, โหลดโมเดล, game loop, sandbox router |
| `src/game.ts` | สถานะเกมและการเปลี่ยนหน้า การวางหุ่น การคุมการสู้ |
| `src/ui/hud.ts`, `src/ui/hud.css` | HUD ทั้งหมด |
| `src/strings.ts` | ข้อความในเกมทั้งหมด (ภาษาไทย) |
| `src/audio.ts` | เสียง Web Audio |
| `README.md` | วิธีรัน และสรุปสถานะ |

## ขั้น 0: โครงโปรเจกต์ (ทำให้เสร็จแล้ว push ก่อนเครื่องอื่นเริ่ม)

### package.json

```json
{
  "name": "save-the-real-world", "private": true, "version": "0.2.0", "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc --noEmit && vite build",
    "preview": "vite preview",
    "balance": "tsx scripts/balance.ts",
    "test:sim": "tsx --test tests/sim/*.test.ts",
    "assets:check": "tsx scripts/check-assets.ts"
  },
  "dependencies": { "three": "^0.187.0", "@fontsource/noto-sans-thai": "^5" },
  "devDependencies": { "typescript": "*", "vite": "*", "tsx": "*", "@types/three": "^0.187.0", "@types/node": "*",
                       "@gltf-transform/core": "^4", "@gltf-transform/extensions": "^4" }
}
```

- `tsconfig.json`: target ES2022, module ESNext, moduleResolution bundler, `strict`, `noUnusedLocals`, `noUnusedParameters`, `isolatedModules`, `noEmit`, `skipLibCheck`, types `node` + `vite/client`, include `src`, `scripts`, `tests`, `vite.config.ts`
- `vite.config.ts`: `base: './'` (ให้ deploy ใน sub-path ได้), `build.chunkSizeWarningLimit: 1000`, `server.port: 5173`
- `.gitignore`: `node_modules/`, `dist/`, `*.blend`, `*.blend1`, `.DS_Store`
- `.gitattributes`: `*.glb binary`, `*.bin binary`, `*.png binary`, `*.jpg binary`, `*.ktx2 binary`
- `public/models/manifest.json` เริ่มต้น `{ "units": {}, "city": {} }` (เครื่อง 3 จะแก้ต่อ)

### stub ที่ต้องมี (compile ผ่าน และเกมเปิดได้แม้ยังว่าง)

สร้างทุกไฟล์ในตาราง "แบ่งเครื่องและไฟล์" ด้วย export ตามสัญญา ใส่เนื้อในน้อยที่สุด เช่น
- `Battle` stub: วางหุ่นตาม spawn แล้ว `step()` ให้ `outcome = 'blue'` หลัง 3 วินาที
- `City` stub: พื้นเทา + แสง, `CameraController` stub: กล้องคงที่ที่มุมเริ่มต้น
- `UnitViews` stub: กล่องสีทีมตามตำแหน่ง, `renderThumbnails` คืนรูปว่าง, `preloadUnitAssets` resolve ทันที
- `Effects` stub: ทุกเมธอดว่าง
ใส่คอมเมนต์บนสุดของ stub ว่า `// STUB: เครื่อง N จะแทนที่ไฟล์นี้`

ถ้ามีโค้ด prototype เดิม: ใช้โค้ดเดิมแทน stub แค่ย้าย `CAMERA` ไป `src/view/viewConfig.ts` และเพิ่มไฟล์ที่ยังไม่มี (`assets.ts`, sandbox, scripts) เป็น stub

### ตั้งค่า repo

- branch `main` ป้องกัน: ต้องผ่าน CI ก่อน merge
- สร้าง branch `m1/sim`, `m2/world`, `m3/units`, `m4/game` จาก main
- CI (`ci.yml`) ทุก PR: `npm ci` → `npm run build` → `npm run test:sim` → `npm run balance` → `npm run assets:check`
- Pages (`pages.yml`) เมื่อ push main: build แล้ว deploy `dist/` ไป GitHub Pages (เล่นได้ทันทีจากลิงก์)

## main.ts

1. import ฟอนต์ `@fontsource/noto-sans-thai/400.css`, `700.css`, `800.css`
2. อ่าน `?sandbox=world|units` → `import('./sandbox/world')` หรือ `units` แล้วเรียก `start(app)` จบ
3. renderer: `antialias: true`, `powerPreference: 'high-performance'`, **`setPixelRatio(1)`**, เงาเปิด `PCFShadowMap`, `ACESFilmicToneMapping`, `SRGBColorSpace`
4. แสดงข้อความ "กำลังโหลด…" กลางจอ → `await preloadUnitAssets()` (ไม่ throw) → ซ่อน
5. สร้าง `CameraController`, `City`, `Effects`, `UnitViews(scene, fx)`, `Sfx`, `renderThumbnails(UNIT_KINDS)`, `Game`
6. resize ตามหน้าต่าง, loop: `dt = min(clock.getDelta(), 0.1)` → `game.update(dt)` → `renderer.render`
7. debug: `window.__game`, `window.__render()`, `window.__renderer` (ไว้วัดเวลาเรนเดอร์)

## ลำดับเกม `Game` (`src/game.ts`)

`phase: 'title' | 'cutscene' | 'place' | 'battle' | 'result' | 'ending'`

### หน้าแรก `title`

- บรรยากาศ `day`, ไม่แสดงเขตวาง, กล้อง orbit รัศมี 30 สูง 13
- หุ่นตัวอย่างยืนเผชิญหน้า: ทุกชนิดทั้งสองทีม x = (i-2)*3, ทีมฟ้า z 4 ทีมแดง z -4
- ชื่อเกม `SAVE THE REAL WORLD` คำโปรย `หุ่นสองฝั่งเป็นรุ่นเดียวกัน ต่างกันที่คนใช้` ปุ่ม `เริ่มเกม`
- กดเริ่ม: `sfx.unlock()` ด่าน 1 ทีมว่าง → ฉากคนสั่ง AI

### ฉากคนสั่ง AI `cutscene` (ห้ามตัด)

HTML/SVG เต็มจอพื้น `#07080c` คลิกที่ไหนก็ข้ามได้ ใช้เวลา 3 วินาที:

| เวลา (ms) | เกิดอะไร |
|---|---|
| 0 | หัวข้อ `มีคนสั่ง AI ว่า…` · จอมอนิเตอร์เรืองแดง 500×280 มี `> AI_COMMAND:` · เงาคนจากด้านหลัง (หัววงรี + ไหล่) · ปุ่มแดงใหญ่ขวา |
| 200–1500 | พิมพ์คำสั่งของด่านทีละตัว มีเคอร์เซอร์กะพริบ |
| 1700 | แขนเงาคนเอื้อมไปกดปุ่ม |
| 2050 | ปุ่มยุบลง จอวาบแดง เสียง `alarm` |
| 3000 | จบ → หน้าวางหุ่น (รีเซ็ตกล้อง) |

คำสั่งแต่ละด่าน: 1 `สร้างข่าวปลอม ให้พวกเขาเกลียดกัน` · 2 `ให้ AI เลือกเป้าหมายแทนเรา` · 3 `ยิงได้เลย ไม่ต้องรอคนอนุมัติ`

### วางหุ่น `place`

- บรรยากาศตาม `LEVELS[i].mood` แสดงเขตวาง เปิดกล้องให้ผู้เล่น ไม่จับเวลา เห็นศัตรูครบ
- ภาพหุ่น: ของเรา id 1, 2, 3… ศัตรู id 5000+i ใช้ `UnitState` ยืนนิ่ง (ทีมเราหัน π ศัตรูหัน 0, โดรนที่ y 6)
- **คลิกการ์ด** (หรือปุ่ม 1–5 ด้วย `KeyboardEvent.code` `Digit1`..`Digit5`): เลือก/ยกเลิกเลือก ถ้างบไม่พอแสดง toast `งบไม่พอ`
- **คลิกซ้ายบนพื้น** (raycast ระนาบ y 0):
  1. ถ้าโดนหุ่นเรา (ระยะ < radius + 0.35 เลือกตัวใกล้สุด) → เอาออก คืนงบ เสียง `remove` (ทำก่อนเสมอ แม้เลือกการ์ดอยู่)
  2. ไม่ได้เลือกการ์ด → toast `1. เลือกหุ่น`
  3. งบไม่พอ → toast `งบไม่พอ`
  4. วางไม่ได้ → toast `2. วางบนพื้นสีฟ้า`
  5. วางได้ → เพิ่ม เสียง `place` ถ้างบเหลือไม่พอตัวเดิมให้ยกเลิกการเลือกเอง
- **วางได้** เมื่อ: ทั้งตัว (หักรัศมี) อยู่ในเขตวาง, งบพอ, ไม่ทับหุ่นเราชั้นเดียวกัน (พื้นกับพื้น บินกับบิน) ระยะ ≥ รัศมีรวม
- **ตัวชี้**: วงแหวนบนพื้นขนาด radius+0.15 ตามเมาส์ เขียวถ้าวางได้ แดงถ้าไม่ได้ ซ่อนเมื่อชี้โดนหุ่นเรา
- **ล้างทั้งหมด**: ทีมว่าง · **สู้!**: กดได้เมื่อมีอย่างน้อย 1 ตัว
- สอนเล่น **เฉพาะด่าน 1**: `1. เลือกหุ่น` → `2. วางบนพื้นสีฟ้า` → `3. กดสู้!` (ขั้นที่ทำแล้วติ๊กเขียว ขั้นปัจจุบันตัวหนา)
- ถ้ามีหุ่นเรา แสดงบรรทัด `คลิกหุ่นของเราเพื่อเอาออก` เหนือการ์ด

### ต่อสู้ `battle`

- สร้าง `Battle(spawns, seed สุ่ม)` (ทีมเราก่อน แล้วศัตรู) ล้างภาพเดิมแล้ว `units.sync(battle.units)` ซ่อนเขตวาง ซ่อนการ์ด
- ทุกเฟรม: `acc = min(acc + dt, 0.25)` แล้ว `step()` ทีละ `SIM.dt` จนหมด หลังแต่ละก้าวดึง `takeEvents()`:

| event | ภาพ | เสียง |
|---|---|---|
| `attack` (ถ้าเป็นมือปืน) | – | `shoot` |
| `hit` | `fx.hit`, `units.onHit` | `hit` |
| `die` | `units.onDie` | `boing` |
| `explode` | `fx.explosion` | `explode` |
| `smash` | `fx.smash` | `smash` |

- `fx.syncProjectiles(battle.projectiles)` ทุกเฟรม ผู้เล่นขยับกล้องได้แต่สั่งหุ่นไม่ได้
- แถบบนแสดงจำนวนหุ่นที่ยังอยู่แต่ละฝั่ง และเวลาที่เหลือ (ปัดขึ้น) เฉพาะตอนสู้

### ผล `result`

| ผล | เกิดอะไร | ปุ่ม (ขึ้นหลัง) |
|---|---|---|
| `blue` ชนะ | เสียง `win`, `units.startCelebration(true)`, confetti, กล้อง `focusOn(จุดกลางของหุ่นทุกตัว)` | `ด่านถัดไป` (ด่าน 3: `ต่อไป` → ฉากจบ) หลัง 3.2 วิ |
| `red` แพ้ | เสียง `lose` | `แก้ทีมแล้วลองใหม่` หลัง 1.2 วิ → กลับหน้าวาง **ทีมเดิมยังอยู่** กล้องไม่รีเซ็ต |
| `draw` เสมอ | – | `สู้ใหม่` หลัง 1.2 วิ → สู้ใหม่ทันทีด้วยทีมเดิม |

ข้อความผลใหญ่ด้านบน (`ชนะ` ฟ้า / `แพ้` แดงอ่อน / `เสมอ` เหลือง) ปุ่มอยู่ล่างจอ **ห้ามบังกลางลาน** เพราะฉากหุ่นแดงลุกมาเต้นเกิดตรงนั้น
ชนะด่าน 1–2 → ด่านถัดไปเริ่มจากทีมว่าง → ฉากคนสั่ง AI ของด่านนั้น

### ฉากจบ `ending`

- บรรยากาศ `ending` (ฟ้าสว่าง ไฟเมืองกลับมา จอ PEACE) กล้อง orbit รัศมี 20 สูง 8
- หุ่นทุกชนิดทั้งสองทีมจัดเป็นวงกลม 2 วง (ฟ้ารัศมี 5 แดงรัศมี 8.5, 14 ตัวต่อวง, โดรนลอย y 3) + ยักษ์ฟ้ากลางวง → `units.danceAll()` + confetti + เสียง `win`
- ข้อความ `You saved the real world` และ `AI ไม่ได้เลือกสงคราม คนต่างหากที่เลือก`
- ปุ่ม `เล่นอีกครั้ง` ค่อยๆ โผล่หลัง 2.5 วิ → หน้าแรก

## HUD (`src/ui/hud.ts` + `hud.css`)

ฟอนต์ `'Noto Sans Thai', 'Leelawadee UI', Tahoma, sans-serif` **ทุกตัวอักษร ≥ 16px** (ห้ามใช้ transform ย่อ)
ชั้น HUD `pointer-events: none` ยกเว้นปุ่มและการ์ด เพื่อให้คลิกพื้นได้

| ส่วน | ตำแหน่ง | เนื้อหา |
|---|---|---|
| แถบบน | กลางบน แคปซูลโปร่งเข้ม | `ด่าน N` · `งบ เหลือ/ทั้งหมด` (เหลือง) · `● ฝั่งเรา n` (ฟ้า) · `▲ ศัตรู n` (แดง) · `เวลา t` (เฉพาะตอนสู้) |
| วิธีคุมกล้อง | มุมซ้ายบน | `WASD เลื่อนกล้อง · คลิกขวาค้างลาก หมุน · ล้อเมาส์ ซูม · R รีเซ็ตกล้อง` |
| สอนเล่น | ซ้ายใต้บรรทัดกล้อง | 3 ขั้น (ด่าน 1 เท่านั้น) |
| ปุ่มเสียง | มุมขวาบน | `🔊 เสียง` / `🔇 ปิดเสียง` |
| การ์ด 5 ใบ | กลางล่าง | 128×140 รูปหุ่น 56px, ป้ายราคาวงกลมเหลืองมุมขวาบน, ชื่อ, คำอธิบาย 2 บรรทัด · เลือกอยู่ = ขอบฟ้าเรือง · งบไม่พอ = เทา |
| ปุ่มสู้ | ขวาของการ์ด | `สู้!` ใหญ่สุด 34px ไล่สีส้มแดง กะพริบเบาๆ เมื่อกดได้ · ใต้ลงมา `ล้างทั้งหมด` |
| toast | เหนือการ์ด | ข้อความแดงสั้นๆ 1.2 วิ |

การ์ดและปุ่มซ่อนตอนสู้ ที่ 1366×768 แถบล่างสูงไม่เกิน ~160px และต้องไม่บังเขตวาง (มุมกล้องเริ่มต้นของเครื่อง 2 ออกแบบมาให้พอดี)

ข้อความการ์ด (`UNIT_TEXT`, `\n` = ขึ้นบรรทัด ใช้ `white-space: pre-line`):

| ชนิด | ชื่อ | คำอธิบาย |
|---|---|---|
| puncher | หุ่นนักต่อย | ถูก เร็ว\nรุมได้ |
| shield | หุ่นโล่ | ทนมาก\nกันกระสุน |
| gunner | หุ่นมือปืน | ยิงไกล\nยิงโดรนได้ |
| drone | โดรนทิ้งระเบิด | บินข้าม\nระเบิดวงกว้าง |
| giant | หุ่นยักษ์ | ทุบแรง\nกระเด็นทั้งกลุ่ม |

## เสียง (`src/audio.ts`, Web Audio ล้วน ไม่มีไฟล์เสียง)

- สร้าง `AudioContext` ตอนผู้เล่นคลิกครั้งแรก (`unlock`) master gain 0.5 (ปิดเสียง = 0)
- กันเสียงซ้ำถี่: แต่ละเสียงมีช่วงห่างขั้นต่ำ

| เสียง | สูตร | ห่างขั้นต่ำ |
|---|---|---|
| click | square 660 Hz 0.06 วิ | 0.03 |
| place | triangle 520→880 Hz 0.08 วิ | 0.03 |
| remove | triangle 600→300 Hz 0.1 วิ | 0.03 |
| hit | noise lowpass 1500 0.08 วิ + square 180→90 | 0.06 |
| shoot | square 1300→400 Hz 0.09 วิ เบา | 0.05 |
| explode | noise lowpass 700 0.6 วิ + sine 90→40 | 0.08 |
| smash | noise lowpass 400 0.35 วิ + sine 70→35 | 0.1 |
| boing | sine 300→700 Hz 0.25 วิ | 0.1 |
| win | triangle 523 659 784 1047 ทีละ 0.12 วิ + 1047 ยาว | 0.5 |
| lose | triangle 392 330 262 ทีละ 0.22 วิ | 0.5 |
| alarm | sawtooth 880→660 สองครั้ง | 0.3 |

## ข้อความทั้งหมด (`src/strings.ts`)

ทุกข้อความที่ผู้เล่นเห็นต้องอยู่ในไฟล์นี้ (รวมข้อความข่าวปลอม `fakeNews` ที่เครื่อง 2 ใช้: `ข่าวด่วน!!`, `เขาเกลียดเรา!`, `อย่าเชื่อใคร!`)
ข้อความหลักดูได้จากหัวข้อด้านบน ห้ามมีคำว่าสงครามจริง ประเทศ ธง ศพ หรือเลือด

## ลำดับการรวมงาน (ขั้น 2)

1. merge `m1/sim` → `npm run balance` และ `test:sim` ผ่าน
2. merge `m2/world` → เปิด `?sandbox=world` และเกม ดูแสง 4 แบบ กล้อง
3. merge `m3/units` → เปิด `?sandbox=units` และเกม (ไม่มีโมเดล → ใช้ primitive)
4. merge `m4/game` → เล่นครบรอบ 3 ด่านถึงฉากจบ
5. ทุก PR ต่อจากนี้ต้องผ่าน CI ถ้าชนกัน (conflict) ในไฟล์ที่ไม่ใช่ของ PR นั้น ให้ส่งกลับเจ้าของ

PR โมเดลจากเครื่อง 3 (`m3/assets-*`): ตรวจว่า CI ผ่าน แตะแค่ `public/models/**` เล่นด่านที่มีหุ่นนั้นใน Pages preview แล้ว merge

## วิธีทดสอบเร็วระหว่างพัฒนา (ใน console)

```js
const g = __game; g.hud.showTitle(false); g.levelIdx = 2;
g.placed = [{ id: 1, kind: 'giant', x: 0, z: 4 }, { id: 2, kind: 'gunner', x: -4, z: 10 }];
g.goPlace(true); g.startBattle();
// วิ่ง sim เร็ว: for (let i = 0; i < 3000 && g.phase === 'battle'; i++) g.update(1/60)
```

วัดเวลาเรนเดอร์ (อย่านับ requestAnimationFrame เพราะแท็บที่ซ่อนถูกลดเฟรม):

```js
const gl = __renderer.getContext(); const px = new Uint8Array(4);
__render(); gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,px);
const t0 = performance.now(); for (let i = 0; i < 20; i++) __render();
gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,px); (performance.now() - t0) / 20   // ms ต่อเฟรม
```

## เกณฑ์เสร็จของเครื่องนี้

- [ ] ขั้น 0 push แล้ว ทุกเครื่อง `npm install && npm run dev` ได้ทันที
- [ ] เล่นครบ: หน้าแรก → (ฉากคนสั่ง AI → วาง → สู้ → ชนะ) × 3 → ฉากจบ → เล่นอีกครั้ง ไม่มี error
- [ ] แพ้แล้วทีมเดิมอยู่ งบถูก · เสมอแล้วสู้ใหม่ทีมเดิม
- [ ] ปุ่ม 1–5 และ WASD ใช้ได้ตอนแป้นไทย (`KeyboardEvent.code`)
- [ ] ตัวอักษร ≥ 16px ทุกที่ HUD ไม่บังสนามที่ 1366×768
- [ ] CI ผ่านบน main, Pages เปิดเล่นได้จากลิงก์ ทั้งแบบมีและไม่มีโมเดล
- [ ] README: วิธีรัน, คำสั่ง npm ทั้งหมด, ค่าที่ปรับจากสเปก, สิ่งที่ยังไม่ได้ทำ

## ห้ามทำ

- ห้ามใส่ตัวเลขสมดุลใน `game.ts` (อยู่ `config.ts` ของเครื่อง 1)
- ห้ามแก้ไฟล์ของเครื่องอื่นตอน merge ถ้าแก้ conflict ไม่ได้ ให้ส่งกลับเจ้าของ
- ห้ามทำระบบดาว คะแนน ร้านค้า อัปเกรด เซฟ ออนไลน์ หรือการควบคุมบนมือถือ (นอกขอบเขต)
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

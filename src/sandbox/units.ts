// เครื่อง 3: หน้าทดสอบ ?sandbox=units — หุ่นทุกชนิดสองทีม กดปุ่มดูท่าทาง (ไม่ใช้ Battle / City)
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { UNIT_KINDS, type UnitKind } from '../config';
import type { Team } from '../sim/battle';
import { UnitViews, type UnitState } from '../view/units';
import { preloadUnitAssets, setUseUnitAssets, isUsingUnitAssets, unitAssetStatus, getUnitAsset } from '../view/assets';
import { renderThumbnails } from '../view/models';

interface Fake extends UnitState { baseY: number; vy: number; airborne: boolean }

const KIND_TH: Record<UnitKind, string> = {
  puncher: 'นักต่อย', shield: 'โล่', gunner: 'มือปืน', drone: 'โดรน', giant: 'ยักษ์',
};

export function start(app: HTMLElement): void {
  app.innerHTML = '';
  app.style.cssText = 'position:fixed;inset:0;font-family:"Noto Sans Thai",system-ui,sans-serif;';

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(1);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  app.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#bfd8ef');
  scene.fog = new THREE.Fog('#bfd8ef', 40, 90);
  scene.add(new THREE.HemisphereLight('#ffffff', '#7d8a6a', 1.4));
  const sun = new THREE.DirectionalLight('#fff4e0', 2.4);
  sun.position.set(8, 14, 10);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -18; sc.right = 18; sc.top = 18; sc.bottom = -18; sc.near = 1; sc.far = 50;
  scene.add(sun);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshLambertMaterial({ color: '#9aa88a' }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  const grid = new THREE.GridHelper(40, 40, '#7f8c72', '#8d9a7f');
  (grid.material as THREE.Material).opacity = 0.5;
  (grid.material as THREE.Material).transparent = true;
  grid.position.y = 0.01;
  scene.add(grid);

  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);
  camera.position.set(0, 7, 15);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 1, 0);
  controls.enableDamping = true;

  // เอฟเฟกต์ปลอม (ของจริงเป็นของเครื่อง 2)
  const puffs: { mesh: THREE.Mesh; t: number; life: number; grow: number }[] = [];
  const puffGeo = new THREE.SphereGeometry(0.3, 10, 8);
  const addPuff = (x: number, y: number, z: number, color: string, grow: number) => {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, depthWrite: false });
    const mesh = new THREE.Mesh(puffGeo, mat);
    mesh.position.set(x, y, z);
    scene.add(mesh);
    puffs.push({ mesh, t: 0, life: 0.6, grow });
  };
  const fx = {
    dust: (x: number, z: number) => addPuff(x, 0.2, z, '#d8cdb5', 3),
    sparkle: (x: number, y: number, z: number) => addPuff(x, y, z, '#8fe9ff', 5),
  };

  const views = new UnitViews(scene, fx);

  // ---- HUD ----
  const css = document.createElement('style');
  css.textContent = `
    .sbx-panel{position:fixed;left:12px;top:12px;display:flex;flex-wrap:wrap;gap:6px;max-width:640px;z-index:2}
    .sbx-panel button{font:700 16px "Noto Sans Thai",system-ui,sans-serif;padding:6px 12px;border:0;border-radius:8px;
      background:#1f2633;color:#fff;cursor:pointer}
    .sbx-panel button:hover{background:#34405a}
    .sbx-panel button.on{background:#2f7de1}
    .sbx-stats{position:fixed;right:12px;top:12px;background:rgba(20,25,35,.8);color:#fff;font:16px/1.5 ui-monospace,monospace;
      padding:8px 12px;border-radius:8px;white-space:pre;z-index:2}
    .sbx-label{position:fixed;transform:translate(-50%,-100%);font:700 16px "Noto Sans Thai",system-ui,sans-serif;color:#fff;
      background:rgba(20,25,35,.7);padding:1px 8px;border-radius:6px;pointer-events:none;white-space:nowrap;z-index:1}
    .sbx-label.gltf{background:rgba(30,120,60,.85)}
    .sbx-thumbs{position:fixed;left:12px;bottom:12px;display:flex;gap:6px;z-index:2}
    .sbx-thumbs img{width:80px;height:80px;background:rgba(20,25,35,.35);border-radius:8px}`;
  document.head.appendChild(css);
  const panel = document.createElement('div'); panel.className = 'sbx-panel';
  const stats = document.createElement('div'); stats.className = 'sbx-stats';
  const thumbs = document.createElement('div'); thumbs.className = 'sbx-thumbs';
  app.append(panel, stats, thumbs);
  stats.textContent = 'กำลังโหลดโมเดล…';

  let units: Fake[] = [];
  let labels: { el: HTMLDivElement; u: Fake }[] = [];
  let nextId = 1;
  let walking = false;
  let crowd = false;

  const makeUnit = (kind: UnitKind, team: Team, x: number, z: number): Fake => {
    const baseY = kind === 'drone' ? 1.8 : 0;
    return {
      id: nextId++, kind, team, x, y: baseY, z, facing: 0, hp: 100, maxHp: 100, alive: true, moving: walking,
      airborne: false, sinceAttack: 99, sinceHit: 99, hitDirX: 0, hitDirZ: -1, everHit: false, baseY, vy: 0,
    };
  };

  const rebuild = () => {
    views.clear();
    for (const l of labels) l.el.remove();
    labels = [];
    units = [];
    if (crowd) { // 25 ตัว (ไว้วัดเวลาเรนเดอร์)
      for (let i = 0; i < 25; i++) {
        units.push(makeUnit(UNIT_KINDS[i % 5], (i % 2) as Team, (i % 5 - 2) * 3, Math.floor(i / 5) * 2.6 - 5));
      }
    } else {
      UNIT_KINDS.forEach((kind, i) => {
        units.push(makeUnit(kind, 0, (i - 2) * 3.2, 2.5));
        units.push(makeUnit(kind, 1, (i - 2) * 3.2, -2.5));
      });
    }
    views.sync(units);
    if (!crowd) {
      for (const u of units) {
        const el = document.createElement('div');
        const gltf = !!getUnitAsset(u.kind, u.team);
        el.className = 'sbx-label' + (gltf ? ' gltf' : '');
        el.textContent = `${KIND_TH[u.kind]} · ${gltf ? 'glTF' : 'primitive'}`;
        app.appendChild(el);
        labels.push({ el, u });
      }
    }
  };

  const hitAll = () => {
    for (const u of units) {
      if (!u.alive) continue;
      const a = Math.random() * Math.PI * 2;
      u.hitDirX = Math.sin(a); u.hitDirZ = Math.cos(a);
      u.sinceHit = 0; u.everHit = true;
      u.hp = Math.max(1, u.hp - 15 - Math.random() * 20);
      views.onHit(u.id);
    }
  };

  const buttons: [string, () => void, (() => boolean)?][] = [
    ['เดิน', () => { walking = !walking; for (const u of units) u.moving = walking && u.alive; }, () => walking],
    ['โจมตี', () => { for (const u of units) if (u.alive) u.sinceAttack = 0; }],
    ['โดนตี', hitAll],
    ['กระเด็น', () => {
      for (const u of units) if (u.alive && u.kind !== 'drone' && u.kind !== 'giant') { u.airborne = true; u.vy = 7; }
      hitAll();
    }],
    ['ล้ม', () => {
      for (const u of units) {
        if (!u.alive) continue;
        const a = Math.random() * Math.PI * 2;
        u.hitDirX = Math.sin(a); u.hitDirZ = Math.cos(a);
        u.alive = false; u.hp = 0; u.moving = false;
        views.onDie(u.id);
      }
    }],
    ['ล้มทีมแดง', () => {
      for (const u of units) {
        if (!u.alive || u.team !== 1) continue;
        u.hitDirX = (Math.random() - 0.5) * 0.6; u.hitDirZ = -1;
        u.alive = false; u.hp = 0; u.moving = false;
        views.onDie(u.id);
      }
    }],
    ['ฉลอง (เปลี่ยนตา)', () => { for (const u of units) u.moving = false; views.startCelebration(true); }],
    ['เต้นทั้งหมด', () => { for (const u of units) u.moving = false; views.danceAll(); }],
    ['รีเซ็ต', () => rebuild()],
    ['glTF', () => { setUseUnitAssets(!isUsingUnitAssets()); rebuild(); }, () => isUsingUnitAssets()],
    ['25 ตัว', () => { crowd = !crowd; rebuild(); }, () => crowd],
  ];
  const btnEls: { el: HTMLButtonElement; on?: () => boolean }[] = [];
  for (const [label, fn, on] of buttons) {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = () => { fn(); refreshButtons(); };
    panel.appendChild(b);
    btnEls.push({ el: b, on });
  }
  const refreshButtons = () => { for (const b of btnEls) if (b.on) b.el.classList.toggle('on', b.on()); };

  const resize = () => {
    const w = app.clientWidth || innerWidth, h = app.clientHeight || innerHeight;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  addEventListener('resize', resize);
  resize();

  const timer = new THREE.Timer();
  timer.connect(document);
  let renderMs = 0;
  let fpsAcc = 0, fpsFrames = 0, fps = 0;
  const v3 = new THREE.Vector3();

  const loop = () => {
    timer.update();
    const dt = Math.min(timer.getDelta(), 0.1);
    for (const u of units) {
      u.sinceAttack += dt;
      u.sinceHit += dt;
      if (u.airborne) {
        u.vy -= 22 * dt;
        u.y += u.vy * dt;
        if (u.y <= u.baseY) { u.y = u.baseY; u.vy = 0; u.airborne = false; }
      }
      if (u.alive && u.moving && u.kind === 'drone') u.facing += dt * 0.6; // โดรนบินวนให้เห็นการเอียง
    }
    views.update(dt, camera);
    controls.update();
    for (let i = puffs.length - 1; i >= 0; i--) {
      const p = puffs[i];
      p.t += dt;
      const k = p.t / p.life;
      p.mesh.scale.setScalar(1 + k * p.grow);
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = 0.8 * (1 - k);
      if (k >= 1) { scene.remove(p.mesh); (p.mesh.material as THREE.Material).dispose(); puffs.splice(i, 1); }
    }

    const t0 = performance.now();
    renderer.render(scene, camera);
    const ms = performance.now() - t0;
    renderMs = renderMs * 0.95 + ms * 0.05;

    for (const { el, u } of labels) {
      v3.set(u.x, u.y + (u.kind === 'giant' ? 4.2 : u.kind === 'drone' ? 1.4 : 2.9), u.z).project(camera);
      el.style.display = v3.z < 1 ? '' : 'none';
      el.style.left = `${(v3.x * 0.5 + 0.5) * innerWidth}px`;
      el.style.top = `${(-v3.y * 0.5 + 0.5) * innerHeight}px`;
    }

    fpsAcc += dt; fpsFrames++;
    if (fpsAcc >= 0.5) {
      fps = fpsFrames / fpsAcc; fpsAcc = 0; fpsFrames = 0;
      const info = renderer.info.render;
      const lines = [
        `หุ่น ${units.length} ตัว · ${isUsingUnitAssets() ? 'glTF (ถ้ามี)' : 'primitive ทั้งหมด'}`,
        `สามเหลี่ยม ${info.triangles.toLocaleString()} · draw ${info.calls}`,
        `เรนเดอร์ ${renderMs.toFixed(2)} ms · ${fps.toFixed(0)} FPS`,
        ...UNIT_KINDS.map((k) => { const s = unitAssetStatus(k); return `${k.padEnd(8)} ${s.state}${s.state === 'primitive' ? '' : ' · ' + s.detail}`; }),
      ];
      stats.textContent = lines.join('\n');
    }
    requestAnimationFrame(loop);
  };

  void preloadUnitAssets().then(() => {
    rebuild();
    refreshButtons();
    const t = renderThumbnails(UNIT_KINDS);
    for (const k of UNIT_KINDS) {
      const img = document.createElement('img');
      img.src = t[k];
      img.title = KIND_TH[k];
      thumbs.appendChild(img);
    }
    (window as unknown as { __units: unknown }).__units = { views, units, renderer };
    loop();
  });
}

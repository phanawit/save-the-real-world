import * as THREE from 'three';
import { PLACE_ZONE } from '../config';
import { City, type Atmosphere } from '../view/city';
import { CameraController } from '../view/camera';
import { Effects, type ProjectileView } from '../view/effects';

/**
 * หน้าทดสอบ ?sandbox=world — เมือง แสง 4 แบบ กล้อง เอฟเฟกต์ และกล่องหุ่นจำลอง
 */
export function start(app: HTMLElement): void {
  const width = (): number => app.clientWidth || window.innerWidth;
  const height = (): number => app.clientHeight || window.innerHeight;

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(1);
  renderer.setSize(width(), height());
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.style.display = 'block';
  app.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const city = new City(scene, renderer);
  const cam = new CameraController(renderer.domElement);
  cam.setEnabled(true);
  const fx = new Effects(scene);

  // ---------------------------------------------------------------------------
  // หุ่นจำลอง 25 กล่อง (ฟ้า 13 / แดง 12) พร้อมตาเรืองแสง
  const dummies = new THREE.Group();
  dummies.visible = false;
  scene.add(dummies);
  const bodyGeo = new THREE.BoxGeometry(0.9, 1.4, 0.7);
  bodyGeo.translate(0, 0.7, 0);
  const eyeGeo = new THREE.BoxGeometry(0.16, 0.12, 0.04);
  const blueMat = new THREE.MeshLambertMaterial({ color: 0x3a7bd5 });
  const redMat = new THREE.MeshLambertMaterial({ color: 0xd64545 });
  const blueEye = new THREE.MeshBasicMaterial({ color: 0x6ff3ff });
  const redEye = new THREE.MeshBasicMaterial({ color: 0xff3030 });
  const addDummy = (x: number, z: number, team: 0 | 1, drone = false): void => {
    const g = new THREE.Group();
    const body = new THREE.Mesh(bodyGeo, team === 0 ? blueMat : redMat);
    body.castShadow = true;
    g.add(body);
    for (const ex of [-0.2, 0.2]) {
      const e = new THREE.Mesh(eyeGeo, team === 0 ? blueEye : redEye);
      e.position.set(ex, 1.1, 0.37);
      g.add(e);
    }
    g.position.set(x, drone ? 6 - 0.7 : 0, z);
    g.rotation.y = team === 0 ? Math.PI : 0;
    dummies.add(g);
  };
  {
    const zx = PLACE_ZONE;
    for (let i = 0; i < 13; i++) {
      const col = i % 5;
      const row = Math.floor(i / 5);
      addDummy(zx.minX + 1.5 + col * ((zx.maxX - zx.minX - 3) / 4), zx.minZ + 1.5 + row * 4.5, 0);
    }
    for (let i = 0; i < 12; i++) {
      const col = i % 6;
      const row = Math.floor(i / 6);
      addDummy(-10 + col * 4, -4 - row * 6, 1, i === 2 || i === 9);
    }
    addDummy(0, -13, 1, true); // โดรนที่ z -13 สำหรับเช็คมุมกล้อง
  }

  // ---------------------------------------------------------------------------
  // กระสุนทดสอบ
  interface FakeProj extends ProjectileView {
    sx: number;
    sy: number;
    sz: number;
    t: number;
    dur: number;
  }
  let projs: FakeProj[] = [];
  let nextId = 1;
  const fire = (kind: 'bullet' | 'bomb'): void => {
    for (let i = 0; i < 6; i++) {
      const team = (i % 2) as 0 | 1;
      const sx = rand(-8, 8);
      const sz = team === 0 ? rand(4, 12) : rand(-12, -4);
      const tx = rand(-6, 6);
      const tz = team === 0 ? rand(-10, -3) : rand(3, 10);
      projs.push({
        id: nextId++,
        kind,
        team,
        x: sx,
        y: 1,
        z: sz,
        tx,
        ty: kind === 'bomb' ? 0 : 1,
        tz,
        sx,
        sy: kind === 'bomb' ? 6 : 1,
        sz,
        t: 0,
        dur: kind === 'bomb' ? 1.4 : 0.6,
      });
    }
  };
  const stepProjs = (dt: number): void => {
    const keep: FakeProj[] = [];
    for (const p of projs) {
      p.t += dt;
      const k = Math.min(1, p.t / p.dur);
      p.x = p.sx + (p.tx - p.sx) * k;
      p.z = p.sz + (p.tz - p.sz) * k;
      p.y = p.kind === 'bomb' ? p.sy + (p.ty - p.sy) * k + Math.sin(k * Math.PI) * 3 : 1;
      if (k >= 1) {
        if (p.kind === 'bomb') fx.explosion(p.tx, p.tz, 2.2);
        else fx.hit(p.tx, 1, p.tz, 'bullet');
      } else keep.push(p);
    }
    projs = keep;
    fx.syncProjectiles(projs);
  };

  // ---------------------------------------------------------------------------
  // แผงปุ่ม
  const panel = document.createElement('div');
  Object.assign(panel.style, {
    position: 'fixed',
    top: '10px',
    left: '10px',
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
    padding: '10px',
    background: 'rgba(10,14,24,0.72)',
    borderRadius: '10px',
    color: '#fff',
    font: "16px 'Noto Sans Thai', 'Leelawadee UI', Tahoma, sans-serif",
    zIndex: '10',
    maxHeight: 'calc(100vh - 40px)',
    overflowY: 'auto',
  } satisfies Partial<CSSStyleDeclaration>);
  document.body.appendChild(panel);

  const head = document.createElement('div');
  Object.assign(head.style, { display: 'flex', gap: '8px', alignItems: 'center' });
  panel.appendChild(head);
  const stat = document.createElement('div');
  stat.style.minWidth = '220px';
  stat.style.flex = '1';
  const body = document.createElement('div');
  Object.assign(body.style, { display: 'flex', flexDirection: 'column', gap: '6px' });
  panel.appendChild(body);

  const row = (label: string): HTMLDivElement => {
    const r = document.createElement('div');
    Object.assign(r.style, { display: 'flex', flexWrap: 'wrap', gap: '4px', alignItems: 'center' });
    const l = document.createElement('span');
    l.textContent = label;
    l.style.width = '100%';
    l.style.opacity = '0.8';
    r.appendChild(l);
    body.appendChild(r);
    return r;
  };
  const button = (parent: HTMLElement, text: string, onClick: () => void): HTMLButtonElement => {
    const b = document.createElement('button');
    b.textContent = text;
    Object.assign(b.style, {
      font: 'inherit',
      fontSize: '16px',
      padding: '4px 10px',
      borderRadius: '6px',
      border: '1px solid #5a6a88',
      background: '#1f2a40',
      color: '#fff',
      cursor: 'pointer',
    });
    b.addEventListener('click', () => {
      onClick();
      b.blur(); // ไม่ให้ปุ่มกินแป้น WASD
    });
    parent.appendChild(b);
    return b;
  };

  // ย่อ/ขยายแผง (แผงบังจอข่าวและฝั่งศัตรู)
  const toggle = button(head, 'ย่อ', () => {
    const open = body.style.display === 'none';
    body.style.display = open ? 'flex' : 'none';
    toggle.textContent = open ? 'ย่อ' : 'ขยาย';
  });
  head.appendChild(stat);

  const moods: [Atmosphere, string][] = [
    ['day', 'กลางวัน'],
    ['evening', 'เย็น'],
    ['night', 'กลางคืน'],
    ['ending', 'ฉากจบ'],
  ];
  const moodRow = row('บรรยากาศ');
  for (const [m, label] of moods) button(moodRow, label, () => city.setMood(m));

  const fxRow = row('เอฟเฟกต์ (กลางลาน)');
  button(fxRow, 'ต่อย', () => fx.hit(0, 1.1, 0, 'punch'));
  button(fxRow, 'ยิงโดน', () => fx.hit(0, 1.1, 0, 'bullet'));
  button(fxRow, 'กันได้', () => fx.hit(0, 1.1, 0, 'block'));
  button(fxRow, 'ระเบิด', () => fx.explosion(0, 0, 2.2));
  button(fxRow, 'ทุบพื้น', () => fx.smash(0, 0, 2.5));
  button(fxRow, 'ฝุ่น', () => fx.dust(0, 0));
  button(fxRow, 'ประกาย', () => fx.sparkle(0, 1.2, 0));
  button(fxRow, 'กระสุน', () => fire('bullet'));
  button(fxRow, 'ลูกระเบิด', () => fire('bomb'));
  let confetti = false;
  button(fxRow, 'กระดาษสี', () => {
    confetti = !confetti;
    fx.setConfetti(confetti);
  });
  button(fxRow, 'ล้าง', () => {
    projs = [];
    fx.clear();
    confetti = false;
  });

  const viewRow = row('ฉาก / กล้อง');
  let zone = false;
  button(viewRow, 'เขตวาง', () => {
    zone = !zone;
    city.showZone(zone);
  });
  button(viewRow, 'หุ่นจำลอง 25', () => {
    dummies.visible = !dummies.visible;
  });
  button(viewRow, 'รีเซ็ตกล้อง (R)', () => {
    cam.orbit = false;
    cam.reset();
  });
  button(viewRow, 'โฟกัสศัตรู', () => {
    cam.orbit = false;
    cam.focusOn(0, -8);
  });
  button(viewRow, 'หมุนหน้าแรก', () => {
    cam.orbit = !cam.orbit;
    cam.orbitRadius = 30;
    cam.orbitHeight = 13;
    if (!cam.orbit) cam.reset();
  });
  button(viewRow, 'หมุนฉากจบ', () => {
    cam.orbit = !cam.orbit;
    cam.orbitRadius = 20;
    cam.orbitHeight = 8;
    if (!cam.orbit) cam.reset();
  });

  const perfRow = row('ประสิทธิภาพ');
  let benchText = '-';
  button(perfRow, 'วัดเวลาเรนเดอร์', () => {
    benchText = `${bench().toFixed(2)} ms`;
  });
  button(perfRow, 'จอ 1366×768', () => {
    renderer.setSize(1366, 768);
    cam.resize(1366, 768);
  });

  const help = document.createElement('div');
  help.style.opacity = '0.75';
  help.textContent = 'WASD เลื่อน · คลิกขวาลากหมุน · ล้อเมาส์ซูม · R รีเซ็ต';
  panel.appendChild(help);

  // ---------------------------------------------------------------------------
  // วัดเวลาเรนเดอร์จริง: เรนเดอร์ 20 ครั้งแล้ว readPixels (บังคับให้ GPU ทำเสร็จ)
  const gl = renderer.getContext();
  const px = new Uint8Array(4);
  function bench(): number {
    renderer.render(scene, cam.camera);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const t0 = performance.now();
    for (let i = 0; i < 20; i++) renderer.render(scene, cam.camera);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return (performance.now() - t0) / 20;
  }

  // ---------------------------------------------------------------------------
  const onResize = (): void => {
    renderer.setSize(width(), height());
    cam.resize(width(), height());
  };
  window.addEventListener('resize', onResize);
  onResize();

  let last = performance.now();
  let frameAvg = 16;
  let statTimer = 0;
  const loop = (now: number): void => {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    frameAvg += (dt * 1000 - frameAvg) * 0.05;

    stepProjs(dt);
    city.update(dt);
    cam.update(dt);
    fx.update(dt);
    renderer.render(scene, cam.camera);

    statTimer += dt;
    if (statTimer > 0.25) {
      statTimer = 0;
      const info = renderer.info.render;
      stat.textContent = `เฟรม ${frameAvg.toFixed(1)} ms · เรนเดอร์ ${benchText} · draw ${info.calls} · tri ${(info.triangles / 1000).toFixed(0)}k`;
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);

  // วัดอัตโนมัติหนึ่งครั้งหลังโหลด
  window.setTimeout(() => {
    benchText = `${bench().toFixed(2)} ms`;
  }, 1500);

  function rand(a: number, b: number): number {
    return a + Math.random() * (b - a);
  }
}

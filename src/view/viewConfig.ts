import type { Mood } from '../config';

/** บรรยากาศของฉาก: 3 ด่าน + ฉากจบ */
export type Atmosphere = Mood | 'ending';

/** ค่ากล้อง (ย้ายมาจาก config.ts) */
export const CAMERA = {
  fov: 56,
  near: 0.1,
  far: 700,
  startPos: { x: 0, y: 23, z: 29.5 },
  startYaw: 0,
  startPitch: -0.76,
  minPitch: -1.35,
  maxPitch: -0.12,
  moveSpeed: 16,
  rotateSpeed: 0.005,
  zoomStep: 2.2,
  minY: 2.5,
  maxY: 45,
  bounds: { x: 19, minZ: -22, maxZ: 40, shopsZ: 25.5, shopsMinY: 13 },
  orbitSpeed: 0.08,
  focus: { y: 11, dz: 14, pitch: -0.62, rate: 1.5 },
} as const;

export type ScreenMode = 'news' | 'off' | 'peace';

export interface Look {
  skyTop: number;
  skyHorizon: number;
  fog: number;
  fogNear: number;
  fogFar: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  sun: number;
  sunIntensity: number;
  sunPos: readonly [number, number, number];
  /** สัดส่วนหน้าต่างที่เปิดไฟ 0..1 */
  litWindows: number;
  litColor: number;
  glass: number;
  lampOn: boolean;
  stars: boolean;
  smoke: boolean;
  screen: ScreenMode;
  exposure: number;
}

export const LAMP_ON = 0xffe6a8;
export const LAMP_OFF = 0x555a60;

export const LOOKS: Record<Atmosphere, Look> = {
  day: {
    skyTop: 0x4f9fe0, skyHorizon: 0xcfe8f7,
    fog: 0xc6e0f0, fogNear: 70, fogFar: 190,
    hemiSky: 0xffffff, hemiGround: 0x8a8070, hemiIntensity: 1.5,
    sun: 0xfff1d8, sunIntensity: 2.6, sunPos: [25, 40, 18],
    litWindows: 0, litColor: 0xffe2a0, glass: 0x8fb0c8,
    lampOn: false, stars: false, smoke: false, screen: 'news', exposure: 1.0,
  },
  evening: {
    skyTop: 0x5b4f98, skyHorizon: 0xffa465,
    fog: 0xe3a27f, fogNear: 55, fogFar: 160,
    hemiSky: 0xffd2a8, hemiGround: 0x5a4038, hemiIntensity: 1.2,
    sun: 0xffad6a, sunIntensity: 2.2, sunPos: [-38, 16, -30],
    litWindows: 0.35, litColor: 0xffcf7a, glass: 0x4d5670,
    lampOn: true, stars: false, smoke: true, screen: 'off', exposure: 1.0,
  },
  night: {
    skyTop: 0x050817, skyHorizon: 0x1b2647,
    fog: 0x121a30, fogNear: 50, fogFar: 140,
    hemiSky: 0x6677bb, hemiGround: 0x15152a, hemiIntensity: 1.0,
    sun: 0xa8bcff, sunIntensity: 1.3, sunPos: [18, 40, 12],
    litWindows: 0, litColor: 0xffcf7a, glass: 0x1a2030,
    lampOn: false, stars: true, smoke: true, screen: 'off', exposure: 1.1,
  },
  ending: {
    skyTop: 0x4aa8f0, skyHorizon: 0xe4f4ff,
    fog: 0xd2ebfa, fogNear: 80, fogFar: 210,
    hemiSky: 0xffffff, hemiGround: 0x9a8f78, hemiIntensity: 1.7,
    sun: 0xfff4de, sunIntensity: 2.8, sunPos: [20, 45, 25],
    litWindows: 0.75, litColor: 0xffe29a, glass: 0x9ab8cc,
    lampOn: true, stars: false, smoke: false, screen: 'peace', exposure: 1.05,
  },
};

/** ข้อความจอข่าวสำรอง ถ้า S.fakeNews ยังไม่มี */
export const FALLBACK_FAKE_NEWS = ['ข่าวด่วน!!', 'เขาเกลียดเรา!', 'อย่าเชื่อใคร!'];

export const CANVAS_FONT = "'Noto Sans Thai', 'Leelawadee UI', Tahoma, sans-serif";

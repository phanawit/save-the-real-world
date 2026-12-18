import type { Mood } from '../config';

/** บรรยากาศของฉาก: 3 ด่าน + ฉากจบ */
export type Atmosphere = Mood | 'ending' | 'title';

/** ค่ากล้อง (ย้ายมาจาก config.ts) */
export const CAMERA = {
  fov: 56,
  near: 0.1,
  far: 230,   // หมอกไกลสุด 210 · ไกลกว่านี้มองไม่เห็นอยู่แล้ว ไม่ต้องวาด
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

export type ScreenMode = 'news' | 'off';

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
  // หน้าแรก: เมืองพังยามเย็น ฟ้าไหม้ มีควัน (กล้องหมุนรอบเมือง)
  title: {
    skyTop: 0x2a1c2c, skyHorizon: 0xb2492a,
    fog: 0x6a3424, fogNear: 50, fogFar: 170,
    hemiSky: 0xd89a80, hemiGround: 0x2c1c16, hemiIntensity: 1.3,
    sun: 0xff9a5e, sunIntensity: 1.8, sunPos: [-38, 16, -30],
    litWindows: 0.15, litColor: 0xffb45a, glass: 0x30303e,
    lampOn: false, stars: false, smoke: true, screen: 'off', exposure: 0.95,
  },
  // ด่าน 1: กลางวันฟ้าหม่นเทาเหมือนมีหมอกควัน
  day: {
    skyTop: 0x4a525e, skyHorizon: 0x8c9196,
    fog: 0x7a7f84, fogNear: 45, fogFar: 150,
    hemiSky: 0xa9afb8, hemiGround: 0x2e2b26, hemiIntensity: 0.95,
    sun: 0xd9d0c0, sunIntensity: 1.1, sunPos: [25, 40, 18],
    litWindows: 0, litColor: 0xffe2a0, glass: 0x5d6670,
    lampOn: false, stars: false, smoke: false, screen: 'news', exposure: 0.78,
  },
  // ด่าน 2: เย็น ฟ้าแดงไหม้ มืดลง
  evening: {
    skyTop: 0x221624, skyHorizon: 0xa8401f,
    fog: 0x5e2c1f, fogNear: 40, fogFar: 135,
    hemiSky: 0xd8a088, hemiGround: 0x2c1c16, hemiIntensity: 1.25,
    sun: 0xff9a5e, sunIntensity: 1.7, sunPos: [-38, 16, -30],
    litWindows: 0.2, litColor: 0xffb45a, glass: 0x30303e,
    lampOn: true, stars: false, smoke: true, screen: 'off', exposure: 0.95,
  },
  // ด่านบอส: แผนที่วัดญี่ปุ่น ฟ้าม่วงอมชมพูยามเย็น (ฟ้ามาจาก Sky_Dome ในไฟล์)
  boss: {
    skyTop: 0x2a1638, skyHorizon: 0xd06a7a,
    fog: 0x5a3050, fogNear: 70, fogFar: 230,
    hemiSky: 0xf0b8d0, hemiGround: 0x3a2030, hemiIntensity: 1.35,
    sun: 0xffc08a, sunIntensity: 2.0, sunPos: [-30, 26, -40],
    litWindows: 0.3, litColor: 0xffb45a, glass: 0x30303e,
    lampOn: true, stars: false, smoke: false, screen: 'off', exposure: 1.0,
  },
  // ด่าน 3: กลางคืน ไฟเมืองดับ มืดสุด
  night: {
    skyTop: 0x020308, skyHorizon: 0x0d1224,
    fog: 0x090d18, fogNear: 40, fogFar: 125,
    hemiSky: 0x5a69a8, hemiGround: 0x0e0e1c, hemiIntensity: 0.85,
    sun: 0x9fb2f5, sunIntensity: 1.1, sunPos: [18, 40, 12],
    litWindows: 0, litColor: 0xffcf7a, glass: 0x121826,
    lampOn: false, stars: true, smoke: false, screen: 'off', exposure: 1.0,
  },
  ending: {
    skyTop: 0x4aa8f0, skyHorizon: 0xe4f4ff,
    fog: 0xd2ebfa, fogNear: 80, fogFar: 210,
    hemiSky: 0xffffff, hemiGround: 0x9a8f78, hemiIntensity: 1.7,
    sun: 0xfff4de, sunIntensity: 2.8, sunPos: [20, 45, 25],
    litWindows: 0.75, litColor: 0xffe29a, glass: 0x9ab8cc,
    lampOn: true, stars: false, smoke: false, screen: 'off', exposure: 1.05,
  },
};

/** ข้อความจอข่าวสำรอง ถ้า S.fakeNews ยังไม่มี */
export const FALLBACK_FAKE_NEWS = ['BREAKING!!', 'THEY HATE US!', 'TRUST NO ONE!'];

export const CANVAS_FONT = "'Noto Sans Thai', 'Leelawadee UI', Tahoma, sans-serif";

import { CLASS_BUFF, LEVELS, type UnitClass, type UnitKind } from './config';

/** All text the player sees (English) */
export const S = {
  loading: 'Loading…',
  title: 'SAVE THE REAL WORLD',
  start: 'Start Game',

  cutsceneHeading: 'Someone ordered the AI…',
  cutscenePrompt: '> AI_COMMAND:',
  commands: [
    'Create fake news. Make them hate each other.',
    'Let the AI choose our targets.',
    'Fire now. No human approval needed.',
  ],
  fakeNews: ['BREAKING!!', 'THEY HATE US!', 'TRUST NO ONE!'],

  level: (n: number) => (LEVELS[n - 1]?.boss ? 'BOSS' : `Level ${n}`),
  budget: (left: number, total: number) => `${left}/${total}`,   // มีรูปเหรียญข้างหน้า (hud.css)
  price: (cost: number) => `${cost}`,   // มีรูปเหรียญต่อท้าย (hud.css)
  ours: (n: number) => `● Allies ${n}`,
  enemy: (n: number) => `▲ Enemies ${n}`,
  time: (t: number) => `Time ${t}`,

  cameraHelp: 'WASD move · Right-drag rotate · Wheel zoom · R reset camera',
  helpMove: 'Move',
  helpRotate: 'Right-drag: rotate',
  helpZoom: 'Wheel: zoom',
  helpReset: 'Reset camera',
  touchMove: 'Left: joystick move · Right drag: look around',
  touchTurn: '2 fingers: pinch zoom · twist turn',
  touchReset: '⟲ Reset view',
  rotatePhone: 'Turn your phone sideways',
  fullscreen: 'Full screen',
  fsIosHint: 'iPhone: tap Share ⬆ then "Add to Home Screen" to play full screen',
  fsIosHintTh: 'iPhone: กด แชร์ ⬆ แล้วเลือก "เพิ่มไปยังหน้าจอโฮม" แล้วเปิดเกมจากไอคอน จะเล่นได้เต็มจอ',
  rotatePhoneTh: 'หมุนมือถือเป็นแนวนอนเพื่อเล่น',
  tutorial: ['1. Pick a robot', '2. Place it on the blue area', '3. Press Fight!'],
  soundOn: '🔊 Sound',
  soundOff: '🔇 Muted',
  fight: 'Fight!',
  statHp: 'HP',
  skipKey: 'SPACE',
  selectLevel: 'Select level',
  bossClip: 'Boss',
  home: '⌂ Home',
  skip: 'Skip',
  finish: 'FINISH!',
  statAtk: 'ATK',
  clearAll: 'Clear all',

  win: 'Victory',
  lose: 'Defeat',
  draw: 'Draw',

  endingTitle: 'You saved the real world',
  endingSub: "AI didn't choose war. People did.",
  playAgain: 'Play again',
};

export const UNIT_TEXT: Record<UnitKind, { name: string; desc: string }> = {
  puncher: { name: 'Puncher', desc: 'Cheap, fast\ngangs up' },
  shield: { name: 'Shield', desc: 'Very tough\nblocks bullets' },
  gunner: { name: 'Gunner', desc: 'Long range\nshoots drones' },
  drone: { name: 'Bomber', desc: 'Flies over\narea blast' },
  giant: { name: 'Giant', desc: 'Heavy smash\nknocks back' },
  boss: { name: 'Oni Warlord', desc: 'Boss' },
};

export const CLASS_TEXT: Record<UnitClass, string> = {
  fighter: 'Fighter',
  tank: 'Tank',
  range: 'Long Range',
};

/** ข้อความโบนัสของบัฟคลาส (คิดจากตัวเลขใน config) */
export function buffText(cl: UnitClass): string {
  const b = CLASS_BUFF[cl];
  const pct = (m: number): string => `${m >= 1 ? '+' : '−'}${Math.round(Math.abs(m - 1) * 100)}%`;
  if (cl === 'fighter') return `DMG ${pct(b.damage)}`;
  if (cl === 'tank') return `HP ${pct(b.hp)}`;
  return `DMG ${pct(b.damage)}${b.interval > 1 ? ' · slower' : ''}`;
}

/** ซับไตเติลเสียงพากย์คัตซีนเปิด (ภาษาไทย): [เริ่ม, จบ, ข้อความ] วินาทีตามไฟล์ intro-voice.mp3 (จับจังหวะจากช่วงเงียบในเสียง) */
export const INTRO_SUBTITLES: [number, number, string][] = [
  [0.0, 3.6, 'ในเมืองนี้ เราเคยมีหุ่นยนต์ AI ที่คอยช่วยเหลือมนุษย์'],
  [3.9, 6.0, 'ทั้งส่งพัสดุ และก่อสร้างตึก'],
  [6.25, 9.6, 'แต่แล้ว ก็มีคนเลวกลุ่มหนึ่งแฮ็กหุ่นยนต์ AI ของเรา'],
  [9.8, 13.0, 'แล้วเปลี่ยนพวกมันให้กลายเป็นหุ่นยนต์ AI สงคราม'],
  [13.2, 16.8, 'ตอนนี้ พวกมันกำลังจะเริ่มสงคราม และยึดครองโลก'],
  [17.0, 20.0, 'คุณ… วิศวกรผู้สร้างหุ่นยนต์ AI เหล่านี้'],
  [20.05, 22.6, 'ต้องรับผิดชอบ และกอบกู้โลกใบนี้'],
];

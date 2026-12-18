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

/** ซับไตเติลเสียงพากย์คัตซีนเปิด: [เริ่ม, จบ, ข้อความ] วินาทีตามไฟล์ intro-voice.mp3 (จับจังหวะจากช่วงเงียบในเสียง) */
export const INTRO_SUBTITLES: [number, number, string][] = [
  [0.0, 3.6, 'In this city, we once had AI robots that helped humans,'],
  [3.9, 6.6, 'like delivering packages and constructing buildings.'],
  [6.9, 10.4, 'But somehow, some bad people hacked our AI robots'],
  [10.55, 13.1, 'and turned them into AI war robots.'],
  [13.4, 16.8, 'Now they are going to start a war and take over the world.'],
  [17.05, 20.3, 'You, the engineer who invented these AI robots,'],
  [20.5, 23.4, 'must take responsibility and save the world.'],
];

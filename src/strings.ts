import { CLASS_BUFF, type UnitClass, type UnitKind } from './config';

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

  level: (n: number) => `Level ${n}`,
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
  bossClip: 'Boss clip',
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

import type { UnitKind } from './config';

/** All text the player sees (English) */
export const S = {
  loading: 'Loading…',
  title: 'SAVE THE REAL WORLD',
  tagline: 'Both sides have the same robots. The difference is who controls them.',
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
  budget: (left: number, total: number) => `Budget ${left}/${total}`,
  price: (cost: number) => `${cost} pts.`,
  ours: (n: number) => `● Allies ${n}`,
  enemy: (n: number) => `▲ Enemies ${n}`,
  time: (t: number) => `Time ${t}`,

  cameraHelp: 'WASD move · Right-drag rotate · Wheel zoom · R reset camera',
  tutorial: ['1. Pick a robot', '2. Place it on the blue area', '3. Press Fight!'],
  soundOn: '🔊 Sound',
  soundOff: '🔇 Muted',
  fight: 'Fight!',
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

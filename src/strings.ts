import type { UnitKind } from './config';

/** ข้อความทั้งหมดที่ผู้เล่นเห็น (ภาษาไทย) */
export const S = {
  loading: 'กำลังโหลด…',
  title: 'SAVE THE REAL WORLD',
  tagline: 'หุ่นสองฝั่งเป็นรุ่นเดียวกัน ต่างกันที่คนใช้',
  start: 'เริ่มเกม',

  cutsceneHeading: 'มีคนสั่ง AI ว่า…',
  cutscenePrompt: '> AI_COMMAND:',
  commands: [
    'สร้างข่าวปลอม ให้พวกเขาเกลียดกัน',
    'ให้ AI เลือกเป้าหมายแทนเรา',
    'ยิงได้เลย ไม่ต้องรอคนอนุมัติ',
  ],
  fakeNews: ['ข่าวด่วน!!', 'เขาเกลียดเรา!', 'อย่าเชื่อใคร!'],

  level: (n: number) => `ด่าน ${n}`,
  budget: (left: number, total: number) => `งบ ${left}/${total}`,
  ours: (n: number) => `● ฝั่งเรา ${n}`,
  enemy: (n: number) => `▲ ศัตรู ${n}`,
  time: (t: number) => `เวลา ${t}`,

  cameraHelp: 'WASD เลื่อนกล้อง · คลิกขวาค้างลาก หมุน · ล้อเมาส์ ซูม · R รีเซ็ตกล้อง',
  tutorial: ['1. เลือกหุ่น', '2. วางบนพื้นสีฟ้า', '3. กดสู้!'],
  soundOn: '🔊 เสียง',
  soundOff: '🔇 ปิดเสียง',
  removeHint: 'คลิกหุ่นของเราเพื่อเอาออก',
  fight: 'สู้!',
  clearAll: 'ล้างทั้งหมด',
  noBudget: 'งบไม่พอ',

  win: 'ชนะ',
  lose: 'แพ้',
  draw: 'เสมอ',
  nextLevel: 'ด่านถัดไป',
  toEnding: 'ต่อไป',
  retry: 'แก้ทีมแล้วลองใหม่',
  rematch: 'สู้ใหม่',

  endingTitle: 'You saved the real world',
  endingSub: 'AI ไม่ได้เลือกสงคราม คนต่างหากที่เลือก',
  playAgain: 'เล่นอีกครั้ง',
};

export const UNIT_TEXT: Record<UnitKind, { name: string; desc: string }> = {
  puncher: { name: 'หุ่นนักต่อย', desc: 'ถูก เร็ว\nรุมได้' },
  shield: { name: 'หุ่นโล่', desc: 'ทนมาก\nกันกระสุน' },
  gunner: { name: 'หุ่นมือปืน', desc: 'ยิงไกล\nยิงโดรนได้' },
  drone: { name: 'โดรนทิ้งระเบิด', desc: 'บินข้าม\nระเบิดวงกว้าง' },
  giant: { name: 'หุ่นยักษ์', desc: 'ทุบแรง\nกระเด็นทั้งกลุ่ม' },
};

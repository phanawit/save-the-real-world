// STUB: เครื่อง 3 จะแทนที่ไฟล์นี้
import type { UnitKind } from '../config';

const BLANK = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';

export function renderThumbnails(kinds: UnitKind[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of kinds) out[k] = BLANK;
  return out;
}

/** อุปกรณ์จอสัมผัส (มือถือ/แท็บเล็ต): ใช้สลับคำแนะนำการควบคุม และลดภาระการวาดภาพ */
export const IS_TOUCH = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;

/** จอเต็ม + ล็อกแนวนอน (Android) · iPhone ไม่รองรับ: ไม่ทำอะไร · ต้องเรียกตอนผู้เล่นแตะจอ */
export function enterMobileFullscreen(): void {
  if (!IS_TOUCH || document.fullscreenElement) return;
  const el = document.documentElement;
  if (!el.requestFullscreen) return;
  el.requestFullscreen({ navigationUI: 'hide' })
    .then(() => (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape'))
    .catch(() => { /* เบราว์เซอร์ไม่ยอม: เล่นแบบไม่เต็มจอ */ });
}

type FsDoc = Document & { webkitFullscreenElement?: Element | null; webkitFullscreenEnabled?: boolean; webkitExitFullscreen?: () => Promise<void> };
type FsEl = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> };

/** เปิดเป็นแอปจากหน้าจอโฮมอยู่แล้ว (เต็มจออยู่แล้ว ไม่ต้องมีปุ่ม) */
export const IS_STANDALONE = typeof window !== 'undefined' &&
  (window.matchMedia('(display-mode: standalone)').matches || window.matchMedia('(display-mode: fullscreen)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true);

/** เบราว์เซอร์นี้สั่งเต็มจอได้ไหม (iPhone Safari ไม่ได้) */
export function canFullscreen(): boolean {
  const d = document as FsDoc;
  return !!(d.fullscreenEnabled || d.webkitFullscreenEnabled);
}

export function isFullscreen(): boolean {
  const d = document as FsDoc;
  return !!(d.fullscreenElement || d.webkitFullscreenElement);
}

/** สลับเต็มจอ (ต้องเรียกตอนผู้เล่นกดปุ่ม) · มือถือ: ล็อกแนวนอนด้วยถ้าทำได้ */
export function toggleFullscreen(): void {
  const d = document as FsDoc;
  if (isFullscreen()) {
    void (d.exitFullscreen ? d.exitFullscreen() : d.webkitExitFullscreen?.())?.catch(() => {});
    return;
  }
  const el = document.documentElement as FsEl;
  const req = el.requestFullscreen ? el.requestFullscreen({ navigationUI: 'hide' }) : el.webkitRequestFullscreen?.();
  void req?.then(() => {
    if (IS_TOUCH) return (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape');
  }).catch(() => {});
}

/** เรียก f ทุกครั้งที่เข้า/ออกเต็มจอ */
export function onFullscreenChange(f: () => void): void {
  document.addEventListener('fullscreenchange', f);
  document.addEventListener('webkitfullscreenchange', f);
}

/**
 * กันเบราว์เซอร์มือถือซูมทั้งหน้าเว็บเอง (iPhone Safari ไม่สน user-scalable=no):
 * ถ่าง/บีบสองนิ้ว (ไม่ว่าจะแตะฝั่งไหน) และแตะสองครั้งเร็วๆ · การซูมกล้องในเกมไม่ได้ใช้ระบบนี้ จึงไม่กระทบ
 */
export function blockBrowserZoom(): void {
  const stop = (e: Event): void => { if (e.cancelable) e.preventDefault(); };
  for (const n of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(n, stop, { passive: false });
  document.addEventListener('touchmove', (e) => { if (e.touches.length > 1 || (e as TouchEvent & { scale?: number }).scale !== 1) stop(e); }, { passive: false });
  let lastEnd = 0;
  document.addEventListener('touchend', (e) => {
    const now = performance.now();
    // แตะครั้งที่สองติดกันบนปุ่ม: ปล่อยให้ปุ่มทำงานตามปกติ
    if (now - lastEnd < 320 && !(e.target instanceof HTMLElement && e.target.closest('button, .card'))) stop(e);
    lastEnd = now;
  }, { passive: false });
  document.addEventListener('dblclick', stop, { passive: false });
}

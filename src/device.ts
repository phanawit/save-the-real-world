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

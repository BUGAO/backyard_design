import { selectMarquee, useInteraction } from "./interactionStore.js";

// 框选矩形（F4）：挂在 GardenScene 的 section 里（Canvas 之外的普通 DOM），只订阅 interactionStore.marquee；
// pointer-events:none（CSS .marquee-rect），不拦截 window 级的指针事件。
export function MarqueeOverlay() {
  const rect = useInteraction(selectMarquee);
  if (!rect) return null;
  return (
    <div
      className="marquee-rect"
      aria-hidden="true"
      style={{ left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` }}
    />
  );
}

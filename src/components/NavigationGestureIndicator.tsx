import { useEffect, useRef } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';

export const GESTURE_EDGE_PX = 24;
export const GESTURE_THRESHOLD_PX = 96;
export const GESTURE_COOLDOWN_MS = 380;
export const GESTURE_ARM_PROGRESS = 1.0;
export const GESTURE_DISARM_PROGRESS = 0.88;

const RING_RADIUS = 17;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export function computeGestureProgress(distancePx: number, thresholdPx = GESTURE_THRESHOLD_PX): number {
  if (distancePx <= 0 || thresholdPx <= 0) return 0;
  return Math.min(1.2, distancePx / thresholdPx);
}

export function shouldSuppressGestureAtBoundary(
  direction: 'back' | 'forward',
  canGoBack: boolean,
  canGoForward: boolean,
): boolean {
  return direction === 'back' ? !canGoBack : !canGoForward;
}

export function isCooldownActive(nowMs: number, lastCommitMs: number, cooldownMs = GESTURE_COOLDOWN_MS): boolean {
  return nowMs - lastCommitMs < cooldownMs;
}

function canAncestorScrollHorizontally(target: EventTarget | null, deltaX: number): boolean {
  let node = target instanceof HTMLElement ? target : null;
  while (node) {
    if (node.scrollWidth > node.clientWidth + 1) {
      if (deltaX < 0 && node.scrollLeft > 0) return true;
      if (deltaX > 0 && node.scrollLeft + node.clientWidth < node.scrollWidth - 1) return true;
    }
    node = node.parentElement;
  }
  return false;
}

/**
 * Brave/Chromium-style Back/Forward gesture engine + 38px frosted circular indicator.
 * Mutates `transform`, `opacity`, `strokeDashoffset`, and `data-armed` directly inside rAF
 * for zero React re-renders per drag frame.
 */
export function NavigationGestureIndicator() {
  const pillRef = useRef<HTMLDivElement | null>(null);
  const ringRef = useRef<SVGCircleElement | null>(null);
  const leftIconRef = useRef<HTMLSpanElement | null>(null);
  const rightIconRef = useRef<HTMLSpanElement | null>(null);
  const lastCommitMsRef = useRef(0);

  useEffect(() => {
    let rafId = 0;
    let dragging = false;
    let direction: 'back' | 'forward' | null = null;
    let startX = 0;
    let armed = false;
    let wheelAccum = 0;
    let wheelResetTimer: ReturnType<typeof setTimeout> | null = null;

    const applyVisual = (dir: 'back' | 'forward' | null, progress: number, isDragging: boolean) => {
      const pill = pillRef.current;
      const ring = ringRef.current;
      if (!pill || !ring) return;

      pill.dataset.dragging = isDragging ? 'true' : 'false';
      pill.dataset.armed = progress >= GESTURE_ARM_PROGRESS ? 'true' : 'false';

      if (!dir || progress <= 0.02) {
        pill.style.opacity = '0';
        pill.style.transform =
          dir === 'forward'
            ? 'translate3d(calc(100vw + 48px), -50%, 0)'
            : 'translate3d(-48px, -50%, 0)';
        ring.style.strokeDashoffset = String(RING_CIRCUMFERENCE);
        return;
      }

      const clamped = Math.min(1, progress);
      const offset = clamped * 64;
      const tx =
        dir === 'back'
          ? `translate3d(${Math.round(offset - 36)}px, -50%, 0)`
          : `translate3d(calc(100vw - ${Math.round(offset + 2)}px), -50%, 0)`;

      pill.style.opacity = String(Math.min(1, clamped * 1.15));
      pill.style.transform = tx;
      ring.style.strokeDashoffset = String(RING_CIRCUMFERENCE * (1 - clamped));

      if (leftIconRef.current && rightIconRef.current) {
        leftIconRef.current.style.display = dir === 'back' ? 'inline-flex' : 'none';
        rightIconRef.current.style.display = dir === 'forward' ? 'inline-flex' : 'none';
      }
    };

    const scheduleVisual = (dir: 'back' | 'forward' | null, progress: number, isDragging: boolean) => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => applyVisual(dir, progress, isDragging));
    };

    const onMouseUp = (e: MouseEvent) => {
      const now = Date.now();
      if (isCooldownActive(now, lastCommitMsRef.current)) return;
      if (e.button === 3) {
        const { goBack } = useAppStore.getState();
        if (goBack()) {
          e.preventDefault();
          lastCommitMsRef.current = now;
        }
      } else if (e.button === 4) {
        const { goForward } = useAppStore.getState();
        if (goForward()) {
          e.preventDefault();
          lastCommitMsRef.current = now;
        }
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const state = useAppStore.getState();
      const canBack = state.routeHistory.length > 1 || Boolean(state.backInterceptor);
      const canFwd = state.forwardHistory.length > 0;

      if (e.clientX <= GESTURE_EDGE_PX && !shouldSuppressGestureAtBoundary('back', canBack, canFwd)) {
        dragging = true;
        direction = 'back';
        startX = e.clientX;
        armed = false;
      } else if (
        e.clientX >= window.innerWidth - GESTURE_EDGE_PX &&
        !shouldSuppressGestureAtBoundary('forward', canBack, canFwd)
      ) {
        dragging = true;
        direction = 'forward';
        startX = e.clientX;
        armed = false;
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!dragging || !direction) return;
      const dist = direction === 'back' ? e.clientX - startX : startX - e.clientX;
      const progress = computeGestureProgress(dist);
      if (!armed && progress >= GESTURE_ARM_PROGRESS) {
        armed = true;
        navigator.vibrate?.(8);
      } else if (armed && progress < GESTURE_DISARM_PROGRESS) {
        armed = false;
      }
      scheduleVisual(direction, progress, true);
    };

    const endDrag = () => {
      if (!dragging || !direction) return;
      const dir = direction;
      const shouldCommit = armed && !isCooldownActive(Date.now(), lastCommitMsRef.current);
      dragging = false;
      direction = null;
      armed = false;
      scheduleVisual(dir, 0, false);

      if (shouldCommit) {
        const state = useAppStore.getState();
        const didMove = dir === 'back' ? state.goBack() : state.goForward();
        if (didMove) lastCommitMsRef.current = Date.now();
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY) || Math.abs(e.deltaX) < 12) return;
      if (canAncestorScrollHorizontally(e.target, e.deltaX)) return;

      const state = useAppStore.getState();
      const dir: 'back' | 'forward' = e.deltaX < 0 ? 'back' : 'forward';
      const canBack = state.routeHistory.length > 1 || Boolean(state.backInterceptor);
      const canFwd = state.forwardHistory.length > 0;
      if (shouldSuppressGestureAtBoundary(dir, canBack, canFwd)) return;
      if (isCooldownActive(Date.now(), lastCommitMsRef.current)) return;

      wheelAccum += Math.abs(e.deltaX);
      const progress = computeGestureProgress(wheelAccum, 140);
      scheduleVisual(dir, progress, true);

      if (wheelResetTimer) clearTimeout(wheelResetTimer);
      wheelResetTimer = setTimeout(() => {
        const commit = progress >= GESTURE_ARM_PROGRESS;
        wheelAccum = 0;
        scheduleVisual(dir, 0, false);
        if (commit && !isCooldownActive(Date.now(), lastCommitMsRef.current)) {
          const st = useAppStore.getState();
          const ok = dir === 'back' ? st.goBack() : st.goForward();
          if (ok) lastCommitMsRef.current = Date.now();
        }
      }, 120);
    };

    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
    window.addEventListener('wheel', onWheel, { passive: true });

    return () => {
      cancelAnimationFrame(rafId);
      if (wheelResetTimer) clearTimeout(wheelResetTimer);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', endDrag);
      window.removeEventListener('pointercancel', endDrag);
      window.removeEventListener('wheel', onWheel);
    };
  }, []);

  return (
    <div
      ref={pillRef}
      data-dragging="false"
      data-armed="false"
      aria-hidden="true"
      className="pointer-events-none fixed top-1/2 z-[100] flex h-[38px] w-[38px] select-none items-center justify-center rounded-full border shadow-lg backdrop-blur-md"
      style={{
        left: 0,
        opacity: 0,
        transform: 'translate3d(-48px, -50%, 0)',
        backgroundColor: 'rgba(15, 23, 42, 0.72)',
        borderColor: 'rgba(255, 255, 255, 0.25)',
        color: '#ffffff',
        transition: 'transform 140ms ease-out, opacity 140ms ease-out',
      }}
    >
      <svg className="absolute inset-0 h-full w-full -rotate-90" viewBox="0 0 38 38">
        <circle
          cx="19"
          cy="19"
          r={RING_RADIUS}
          fill="none"
          stroke="rgba(255,255,255,0.2)"
          strokeWidth="2"
        />
        <circle
          ref={ringRef}
          cx="19"
          cy="19"
          r={RING_RADIUS}
          fill="none"
          stroke="#2dd4bf"
          strokeWidth="2"
          strokeDasharray={RING_CIRCUMFERENCE}
          strokeDashoffset={RING_CIRCUMFERENCE}
          strokeLinecap="round"
        />
      </svg>
      <span ref={leftIconRef} className="inline-flex">
        <ChevronLeft className="h-4 w-4" />
      </span>
      <span ref={rightIconRef} className="hidden">
        <ChevronRight className="h-4 w-4" />
      </span>
    </div>
  );
}

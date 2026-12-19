import { useEffect } from 'react';

export type IdleTimeoutOption = '5m' | '15m' | '30m' | 'Never';

export function idleTimeoutToMs(option: IdleTimeoutOption): number | null {
  switch (option) {
    case '5m':
      return 5 * 60 * 1000;
    case '15m':
      return 15 * 60 * 1000;
    case '30m':
      return 30 * 60 * 1000;
    case 'Never':
      return null;
  }
}

/**
 * Watches user activity and triggers `onIdle()` after the configured timeout
 * when App Lock is enabled and timeout !== 'Never'.
 */
export function useIdleLock(params: {
  enabled: boolean;
  isLocked: boolean;
  timeoutOption: IdleTimeoutOption;
  onIdle: () => void;
}): void {
  const { enabled, isLocked, timeoutOption, onIdle } = params;

  useEffect(() => {
    const timeoutMs = idleTimeoutToMs(timeoutOption);
    if (!enabled || isLocked || timeoutMs === null) {
      return;
    }

    let timerId = window.setTimeout(onIdle, timeoutMs);

    const resetTimer = () => {
      window.clearTimeout(timerId);
      timerId = window.setTimeout(onIdle, timeoutMs);
    };

    const events: readonly (keyof WindowEventMap)[] = [
      'pointerdown',
      'keydown',
      'scroll',
      'touchstart',
    ];
    for (const ev of events) {
      window.addEventListener(ev, resetTimer, { passive: true });
    }

    return () => {
      window.clearTimeout(timerId);
      for (const ev of events) {
        window.removeEventListener(ev, resetTimer);
      }
    };
  }, [enabled, isLocked, timeoutOption, onIdle]);
}

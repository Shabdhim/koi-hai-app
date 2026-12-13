import { RefObject, useEffect, useRef } from 'react';

interface UseVoicePromptFocusOptions {
  /** True whenever a spoken question is being asked or waiting for / listening to an answer. */
  active: boolean;
  /** Change this key whenever a new question, retry, or blocked-mic prompt should re-center. */
  triggerKey: string | number;
  /** Container wrapping the question text and the full mic button to center via scrollIntoView. */
  containerRef: RefObject<HTMLElement | null>;
  /** Active mic button ref to receive keyboard focus (Enter / Space starts or stops recording). */
  micButtonRef: RefObject<HTMLButtonElement | null>;
}

function isUserTypingInField(): boolean {
  const el = document.activeElement;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || (el as HTMLElement).isContentEditable;
}

/**
 * Smoothly scrolls the question + full mic button container into the center of the screen
 * using scrollIntoView({ behavior: 'smooth', block: 'center' }) after the new step renders,
 * and places keyboard focus on the mic button identically on phone and laptop.
 */
export function useVoicePromptFocus({
  active,
  triggerKey,
  containerRef,
  micButtonRef,
}: UseVoicePromptFocusOptions) {
  const lastTriggeredRef = useRef<string | null>(null);

  useEffect(() => {
    if (!active) {
      lastTriggeredRef.current = null;
      return;
    }

    const token = String(triggerKey);
    if (lastTriggeredRef.current === token) {
      return;
    }
    lastTriggeredRef.current = token;

    let raf1 = 0;
    let raf2 = 0;
    let focusTimer: number | null = null;

    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        const containerEl = containerRef.current;
        const micEl = micButtonRef.current;

        if (containerEl) {
          containerEl.scrollIntoView({
            behavior: 'smooth',
            block: 'center',
            inline: 'nearest',
          });
        } else if (micEl) {
          micEl.scrollIntoView({
            behavior: 'smooth',
            block: 'center',
            inline: 'nearest',
          });
        }

        focusTimer = window.setTimeout(() => {
          if (micEl && !micEl.disabled && !isUserTypingInField()) {
            try {
              micEl.focus({ preventScroll: true });
            } catch {
              micEl.focus();
            }
          }
        }, 160);
      });
    });

    return () => {
      if (raf1) window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
      if (focusTimer !== null) window.clearTimeout(focusTimer);
    };
  }, [active, triggerKey, containerRef, micButtonRef]);
}

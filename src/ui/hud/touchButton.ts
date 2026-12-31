import { useRef, type MouseEvent, type PointerEvent } from 'react';

/**
 * Button handlers that also work for a second finger. While one thumb holds the steering stick, browsers send no
 * `click` for other touches, so a touch acts on `pointerup` inside the button and its late click is skipped.
 */
export function useTouchPress(onPress: () => void, disabled: boolean) {
  const skipSyntheticClick = useRef(false);
  return {
    onPointerDown: (e: PointerEvent<HTMLButtonElement>): void => {
      if (e.pointerType !== 'touch') skipSyntheticClick.current = false;
    },
    onPointerUp: (e: PointerEvent<HTMLButtonElement>): void => {
      if (disabled || e.pointerType !== 'touch' || e.button !== 0) return;
      const rect = e.currentTarget.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0 &&
          (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom)) {
        return;
      }
      skipSyntheticClick.current = true;
      onPress();
    },
    onClick: (e: MouseEvent<HTMLButtonElement>): void => {
      const skip = e.detail !== 0 && skipSyntheticClick.current;
      skipSyntheticClick.current = false;
      if (!skip && !disabled) onPress();
    },
  };
}

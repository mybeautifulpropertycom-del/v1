import { useRef, type MouseEvent, type TouchEvent } from "react";

export function usePhotoSwipe(
  count: number,
  navigate: (direction: 1 | -1) => void,
) {
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const suppressClick = useRef(false);

  return {
    onPointerDown() {
      suppressClick.current = false;
    },
    onClickCapture(event: MouseEvent<HTMLButtonElement>) {
      if (suppressClick.current && event.detail !== 0) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
    onTouchStart(event: TouchEvent<HTMLButtonElement>) {
      const touch = event.touches[0];
      touchStart.current =
        event.touches.length === 1
          ? { x: touch.clientX, y: touch.clientY }
          : null;
    },
    onTouchEnd(event: TouchEvent<HTMLButtonElement>) {
      const start = touchStart.current;
      const touch = event.changedTouches[0];
      touchStart.current = null;
      if (!start || !touch || event.touches.length) {
        suppressClick.current = true;
        return;
      }
      const x = touch.clientX - start.x;
      const y = touch.clientY - start.y;
      suppressClick.current = Math.max(Math.abs(x), Math.abs(y)) >= 12;
      if (count > 1 && Math.abs(x) >= 40 && Math.abs(x) > Math.abs(y) * 1.2) {
        navigate(x < 0 ? 1 : -1);
      }
    },
    onTouchCancel() {
      touchStart.current = null;
      suppressClick.current = true;
    },
  };
}

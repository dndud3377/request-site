// claude 수정 (2026-12-10): 포피바라 드래그 훅 신설 — 캐릭터를 끌어 옮기고, 화면 밖으로 나가지 않게 붙잡는다(위치는 메모리에만 둔다)
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { DRAG_THRESHOLD_PX, VIEWPORT_MARGIN_PX } from './constants';

// claude 수정 (2026-12-14): 위치를 위젯 왼쪽 위(x, y)가 아니라 포피바라가 있는 오른쪽 아래 모서리(화면 오른쪽·아래에서의 거리)로 기억한다 — 채팅창을 접고 펼쳐도 포피바라가 움직이지 않는다
/** 포피바라(위젯 오른쪽 아래 모서리)가 화면 오른쪽·아래 끝에서 떨어진 거리. 채팅창은 여기서 왼쪽 위로 펼쳐진다. */
export interface PopybaraPosition {
  right: number;
  bottom: number;
}

interface DragState {
  pointerId: number;
  startX: number;
  startY: number;
  originRight: number;
  originBottom: number;
  moved: boolean;
}

interface Result {
  /** 옮긴 자리(포피바라 = 오른쪽 아래 모서리 기준). 아직 옮기지 않았으면 null — CSS 기본 자리(오른쪽 아래 12px)에 있다. */
  position: PopybaraPosition | null;
  dragging: boolean;
  handlers: {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => void;
    onPointerUp: (e: React.PointerEvent<HTMLElement>) => void;
    onPointerCancel: (e: React.PointerEvent<HTMLElement>) => void;
  };
  /** 방금 끝난 동작이 드래그였으면 true(그 뒤에 오는 클릭을 무시하는 데 쓴다). 한 번 읽으면 지운다. */
  consumeDrag: () => boolean;
  /** 크기가 바뀐 뒤(말풍선 펼침 등) 화면 밖으로 나갔으면 안으로 밀어 넣는다. */
  keepInView: () => void;
  // claude 수정 (2026-12-14): 홈 첫 인사 때 제목 옆으로 옮기는 함수 — 위치를 포피바라 기준으로 기억하게 되어, 받은 왼쪽 위 자리를 지금 크기로 포피바라 자리로 바꿔 정한다
  /** 지금 크기의 위젯 왼쪽 위가 (x, y) 에 오도록 포피바라 자리를 정한다. 끌어 옮긴 것과 같아서 화면 안으로 붙잡히고, 다른 화면으로 가도 그 자리에 있다. */
  placeAt: (x: number, y: number) => void;
}

function clamp(value: number, max: number): number {
  return Math.round(Math.max(VIEWPORT_MARGIN_PX, Math.min(value, max)));
}

// claude 수정 (2026-12-14): 끌기·화면 안 붙잡기·placeAt 을 포피바라(오른쪽 아래 모서리) 기준 거리로 계산한다
/** boxRef 가 가리키는 위젯 전체를 손잡이(handlers 를 단 요소)로 끌어 옮긴다. */
export function usePopybaraDrag(boxRef: React.RefObject<HTMLElement>): Result {
  const [position, setPosition] = useState<PopybaraPosition | null>(null);
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<DragState | null>(null);
  const justDraggedRef = useRef(false);

  /** 위젯이 화면 안에 들어오도록 오른쪽·아래 거리를 붙잡는다(채팅창이 들어갈 자리가 없을 때만 포피바라가 밀린다). */
  const fit = useCallback((right: number, bottom: number): PopybaraPosition => {
    const box = boxRef.current;
    const w = box?.offsetWidth ?? 0;
    const h = box?.offsetHeight ?? 0;
    return {
      right: clamp(right, window.innerWidth - w - VIEWPORT_MARGIN_PX),
      bottom: clamp(bottom, window.innerHeight - h - VIEWPORT_MARGIN_PX),
    };
  }, [boxRef]);

  const onPointerDown = useCallback((e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || !boxRef.current) return;
    const rect = boxRef.current.getBoundingClientRect();
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originRight: window.innerWidth - rect.right,
      originBottom: window.innerHeight - rect.bottom,
      moved: false,
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  }, [boxRef]);

  const onPointerMove = useCallback((e: React.PointerEvent<HTMLElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (!d.moved) {
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
      d.moved = true;
      setDragging(true);
    }
    setPosition(fit(d.originRight - dx, d.originBottom - dy));
  }, [fit]);

  const end = useCallback((e: React.PointerEvent<HTMLElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    dragRef.current = null;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    if (d.moved) {
      justDraggedRef.current = true;
      setDragging(false);
    }
  }, []);

  const consumeDrag = useCallback(() => {
    const was = justDraggedRef.current;
    justDraggedRef.current = false;
    return was;
  }, []);

  const keepInView = useCallback(() => {
    setPosition((prev) => {
      if (!prev) return prev;
      const next = fit(prev.right, prev.bottom);
      return next.right === prev.right && next.bottom === prev.bottom ? prev : next;
    });
  }, [fit]);

  const placeAt = useCallback((x: number, y: number) => {
    const box = boxRef.current;
    const w = box?.offsetWidth ?? 0;
    const h = box?.offsetHeight ?? 0;
    setPosition(fit(window.innerWidth - (x + w), window.innerHeight - (y + h)));
  }, [boxRef, fit]);

  useEffect(() => {
    window.addEventListener('resize', keepInView);
    return () => window.removeEventListener('resize', keepInView);
  }, [keepInView]);

  return {
    position,
    dragging,
    handlers: { onPointerDown, onPointerMove, onPointerUp: end, onPointerCancel: end },
    consumeDrag,
    keepInView,
    placeAt,
  };
}

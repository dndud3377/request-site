// claude 수정 (2026-12-11): 포피바라 채팅창 크기 조절 훅 신설 — 말풍선 왼쪽 위 손잡이를 끌어 폭·대화 영역 높이를 바꾸고, 브라우저에 기억한다
import React, { useCallback, useRef, useState } from 'react';
import { PopybaraPosition } from './usePopybaraDrag';
import {
  POPYBARA_MIN_MSGS_HEIGHT_PX,
  POPYBARA_MIN_MSGS_HEIGHT_VH_RATIO,
  POPYBARA_MIN_WIDTH_PX,
  POPYBARA_SIZE_STORAGE_KEY,
  VIEWPORT_MARGIN_PX,
} from './constants';

export interface PopybaraSize {
  /** 위젯 전체(말풍선 + 캐릭터) 폭. */
  width: number;
  /** 대화 영역 높이. */
  height: number;
}

interface ResizeState {
  pointerId: number;
  startX: number;
  startY: number;
  startWidth: number;
  startHeight: number;
  /** 시작할 때 위젯 오른쪽·아래 끝 — 옮겨 둔 위젯은 이 끝을 붙잡고 왼쪽 위로 늘인다. */
  right: number;
  bottom: number;
  /** 위젯에서 대화 영역을 뺀 높이(머리·입력칸·캐릭터 등). */
  chrome: number;
}

interface Result {
  /** 키운 크기. 한 번도 키우지 않았으면 null — CSS 기본 크기. */
  size: PopybaraSize | null;
  resizing: boolean;
  handlers: {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => void;
    onPointerUp: (e: React.PointerEvent<HTMLElement>) => void;
    onPointerCancel: (e: React.PointerEvent<HTMLElement>) => void;
  };
}

function minMsgsHeight(): number {
  return Math.round(Math.min(POPYBARA_MIN_MSGS_HEIGHT_PX, window.innerHeight * POPYBARA_MIN_MSGS_HEIGHT_VH_RATIO));
}

function clampSize(width: number, height: number, chrome: number): PopybaraSize {
  const maxWidth = Math.max(POPYBARA_MIN_WIDTH_PX, window.innerWidth - VIEWPORT_MARGIN_PX * 2);
  const minHeight = minMsgsHeight();
  const maxHeight = Math.max(minHeight, window.innerHeight - VIEWPORT_MARGIN_PX * 2 - chrome);
  return {
    width: Math.round(Math.max(POPYBARA_MIN_WIDTH_PX, Math.min(width, maxWidth))),
    height: Math.round(Math.max(minHeight, Math.min(height, maxHeight))),
  };
}

function readSize(): PopybaraSize | null {
  try {
    const raw = localStorage.getItem(POPYBARA_SIZE_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const { width, height } = parsed as Record<string, unknown>;
    if (typeof width !== 'number' || typeof height !== 'number') return null;
    return clampSize(width, height, 0);
  } catch {
    return null;
  }
}

function saveSize(size: PopybaraSize): void {
  try {
    localStorage.setItem(POPYBARA_SIZE_STORAGE_KEY, JSON.stringify(size));
  } catch {
    // 저장소를 쓸 수 없는 환경에서는 이번 화면에서만 유지한다.
  }
}

/**
 * boxRef(위젯 전체)·msgsRef(대화 영역)를 손잡이로 키운다. 위젯을 옮겨 두었으면(position) 오른쪽 아래 끝이 그대로 있도록
 * onMove 로 새 왼쪽 위 자리를 알려 준다. 옮기지 않았으면 CSS(오른쪽 아래 고정)가 알아서 왼쪽 위로 늘인다.
 */
export function usePopybaraResize(
  boxRef: React.RefObject<HTMLElement>,
  msgsRef: React.RefObject<HTMLElement>,
  position: PopybaraPosition | null,
  onMove: (x: number, y: number) => void,
): Result {
  const [size, setSize] = useState<PopybaraSize | null>(readSize);
  const [resizing, setResizing] = useState(false);
  const stateRef = useRef<ResizeState | null>(null);
  /** 이번 크기 조절에서 마지막으로 정한 크기 — 손을 떼면 저장한다. */
  const latestRef = useRef<PopybaraSize | null>(null);

  const onPointerDown = useCallback((e: React.PointerEvent<HTMLElement>) => {
    const box = boxRef.current;
    const msgs = msgsRef.current;
    if (e.button !== 0 || !box || !msgs) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = box.getBoundingClientRect();
    stateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startWidth: box.offsetWidth,
      startHeight: msgs.offsetHeight,
      right: rect.right,
      bottom: rect.bottom,
      chrome: box.offsetHeight - msgs.offsetHeight,
    };
    setResizing(true);
    e.currentTarget.setPointerCapture?.(e.pointerId);
  }, [boxRef, msgsRef]);

  const onPointerMove = useCallback((e: React.PointerEvent<HTMLElement>) => {
    const s = stateRef.current;
    if (!s || s.pointerId !== e.pointerId) return;
    const next = clampSize(s.startWidth - (e.clientX - s.startX), s.startHeight - (e.clientY - s.startY), s.chrome);
    latestRef.current = next;
    setSize(next);
    if (position) onMove(s.right - next.width, s.bottom - (next.height + s.chrome));
  }, [position, onMove]);

  const end = useCallback((e: React.PointerEvent<HTMLElement>) => {
    const s = stateRef.current;
    if (!s || s.pointerId !== e.pointerId) return;
    stateRef.current = null;
    setResizing(false);
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    if (latestRef.current) saveSize(latestRef.current);
    latestRef.current = null;
  }, []);

  return { size, resizing, handlers: { onPointerDown, onPointerMove, onPointerUp: end, onPointerCancel: end } };
}

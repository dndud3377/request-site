// claude 수정 (2026-12-18): 탭 간 활동 공유(syncKey) 검증 — 다른 탭 활동으로 리셋, 기록 간격 제한, 옵션 없는 타이머는 영향 없음
import { act, renderHook } from '@testing-library/react';
import { IDLE_SYNC_WRITE_INTERVAL_MS, useIdleTimer } from './useIdleTimer';

const SYNC_KEY = 'test_last_activity';
const IDLE_MS = 60 * 1000;

// 다른 탭이 localStorage 에 쓴 것을 흉내 낸다(같은 탭의 setItem 은 storage 이벤트를 만들지 않는다)
const otherTabWrites = (key: string) =>
  act(() => {
    window.dispatchEvent(new StorageEvent('storage', { key, newValue: String(Date.now()) }));
  });

const userMoves = () => act(() => { window.dispatchEvent(new Event('mousemove')); });
const advance = (ms: number) => act(() => { jest.advanceTimersByTime(ms); });

beforeEach(() => {
  jest.useFakeTimers();
  localStorage.clear();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useIdleTimer 탭 간 활동 공유', () => {
  it('다른 탭의 활동 기록을 받으면 이 탭 타이머가 리셋돼 만료되지 않는다', () => {
    const onIdle = jest.fn();
    renderHook(() => useIdleTimer(onIdle, IDLE_MS, { syncKey: SYNC_KEY }));
    advance(IDLE_MS - 1000);
    otherTabWrites(SYNC_KEY);
    advance(IDLE_MS - 1000);
    expect(onIdle).not.toHaveBeenCalled();
    advance(1000);
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it('다른 탭 활동은 경고 모달 닫기(onActivity)도 부른다', () => {
    const onActivity = jest.fn();
    renderHook(() => useIdleTimer(jest.fn(), IDLE_MS, { syncKey: SYNC_KEY, onActivity }));
    onActivity.mockClear();
    otherTabWrites(SYNC_KEY);
    expect(onActivity).toHaveBeenCalledTimes(1);
  });

  it('이 탭의 활동은 localStorage 에 기록하되, 기록 간격 안의 활동은 다시 쓰지 않는다', () => {
    const setItem = jest.spyOn(Storage.prototype, 'setItem');
    renderHook(() => useIdleTimer(jest.fn(), IDLE_MS, { syncKey: SYNC_KEY }));
    userMoves();
    userMoves();
    expect(setItem.mock.calls.filter(([k]) => k === SYNC_KEY)).toHaveLength(1);
    advance(IDLE_SYNC_WRITE_INTERVAL_MS);
    userMoves();
    expect(setItem.mock.calls.filter(([k]) => k === SYNC_KEY)).toHaveLength(2);
    setItem.mockRestore();
  });

  it('다른 탭에서 온 알림으로 리셋할 때는 다시 기록하지 않는다(탭끼리 주고받기 반복 방지)', () => {
    const setItem = jest.spyOn(Storage.prototype, 'setItem');
    renderHook(() => useIdleTimer(jest.fn(), IDLE_MS, { syncKey: SYNC_KEY }));
    otherTabWrites(SYNC_KEY);
    expect(setItem).not.toHaveBeenCalled();
    setItem.mockRestore();
  });

  it('반환된 reset(세션 연장)은 기록 간격과 상관없이 바로 기록한다', () => {
    const setItem = jest.spyOn(Storage.prototype, 'setItem');
    const { result } = renderHook(() => useIdleTimer(jest.fn(), IDLE_MS, { syncKey: SYNC_KEY }));
    userMoves();
    act(() => { result.current.reset(); });
    expect(setItem.mock.calls.filter(([k]) => k === SYNC_KEY)).toHaveLength(2);
    setItem.mockRestore();
  });

  it('syncKey 가 없는 타이머(의뢰서 20분 자동저장 등)는 다른 탭 활동에 반응하지 않고 기록도 안 한다', () => {
    const onIdle = jest.fn();
    const setItem = jest.spyOn(Storage.prototype, 'setItem');
    renderHook(() => useIdleTimer(onIdle, IDLE_MS));
    advance(IDLE_MS - 1000);
    otherTabWrites(SYNC_KEY);
    userMoves();
    advance(IDLE_MS - 1000);
    expect(setItem).not.toHaveBeenCalled();
    expect(onIdle).not.toHaveBeenCalled();
    advance(1000);
    expect(onIdle).toHaveBeenCalledTimes(1);
    setItem.mockRestore();
  });

  it('다른 키의 storage 이벤트에는 반응하지 않는다', () => {
    const onIdle = jest.fn();
    renderHook(() => useIdleTimer(onIdle, IDLE_MS, { syncKey: SYNC_KEY }));
    advance(IDLE_MS - 1000);
    otherTabWrites('some_other_key');
    advance(1000);
    expect(onIdle).toHaveBeenCalledTimes(1);
  });
});

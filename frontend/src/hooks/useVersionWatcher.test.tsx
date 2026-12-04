/**
 * claude 수정 (2026-12-04): 무중단 배포 — 새 화면 버전 감지 후 "다음 메뉴 이동 때만" 다시 불러오는지 확인한다.
 */
import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { useVersionWatcher, VERSION_CHECK_INTERVAL_MS, VERSION_FILE_PATH } from './useVersionWatcher';

const CURRENT_BUILD = 'abc123-20261204000000';
const NEW_BUILD = 'def456-20261204010000';

function Harness(): React.ReactElement {
  useVersionWatcher();
  const navigate = useNavigate();
  return (
    <div>
      <button onClick={() => navigate('/approval')}>to-approval</button>
      <button onClick={() => navigate('/request', { state: { editDocId: 7 } })}>to-request</button>
      <button onClick={() => navigate('/?tab=mine')}>query-only</button>
    </div>
  );
}

const reloadMock = jest.fn();
const fetchMock = jest.fn();
const originalLocation = window.location;
const originalFetch = global.fetch;

function respondWith(buildId: string): void {
  fetchMock.mockResolvedValue({ ok: true, json: () => Promise.resolve({ buildId }) });
}

/** 주기 한 번을 돌리고 fetch → json 의 비동기 처리가 끝날 때까지 기다린다. */
async function runOneCheck(): Promise<void> {
  await act(async () => {
    jest.advanceTimersByTime(VERSION_CHECK_INTERVAL_MS);
    for (let i = 0; i < 5; i += 1) await Promise.resolve();
  });
}

function setVisibility(state: DocumentVisibilityState): void {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
}

beforeEach(() => {
  jest.useFakeTimers();
  process.env.REACT_APP_BUILD_ID = CURRENT_BUILD;
  setVisibility('visible');
  Reflect.deleteProperty(window, 'location');
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { ...originalLocation, reload: reloadMock },
  });
  global.fetch = fetchMock;
});

afterEach(() => {
  jest.useRealTimers();
  delete process.env.REACT_APP_BUILD_ID;
  Object.defineProperty(window, 'location', { configurable: true, value: originalLocation });
  global.fetch = originalFetch;
});

function renderAt(path = '/'): void {
  render(<MemoryRouter initialEntries={[path]}><Harness /></MemoryRouter>);
}

test('새 버전이 감지된 뒤 메뉴를 이동하면 한 번 다시 불러온다', async () => {
  respondWith(NEW_BUILD);
  renderAt();
  await runOneCheck();
  expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining(VERSION_FILE_PATH), { cache: 'no-store' });
  expect(reloadMock).not.toHaveBeenCalled(); // 감지만으로는 다시 불러오지 않는다

  fireEvent.click(screen.getByText('to-approval'));
  expect(reloadMock).toHaveBeenCalledTimes(1);
});

test('state 를 넘기는 이동(수정 버튼 등)도 이동이 끝난 뒤 다시 불러온다', async () => {
  respondWith(NEW_BUILD);
  renderAt('/approval');
  await runOneCheck();
  fireEvent.click(screen.getByText('to-request'));
  expect(reloadMock).toHaveBeenCalledTimes(1);
});

test('같은 버전이면 이동해도 다시 불러오지 않는다', async () => {
  respondWith(CURRENT_BUILD);
  renderAt();
  await runOneCheck();
  fireEvent.click(screen.getByText('to-approval'));
  expect(reloadMock).not.toHaveBeenCalled();
});

test('새 버전이어도 같은 화면에서 쿼리만 바뀌면 다시 불러오지 않는다', async () => {
  respondWith(NEW_BUILD);
  renderAt();
  await runOneCheck();
  fireEvent.click(screen.getByText('query-only'));
  expect(reloadMock).not.toHaveBeenCalled();
});

test('빌드 식별자가 비어 있으면(로컬 빌드) 확인하지 않는다', async () => {
  process.env.REACT_APP_BUILD_ID = '';
  respondWith(NEW_BUILD);
  renderAt();
  await runOneCheck();
  fireEvent.click(screen.getByText('to-approval'));
  expect(fetchMock).not.toHaveBeenCalled();
  expect(reloadMock).not.toHaveBeenCalled();
});

test('탭이 숨겨져 있으면 확인하지 않고, 다시 보이면 바로 확인한다', async () => {
  respondWith(NEW_BUILD);
  setVisibility('hidden');
  renderAt();
  await runOneCheck();
  expect(fetchMock).not.toHaveBeenCalled();

  setVisibility('visible');
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
    for (let i = 0; i < 5; i += 1) await Promise.resolve();
  });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText('to-approval'));
  expect(reloadMock).toHaveBeenCalledTimes(1);
});

test('확인이 실패하면 다시 불러오지 않고 다음 주기에 다시 확인한다', async () => {
  fetchMock.mockRejectedValueOnce(new Error('network'));
  renderAt();
  await runOneCheck();
  fireEvent.click(screen.getByText('to-approval'));
  expect(reloadMock).not.toHaveBeenCalled();

  respondWith(NEW_BUILD);
  await runOneCheck();
  expect(fetchMock).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByText('to-request'));
  expect(reloadMock).toHaveBeenCalledTimes(1);
});

test('응답 형식이 다르거나 buildId 가 비면 새 버전으로 보지 않는다', async () => {
  fetchMock.mockResolvedValue({ ok: true, json: () => Promise.resolve({ version: NEW_BUILD }) });
  renderAt();
  await runOneCheck();
  respondWith('');
  await runOneCheck();
  fireEvent.click(screen.getByText('to-approval'));
  expect(reloadMock).not.toHaveBeenCalled();
});

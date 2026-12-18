// claude 수정 (2026-12-18): 탭 간 로그아웃 동기화 검증 — 다른 탭의 로그아웃 알림을 받으면 로그인 화면, 이 탭의 로그아웃은 알림 기록
import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { AuthProvider, useAuth, broadcastLogoutToOtherTabs } from './AuthContext';
import { authAPI, SESSION_EXPIRED_EVENT } from '../api/client';

jest.mock('../api/client', () => ({
  SESSION_EXPIRED_EVENT: 'approval_system:session-expired',
  setToken: jest.fn(),
  clearToken: jest.fn(),
  authAPI: { me: jest.fn(), oidcLogout: jest.fn(), refresh: jest.fn(), oidcLogin: jest.fn(), devLogin: jest.fn() },
}));

const LOGOUT_SYNC_KEY = 'approval_system_logout_at';
const api = authAPI as unknown as { me: jest.Mock; oidcLogout: jest.Mock };

function Probe(): React.ReactElement {
  const { isLoggedIn, isLoading, autoLogout } = useAuth();
  if (isLoading) return <div>loading</div>;
  return (
    <div>
      <span>{isLoggedIn ? 'logged-in' : 'logged-out'}</span>
      <button onClick={() => { void autoLogout(); }}>auto-logout</button>
    </div>
  );
}

const renderLoggedIn = async () => {
  render(<AuthProvider><Probe /></AuthProvider>);
  expect(await screen.findByText('logged-in')).toBeTruthy();
};

beforeEach(() => {
  localStorage.clear();
  api.me.mockResolvedValue({ user: { id: 1, username: 'u1', name: 'u1', role: 'PL', department: '', email: '' } });
  api.oidcLogout.mockResolvedValue({ message: 'ok', logout_url: '' });
});

describe('AuthContext 탭 간 로그아웃 동기화', () => {
  it('다른 탭의 로그아웃 알림(storage 이벤트)을 받으면 바로 로그인 화면 상태가 된다', async () => {
    await renderLoggedIn();
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: LOGOUT_SYNC_KEY, newValue: String(Date.now()) }));
    });
    expect(screen.getByText('logged-out')).toBeTruthy();
  });

  it('다른 탭의 알림을 받았을 때는 다시 알리지 않는다(반복 방지)', async () => {
    await renderLoggedIn();
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: LOGOUT_SYNC_KEY, newValue: '1' }));
    });
    expect(localStorage.getItem(LOGOUT_SYNC_KEY)).toBeNull();
  });

  it('다른 키의 storage 이벤트로는 로그아웃되지 않는다', async () => {
    await renderLoggedIn();
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'approval_system_last_activity', newValue: '1' }));
    });
    expect(screen.getByText('logged-in')).toBeTruthy();
  });

  it('자동 로그아웃(경고 모달 로그아웃 포함)은 다른 탭에 알린다', async () => {
    await renderLoggedIn();
    await act(async () => { screen.getByText('auto-logout').click(); });
    expect(screen.getByText('logged-out')).toBeTruthy();
    expect(localStorage.getItem(LOGOUT_SYNC_KEY)).not.toBeNull();
  });

  it('refresh 까지 만료(SESSION_EXPIRED_EVENT)되면 로그인 화면이 되고 다른 탭에 알린다', async () => {
    await renderLoggedIn();
    act(() => { window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT)); });
    expect(screen.getByText('logged-out')).toBeTruthy();
    expect(localStorage.getItem(LOGOUT_SYNC_KEY)).not.toBeNull();
  });

  it('broadcastLogoutToOtherTabs(메뉴 로그아웃이 사용)는 알림 키에 시각을 기록한다', () => {
    broadcastLogoutToOtherTabs();
    expect(Number(localStorage.getItem(LOGOUT_SYNC_KEY))).toBeGreaterThan(0);
  });
});

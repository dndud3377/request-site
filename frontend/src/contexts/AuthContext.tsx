import React, { createContext, useContext, useCallback, useEffect, useState } from 'react';
import { MockUser, UserInfo, UserRole } from '../types';
import { authAPI, setToken, clearToken, SESSION_EXPIRED_EVENT } from '../api/client';
import { useIdleTimer } from '../hooks/useIdleTimer';

const SESSION_TIMEOUT_MS = 12 * 60 * 60 * 1000; // 12시간
const WARN_BEFORE_MS = 10 * 60 * 1000;           // 만료 10분 전

const IS_DEV_MODE = process.env.REACT_APP_AUTH_MODE === 'dev';

// claude 수정 (2026-12-18): 탭 간 공유 키 — 세션 무활동 타이머의 마지막 활동 시각 / 로그아웃 알림 시각
const SESSION_ACTIVITY_SYNC_KEY = 'approval_system_last_activity';
const LOGOUT_SYNC_KEY = 'approval_system_logout_at';

/** 다른 탭에 '로그아웃됨'을 알린다(그 탭들은 바로 로그인 화면으로 바뀐다). 개발 모드는 탭마다 자동 로그인이라 알리지 않는다. */
export function broadcastLogoutToOtherTabs(): void {
  if (IS_DEV_MODE) return;
  try { localStorage.setItem(LOGOUT_SYNC_KEY, String(Date.now())); } catch { /* 저장소를 못 쓰면 탭 동기화만 빠진다 */ }
}

// ===== Role label i18n keys =====

// claude 수정 (2026-12-28): TE_Q 추가
export const ROLE_LABEL: Record<UserRole, string> = {
  PL:     'common.role_label_PL',
  PL_GL:  'common.role_label_PL_GL',
  TE_R:   'common.role_label_TE_R',
  TE_P:   'common.role_label_TE_P',
  TE_Q:   'common.role_label_TE_Q',
  TE_J:   'common.role_label_TE_J',
  TE_O:   'common.role_label_TE_O',
  TE_E:   'common.role_label_TE_E',
  MASTER: 'common.role_label_MASTER',
  NONE:   'common.role_label_NONE',
};

// ===== Mock Users (dev 유저 전환용) =====

// claude 수정 (2026-12-28): TE_Q 개발용 계정 추가(create_users 와 같은 이름)
export const MOCK_USERS: MockUser[] = [
  { id: 1,  username: 'pl_user',  name: '김의뢰', role: 'PL',     department: '마케팅팀',             email: 'pl.user@company.com' },
  { id: 2,  username: 'agent_r1', name: '이검토', role: 'TE_R',   department: ROLE_LABEL['TE_R'],     email: 'agent.r1@company.com' },
  { id: 7,  username: 'agent_r2', name: '김R',   role: 'TE_R',   department: ROLE_LABEL['TE_R'],     email: 'agent.r2@company.com' },
  { id: 8,  username: 'agent_r3', name: '박R',   role: 'TE_R',   department: ROLE_LABEL['TE_R'],     email: 'agent.r3@company.com' },
  { id: 15, username: 'agent_p1', name: '원이',  role: 'TE_P',   department: ROLE_LABEL['TE_P'],     email: 'agent.p1@company.com' },
  { id: 16, username: 'agent_p2', name: '미나미', role: 'TE_P',   department: ROLE_LABEL['TE_P'],     email: 'agent.p2@company.com' },
  { id: 17, username: 'agent_p3', name: '제나',  role: 'TE_P',   department: ROLE_LABEL['TE_P'],     email: 'agent.p3@company.com' },
  { id: 23, username: 'agent_q1', name: '카리나', role: 'TE_Q',   department: ROLE_LABEL['TE_Q'],     email: 'agent.q1@company.com' },
  { id: 24, username: 'agent_q2', name: '윈터',  role: 'TE_Q',   department: ROLE_LABEL['TE_Q'],     email: 'agent.q2@company.com' },
  { id: 25, username: 'agent_q3', name: '닝닝',  role: 'TE_Q',   department: ROLE_LABEL['TE_Q'],     email: 'agent.q3@company.com' },
  { id: 3,  username: 'agent_j1', name: '박제이', role: 'TE_J',   department: ROLE_LABEL['TE_J'],     email: 'agent.j1@company.com' },
  { id: 9,  username: 'agent_j2', name: '김J',   role: 'TE_J',   department: ROLE_LABEL['TE_J'],     email: 'agent.j2@company.com' },
  { id: 10, username: 'agent_j3', name: '이J',   role: 'TE_J',   department: ROLE_LABEL['TE_J'],     email: 'agent.j3@company.com' },
  { id: 4,  username: 'agent_o1', name: '최오이', role: 'TE_O',   department: ROLE_LABEL['TE_O'],     email: 'agent.o1@company.com' },
  { id: 11, username: 'agent_o2', name: '김O',   role: 'TE_O',   department: ROLE_LABEL['TE_O'],     email: 'agent.o2@company.com' },
  { id: 12, username: 'agent_o3', name: '이O',   role: 'TE_O',   department: ROLE_LABEL['TE_O'],     email: 'agent.o3@company.com' },
  { id: 5,  username: 'agent_e1', name: '정이이', role: 'TE_E',   department: ROLE_LABEL['TE_E'],     email: 'agent.e1@company.com' },
  { id: 13, username: 'agent_e2', name: '김E',   role: 'TE_E',   department: ROLE_LABEL['TE_E'],     email: 'agent.e2@company.com' },
  { id: 14, username: 'agent_e3', name: '이E',   role: 'TE_E',   department: ROLE_LABEL['TE_E'],     email: 'agent.e3@company.com' },
  { id: 18, username: 'pl_gl1',   name: '해외RM', role: 'PL_GL',  department: 'GLOBAL PA1',           email: 'pl.gl1@company.com' },
  { id: 19, username: 'pl_gl2',   name: '해외진', role: 'PL_GL',  department: 'GLOBAL PA2',           email: 'pl.gl2@company.com' },
  { id: 20, username: 'pl_gl3',   name: '해외슈가', role: 'PL_GL', department: 'GLOBAL PA3',          email: 'pl.gl3@company.com' },
  { id: 21, username: 'pl_gl4',   name: '해외제이홉', role: 'PL_GL', department: 'GLOBAL PA4',        email: 'pl.gl4@company.com' },
  { id: 22, username: 'pl_gl5',   name: '해외지민', role: 'PL_GL', department: 'GLOBAL YE',           email: 'pl.gl5@company.com' },
  { id: 6,  username: 'master',   name: '관리자', role: 'MASTER', department: '관리팀',               email: 'master@company.com' },
];

// ===== Context =====

interface AuthContextValue {
  currentUser: UserInfo;
  isLoggedIn: boolean;
  isLoading: boolean;
  showWarning: boolean;
  loginSSO: () => Promise<void>;
  logout: () => void;
  extendSession: () => Promise<void>;
  autoLogout: () => Promise<void>;
  switchUser: (username: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const STORAGE_KEY = 'approval_system_user_id';

const EMPTY_USER: UserInfo = { id: 0, username: '', name: '', role: 'NONE', department: '', email: '' };

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [currentUser, setCurrentUser] = useState<UserInfo>(EMPTY_USER);
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [showWarning, setShowWarning] = useState(false);

  // ===== 초기화: 세션 복원 (운영) / dev 자동 로그인 =====
  useEffect(() => {
    if (IS_DEV_MODE) {
      const savedId = localStorage.getItem(STORAGE_KEY);
      const found = savedId ? MOCK_USERS.find(u => u.id === Number(savedId)) : null;
      const devUser = found ?? MOCK_USERS[0];
      setCurrentUser(devUser as unknown as UserInfo);
      authAPI.devLogin(devUser.username)
        .then((res: any) => {
          setToken(res.access);
          setIsLoggedIn(true);
          setIsLoading(false);
        })
        .catch(() => {
          clearToken();
          setIsLoggedIn(true);
          setIsLoading(false);
        });
      return;
    }

    // 운영 모드: /api/auth/me/ 최대 5회 재시도
    const MAX_RETRIES = 5;
    let cancelled = false;

    (async () => {
      for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
        if (cancelled) return;
        try {
          const res = await authAPI.me();
          if (cancelled) return;
          setCurrentUser(res.user);
          setIsLoggedIn(true);
          setIsLoading(false);
          return;
        } catch (e) {
          // HTTP errors (401, 403, 5xx) → no retry, network errors → retry with backoff
          if (e instanceof Error && e.message.startsWith('HTTP ')) break;
          if (attempt < MAX_RETRIES - 1) {
            await sleep((attempt + 1) * 1000);
          }
        }
      }
      if (!cancelled) setIsLoading(false);
    })();

    return () => { cancelled = true; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // claude 수정 (2026-12-18): 토큰·refresh 가 모두 만료되면(client.ts SESSION_EXPIRED_EVENT) 앱 로그인 화면을 보여 주고
  // 다른 탭에도 알린다. 다른 탭에서 온 로그아웃 알림(storage 이벤트)은 로그인 화면만 보여 주고 다시 알리지 않는다
  useEffect(() => {
    const showLoginScreen = () => {
      setShowWarning(false);
      clearToken();
      setCurrentUser(EMPTY_USER);
      setIsLoggedIn(false);
      setIsLoading(false);
    };
    const handleSessionExpired = () => {
      showLoginScreen();
      broadcastLogoutToOtherTabs();
    };
    const handleStorage = (e: StorageEvent) => {
      if (!IS_DEV_MODE && e.key === LOGOUT_SYNC_KEY && e.newValue) showLoginScreen();
    };
    window.addEventListener(SESSION_EXPIRED_EVENT, handleSessionExpired);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(SESSION_EXPIRED_EVENT, handleSessionExpired);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  // ===== 세션 자동 로그아웃 (운영 모드 전용) =====

  // claude 수정 (2026-12-18): 자동 로그아웃·경고 모달 '로그아웃'도 다른 탭에 알린다
  const autoLogout = useCallback(async () => {
    setShowWarning(false);
    if (!IS_DEV_MODE) {
      try { await authAPI.oidcLogout(); } catch {}
    }
    broadcastLogoutToOtherTabs();
    clearToken();
    setIsLoggedIn(false);
    setCurrentUser(EMPTY_USER);
  }, []);

  const handleShowWarning = useCallback(() => {
    setShowWarning(true);
  }, []);

  // 사용자 활동 감지 시 경고 모달을 닫는다(활동 = 세션 연장이므로 모달이 남아 화면을
  // 막은 채 00:00까지 멈추는 문제 방지). 이미 닫혀 있으면 리렌더는 생략된다.
  const handleActivity = useCallback(() => {
    setShowWarning(false);
  }, []);

  // claude 수정 (2026-12-18): 탭 간 활동 공유(syncKey) — 다른 탭에서 일하는 중이면 이 탭도 무활동 로그아웃하지 않는다
  const { reset: resetIdleTimer } = useIdleTimer(
    autoLogout,
    SESSION_TIMEOUT_MS,
    {
      onWarn: handleShowWarning,
      warnBeforeMs: WARN_BEFORE_MS,
      enabled: !IS_DEV_MODE && isLoggedIn,
      onActivity: handleActivity,
      syncKey: SESSION_ACTIVITY_SYNC_KEY,
    },
  );

  const extendSession = useCallback(async () => {
    setShowWarning(false);
    resetIdleTimer();
    try { await authAPI.refresh(); } catch {}
  }, [resetIdleTimer]);

  // ===== SSO / 일반 로그인 =====

  const loginSSO = async () => {
    const res = await authAPI.oidcLogin();
    window.location.href = res.redirect_url;
  };

  const logout = () => {
    clearToken();
    setIsLoggedIn(false);
    setCurrentUser(EMPTY_USER);
  };

  const switchUser = async (username: string) => {
    if (!IS_DEV_MODE) return;
    const user = MOCK_USERS.find(u => u.username === username);
    if (!user) return;
    setIsLoading(true);
    setCurrentUser(user as unknown as UserInfo);
    localStorage.setItem(STORAGE_KEY, String(user.id));
    try {
      const res: any = await authAPI.devLogin(username);
      setToken(res.access);
    } catch {
      clearToken();
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthContext.Provider value={{ currentUser, isLoggedIn, isLoading, showWarning, loginSSO, logout, extendSession, autoLogout, switchUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

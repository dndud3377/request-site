import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth, ROLE_LABEL, MOCK_USERS, broadcastLogoutToOtherTabs } from '../contexts/AuthContext';
import { noticesAPI, authAPI } from '../api/client';
import { shouldShowNotice } from '../utils/noticeStorage';

const IS_DEV_MODE = process.env.REACT_APP_AUTH_MODE === 'dev';

interface NavLink {
  to: string;
  key: string;
}

// 역할별 접근 가능한 페이지
const ROLE_PERMISSIONS: Record<string, string[]> = {
  NONE: ['/'],
  PL: ['/', '/request', '/approval', '/change-status', '/history', '/voc', '/guide', '/permissions', '/address-book'],
  // 해외 제품 담당자 — 접근 가능한 페이지는 PL 과 동일하다(보이는 의뢰서 범위만 다르다).
  PL_GL: ['/', '/request', '/approval', '/change-status', '/history', '/voc', '/guide', '/permissions', '/address-book'],
  TE_R: ['/', '/request', '/approval', '/change-status', '/history', '/voc', '/guide', '/permissions', '/address-book'],
  TE_P: ['/', '/request', '/approval', '/change-status', '/history', '/voc', '/guide', '/permissions', '/address-book'],
  // claude 수정 (2026-12-28): TE_Q — TE_P 와 같은 페이지
  TE_Q: ['/', '/request', '/approval', '/change-status', '/history', '/voc', '/guide', '/permissions', '/address-book'],
  TE_J: ['/', '/request', '/approval', '/change-status', '/history', '/voc', '/guide', '/permissions', '/address-book'],
  TE_O: ['/', '/request', '/approval', '/change-status', '/history', '/voc', '/guide', '/permissions', '/address-book'],
  TE_E: ['/', '/request', '/approval', '/change-status', '/history', '/voc', '/guide', '/permissions', '/address-book'],
  MASTER: ['/', '/request', '/approval', '/change-status', '/history', '/voc', '/guide', '/permissions', '/address-book'],
};

const NAV_LINKS: NavLink[] = [
  { to: '/', key: 'nav.home' },
  { to: '/request', key: 'nav.request' },
  { to: '/approval', key: 'nav.approval' },
  { to: '/change-status', key: 'nav.change_status' },
  { to: '/history', key: 'nav.history' },
  { to: '/voc', key: 'nav.voc' },
  { to: '/guide', key: 'nav.guide' },
  { to: '/permissions', key: 'nav.permissions' },
  { to: '/address-book', key: 'nav.address_book' },
];

// dev 모드 유저 드롭다운에서 역할 표시 순서
const ROLE_ORDER = ['PL', 'PL_GL', 'TE_R', 'TE_P', 'TE_Q', 'TE_J', 'TE_O', 'TE_E', 'MASTER'] as const;

export default function Navbar(): React.ReactElement {
  const { t, i18n } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const { currentUser, switchUser } = useAuth();
  const [hasUnread, setHasUnread] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [devUserDropdownOpen, setDevUserDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const devDropdownRef = useRef<HTMLDivElement>(null);

  // claude 수정 (2026-12-18): 메뉴 로그아웃도 다른 탭에 알려 그 탭들이 바로 로그인 화면으로 바뀌게 한다
  const handleLogout = async () => {
    setDropdownOpen(false);
    try {
      await authAPI.oidcLogout();
    } catch (e) {
      // 로그아웃 API 실패는 무시하고 강제 리다이렉트
    }
    broadcastLogoutToOtherTabs();
    window.location.href = '/?logged_out=true';
  };

  // 드롭다운 외부 클릭 시 닫기
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setDropdownOpen(false);
      }
      if (devDropdownRef.current && !devDropdownRef.current.contains(event.target as Node)) {
        setDevUserDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const isActive = (to: string): boolean =>
    to === '/' ? location.pathname === '/' : location.pathname.startsWith(to);

  const hasNoRole = currentUser.role === 'NONE';

  // 미확인 공지 여부 확인 (앱 마운트 시 1회) — 권한 없는 사용자는 공지사항 접근 권한이 없다.
  useEffect(() => {
    if (hasNoRole) return;
    noticesAPI.latest().then((r) => {
      if (!r.data) return;
      setHasUnread(shouldShowNotice(r.data.updated_at));
    }).catch(() => {});
  }, [hasNoRole]);

  // 공지 모달 닫힌 후 배지 갱신
  useEffect(() => {
    const handler = () => setHasUnread(false);
    window.addEventListener('notice-read', handler);
    return () => window.removeEventListener('notice-read', handler);
  }, []);

  const handleShowNotice = () => {
    setHasUnread(false);
    if (location.pathname !== '/') {
      navigate('/');
      setTimeout(() => window.dispatchEvent(new CustomEvent('show-notice')), 100);
    } else {
      window.dispatchEvent(new CustomEvent('show-notice'));
    }
  };

  const roleLabel = currentUser.role ? t(ROLE_LABEL[currentUser.role] as any) : t('common.role_label_NONE');

  // 부서명: dev 모드에서는 i18n 키로 저장되므로 번역, 운영에서는 괄호 제거
  const rawDept = currentUser.department ?? '';
  const cleanDepartment = IS_DEV_MODE ? t(rawDept as any) : rawDept.replace(/\(.*?\)/g, '').trim();

  return (
    <nav className="navbar">
      <div className="navbar-inner">
        {/* 확성기 아이콘 — 로고 왼쪽 (권한 없는 사용자에게는 노출하지 않는다) */}
        {!hasNoRole && (
          <button
            className="notice-bell-btn"
            onClick={handleShowNotice}
            title={t('nav.notice_tooltip')}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/>
              <path d="M9 18h6"/>
              <path d="M10 22h4"/>
            </svg>
            {hasUnread && <span className="notice-badge" />}
          </button>
        )}

        <Link to="/" className="navbar-logo">
          <div className="navbar-logo-icon">🗺️</div>
          <span>ProductMap</span>
        </Link>

        <div className="navbar-links">
          {NAV_LINKS.map(({ to, key }) => {
            const allowedPaths = ROLE_PERMISSIONS[currentUser.role || 'NONE'] || ['/'];
            if (!allowedPaths.includes(to)) return null;
            return (
              <Link
                key={to}
                to={to}
                className={`nav-link ${isActive(to) ? 'active' : ''}`}
              >
                {t(key as any)}
              </Link>
            );
          })}
        </div>

        <div className="navbar-actions">
          {/* DEV 모드: 유저 전환 드롭다운 */}
          {IS_DEV_MODE && (
            <div className="dev-user-switcher" ref={devDropdownRef}>
              <button
                className="dev-user-btn"
                onClick={() => setDevUserDropdownOpen(!devUserDropdownOpen)}
                title={t('nav.dev_user_switch')}
              >
                <span className="dev-badge">DEV</span>
                <span className="dev-user-name">{currentUser.name}</span>
                <span className="dev-user-role">({roleLabel})</span>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ marginLeft: 4 }}>
                  <polyline points="6 9 12 15 18 9"/>
                </svg>
              </button>

              {devUserDropdownOpen && (
                <div className="dev-user-dropdown">
                  {ROLE_ORDER.map((role) => {
                    const usersInRole = MOCK_USERS.filter((u) => u.role === role);
                    if (usersInRole.length === 0) return null;
                    return (
                      <div key={role} className="dev-role-group">
                        <div className="dev-role-label">{t(ROLE_LABEL[role] as any)}</div>
                        {usersInRole.map((u) => (
                          <button
                            key={u.username}
                            className={`dev-user-item ${currentUser.username === u.username ? 'active' : ''}`}
                            onClick={() => {
                              switchUser(u.username);
                              setDevUserDropdownOpen(false);
                            }}
                          >
                            {u.name}
                            <span className="dev-user-dept">{t(u.department as any)}</span>
                            {currentUser.username === u.username && (
                              <span className="dev-current-badge">{t('nav.current')}</span>
                            )}
                          </button>
                        ))}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* 사용자 정보 + 설정 아이콘 + 드롭다운 */}
          <div className="user-info-wrapper" ref={dropdownRef}>
            <div
              className="user-info"
              onClick={() => setDropdownOpen(!dropdownOpen)}
              style={{ cursor: 'pointer' }}
            >
              <span className="user-name">{currentUser.name || currentUser.username}</span>
              <span className="user-department">{cleanDepartment}</span>
              <span className="user-role">{roleLabel}</span>
              {/* 설정 아이콘 */}
              <svg
                className="settings-icon"
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                style={{ marginLeft: 8 }}
              >
                <circle cx="12" cy="12" r="3"/>
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/>
              </svg>
            </div>

            {/* 설정 드롭다운 */}
            {dropdownOpen && (
              <div className="user-dropdown">
                <div className="dropdown-item user-info-item">
                  <span className="dropdown-label">{t('profile.name')}</span>
                  <span className="dropdown-value">{currentUser.name || currentUser.username}</span>
                </div>
                <div className="dropdown-item user-info-item">
                  <span className="dropdown-label">{t('profile.email')}</span>
                  <span className="dropdown-value">{currentUser.email || '-'}</span>
                </div>
                <div className="dropdown-item user-info-item">
                  <span className="dropdown-label">{t('profile.department')}</span>
                  <span className="dropdown-value">{currentUser.department || '-'}</span>
                </div>
                <div className="dropdown-divider" />
                <div className="dropdown-item lang-item">
                  <button
                    className={`lang-btn ${i18n.language === 'ko' ? 'active' : ''}`}
                    onClick={() => { i18n.changeLanguage('ko'); setDropdownOpen(false); }}
                  >
                    KO
                  </button>
                  <button
                    className={`lang-btn ${i18n.language === 'en' ? 'active' : ''}`}
                    onClick={() => { i18n.changeLanguage('en'); setDropdownOpen(false); }}
                  >
                    EN
                  </button>
                </div>
                <div className="dropdown-item">
                  <button
                    className="dropdown-btn logout-btn"
                    onClick={handleLogout}
                  >
                    {t('login.logout')}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </nav>
  );
}

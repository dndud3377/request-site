import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { UserWithRole } from '../types';

const LIST_MAX_HEIGHT = 240;
const LIST_MIN_WIDTH = 260;
const VIEWPORT_MARGIN = 8;
const LIST_GAP = 4;

interface ListPosition {
  left: number;
  width: number;
  maxHeight: number;
  top?: number;
  bottom?: number;
}

export interface MemberSearchSelectProps {
  /** 전체 후보 — 검색(이름·ID·이메일·부서)은 이 목록 안에서 한다. */
  members: UserWithRole[];
  onSelect: (user: UserWithRole) => void;
  placeholder: string;
  /** 1명만 고르는 칸이면 현재 고른 loginid('' = 미선택). 여러 명을 쌓는 칸은 넘기지 않는다(칩은 호출부가 그린다). */
  selectedId?: string;
  /** '검토자 없음'처럼 비워 두는 선택지의 문구. onSelectNone 과 함께 넘긴다. */
  noneLabel?: string;
  onSelectNone?: () => void;
  /** 목록에서 뺄 loginid(담당자 본인·이미 고른 사람 등) */
  excludeIds?: readonly string[];
  loading?: boolean;
  error?: boolean;
  /** 목록이 열릴 때 호출 — 후보를 늦게 불러오는 화면이 여기서 조회한다. */
  onOpen?: () => void;
  onRetry?: () => void;
  /** 후보가 한 명도 없을 때 문구 */
  emptyText: string;
  disabled?: boolean;
  /** 카드 안처럼 작은 버튼(btn-sm)과 나란히 놓이는 칸이면 true */
  small?: boolean;
  /** 가이드 투어 시연이 찾는 입력칸·첫 후보 표식 */
  inputTourId?: string;
  optionTourId?: string;
}

/** 입력칸 위치로 목록 위치를 정한다 — 아래가 좁으면 위로 연다(결재 상세 하단 버튼 영역). */
const getListPosition = (rect: DOMRect): ListPosition => {
  const width = Math.min(Math.max(rect.width, LIST_MIN_WIDTH), window.innerWidth - VIEWPORT_MARGIN * 2);
  const left = Math.max(VIEWPORT_MARGIN, Math.min(rect.left, window.innerWidth - width - VIEWPORT_MARGIN));
  const below = window.innerHeight - rect.bottom - LIST_GAP - VIEWPORT_MARGIN;
  const above = rect.top - LIST_GAP - VIEWPORT_MARGIN;
  if (below < LIST_MAX_HEIGHT && above > below) {
    return { left, width, maxHeight: Math.min(LIST_MAX_HEIGHT, above), bottom: window.innerHeight - rect.top + LIST_GAP };
  }
  return { left, width, maxHeight: Math.min(LIST_MAX_HEIGHT, below), top: rect.bottom + LIST_GAP };
};

// claude 수정 (2026-12-28): 팀 인원이 많으면 드롭다운만으로 담당자·검토자를 찾기 어려워, 상신 창처럼 검색하며 고르는 공용 칸 추가
/**
 * 사람 검색 선택 칸 — 누르면 전체 목록이 열리고, 입력하면 이름·ID·이메일·부서로 좁혀진다.
 * 모달 본문·하단 영역에 잘리지 않도록 목록은 화면 기준(fixed)으로 띄운다.
 */
export default function MemberSearchSelect({
  members, onSelect, placeholder, selectedId, noneLabel, onSelectNone, excludeIds = [],
  loading = false, error = false, onOpen, onRetry, emptyText, disabled = false, small = false, inputTourId, optionTourId,
}: MemberSearchSelectProps): React.ReactElement {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [position, setPosition] = useState<ListPosition | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const open = position !== null;

  const reposition = useCallback(() => {
    if (inputRef.current) setPosition(getListPosition(inputRef.current.getBoundingClientRect()));
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    window.addEventListener('scroll', reposition, true);
    window.addEventListener('resize', reposition);
    return () => {
      window.removeEventListener('scroll', reposition, true);
      window.removeEventListener('resize', reposition);
    };
  }, [open, reposition]);

  const openList = () => {
    if (open || disabled) return;
    reposition();
    onOpen?.();
  };

  const closeList = () => {
    setPosition(null);
    setQuery('');
  };

  const pick = (apply: () => void) => {
    apply();
    closeList();
    // 1명만 고르는 칸은 고른 이름이 보이도록 입력 상태를 끝낸다. 여러 명을 고르는 칸은 이어서 입력할 수 있게 둔다.
    if (selectedId !== undefined) inputRef.current?.blur();
  };

  const selected = selectedId ? members.find((u) => u.loginid === selectedId) : undefined;
  const selectedText = selected ? (selected.name || selected.loginid) : (noneLabel ?? '');

  const candidates = members.filter((u) => !excludeIds.includes(u.loginid));
  const q = query.trim().toLowerCase();
  const options = q
    ? candidates.filter((u) => [u.name, u.loginid, u.mail, u.deptname].some((v) => (v ?? '').toLowerCase().includes(q)))
    : candidates;

  const renderList = () => {
    if (loading) return <li className="member-search-message">{t('common.loading')}</li>;
    if (error) {
      return (
        <li className="member-search-message member-search-error">
          {t('common.load_error')}
          {onRetry && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={onRetry}>{t('common.retry')}</button>
          )}
        </li>
      );
    }
    return (
      <>
        {noneLabel && onSelectNone && !q && (
          <li className="member-search-item" onClick={() => pick(onSelectNone)}>
            <strong>{noneLabel}</strong>
          </li>
        )}
        {options.map((u, i) => (
          <li
            key={u.loginid}
            className="member-search-item"
            data-tour={i === 0 ? optionTourId : undefined}
            onClick={() => pick(() => onSelect(u))}
          >
            <strong>{u.name || u.loginid}</strong>
            <span className="member-search-sub">{[u.loginid, u.mail, u.deptname].filter(Boolean).join(' · ')}</span>
          </li>
        ))}
        {options.length === 0 && (
          <li className="member-search-message">
            {candidates.length === 0 ? emptyText : t('approval.no_search_results')}
          </li>
        )}
      </>
    );
  };

  return (
    <>
      <input
        ref={inputRef}
        type="text"
        className={`form-control member-search-input${small ? ' member-search-input-sm' : ''}`}
        data-tour={inputTourId}
        value={open ? query : selectedText}
        placeholder={(open && selectedText) || placeholder}
        aria-label={placeholder}
        autoComplete="off"
        disabled={disabled}
        onFocus={openList}
        onClick={openList}
        onChange={(e) => { openList(); setQuery(e.target.value); }}
        onBlur={closeList}
      />
      {position && createPortal(
        // 목록을 눌러도 입력칸 포커스가 유지돼야 선택 전에 목록이 닫히지 않는다.
        <ul className="member-search-list" style={position} onMouseDown={(e) => e.preventDefault()}>
          {renderList()}
        </ul>,
        document.body
      )}
    </>
  );
}

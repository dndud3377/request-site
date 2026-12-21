// claude 수정 (2026-12-21): 사유 입력 창 '내 문구' — 칸의 글을 개인 문구로 저장해 두고 드롭다운에서 골라 뒤에 이어 붙인다.
// 합의·반려 의견, 중단 사유, 철회 사유 창이 함께 쓰며 위치(context)마다 목록이 따로 있다(본인만 보고 공유되지 않음).
// 문구는 입력 칸에 글자를 넣는 도구일 뿐이라 결재 API·저장 값은 바뀌지 않는다.
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { commentPhrasesAPI } from '../api/client';
import { CommentPhrase, CommentPhraseContext } from '../types';
import { useToast } from './Toast';

// 백엔드 CommentPhrase.MAX_PER_CONTEXT / TEXT_MAX_LENGTH 와 같아야 한다.
export const COMMENT_PHRASE_MAX = 20;
export const COMMENT_PHRASE_TEXT_MAX = 500;
// 드롭다운 — 버튼 아래 간격(px), 너비(px), 아래 공간이 이보다 좁으면 위로 연다(px).
// 모달 본문이 스크롤 영역(overflow-y: auto)이라 잘리지 않게 화면 기준(fixed)으로 띄우고, 최상위 모달(z-index 3000) 위에 둔다.
const POPOVER_GAP_PX = 4;
const POPOVER_WIDTH_PX = 380;
const POPOVER_MIN_SPACE_BELOW_PX = 260;
const POPOVER_Z_INDEX = 3100;

type LoadStatus = 'loading' | 'ready' | 'error';

/** 고른 문구를 칸에 넣은 결과 — 비어 있으면 그대로, 글이 있으면 줄을 바꿔 뒤에 붙인다. */
export function appendPhrase(current: string, phrase: string): string {
  const base = current.replace(/\s+$/, '');
  return base ? `${base}\n${phrase}` : phrase;
}

export interface CommentPhrasePickerProps {
  context: CommentPhraseContext;
  /** 지금 입력 칸의 글 — 저장 대상이며, 고른 문구는 이 글 뒤에 붙는다. */
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
}

export default function CommentPhrasePicker({
  context, value, onChange, disabled = false,
}: CommentPhrasePickerProps): React.ReactElement {
  const { t } = useTranslation();
  const addToast = useToast();
  const [phrases, setPhrases] = useState<CommentPhrase[]>([]);
  const [status, setStatus] = useState<LoadStatus>('loading');
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [popoverStyle, setPopoverStyle] = useState<React.CSSProperties>({});
  const wrapRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setStatus('loading');
    try {
      setPhrases(await commentPhrasesAPI.list(context));
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  }, [context]);

  useEffect(() => { load(); }, [load]);

  // 드롭다운 위치 — 버튼 바로 아래(공간이 좁으면 위), 화면 오른쪽을 넘지 않게 맞춘다.
  useLayoutEffect(() => {
    if (!open || !toggleRef.current) return;
    const rect = toggleRef.current.getBoundingClientRect();
    const width = Math.min(POPOVER_WIDTH_PX, window.innerWidth - POPOVER_GAP_PX * 2);
    const left = Math.max(POPOVER_GAP_PX, Math.min(rect.left, window.innerWidth - width - POPOVER_GAP_PX));
    const openUp = window.innerHeight - rect.bottom < POPOVER_MIN_SPACE_BELOW_PX && rect.top > window.innerHeight - rect.bottom;
    setPopoverStyle(openUp
      ? { left, width, bottom: window.innerHeight - rect.top + POPOVER_GAP_PX, zIndex: POPOVER_Z_INDEX }
      : { left, width, top: rect.bottom + POPOVER_GAP_PX, zIndex: POPOVER_Z_INDEX });
  }, [open]);

  // 바깥 클릭·Esc·스크롤·창 크기 변경 시 닫는다(위치가 버튼과 어긋나지 않게).
  useEffect(() => {
    if (!open) return undefined;
    const close = () => { setOpen(false); setConfirmDeleteId(null); };
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (wrapRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      close();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); close(); }
    };
    const onScroll = (e: Event) => {
      if (popoverRef.current?.contains(e.target as Node)) return;
      close();
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  const trimmed = value.trim();
  const ready = status === 'ready';
  let saveHint = '';
  if (ready && trimmed) {
    if (trimmed.length > COMMENT_PHRASE_TEXT_MAX) saveHint = t('approval.phrase_save_hint_too_long', { max: COMMENT_PHRASE_TEXT_MAX });
    else if (phrases.some((p) => p.text === trimmed)) saveHint = t('approval.phrase_save_hint_duplicate');
    else if (phrases.length >= COMMENT_PHRASE_MAX) saveHint = t('approval.phrase_save_hint_full', { max: COMMENT_PHRASE_MAX });
  }
  const canSave = ready && !!trimmed && !saveHint && !saving && !disabled;

  const handleSave = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      const created = await commentPhrasesAPI.create(context, trimmed);
      setPhrases((list) => [...list, created]);
      addToast(t('approval.phrase_saved'), 'success');
    } catch {
      addToast(t('approval.phrase_save_error'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handlePick = (phrase: CommentPhrase) => {
    onChange(appendPhrase(value, phrase.text));
    setOpen(false);
    setConfirmDeleteId(null);
  };

  const handleDelete = async (id: number) => {
    try {
      await commentPhrasesAPI.delete(id);
      setPhrases((list) => list.filter((p) => p.id !== id));
      addToast(t('approval.phrase_deleted'), 'success');
    } catch {
      addToast(t('common.process_error'), 'error');
    } finally {
      setConfirmDeleteId(null);
    }
  };

  return (
    <div className="phrase-picker" ref={wrapRef}>
      <button
        ref={toggleRef}
        type="button"
        className={`phrase-picker-toggle${open ? ' open' : ''}`}
        onClick={() => { setOpen((v) => !v); setConfirmDeleteId(null); }}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        📝 {t('approval.phrase_button')}
        {ready && <span className="phrase-picker-count">{phrases.length}</span>}
        <span className="caret">▾</span>
      </button>
      <button
        type="button"
        className="phrase-picker-save"
        onClick={handleSave}
        disabled={!canSave}
        title={ready && !trimmed ? t('approval.phrase_save_hint_empty') : undefined}
      >
        {saving ? t('common.loading') : `＋ ${t('approval.phrase_save')}`}
      </button>
      {saveHint && <span className="phrase-picker-hint">{saveHint}</span>}

      {open && (
        <div className="phrase-picker-popover" ref={popoverRef} style={popoverStyle} role="listbox">
          {status === 'loading' && <div className="preset-status">{t('approval.phrase_loading')}</div>}
          {status === 'error' && (
            <div className="preset-status error">
              {t('approval.phrase_load_error')}
              <button type="button" className="btn btn-secondary btn-sm" onClick={load}>{t('common.retry')}</button>
            </div>
          )}
          {ready && phrases.length === 0 && <div className="preset-empty">{t('approval.phrase_empty')}</div>}
          {ready && phrases.map((p) => (
            confirmDeleteId === p.id ? (
              <div key={p.id} className="phrase-picker-row confirm">
                <span className="phrase-picker-confirm-text">{t('approval.phrase_delete_confirm')}</span>
                <button type="button" className="btn btn-danger btn-sm" onClick={() => handleDelete(p.id)}>
                  {t('approval.phrase_delete')}
                </button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setConfirmDeleteId(null)}>
                  {t('common.cancel')}
                </button>
              </div>
            ) : (
              <div key={p.id} className="phrase-picker-row">
                <button
                  type="button"
                  role="option"
                  aria-selected={false}
                  className="phrase-picker-item"
                  onClick={() => handlePick(p)}
                  title={p.text}
                >
                  {p.text}
                </button>
                <button
                  type="button"
                  className="phrase-picker-delete"
                  onClick={() => setConfirmDeleteId(p.id)}
                  aria-label={t('approval.phrase_delete')}
                  title={t('approval.phrase_delete')}
                >
                  🗑
                </button>
              </div>
            )
          ))}
        </div>
      )}
    </div>
  );
}

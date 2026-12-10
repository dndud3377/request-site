// claude 수정 (2026-12-10): 의뢰서 작성 도우미 '포피바라' 신설 — 단계 안내·결재 경로 미리보기·요청 목적 변경 예고·오류 칸 가리키기·가이드 질문
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { popybaraAPI } from '../../api/client';
import { GuideFeatureKey } from '../../types';
import PopybaraCharacter from './PopybaraCharacter';
import { RoutePreviewState } from './useRoutePreview';
import {
  CHARACTER_ANCHOR_PX,
  CHEER_DURATION_MS,
  ERROR_TARGET_LOOKUP_DELAY_MS,
  GUIDE_PAGE_PATH,
  POPYBARA_WIDE_QUERY,
  PopybaraMood,
  PopybaraTone,
  TYPING_DELAY_MS,
} from './constants';

/** '다음'·상신 검증에서 오류가 났다는 알림 — id 가 바뀔 때마다 한 번 반응한다. */
export interface PopybaraErrorEvent {
  id: number;
  messages: string[];
}

interface PopyAction {
  label: string;
  onClick: () => void;
}

interface GuideHit {
  id: number;
  title: string;
  snippet: string;
  featureKey: GuideFeatureKey | null;
}

interface PopyMessage {
  id: number;
  tone: PopybaraTone;
  text: string;
  actions?: PopyAction[];
  guides?: GuideHit[];
  /** 사내 LLM 이 만든 답인가('AI 답변' 표시). */
  ai?: boolean;
}

type NewMessage = Omit<PopyMessage, 'id'>;

interface Props {
  step: number;
  lastStep: number;
  /** 단계 이름(1단계부터 순서대로). */
  stepLabels: string[];
  requestPurpose: string;
  /** STEP1 필수 칸 중 비어 있는 칸의 이름. */
  missingRequired: string[];
  /** J/O-ayer 요청 기준으로 계산한 요청 목적(판정 불가면 ''). */
  expectedPurpose: string;
  route: RoutePreviewState;
  errorEvent: PopybaraErrorEvent | null;
  /** 오류 칸을 찾는 선택자(의뢰서 화면의 scrollToFirstError 와 같은 값). */
  errorTargetSelector: string;
  /** 작성 중인 칸을 따라가는 범위(이 선택자 안에서 포커스가 생길 때만 따라간다). */
  scopeSelector: string;
  onOpenFeatureGuide: (featureKey: GuideFeatureKey, title: string) => void;
  onHide: () => void;
}

const J_STEP = 3;
const O_STEP = 4;
const MAX_ERROR_LINES = 5;
const FOCUS_CONTAINER_SELECTOR = '[data-error-box], .form-group, td, th';

const Popybara: React.FC<Props> = ({
  step, lastStep, stepLabels, requestPurpose, missingRequired, expectedPurpose, route,
  errorEvent, errorTargetSelector, scopeSelector, onOpenFeatureGuide, onHide,
}) => {
  const { t } = useTranslation();
  const [messages, setMessages] = useState<PopyMessage[]>([]);
  const [history, setHistory] = useState<PopyMessage[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [collapsed, setCollapsed] = useState(() => !window.matchMedia?.(POPYBARA_WIDE_QUERY).matches);
  const [typing, setTyping] = useState(false);
  const [mood, setMood] = useState<PopybaraMood>('idle');
  const [pointing, setPointing] = useState(false);
  const [waving, setWaving] = useState(false);
  const [question, setQuestion] = useState('');
  const [offsetY, setOffsetY] = useState(0);

  const colRef = useRef<HTMLElement>(null);
  const buddyRef = useRef<HTMLDivElement>(null);
  const msgsRef = useRef<HTMLDivElement>(null);
  const targetRef = useRef<Element | null>(null);
  const turnRef = useRef(0);
  const seqRef = useRef(0);
  const prevStepRef = useRef(step);
  const prevMissingRef = useRef(missingRequired.length);
  const announcedPurposeRef = useRef('');

  // ----- 위치: 가리키는 칸 높이로 기둥을 따라 움직인다(좁은 화면은 CSS 가 오른쪽 아래에 고정) -----
  const place = useCallback(() => {
    const col = colRef.current;
    const buddy = buddyRef.current;
    if (!col || !buddy || !window.matchMedia?.(POPYBARA_WIDE_QUERY).matches) {
      setOffsetY(0);
      return;
    }
    const colRect = col.getBoundingClientRect();
    let y = 0;
    const target = targetRef.current;
    if (target && document.body.contains(target)) {
      const r = target.getBoundingClientRect();
      y = r.top + r.height / 2 - colRect.top - CHARACTER_ANCHOR_PX;
    }
    const maxY = Math.max(0, colRect.height - buddy.offsetHeight);
    setOffsetY(Math.round(Math.max(0, Math.min(y, maxY))));
  }, []);

  const aim = useCallback((el: Element | null, point: boolean) => {
    targetRef.current = el;
    setPointing(point && !!el);
    place();
  }, [place]);

  useEffect(() => {
    window.addEventListener('scroll', place, { passive: true });
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place);
      window.removeEventListener('resize', place);
    };
  }, [place]);

  useLayoutEffect(() => {
    place();
  }, [messages, collapsed, showHistory, place]);

  useEffect(() => {
    if (msgsRef.current) msgsRef.current.scrollTop = msgsRef.current.scrollHeight;
  }, [messages, typing, showHistory]);

  // 작성 중인 칸(포커스)을 따라간다 — 포피바라 자신 안의 포커스는 무시한다.
  useEffect(() => {
    const onFocus = (e: FocusEvent) => {
      const el = e.target as Element | null;
      if (!el || !(el instanceof Element)) return;
      if (colRef.current?.contains(el) || !el.closest(scopeSelector)) return;
      aim(el.closest(FOCUS_CONTAINER_SELECTOR) ?? el, false);
      setMood((m) => (m === 'warn' ? m : 'look'));
    };
    document.addEventListener('focusin', onFocus);
    return () => document.removeEventListener('focusin', onFocus);
  }, [aim, scopeSelector]);

  // ----- 말하기 -----
  const cheer = useCallback(() => {
    setMood('happy');
    setWaving(true);
    window.setTimeout(() => {
      setWaving(false);
      setMood((m) => (m === 'happy' ? 'idle' : m));
    }, CHEER_DURATION_MS);
  }, []);

  /** 말풍선에 말을 더한다. newTurn 이면 지난 말을 지우고(기록에는 남는다) 새로 시작한다. */
  const say = useCallback((items: NewMessage[], opts: { newTurn?: boolean; mood?: PopybaraMood } = {}) => {
    if (opts.newTurn) {
      turnRef.current += 1;
      setMessages([]);
      setShowHistory(false);
    }
    const turn = turnRef.current;
    const withIds = items.map((m) => {
      seqRef.current += 1;
      return { ...m, id: seqRef.current };
    });
    setTyping(true);
    setMood('think');
    window.setTimeout(() => {
      if (turn !== turnRef.current) return;
      setTyping(false);
      setMessages((prev) => [...prev, ...withIds]);
      setHistory((prev) => [...prev, ...withIds]);
      if (opts.mood === 'happy') cheer();
      else setMood(opts.mood ?? 'idle');
    }, TYPING_DELAY_MS);
  }, [cheer]);

  // ----- (a) 단계 안내: 단계·요청 목적이 바뀌면 새로 안내한다 -----
  useEffect(() => {
    const movedForward = step > prevStepRef.current;
    prevStepRef.current = step;
    const items: NewMessage[] = [{ tone: 'info', text: t(`request.popy.step_intro_${step}` as never) as string }];
    if (requestPurpose) {
      items.push({
        tone: 'info',
        text: lastStep < stepLabels.length
          ? t('request.popy.purpose_scope_short', { purpose: requestPurpose, count: lastStep, last: stepLabels[lastStep - 1] })
          : t('request.popy.purpose_scope_full', { purpose: requestPurpose, count: lastStep }),
      });
    }
    if (step === 1 && missingRequired.length > 0) {
      items.push({ tone: 'warn', text: t('request.popy.missing_required', { fields: missingRequired.join(', ') }) });
    }
    if (step === J_STEP || step === O_STEP) announcedPurposeRef.current = '';
    aim(null, false);
    say(items, { newTurn: true, mood: movedForward ? 'happy' : 'idle' });
  }, [step, lastStep, requestPurpose]); // eslint-disable-line react-hooks/exhaustive-deps

  // STEP1 필수 칸을 다 채운 순간 한 번 알려 준다.
  useEffect(() => {
    const before = prevMissingRef.current;
    prevMissingRef.current = missingRequired.length;
    if (step === 1 && before > 0 && missingRequired.length === 0) {
      say([{ tone: 'ok', text: t('request.popy.required_done') }], { mood: 'happy' });
    }
  }, [missingRequired.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // ----- (d) 요청 목적 변경 예고: J/O 표의 요청 기준으로 계산한 목적이 지금 목적과 달라지면 미리 알린다 -----
  useEffect(() => {
    if (step !== J_STEP && step !== O_STEP) return;
    const mismatch = !!expectedPurpose && !!requestPurpose && expectedPurpose !== requestPurpose;
    const key = mismatch ? expectedPurpose : '';
    if (key === announcedPurposeRef.current) return;
    const wasMismatch = announcedPurposeRef.current !== '';
    announcedPurposeRef.current = key;
    if (mismatch) {
      say([{
        tone: 'warn',
        text: t('request.popy.purpose_will_change', { from: requestPurpose, to: expectedPurpose, step: stepLabels[O_STEP - 1] }),
      }], { mood: 'think' });
    } else if (wasMismatch && expectedPurpose) {
      say([{ tone: 'ok', text: t('request.popy.purpose_matches', { purpose: expectedPurpose }) }], { mood: 'happy' });
    }
  }, [expectedPurpose, requestPurpose, step]); // eslint-disable-line react-hooks/exhaustive-deps

  // ----- (e) 오류 칸 가리키기: 의뢰서 화면이 첫 오류 칸으로 스크롤한 뒤 그 칸 높이로 가서 가리킨다 -----
  useEffect(() => {
    if (!errorEvent) return;
    setCollapsed(false);
    const shown = errorEvent.messages.slice(0, MAX_ERROR_LINES);
    const rest = errorEvent.messages.length - shown.length;
    const lines = shown.map((m, i) => `${i + 1}. ${m}`).join('\n');
    const goToError = () => {
      const el = document.querySelector(errorTargetSelector);
      const box = el?.closest('[data-error-box], .form-group') ?? el;
      if (!box) return;
      box.scrollIntoView({ behavior: 'smooth', block: 'center' });
      aim(box, true);
      setMood('warn');
    };
    say([{
      tone: 'err',
      text: `${t('request.popy.errors_head', { count: errorEvent.messages.length })}\n${lines}`
        + (rest > 0 ? `\n${t('request.popy.errors_more', { count: rest })}` : ''),
      actions: [{ label: t('request.popy.go_to_error'), onClick: goToError }],
    }], { newTurn: true, mood: 'warn' });
    const timer = window.setTimeout(() => {
      const el = document.querySelector(errorTargetSelector);
      aim(el?.closest('[data-error-box], .form-group') ?? el, true);
    }, ERROR_TARGET_LOOKUP_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [errorEvent?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // ----- (g) 자유 질문: 가이드 글을 근거로 사내 LLM 이 답한다. LLM 미설정·실패면 찾은 가이드 목록만 보여 준다 -----
  // claude 수정 (2026-12-10): 가이드 직접 검색(guidesAPI.list) → 백엔드 popybara/ask(가이드 근거 + LLM)로 교체
  const ask = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = question.trim();
    if (!q) return;
    setQuestion('');
    turnRef.current += 1;
    const turn = turnRef.current;
    seqRef.current += 1;
    const mine: PopyMessage = { id: seqRef.current, tone: 'me', text: q };
    setShowHistory(false);
    setMessages([mine]);
    setHistory((prev) => [...prev, mine]);
    setTyping(true);
    setMood('think');
    let reply: NewMessage;
    try {
      const res = await popybaraAPI.ask({
        question: q, step_label: stepLabels[step - 1] ?? '', request_purpose: requestPurpose,
      });
      const hits: GuideHit[] = res.data.guides.map((g) => ({
        id: g.id, title: g.title, snippet: g.snippet, featureKey: g.feature_key,
      }));
      if (res.data.answer) {
        reply = { tone: 'info', text: res.data.answer, guides: hits, ai: true };
      } else {
        reply = hits.length > 0
          ? { tone: 'info', text: t('request.popy.guide_found', { count: hits.length }), guides: hits }
          : { tone: 'info', text: t('request.popy.guide_not_found') };
      }
    } catch {
      reply = { tone: 'err', text: t('request.popy.guide_error') };
    }
    if (turn !== turnRef.current) return;
    seqRef.current += 1;
    const answer = { ...reply, id: seqRef.current };
    setTyping(false);
    setMessages((prev) => [...prev, answer]);
    setHistory((prev) => [...prev, answer]);
    setMood(reply.tone === 'err' ? 'warn' : 'idle');
  };

  const onCharacterClick = () => {
    if (collapsed) setCollapsed(false);
    else cheer();
  };

  const renderRoute = () => {
    if (!requestPurpose) return <span className="popy-route-hint">{t('request.popy.route_pick_purpose')}</span>;
    if (route.error) return <span className="popy-route-hint">{t('request.popy.route_error')}</span>;
    if (!route.zones) return <span className="popy-route-hint">{t('common.loading')}</span>;
    return (
      <>
        {route.zones.map((zone, i) => (
          // 구역은 순서가 곧 식별자라 index 를 key 로 쓴다.
          // eslint-disable-next-line react/no-array-index-key
          <span key={i} className="popy-zone">
            <span className="popy-zone-label">{t('request.popy.zone_label', { n: i + 1 })}</span>
            {zone.length > 0
              ? zone.map((agent) => (
                <span key={agent} className="popy-pill" title={t(`approval.agent_${agent}` as never) as string}>{agent}</span>
              ))
              : <span className="popy-pill none">{t('request.popy.zone_none')}</span>}
          </span>
        ))}
        {route.loading && <span className="popy-route-hint">{t('common.loading')}</span>}
      </>
    );
  };

  const list = showHistory ? history : messages;

  return (
    <aside ref={colRef} className={`popy-col${collapsed ? ' mini' : ''}`} aria-label={t('request.popy.name')}>
      <div ref={buddyRef} className="popy-buddy" style={{ transform: `translateY(${offsetY}px)` }}>
        <button type="button" className="popy-char" onClick={onCharacterClick} aria-label={t('request.popy.toggle_bubble')}>
          <PopybaraCharacter mood={mood} pointing={pointing} talking={typing} waving={waving} />
          <span className="popy-name">{t('request.popy.name')}</span>
        </button>
        <div className="popy-bubble">
          <div className="popy-head">
            <span className="popy-sp" />
            <button type="button" onClick={() => setShowHistory((v) => !v)}>
              {showHistory ? t('request.popy.now') : t('request.popy.history')}
            </button>
            <button type="button" onClick={() => setCollapsed(true)}>{t('request.popy.collapse')}</button>
            <button type="button" onClick={onHide}>{t('request.popy.hide')}</button>
          </div>
          <div className="popy-route">
            <span className="popy-route-title">{t('request.popy.route_title')}</span>
            {renderRoute()}
          </div>
          <div ref={msgsRef} className={`popy-msgs${showHistory ? ' hist' : ''}`} aria-live="polite">
            {list.map((m) => (
              <div key={m.id} className={`popy-mb ${m.tone}`}>
                {m.ai && <span className="popy-ai-tag">{t('request.popy.ai_answer')}</span>}
                {m.text}
                {m.ai && m.guides && m.guides.length > 0 && <div className="popy-sources">{t('request.popy.sources')}</div>}
                {m.guides && (
                  <ul className="popy-guides">
                    {m.guides.map((g) => (
                      <li key={g.id}>
                        <b>{g.title}</b>
                        {g.snippet && !m.ai && <span className="popy-snippet">{g.snippet}</span>}
                        {g.featureKey ? (
                          <button type="button" onClick={() => onOpenFeatureGuide(g.featureKey as GuideFeatureKey, g.title)}>
                            {t('request.popy.open_guide')}
                          </button>
                        ) : (
                          <a href={GUIDE_PAGE_PATH} target="_blank" rel="noopener noreferrer">{t('request.popy.open_guide_page')}</a>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {m.actions && !showHistory && (
                  <div className="popy-acts">
                    {m.actions.map((a) => <button key={a.label} type="button" onClick={a.onClick}>{a.label}</button>)}
                  </div>
                )}
              </div>
            ))}
            {typing && !showHistory && <div className="popy-mb info"><span className="popy-dots"><i /><i /><i /></span></div>}
            {list.length === 0 && !typing && <div className="popy-mb event">{t('request.popy.history_empty')}</div>}
          </div>
          <form className="popy-ask" onSubmit={ask}>
            <input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder={t('request.popy.ask_placeholder')}
              aria-label={t('request.popy.ask_placeholder')}
              autoComplete="off"
            />
            <button type="submit" className="btn btn-primary" aria-label={t('request.popy.ask_send')}>↑</button>
          </form>
        </div>
      </div>
    </aside>
  );
};

export default Popybara;

// claude 수정 (2026-12-10): 숨긴 포피바라를 다시 부르는 작은 버튼(오른쪽 아래)
export const PopybaraRecallButton: React.FC<{ onShow: () => void }> = ({ onShow }) => {
  const { t } = useTranslation();
  return (
    <button type="button" className="popy-recall" onClick={onShow}>
      {t('request.popy.show')}
    </button>
  );
};

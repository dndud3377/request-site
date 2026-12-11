// claude 수정 (2026-12-10): 의뢰서 작성 도우미 '포피바라' 신설 — 단계 안내·결재 경로 미리보기·요청 목적 변경 예고·오류 칸 가리키기·가이드 질문
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { popybaraAPI } from '../../api/client';
import { useAuth } from '../../contexts/AuthContext';
import { GuideFeatureKey, PopybaraAskParams, PopybaraAskResponse, PopybaraChatTurn, PopybaraJobStatus } from '../../types';
import PopybaraCharacter from './PopybaraCharacter';
import {
  PopybaraRequestContext,
  usePopybaraApprovalDocState,
  usePopybaraControl,
  usePopybaraRequestState,
} from './PopybaraProvider';
import { usePopybaraDrag } from './usePopybaraDrag';
import {
  CHEER_DURATION_MS,
  GUIDE_PAGE_PATH,
  MS_PER_SECOND,
  POPYBARA_GREETED_STORAGE_KEY_PREFIX,
  POPYBARA_HOME_ANCHOR_GAP_PX,
  POPYBARA_HOME_ANCHOR_SELECTOR,
  POPYBARA_JOB_POLL_MS,
  POPYBARA_DEFAULT_PAGE,
  POPYBARA_PAGE_BY_PATH,
  PopybaraMood,
  PopybaraPageKey,
  PopybaraTone,
  TYPING_DELAY_MS,
} from './constants';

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
  // claude 수정 (2026-12-11): 'AI 답변' 한 가지 표시(ai) → 누가 답했는지(X 에이전트 / 사내 LLM) 구분
  /** AI 가 만든 답이면 답한 쪽 — 'agent'(X 에이전트) / 'llm'(사내 LLM). 머리에 출처 배지를 단다. */
  source?: 'agent' | 'llm';
}

type NewMessage = Omit<PopyMessage, 'id'>;

// claude 수정 (2026-12-10): 앱 전역 위젯으로 바꿈 — 지금 화면(pageKey)과, 의뢰서 화면일 때만 들어오는 의뢰서 정보(request)를 받는다
interface Props {
  pageKey: PopybaraPageKey;
  /** 의뢰서 작성 화면 정보. 다른 화면에서는 null(단계 안내·결재 경로 미리보기·오류 안내를 하지 않는다). */
  request: PopybaraRequestContext | null;
  // claude 수정 (2026-12-11): 결재 현황 상세 창에 열어 둔 의뢰서 id — 질문할 때 함께 보내 결재 상태를 근거로 답하게 한다
  /** 결재 현황에서 열어 둔 의뢰서 id. 없으면 null. */
  approvalDocId: number | null;
  onHide: () => void;
  // claude 수정 (2026-12-11): 홈 첫 인사에 쓸 로그인 사용자 — 없으면 인사하지 않는다(화면 소개만 한다)
  /** 홈에서 하루 한 번 이름을 불러 인사할 사용자. 없으면 인사하지 않는다. */
  greetUser?: PopybaraGreetUser;
}

/** 홈 인사에 쓰는 로그인 사용자 정보. */
export interface PopybaraGreetUser {
  id: number;
  name: string;
}

const J_STEP = 3;
const O_STEP = 4;
const MAX_ERROR_LINES = 5;
const ERROR_BOX_SELECTOR = '[data-error-box], .form-group';
const DATE_PART_LENGTH = 2;

// claude 수정 (2026-12-11): 홈 첫 인사 — 오늘(브라우저 기준 날짜) 이 사용자에게 인사했는지 localStorage 로 기억한다
/** 브라우저 기준 오늘 날짜(YYYY-MM-DD). */
function todayKey(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(DATE_PART_LENGTH, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** 오늘 이미 인사했는지. 저장소를 읽을 수 없으면 인사하지 않은 것으로 본다. */
function greetedToday(userId: number): boolean {
  try {
    return localStorage.getItem(`${POPYBARA_GREETED_STORAGE_KEY_PREFIX}${userId}`) === todayKey();
  } catch {
    return false;
  }
}

/** 오늘 인사했다고 기록한다. 저장소를 쓸 수 없는 환경에서는 기록하지 않는다. */
function markGreeted(userId: number): void {
  try {
    localStorage.setItem(`${POPYBARA_GREETED_STORAGE_KEY_PREFIX}${userId}`, todayKey());
  } catch {
    // 사생활 보호 모드 등 — 기록하지 못해도 인사 자체에는 지장이 없다.
  }
}

// claude 수정 (2026-12-10): 칸 따라가기(포커스·오류 칸 높이로 오르내리기)·팔로 가리키기를 없애고, 캐릭터를 끌어 옮기게 한다. 화면이 바뀌면 화면별 인사말을 한다
const Popybara: React.FC<Props> = ({ pageKey, request, approvalDocId, onHide, greetUser }) => {
  const { t } = useTranslation();
  const [messages, setMessages] = useState<PopyMessage[]>([]);
  const [history, setHistory] = useState<PopyMessage[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [collapsed, setCollapsed] = useState(true);
  const [typing, setTyping] = useState(false);
  const [mood, setMood] = useState<PopybaraMood>('idle');
  const [waving, setWaving] = useState(false);
  const [question, setQuestion] = useState('');
  /** X 에이전트가 분석 중일 때 지난 시간(초). null 이면 기다리는 작업이 없다. */
  const [agentWaitSec, setAgentWaitSec] = useState<number | null>(null);

  const buddyRef = useRef<HTMLElement>(null);
  const msgsRef = useRef<HTMLDivElement>(null);
  const turnRef = useRef(0);
  const seqRef = useRef(0);
  /** 기다리는 X 작업 id 와 그 질문(LLM 으로 바꿔 물을 때 다시 쓴다)·폴링 타이머. */
  const jobRef = useRef<string | null>(null);
  const jobParamsRef = useRef<PopybaraAskParams | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  // claude 수정 (2026-12-11): 이번 채팅의 질문·답 기록 — 질문마다 통째로 보내 앞 대화를 이어서 답하게 한다. [새 채팅]·위젯이 사라지면 비운다
  const chatRef = useRef<PopybaraChatTurn[]>([]);
  const step = request?.step ?? 0;
  const lastStep = request?.lastStep ?? 0;
  const stepLabels = request?.stepLabels ?? [];
  const requestPurpose = request?.requestPurpose ?? '';
  const missingRequired = request?.missingRequired ?? [];
  const missingCount = missingRequired.length;
  const expectedPurpose = request?.expectedPurpose ?? '';
  const errorEvent = request?.errorEvent ?? null;
  const prevStepRef = useRef(step);
  const prevMissingRef = useRef(missingCount);
  const announcedPurposeRef = useRef('');
  /** 이번 홈 방문에 인사하기로 했는지. 홈을 떠나면 false 로 돌린다. */
  const greetingHomeRef = useRef(false);

  const drag = usePopybaraDrag(buddyRef);
  const { keepInView, placeAt } = drag;

  // 말풍선을 펼치거나 말이 늘어 커졌을 때, 옮겨 둔 자리에서 화면 밖으로 나가지 않게 한다.
  useLayoutEffect(() => {
    keepInView();
  }, [messages, typing, collapsed, showHistory, request?.route, agentWaitSec, keepInView]);

  useEffect(() => {
    if (msgsRef.current) msgsRef.current.scrollTop = msgsRef.current.scrollHeight;
  }, [messages, typing, showHistory, agentWaitSec]);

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

  // ----- 화면별 인사말: 의뢰서 화면이 아닌 곳으로 옮기면 그 화면에서 할 수 있는 일을 알려 준다 -----
  // claude 수정 (2026-12-11): 그날 처음 홈에 오면 '제품 소개 지도' 제목 오른쪽에 나타나 말풍선을 펼치고 이름을 불러 인사(손 흔들기·웃음)만 한다 — 하루 한 번.
  // 홈 소개는 인사하는 날에는 말하지 않는다. 제목을 못 찾으면 원래 자리(오른쪽 아래)에서 인사한다.
  // 이번 홈 방문에 인사하기로 한 것을 ref 로 기억해, 개발 모드(StrictMode)에서 effect 가 두 번 돌아도 인사가 소개로 덮이지 않게 한다
  useEffect(() => {
    if (pageKey !== 'home') greetingHomeRef.current = false;
    if (pageKey === 'request') return;
    const intro: NewMessage = { tone: 'info', text: t(`request.popy.page_intro_${pageKey}` as never) as string };
    if (pageKey === 'home' && greetUser && (greetingHomeRef.current || !greetedToday(greetUser.id))) {
      greetingHomeRef.current = true;
      markGreeted(greetUser.id);
      setCollapsed(false);
      const anchor = document.querySelector(POPYBARA_HOME_ANCHOR_SELECTOR)?.getBoundingClientRect();
      if (anchor) placeAt(anchor.right + POPYBARA_HOME_ANCHOR_GAP_PX, anchor.top);
      const greeting = greetUser.name
        ? t('request.popy.home_greeting', { name: greetUser.name })
        : t('request.popy.home_greeting_no_name');
      say([{ tone: 'info', text: greeting }], { newTurn: true, mood: 'happy' });
      return;
    }
    say([intro], { newTurn: true });
  }, [pageKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // ----- (a) 단계 안내: 의뢰서 화면에서 단계·요청 목적이 바뀌면 새로 안내한다 -----
  useEffect(() => {
    const prev = prevStepRef.current;
    prevStepRef.current = step;
    if (!step) return;
    const movedForward = prev > 0 && step > prev;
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
    say(items, { newTurn: true, mood: movedForward ? 'happy' : 'idle' });
  }, [step, lastStep, requestPurpose]); // eslint-disable-line react-hooks/exhaustive-deps

  // STEP1 필수 칸을 다 채운 순간 한 번 알려 준다.
  useEffect(() => {
    const before = prevMissingRef.current;
    prevMissingRef.current = missingCount;
    if (step === 1 && before > 0 && missingCount === 0) {
      say([{ tone: 'ok', text: t('request.popy.required_done') }], { mood: 'happy' });
    }
  }, [missingCount]); // eslint-disable-line react-hooks/exhaustive-deps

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

  // ----- (e) 오류 안내: 말풍선을 펼쳐 오류 목록을 보여 주고, 버튼으로 첫 오류 칸까지 스크롤한다 -----
  useEffect(() => {
    if (!errorEvent || !request) return;
    setCollapsed(false);
    const { errorTargetSelector } = request;
    const shown = errorEvent.messages.slice(0, MAX_ERROR_LINES);
    const rest = errorEvent.messages.length - shown.length;
    const lines = shown.map((m, i) => `${i + 1}. ${m}`).join('\n');
    const goToError = () => {
      const el = document.querySelector(errorTargetSelector);
      const box = el?.closest(ERROR_BOX_SELECTOR) ?? el;
      if (!box) return;
      box.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setMood('warn');
    };
    say([{
      tone: 'err',
      text: `${t('request.popy.errors_head', { count: errorEvent.messages.length })}\n${lines}`
        + (rest > 0 ? `\n${t('request.popy.errors_more', { count: rest })}` : ''),
      actions: [{ label: t('request.popy.go_to_error'), onClick: goToError }],
    }], { newTurn: true, mood: 'warn' });
  }, [errorEvent?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // ----- (g) 자유 질문: X 에이전트가 먼저 분석하고, X 가 응답하지 않거나 사용자가 그만 기다리면 사내 LLM 이 답한다 -----
  // claude 수정 (2026-12-11): X 에이전트 접수 → 폴링(분석 중 표시·LLM 으로 바꾸기 버튼) → 실패·중단 시 LLM(skip_agent) 으로 다시 묻는다
  /** 기다리는 X 작업을 내려놓는다. cancel 이면 X 에 중단을 알린다(실패해도 화면은 신경 쓰지 않는다). */
  const stopAgentJob = (cancel: boolean) => {
    if (pollTimerRef.current !== null) window.clearTimeout(pollTimerRef.current);
    pollTimerRef.current = null;
    const job = jobRef.current;
    jobRef.current = null;
    jobParamsRef.current = null;
    setAgentWaitSec(null);
    if (cancel && job) popybaraAPI.cancel(job).catch(() => undefined);
  };

  // 위젯이 사라지면 기다리던 X 작업을 멈춘다.
  useEffect(() => () => {
    if (pollTimerRef.current !== null) window.clearTimeout(pollTimerRef.current);
    if (jobRef.current) popybaraAPI.cancel(jobRef.current).catch(() => undefined);
  }, []);

  /** 이번 질문(turn)에 대한 말을 더한다. 그새 다른 대화가 시작됐으면 버린다. */
  const appendReply = (turn: number, reply: NewMessage, done = true) => {
    if (turn !== turnRef.current) return;
    seqRef.current += 1;
    const item = { ...reply, id: seqRef.current };
    // claude 수정 (2026-12-11): 질문에 대한 답(안내 tone)은 채팅 기록에 남긴다 — 오류·진행 안내는 남기지 않는다
    if (done && reply.tone === 'info') chatRef.current.push({ role: 'assistant', content: reply.text });
    if (done) setTyping(false);
    setMessages((prev) => [...prev, item]);
    setHistory((prev) => [...prev, item]);
    if (done) setMood(reply.tone === 'err' ? 'warn' : 'idle');
  };

  const llmReply = (data: PopybaraAskResponse): NewMessage => {
    if (data.mode === 'agent') return { tone: 'err', text: t('request.popy.guide_error') };
    const hits: GuideHit[] = data.guides.map((g) => ({
      id: g.id, title: g.title, snippet: g.snippet, featureKey: g.feature_key,
    }));
    // claude 수정 (2026-12-11): 근거 가이드 없이도 LLM 이 답하므로, 가이드가 없으면 목록 자리를 그리지 않는다
    if (data.answer) return { tone: 'info', text: data.answer, guides: hits.length > 0 ? hits : undefined, source: 'llm' };
    return hits.length > 0
      ? { tone: 'info', text: t('request.popy.guide_found', { count: hits.length }), guides: hits }
      : { tone: 'info', text: t('request.popy.guide_not_found') };
  };

  /** X 를 건너뛰고 사내 LLM 으로 묻는다. */
  const askLlm = async (turn: number, params: PopybaraAskParams) => {
    setTyping(true);
    setMood('think');
    let reply: NewMessage;
    let trimmed = false;
    try {
      const res = await popybaraAPI.ask({ ...params, skip_agent: true });
      reply = llmReply(res.data);
      trimmed = res.data.mode === 'llm' && res.data.history_trimmed;
    } catch {
      reply = { tone: 'err', text: t('request.popy.guide_error') };
    }
    appendReply(turn, reply);
    if (trimmed) appendReply(turn, { tone: 'event', text: t('request.popy.chat_trimmed') }, false);
  };

  /** X 작업 결과를 POPYBARA_JOB_POLL_MS 마다 확인한다. 조회가 실패하면 X 가 응답하지 않는 것으로 보고 LLM 으로 넘긴다. */
  const pollAgent = (turn: number, job: string, params: PopybaraAskParams, startedAt: number) => {
    pollTimerRef.current = window.setTimeout(async () => {
      if (jobRef.current !== job) return;
      if (turn !== turnRef.current) {
        stopAgentJob(true);
        return;
      }
      let next: PopybaraJobStatus;
      let failed = false;
      try {
        next = (await popybaraAPI.job(job)).data;
      } catch {
        next = { status: 'fallback' };
        failed = true;
      }
      if (jobRef.current !== job) return;
      if (turn !== turnRef.current) {
        stopAgentJob(true);
        return;
      }
      if (next.status === 'running') {
        setAgentWaitSec(Math.floor((Date.now() - startedAt) / MS_PER_SECOND));
        pollAgent(turn, job, params, startedAt);
        return;
      }
      // done·fallback 이면 서버가 이미 X 세션을 정리했다. 조회 자체가 실패했을 때만 중단을 알린다.
      stopAgentJob(failed);
      if (next.status === 'done') {
        appendReply(turn, { tone: 'info', text: next.answer, source: 'agent' });
        return;
      }
      appendReply(turn, { tone: 'event', text: t('request.popy.agent_fallback') }, false);
      await askLlm(turn, params);
    }, POPYBARA_JOB_POLL_MS);
  };

  /** 사용자가 그만 기다리기로 했다 — X 분석을 멈추고 LLM 으로 묻는다. */
  const switchToLlm = () => {
    const params = jobParamsRef.current;
    if (!params) return;
    stopAgentJob(true);
    askLlm(turnRef.current, params).catch(() => undefined);
  };

  const ask = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = question.trim();
    if (!q) return;
    setQuestion('');
    stopAgentJob(true);
    turnRef.current += 1;
    const turn = turnRef.current;
    seqRef.current += 1;
    const mine: PopyMessage = { id: seqRef.current, tone: 'me', text: q };
    setShowHistory(false);
    setMessages([mine]);
    setHistory((prev) => [...prev, mine]);
    setTyping(true);
    setMood('think');
    // claude 수정 (2026-12-11): 이번 채팅 기록·의뢰서 화면 최근 오류·열어 둔 의뢰서를 함께 보내고, 질문을 채팅 기록에 남긴다
    const errorMessages = request?.errorEvent?.messages ?? [];
    const params: PopybaraAskParams = {
      question: q,
      step_label: request ? (stepLabels[step - 1] ?? '') : (t(`nav.${pageKey}` as never) as string),
      request_purpose: requestPurpose,
      history: [...chatRef.current],
      ...(errorMessages.length > 0 ? { error_messages: errorMessages } : {}),
      ...(approvalDocId !== null ? { document_id: approvalDocId } : {}),
    };
    chatRef.current.push({ role: 'user', content: q });
    try {
      const res = await popybaraAPI.ask(params);
      if (res.data.mode === 'agent') {
        if (turn !== turnRef.current) {
          popybaraAPI.cancel(res.data.job).catch(() => undefined);
          return;
        }
        setTyping(false);
        jobRef.current = res.data.job;
        jobParamsRef.current = params;
        setAgentWaitSec(0);
        pollAgent(turn, res.data.job, params, Date.now());
        return;
      }
      appendReply(turn, llmReply(res.data));
      if (res.data.history_trimmed) appendReply(turn, { tone: 'event', text: t('request.popy.chat_trimmed') }, false);
    } catch {
      appendReply(turn, { tone: 'err', text: t('request.popy.guide_error') });
    }
  };

  // claude 수정 (2026-12-11): [새 채팅] — 기다리던 답·채팅 기록·말풍선 기록을 모두 지우고 처음부터 시작한다
  const startNewChat = () => {
    stopAgentJob(true);
    turnRef.current += 1;
    chatRef.current = [];
    seqRef.current += 1;
    const notice: PopyMessage = { id: seqRef.current, tone: 'event', text: t('request.popy.new_chat_started') };
    setQuestion('');
    setTyping(false);
    setShowHistory(false);
    setMessages([notice]);
    setHistory([notice]);
    setMood('idle');
  };

  const onCharacterClick = () => {
    // 끌어서 옮긴 직후의 클릭은 무시한다(옮기려던 것이지 펼치려던 게 아니다).
    if (drag.consumeDrag()) return;
    if (collapsed) setCollapsed(false);
    else cheer();
  };

  const renderRoute = (route: PopybaraRequestContext['route']) => {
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

  const positionStyle: React.CSSProperties | undefined = drag.position
    ? { left: drag.position.x, top: drag.position.y, right: 'auto', bottom: 'auto' }
    : undefined;

  return (
    <aside
      ref={buddyRef}
      className={`popy-buddy${collapsed ? ' mini' : ''}${drag.dragging ? ' dragging' : ''}`}
      style={positionStyle}
      aria-label={t('request.popy.name')}
    >
      <button
        type="button"
        className="popy-char"
        onClick={onCharacterClick}
        {...drag.handlers}
        aria-label={t('request.popy.toggle_bubble')}
        title={t('request.popy.drag_hint')}
      >
        <PopybaraCharacter mood={mood} talking={typing} waving={waving} />
        <span className="popy-name">{t('request.popy.name')}</span>
      </button>
      <div className="popy-bubble">
        <div className="popy-head">
          <span className="popy-sp" />
          {/* claude 수정 (2026-12-11): 새 채팅 버튼 */}
          <button type="button" onClick={startNewChat}>{t('request.popy.new_chat')}</button>
          <button type="button" onClick={() => setShowHistory((v) => !v)}>
            {showHistory ? t('request.popy.now') : t('request.popy.history')}
          </button>
          <button type="button" onClick={() => setCollapsed(true)}>{t('request.popy.collapse')}</button>
          <button type="button" onClick={onHide}>{t('request.popy.hide')}</button>
        </div>
        {request && (
          <div className="popy-route">
            <span className="popy-route-title">{t('request.popy.route_title')}</span>
            {renderRoute(request.route)}
          </div>
        )}
        <div ref={msgsRef} className={`popy-msgs${showHistory ? ' hist' : ''}`} aria-live="polite">
          {list.map((m) => (
            <div key={m.id} className={`popy-mb ${m.tone}`}>
              {m.source && <span className={`popy-ai-tag ${m.source}`}>{t(`request.popy.source_${m.source}` as never)}</span>}
              {m.text}
              {m.source && m.guides && m.guides.length > 0 && <div className="popy-sources">{t('request.popy.sources')}</div>}
              {m.guides && (
                <ul className="popy-guides">
                  {m.guides.map((g) => (
                    <li key={g.id}>
                      <b>{g.title}</b>
                      {g.snippet && !m.source && <span className="popy-snippet">{g.snippet}</span>}
                      {g.featureKey && request ? (
                        <button type="button" onClick={() => request.onOpenFeatureGuide(g.featureKey as GuideFeatureKey, g.title)}>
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
          {/* claude 수정 (2026-12-11): X 에이전트 분석 중 — 지난 시간과 'LLM 으로 바로 답받기' 버튼 */}
          {agentWaitSec !== null && !showHistory && (
            <div className="popy-mb info popy-analyzing" role="status">
              <span className="popy-dots"><i /><i /><i /></span>
              {t('request.popy.agent_analyzing', { seconds: agentWaitSec })}
              <div className="popy-acts">
                <button type="button" onClick={switchToLlm}>{t('request.popy.agent_switch_to_llm')}</button>
              </div>
            </div>
          )}
          {list.length === 0 && !typing && agentWaitSec === null && <div className="popy-mb event">{t('request.popy.history_empty')}</div>}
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

// claude 수정 (2026-12-11): 앱 전역에 한 번 두는 포피바라 자리 — 지금 경로로 화면을 정하고, 숨겼으면 부르기 버튼을 보인다. 결재 현황에서 열어 둔 의뢰서 id 와 홈 인사용 로그인 사용자도 넘긴다
export const PopybaraHost: React.FC = () => {
  const { pathname } = useLocation();
  const { currentUser } = useAuth();
  const { hidden, setHidden } = usePopybaraControl();
  const request = usePopybaraRequestState();
  const approvalDocId = usePopybaraApprovalDocState();
  const pageKey = POPYBARA_PAGE_BY_PATH[pathname] ?? POPYBARA_DEFAULT_PAGE;
  if (hidden) return <PopybaraRecallButton onShow={() => setHidden(false)} />;
  return (
    <Popybara
      pageKey={pageKey}
      request={pageKey === 'request' ? request : null}
      approvalDocId={approvalDocId}
      onHide={() => setHidden(true)}
      greetUser={{ id: currentUser.id, name: currentUser.name }}
    />
  );
};

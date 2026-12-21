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
import { PopybaraFormTarget } from './formSnapshot';
import { usePopybaraDrag } from './usePopybaraDrag';
import { usePopybaraResize } from './usePopybaraResize';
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
  POPYBARA_REVIEW_REQUEST_PATTERN,
  POPYBARA_SLOW_NOTICE_MS,
  POPYBARA_TARGET_REF_PATTERN,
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
  // claude 수정 (2026-12-13): 답에 나온 [#번호] → 의뢰서 칸·행. 있으면 [#번호]를 그 칸으로 가는 버튼으로 그린다
  /** 질문할 때 보낸 의뢰서 글의 번호 → 화면 위치. */
  targets?: Record<number, PopybaraFormTarget>;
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
  // claude 수정 (2026-12-11): [대화 기록] 보기를 없애고 대화를 쌓아 스크롤로 본다. 질문 대기(waiting)·오래 걸림 안내(slow)·답변 방식 선택을 더했다
  const [messages, setMessages] = useState<PopyMessage[]>([]);
  const [collapsed, setCollapsed] = useState(true);
  /** 말풍선 '입력 중' 표시(포피바라가 안내를 말하는 짧은 순간). */
  const [typing, setTyping] = useState(false);
  /** 질문의 답을 기다리는 중. */
  const [waiting, setWaiting] = useState(false);
  /** 답을 POPYBARA_SLOW_NOTICE_MS 넘게 기다리는 중 — 사과 안내를 띄운다. */
  const [slow, setSlow] = useState(false);
  const [mood, setMood] = useState<PopybaraMood>('idle');
  const [waving, setWaving] = useState(false);
  const [question, setQuestion] = useState('');
  /** X 에이전트가 분석 중일 때 지난 시간(초). null 이면 기다리는 작업이 없다. */
  const [agentWaitSec, setAgentWaitSec] = useState<number | null>(null);

  const buddyRef = useRef<HTMLElement>(null);
  const msgsRef = useRef<HTMLDivElement>(null);
  const turnRef = useRef(0);
  const seqRef = useRef(0);
  /** 기다리는 X 작업 id·폴링 타이머. */
  const jobRef = useRef<string | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  /** 오래 걸림 안내 타이머. */
  const slowTimerRef = useRef<number | null>(null);
  /** [새 채팅]마다 늘어난다 — 그 전에 예약된 안내는 버린다. */
  const chatEpochRef = useRef(0);
  // claude 수정 (2026-12-11): 이번 채팅의 질문·답 기록 — 질문마다 통째로 보내 앞 대화를 이어서 답하게 한다. [새 채팅]·위젯이 사라지면 비운다
  const chatRef = useRef<PopybaraChatTurn[]>([]);
  const step = request?.step ?? 0;
  const lastStep = request?.lastStep ?? 0;
  const stepLabels = request?.stepLabels ?? [];
  const requestPurpose = request?.requestPurpose ?? '';
  const missingCount = request?.missingRequired.length ?? 0;
  const expectedPurpose = request?.expectedPurpose ?? '';
  const errorEvent = request?.errorEvent ?? null;
  const prevStepRef = useRef(step);
  const prevMissingRef = useRef(missingCount);
  const announcedPurposeRef = useRef('');
  // claude 수정 (2026-12-13): 화면·단계 안내를 없애(사용자 결정) 홈 첫 인사와 마지막 단계 검토 권유만 거른다.
  // 개발 모드(StrictMode)에서 effect 가 두 번 돌아도 같은 말이 두 번 쌓이지 않게 마지막으로 본 화면·권유한 단계를 기억한다.
  /** 마지막으로 본 화면. */
  const lastPageRef = useRef<PopybaraPageKey | null>(null);
  /** 검토를 권유한 '단계|마지막 단계'. 마지막 단계를 떠나면 비워 다시 오면 또 권유한다. */
  const reviewInviteKeyRef = useRef('');
  /** 가장 최근 렌더의 질문 보내기 함수 — 예전에 쌓인 말풍선 버튼(검토 맡기기)이 최신 화면 값으로 묻게 한다. */
  const sendQuestionRef = useRef<(q: string, review: boolean) => void>(() => undefined);

  const drag = usePopybaraDrag(buddyRef);
  const { keepInView, placeAt } = drag;
  const resize = usePopybaraResize(buddyRef, msgsRef);
  /** 홈 첫 인사 때 채팅창 왼쪽 위를 놓을 자리 — 말풍선이 펼쳐진 크기를 잰 뒤 포피바라 자리를 정한다. */
  const pendingPlaceRef = useRef<{ x: number; y: number } | null>(null);

  // claude 수정 (2026-12-14): 홈 첫 인사 자리는 펼쳐진 채팅창 크기로 포피바라 자리를 정한다(그 뒤로는 포피바라가 기준 — 접고 펼쳐도 움직이지 않는다)
  // 말풍선을 펼치거나 말이 늘어 커졌을 때, 옮겨 둔 자리에서 화면 밖으로 나가지 않게 한다.
  useLayoutEffect(() => {
    const target = pendingPlaceRef.current;
    if (target && !collapsed) {
      pendingPlaceRef.current = null;
      placeAt(target.x, target.y);
      return;
    }
    keepInView();
  }, [messages, typing, waiting, slow, collapsed, request?.route, agentWaitSec, resize.size, keepInView, placeAt]);

  useEffect(() => {
    if (msgsRef.current) msgsRef.current.scrollTop = msgsRef.current.scrollHeight;
  }, [messages, typing, waiting, slow, agentWaitSec]);

  // ----- 말하기 -----
  const cheer = useCallback(() => {
    setMood('happy');
    setWaving(true);
    window.setTimeout(() => {
      setWaving(false);
      setMood((m) => (m === 'happy' ? 'idle' : m));
    }, CHEER_DURATION_MS);
  }, []);

  // claude 수정 (2026-12-11): 지난 말을 지우지 않고 아래에 쌓는다(스크롤로 본다). [새 채팅]을 누르면 예약된 말은 버린다
  /** 말풍선 아래에 말을 더한다. */
  const say = useCallback((items: NewMessage[], opts: { mood?: PopybaraMood } = {}) => {
    const epoch = chatEpochRef.current;
    const withIds = items.map((m) => {
      seqRef.current += 1;
      return { ...m, id: seqRef.current };
    });
    setTyping(true);
    setMood('think');
    window.setTimeout(() => {
      if (epoch !== chatEpochRef.current) return;
      setTyping(false);
      setMessages((prev) => [...prev, ...withIds]);
      if (opts.mood === 'happy') cheer();
      else setMood(opts.mood ?? 'idle');
    }, TYPING_DELAY_MS);
  }, [cheer]);

  // ----- 홈 첫 인사: 그날 처음 홈에 오면 '제품 소개 지도' 제목 오른쪽에 나타나 이름을 불러 인사한다(하루 한 번) -----
  // claude 수정 (2026-12-14): 펼친 채팅창 크기를 잰 뒤 채팅창 왼쪽 위가 제목 옆에 오도록 포피바라 자리를 정하고(pendingPlaceRef), 이름 인사 뒤 끌어 옮기기·크기 조절 안내를 한다.
  // 화면을 옮길 때마다 하던 화면 소개(page_intro_*)는 없앴다(2026-12-13 사용자 결정) — 홈 첫 인사만 남긴다.
  // 제목을 못 찾으면 원래 자리(오른쪽 아래)에서 인사한다. 같은 화면에 대해 두 번 돌면(개발 모드 StrictMode) 두 번째는 거른다.
  useEffect(() => {
    if (lastPageRef.current === pageKey) return;
    lastPageRef.current = pageKey;
    if (pageKey !== 'home' || !greetUser || greetedToday(greetUser.id)) return;
    markGreeted(greetUser.id);
    setCollapsed(false);
    const anchor = document.querySelector(POPYBARA_HOME_ANCHOR_SELECTOR)?.getBoundingClientRect();
    if (anchor) pendingPlaceRef.current = { x: anchor.right + POPYBARA_HOME_ANCHOR_GAP_PX, y: anchor.top };
    const greeting = greetUser.name
      ? t('request.popy.home_greeting', { name: greetUser.name })
      : t('request.popy.home_greeting_no_name');
    say([
      { tone: 'info', text: greeting },
      { tone: 'info', text: t('request.popy.home_greeting_guide') },
    ], { mood: 'happy' });
  }, [pageKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // claude 수정 (2026-12-13): 단계를 옮길 때마다 하던 단계 안내(단계 소개·작성 단계 수·빈 필수 칸)를 없앴다(사용자 결정).
  // J/O 단계에 새로 들어오면 요청 목적 변경 예고를 다시 할 수 있게만 비운다(이전 단계 안내 effect 가 하던 일).
  useEffect(() => {
    const prev = prevStepRef.current;
    prevStepRef.current = step;
    if (prev !== step && (step === J_STEP || step === O_STEP)) announcedPurposeRef.current = '';
  }, [step]);

  // ----- 마지막 단계 검토 권유: 작성할 마지막 단계에 오면 검토를 맡겨 보라고 말하고 [검토 맡기기] 버튼을 단다 -----
  // claude 수정 (2026-12-18): 권유가 접힌 채팅 안에만 쌓여 못 보고 상신하는 일이 있어(사용자 요청) 권유할 때 채팅을 펼친다 — 마지막 단계에 올 때마다
  useEffect(() => {
    if (!step || step !== lastStep) {
      reviewInviteKeyRef.current = '';
      return;
    }
    const key = `${step}|${lastStep}`;
    if (key === reviewInviteKeyRef.current) return;
    reviewInviteKeyRef.current = key;
    setCollapsed(false);
    say([{
      tone: 'info',
      text: t('request.popy.review_invite'),
      actions: [{
        label: t('request.popy.review_button'),
        onClick: () => sendQuestionRef.current(t('request.popy.review_question'), true),
      }],
    }], { mood: 'happy' });
  }, [step, lastStep]); // eslint-disable-line react-hooks/exhaustive-deps

  // STEP1 필수 칸을 다 채운 순간 한 번 알려 준다.
  // claude 수정 (2026-12-13): 1단계가 마지막 단계(ADI CD 변경)면 '다음'이 없으므로 알리지 않는다 — 검토 권유가 대신한다(사용자 결정)
  useEffect(() => {
    const before = prevMissingRef.current;
    prevMissingRef.current = missingCount;
    if (step === 1 && lastStep > 1 && before > 0 && missingCount === 0) {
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
    }], { mood: 'warn' });
  }, [errorEvent?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // ----- (g) 자유 질문: 늘 X 에이전트가 먼저 분석하고, X 가 답하지 못하면 LLM 으로 분석할지 묻는다 -----
  // claude 수정 (2026-12-13): 답변 방식 고르기(X/LLM)를 없앴다(사용자 결정). 서버에 X 가 없으면 서버가 바로 LLM 으로 답한다. 오래 기다리면 사과 안내를 띄운다
  /** 기다리는 X 작업을 내려놓는다. cancel 이면 X 에 중단을 알린다(실패해도 화면은 신경 쓰지 않는다). */
  const stopAgentJob = (cancel: boolean) => {
    if (pollTimerRef.current !== null) window.clearTimeout(pollTimerRef.current);
    pollTimerRef.current = null;
    const job = jobRef.current;
    jobRef.current = null;
    setAgentWaitSec(null);
    if (cancel && job) popybaraAPI.cancel(job).catch(() => undefined);
  };

  /** 답 기다리기를 시작한다 — POPYBARA_SLOW_NOTICE_MS 가 지나도 같은 질문을 기다리면 사과 안내를 띄운다. */
  const startWaiting = (turn: number) => {
    if (slowTimerRef.current !== null) window.clearTimeout(slowTimerRef.current);
    setWaiting(true);
    setSlow(false);
    slowTimerRef.current = window.setTimeout(() => {
      slowTimerRef.current = null;
      if (turn === turnRef.current) setSlow(true);
    }, POPYBARA_SLOW_NOTICE_MS);
  };

  /** 답 기다리기를 끝낸다(사과 안내도 걷는다). */
  const finishWaiting = () => {
    if (slowTimerRef.current !== null) window.clearTimeout(slowTimerRef.current);
    slowTimerRef.current = null;
    setWaiting(false);
    setSlow(false);
  };

  // 위젯이 사라지면 기다리던 X 작업과 안내 타이머를 멈춘다.
  useEffect(() => () => {
    if (pollTimerRef.current !== null) window.clearTimeout(pollTimerRef.current);
    if (slowTimerRef.current !== null) window.clearTimeout(slowTimerRef.current);
    if (jobRef.current) popybaraAPI.cancel(jobRef.current).catch(() => undefined);
  }, []);

  /** 이번 질문(turn)에 대한 말을 더한다. 그새 다른 대화가 시작됐으면 버린다. */
  const appendReply = (turn: number, reply: NewMessage, done = true) => {
    if (turn !== turnRef.current) return;
    seqRef.current += 1;
    const item = { ...reply, id: seqRef.current };
    // claude 수정 (2026-12-11): 질문에 대한 답(안내 tone)은 채팅 기록에 남긴다 — 오류·진행 안내는 남기지 않는다
    if (done && reply.tone === 'info') chatRef.current.push({ role: 'assistant', content: reply.text });
    if (done) finishWaiting();
    setMessages((prev) => [...prev, item]);
    if (done) setMood(reply.tone === 'err' ? 'warn' : 'idle');
  };

  const llmReply = (data: PopybaraAskResponse, targets?: Record<number, PopybaraFormTarget>): NewMessage => {
    if (data.mode !== 'llm') return { tone: 'err', text: t('request.popy.guide_error') };
    const hits: GuideHit[] = data.guides.map((g) => ({
      id: g.id, title: g.title, snippet: g.snippet, featureKey: g.feature_key,
    }));
    // claude 수정 (2026-12-11): 근거 가이드 없이도 LLM 이 답하므로, 가이드가 없으면 목록 자리를 그리지 않는다
    if (data.answer) {
      return { tone: 'info', text: data.answer, guides: hits.length > 0 ? hits : undefined, source: 'llm', targets };
    }
    return hits.length > 0
      ? { tone: 'info', text: t('request.popy.guide_found', { count: hits.length }), guides: hits }
      : { tone: 'info', text: t('request.popy.guide_not_found') };
  };

  // claude 수정 (2026-12-13): X 가 답하지 못하면(접수 실패·분석 실패·답변 검사 탈락·조회 오류) 실패를 알리고 [LLM으로 분석] 버튼을 단다(사용자 결정)
  /** AI 분석 실패 안내 — 버튼을 누르면 같은 질문을 LLM 으로 다시 묻는다. */
  const agentFailedReply = (params: PopybaraAskParams, targets?: Record<number, PopybaraFormTarget>): NewMessage => ({
    tone: 'err',
    text: t('request.popy.agent_failed'),
    actions: [{ label: t('request.popy.ask_llm'), onClick: () => retryWithLlm(params, targets) }],
  });

  /** 질문을 보내고 답(또는 X 접수)을 처리한다. */
  const runAsk = async (turn: number, params: PopybaraAskParams, targets?: Record<number, PopybaraFormTarget>) => {
    try {
      const res = await popybaraAPI.ask(params);
      if (res.data.mode === 'agent') {
        if (turn !== turnRef.current) {
          popybaraAPI.cancel(res.data.job).catch(() => undefined);
          return;
        }
        jobRef.current = res.data.job;
        setAgentWaitSec(0);
        pollAgent(turn, res.data.job, Date.now(), params, targets);
        return;
      }
      if (res.data.mode === 'agent_failed') {
        appendReply(turn, agentFailedReply(params, targets));
        return;
      }
      appendReply(turn, llmReply(res.data, targets));
      if (res.data.history_trimmed) appendReply(turn, { tone: 'event', text: t('request.popy.chat_trimmed') }, false);
    } catch {
      appendReply(turn, { tone: 'err', text: t('request.popy.guide_error') });
    }
  };

  /** AI 분석 실패 뒤 사용자가 고른 LLM 분석 — 같은 질문·같은 의뢰서 글로 X 를 건너뛰고 묻는다(질문은 채팅 기록에 다시 넣지 않는다). */
  const retryWithLlm = (params: PopybaraAskParams, targets?: Record<number, PopybaraFormTarget>) => {
    stopAgentJob(true);
    turnRef.current += 1;
    const turn = turnRef.current;
    startWaiting(turn);
    setMood('think');
    const llmParams: PopybaraAskParams = { ...params, skip_agent: true };
    delete llmParams.agent_only;
    runAsk(turn, llmParams, targets);
  };

  /** X 작업 결과를 POPYBARA_JOB_POLL_MS 마다 확인한다. 실패·조회 오류면 답하지 못했다고 알리고 LLM 분석을 권한다. */
  const pollAgent = (
    turn: number,
    job: string,
    startedAt: number,
    params: PopybaraAskParams,
    targets?: Record<number, PopybaraFormTarget>,
  ) => {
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
        pollAgent(turn, job, startedAt, params, targets);
        return;
      }
      // done·fallback 이면 서버가 이미 X 세션을 정리했다. 조회 자체가 실패했을 때만 중단을 알린다.
      stopAgentJob(failed);
      if (next.status === 'done') {
        appendReply(turn, { tone: 'info', text: next.answer, source: 'agent', targets });
        return;
      }
      appendReply(turn, agentFailedReply(params, targets));
    }, POPYBARA_JOB_POLL_MS);
  };

  // claude 수정 (2026-12-13): 의뢰서 화면이면 입력값 글([#번호] 칸 이름: 값)을 함께 보내고, 검토면 review 와 칸 이름표를 더한다
  /** 질문을 보낸다. review 면 상신 전 검토(과거 반려 이력을 근거로 반려될 수 있는 부분을 짚는다). */
  const sendQuestion = (q: string, review: boolean) => {
    stopAgentJob(true);
    turnRef.current += 1;
    const turn = turnRef.current;
    seqRef.current += 1;
    const mine: PopyMessage = { id: seqRef.current, tone: 'me', text: q };
    setMessages((prev) => [...prev, mine]);
    startWaiting(turn);
    setMood('think');
    // claude 수정 (2026-12-11): 이번 채팅 기록·의뢰서 화면 최근 오류·열어 둔 의뢰서를 함께 보내고, 질문을 채팅 기록에 남긴다
    const errorMessages = request?.errorEvent?.messages ?? [];
    const snapshot = request ? request.getFormSnapshot() : null;
    const formText = snapshot?.text ?? '';
    const params: PopybaraAskParams = {
      question: q,
      step_label: request ? (stepLabels[step - 1] ?? '') : (t(`nav.${pageKey}` as never) as string),
      request_purpose: requestPurpose,
      history: [...chatRef.current],
      ...(errorMessages.length > 0 ? { error_messages: errorMessages } : {}),
      ...(approvalDocId !== null ? { document_id: approvalDocId } : {}),
      ...(formText ? { form_text: formText } : {}),
      ...(review && formText && snapshot ? { review: true, field_labels: snapshot.fieldLabels } : {}),
      agent_only: true,
    };
    chatRef.current.push({ role: 'user', content: q });
    runAsk(turn, params, formText && snapshot ? snapshot.targets : undefined);
  };
  sendQuestionRef.current = sendQuestion;

  const ask = (e: React.FormEvent) => {
    e.preventDefault();
    const q = question.trim();
    if (!q) return;
    setQuestion('');
    // 의뢰서 화면에서 '검토해 줘'처럼 검토를 맡기는 문장이면 [검토 맡기기] 버튼과 같게 묻는다.
    sendQuestion(q, !!request && POPYBARA_REVIEW_REQUEST_PATTERN.test(q));
  };

  // claude 수정 (2026-12-11): [새 채팅] — 기다리던 답·채팅 기록·말풍선 기록을 모두 지우고 처음부터 시작한다
  const startNewChat = () => {
    stopAgentJob(true);
    finishWaiting();
    turnRef.current += 1;
    chatEpochRef.current += 1;
    chatRef.current = [];
    seqRef.current += 1;
    const notice: PopyMessage = { id: seqRef.current, tone: 'event', text: t('request.popy.new_chat_started') };
    setQuestion('');
    setTyping(false);
    setMessages([notice]);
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

  // claude 수정 (2026-12-14): 옮긴 자리는 포피바라 기준 right/bottom 으로 준다(채팅창은 포피바라 왼쪽 위로 펼쳐진다). 키운 폭은 접혀 있을 때 넣지 않는다
  const buddyStyle: React.CSSProperties = {
    ...(drag.position ? { right: drag.position.right, bottom: drag.position.bottom } : {}),
    ...(resize.size && !collapsed ? { width: resize.size.width } : {}),
  };
  const msgsStyle: React.CSSProperties | undefined = resize.size
    ? { height: resize.size.height, maxHeight: 'none' }
    : undefined;

  // claude 수정 (2026-12-13): 답의 [#번호] 를 그 칸·행으로 가는 버튼으로 바꿔 그린다(의뢰서 화면에 있을 때만, 모르는 번호는 글자 그대로)
  const renderText = (m: PopyMessage): React.ReactNode => {
    const { targets } = m;
    if (!targets || !request) return m.text;
    const pattern = new RegExp(POPYBARA_TARGET_REF_PATTERN.source, 'g');
    const parts: React.ReactNode[] = [];
    let last = 0;
    let match = pattern.exec(m.text);
    while (match) {
      const target = targets[Number(match[1])];
      if (target) {
        parts.push(m.text.slice(last, match.index));
        parts.push(
          <button
            key={`${match.index}-${match[1]}`}
            type="button"
            className="popy-goto"
            onClick={() => request.goToFormTarget(target)}
          >
            {t('request.popy.go_to_item', { label: target.label })}
          </button>,
        );
        last = match.index + match[0].length;
      }
      match = pattern.exec(m.text);
    }
    parts.push(m.text.slice(last));
    return parts;
  };

  return (
    <aside
      ref={buddyRef}
      className={`popy-buddy${collapsed ? ' mini' : ''}${drag.dragging ? ' dragging' : ''}${resize.resizing ? ' resizing' : ''}`}
      style={buddyStyle}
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
        {/* claude 수정 (2026-12-11): 왼쪽 위 모서리를 끌어 채팅창 크기를 바꾼다 */}
        <button
          type="button"
          className="popy-resize"
          {...resize.handlers}
          aria-label={t('request.popy.resize')}
          title={t('request.popy.resize')}
        />
        <div className="popy-head">
          <span className="popy-sp" />
          {/* claude 수정 (2026-12-11): 새 채팅 버튼. [대화 기록] 버튼은 없앴다(대화는 스크롤로 본다) */}
          <button type="button" onClick={startNewChat}>{t('request.popy.new_chat')}</button>
          <button type="button" onClick={() => setCollapsed(true)}>{t('request.popy.collapse')}</button>
          <button type="button" onClick={onHide}>{t('request.popy.hide')}</button>
        </div>
        {request && (
          <div className="popy-route">
            <span className="popy-route-title">{t('request.popy.route_title')}</span>
            {renderRoute(request.route)}
          </div>
        )}
        <div ref={msgsRef} className="popy-msgs" style={msgsStyle} aria-live="polite">
          {messages.map((m) => (
            <div key={m.id} className={`popy-mb ${m.tone}`}>
              {m.source && <span className={`popy-ai-tag ${m.source}`}>{t(`request.popy.source_${m.source}` as never)}</span>}
              {renderText(m)}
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
              {m.actions && (
                <div className="popy-acts">
                  {m.actions.map((a) => <button key={a.label} type="button" onClick={a.onClick}>{a.label}</button>)}
                </div>
              )}
            </div>
          ))}
          {(typing || (waiting && agentWaitSec === null)) && (
            <div className="popy-mb info"><span className="popy-dots"><i /><i /><i /></span></div>
          )}
          {/* claude 수정 (2026-12-11): X 에이전트 분석 중 — 지난 시간만 보인다('LLM 으로 바로 답받기' 버튼은 없앴다) */}
          {agentWaitSec !== null && (
            <div className="popy-mb info popy-analyzing" role="status">
              <span className="popy-dots"><i /><i /><i /></span>
              {t('request.popy.agent_analyzing', { seconds: agentWaitSec })}
            </div>
          )}
          {/* claude 수정 (2026-12-11): 답을 오래 기다리면 사과 안내 — 답이 오면 사라진다 */}
          {waiting && slow && <div className="popy-mb event popy-slow" role="status">{t('request.popy.slow_sorry')}</div>}
          {messages.length === 0 && !typing && !waiting && <div className="popy-mb event">{t('request.popy.history_empty')}</div>}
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
  // claude 수정 (2026-12-18): 숨겨 두었어도 의뢰서 마지막 작성 단계에 들어오는 순간 다시 띄운다(검토 권유를 보게 — 사용자 결정).
  // 들어오는 순간에만 반응하므로 마지막 단계에서 다시 숨기면 그대로 숨는다.
  const requestStep = pageKey === 'request' ? request?.step ?? 0 : 0;
  const requestLastStep = pageKey === 'request' ? request?.lastStep ?? 0 : 0;
  const onLastStepRef = useRef(false);
  useEffect(() => {
    const onLastStep = requestStep > 0 && requestStep === requestLastStep;
    const entered = onLastStep && !onLastStepRef.current;
    onLastStepRef.current = onLastStep;
    if (entered && hidden) setHidden(false);
  }, [requestStep, requestLastStep, hidden, setHidden]);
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

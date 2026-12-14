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
  POPYBARA_SLOW_NOTICE_MS,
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

// claude 수정 (2026-12-11): 채팅창에서 고르는 답변 방식 — X 분석(기본) / LLM
type AnswerMode = 'agent' | 'llm';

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
  const [answerMode, setAnswerMode] = useState<AnswerMode>('agent');
  // claude 수정 (2026-12-11): 한 채팅에는 답변 방식 하나만 — 첫 질문을 보내면 고정되고 [새 채팅]에서 풀린다
  /** 이번 채팅의 답변 방식이 고정됐는지(첫 질문을 보냈는지). */
  const [modeLocked, setModeLocked] = useState(false);
  const modeLockedRef = useRef(false);
  /** 서버에 X 가 설정돼 있는지. null 이면 아직 모르거나 확인 실패 — X 를 고를 수 있게 둔다(서버가 LLM 으로 넘긴다). */
  const [agentAvailable, setAgentAvailable] = useState<boolean | null>(null);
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
  const missingRequired = request?.missingRequired ?? [];
  const missingCount = missingRequired.length;
  const expectedPurpose = request?.expectedPurpose ?? '';
  const errorEvent = request?.errorEvent ?? null;
  const prevStepRef = useRef(step);
  const prevMissingRef = useRef(missingCount);
  const announcedPurposeRef = useRef('');
  // claude 수정 (2026-12-11): 대화가 쌓이게 되어, 개발 모드(StrictMode)에서 effect 가 두 번 돌면 같은 안내가 두 번 쌓인다 — 마지막으로 안내한 화면·단계를 기억해 거른다
  /** 마지막으로 화면 인사말을 한 화면. */
  const lastIntroPageRef = useRef<PopybaraPageKey | null>(null);
  /** 마지막으로 단계 안내를 한 단계·마지막 단계·요청 목적. */
  const lastStepKeyRef = useRef('');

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

  // claude 수정 (2026-12-11): 서버에 X 가 설정돼 있는지 물어, 없으면 X 선택지를 끄고 LLM 으로 고른다. 확인에 실패하면 그대로 둔다
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const res = await popybaraAPI.config();
        if (!alive) return;
        setAgentAvailable(res.data.agent_available);
        // 이미 질문해 방식이 고정된 채팅이면 바꾸지 않는다.
        if (!res.data.agent_available && !modeLockedRef.current) setAnswerMode('llm');
      } catch {
        // 확인하지 못하면 X 를 고를 수 있게 둔다 — X 가 없으면 서버가 LLM 으로 답한다.
      }
    };
    load();
    return () => { alive = false; };
  }, []);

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

  // ----- 화면별 인사말: 의뢰서 화면이 아닌 곳으로 옮기면 그 화면에서 할 수 있는 일을 알려 준다 -----
  // claude 수정 (2026-12-14): 그날 처음 홈에 오면 '제품 소개 지도' 제목 오른쪽에 채팅창을 펼치고 이름 인사(손 흔들기·웃음) 뒤 끌어 옮기기·크기 조절 안내를 한다 — 하루 한 번.
  // 홈 소개는 인사하는 날에는 말하지 않는다. 제목을 못 찾으면 원래 자리(오른쪽 아래)에서 인사한다.
  // 같은 화면에 대해 두 번 돌면(개발 모드 StrictMode) 두 번째는 거른다 — 인사·소개가 두 번 쌓이지 않게
  useEffect(() => {
    if (lastIntroPageRef.current === pageKey) return;
    lastIntroPageRef.current = pageKey;
    if (pageKey === 'request') return;
    const intro: NewMessage = { tone: 'info', text: t(`request.popy.page_intro_${pageKey}` as never) as string };
    if (pageKey === 'home' && greetUser && !greetedToday(greetUser.id)) {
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
      return;
    }
    say([intro]);
  }, [pageKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // ----- (a) 단계 안내: 의뢰서 화면에서 단계·요청 목적이 바뀌면 새로 안내한다 -----
  useEffect(() => {
    const prev = prevStepRef.current;
    prevStepRef.current = step;
    if (!step) return;
    const stepKey = `${step}|${lastStep}|${requestPurpose}`;
    if (stepKey === lastStepKeyRef.current) return;
    lastStepKeyRef.current = stepKey;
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
    say(items, { mood: movedForward ? 'happy' : 'idle' });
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
    }], { mood: 'warn' });
  }, [errorEvent?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // ----- (g) 자유 질문: 고른 방식이 X 면 X 에이전트가 먼저 분석하고(응답이 없으면 LLM), LLM 이면 바로 사내 LLM 이 답한다 -----
  // claude 수정 (2026-12-11): 'LLM 으로 바로 답받기' 버튼을 없애고 채팅창에서 답변 방식을 고르게 했다. 오래 기다리면 사과 안내를 띄운다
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

  const llmReply = (data: PopybaraAskResponse): NewMessage => {
    // claude 수정 (2026-12-13): X 접수 실패(agent_failed)도 LLM 답이 아니다 — AI 분석 실패 안내로 보인다
    if (data.mode === 'agent_failed') return { tone: 'err', text: t('request.popy.agent_failed') };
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

  // claude 수정 (2026-12-11): AI 분석(X)으로 고정한 채팅에서는 X 가 실패해도 LLM 으로 넘기지 않고, [새 채팅]에서 LLM 을 고르라고 알린다
  /** X 작업 결과를 POPYBARA_JOB_POLL_MS 마다 확인한다. 실패·조회 오류면 답하지 못했다고 알린다. */
  const pollAgent = (turn: number, job: string, startedAt: number) => {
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
        pollAgent(turn, job, startedAt);
        return;
      }
      // done·fallback 이면 서버가 이미 X 세션을 정리했다. 조회 자체가 실패했을 때만 중단을 알린다.
      stopAgentJob(failed);
      if (next.status === 'done') {
        appendReply(turn, { tone: 'info', text: next.answer, source: 'agent' });
        return;
      }
      appendReply(turn, { tone: 'err', text: t('request.popy.agent_failed') });
    }, POPYBARA_JOB_POLL_MS);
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
    setMessages((prev) => [...prev, mine]);
    startWaiting(turn);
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
      // claude 수정 (2026-12-13): AI 분석을 고른 채팅은 X 로만 묻는다(X 가 받지 못해도 서버가 LLM 으로 넘기지 않는다)
      ...(answerMode === 'llm' ? { skip_agent: true } : { agent_only: true }),
    };
    chatRef.current.push({ role: 'user', content: q });
    modeLockedRef.current = true;
    setModeLocked(true);
    try {
      const res = await popybaraAPI.ask(params);
      if (res.data.mode === 'agent') {
        if (turn !== turnRef.current) {
          popybaraAPI.cancel(res.data.job).catch(() => undefined);
          return;
        }
        jobRef.current = res.data.job;
        setAgentWaitSec(0);
        pollAgent(turn, res.data.job, Date.now());
        return;
      }
      // claude 수정 (2026-12-13): agent_failed 응답에는 history_trimmed 가 없어 LLM 응답일 때만 본다
      appendReply(turn, llmReply(res.data));
      if (res.data.mode === 'llm' && res.data.history_trimmed) appendReply(turn, { tone: 'event', text: t('request.popy.chat_trimmed') }, false);
    } catch {
      appendReply(turn, { tone: 'err', text: t('request.popy.guide_error') });
    }
  };

  // claude 수정 (2026-12-11): [새 채팅] — 기다리던 답·채팅 기록·말풍선 기록을 모두 지우고 처음부터 시작한다
  const startNewChat = () => {
    stopAgentJob(true);
    finishWaiting();
    turnRef.current += 1;
    chatEpochRef.current += 1;
    modeLockedRef.current = false;
    setModeLocked(false);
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
  const agentDisabled = agentAvailable === false;
  // claude 수정 (2026-12-11): 방식이 고정되면 고르지 않은 쪽을 끈다
  const agentButtonDisabled = agentDisabled || (modeLocked && answerMode !== 'agent');
  const llmButtonDisabled = modeLocked && answerMode !== 'llm';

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
        {/* claude 수정 (2026-12-11): 답변 방식 고르기 — AI 분석(X, 기본) / LLM. 서버에 X 가 없으면 AI 분석을 끈다. 첫 질문 뒤에는 [새 채팅] 전까지 고정 */}
        <div className="popy-mode" role="group" aria-label={t('request.popy.mode_label')}>
          <button
            type="button"
            className={answerMode === 'agent' ? 'on' : ''}
            aria-pressed={answerMode === 'agent'}
            disabled={agentButtonDisabled}
            title={agentDisabled ? t('request.popy.mode_agent_unavailable') : t('request.popy.mode_agent_desc')}
            onClick={() => setAnswerMode('agent')}
          >
            {t('request.popy.mode_agent')}
          </button>
          <button
            type="button"
            className={answerMode === 'llm' ? 'on' : ''}
            aria-pressed={answerMode === 'llm'}
            disabled={llmButtonDisabled}
            title={t('request.popy.mode_llm_desc')}
            onClick={() => setAnswerMode('llm')}
          >
            {t('request.popy.mode_llm')}
          </button>
        </div>
        <div className="popy-mode-desc">
          {agentDisabled && <span className="popy-mode-off">{t('request.popy.mode_agent_unavailable')} </span>}
          {t(answerMode === 'agent' ? 'request.popy.mode_agent_desc' : 'request.popy.mode_llm_desc')}
          {modeLocked && <span className="popy-mode-lock"> {t('request.popy.mode_locked')}</span>}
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

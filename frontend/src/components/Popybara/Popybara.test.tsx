/**
 * claude 수정 (2026-12-10): 포피바라 테스트 — 앱 전역 위젯으로 바뀌어 의뢰서 정보(request)를 따로 넘기고,
 * 화면별 인사말·의뢰서 밖에서 경로 미리보기 숨김·드래그·전역 등록(Provider/Host) 테스트를 더했다.
 * 단계 안내·결재 경로 미리보기 표시·요청 목적 변경 예고·오류 안내·가이드 질문·숨기기.
 *
 * ⚠️ CRA jest 설정은 resetMocks: true 라 jest.mock 은 평범한 함수 + mockState 로 쓴다.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { MemoryRouter, Link } from 'react-router-dom';
import Popybara, { PopybaraHost } from './Popybara';
import {
  PopybaraErrorEvent,
  PopybaraProvider,
  PopybaraRequestContext,
  usePopybaraApprovalDocument,
  usePopybaraRequest,
} from './PopybaraProvider';
import { RoutePreviewState } from './useRoutePreview';
import i18n from '../../i18n';

// claude 수정 (2026-12-11): X 에이전트 경로 추가 — agentJob 이 있으면 첫 질문(skip_agent 없음)은 접수 응답을 주고,
// job 조회는 jobStatuses 를 차례로 돌려준다. skip_agent 질문은 항상 LLM 응답(기존 목)을 준다.
// claude 수정 (2026-12-11): 5단계 — 채팅 기록·화면 오류·열어 둔 의뢰서 id 를 함께 보내고, 응답에 history_trimmed 가 생겼다
type AskParams = {
  question: string;
  step_label: string;
  request_purpose: string;
  skip_agent?: boolean;
  agent_only?: boolean;
  history?: { role: string; content: string }[];
  error_messages?: string[];
  document_id?: number;
};
const mockState: {
  params: AskParams | null;
  calls: AskParams[];
  answer: string | null;
  guides: unknown[];
  fail: boolean;
  agentJob: string | null;
  jobStatuses: unknown[];
  jobFail: boolean;
  jobPolls: number;
  cancelled: string[];
  trimmed: boolean;
  agentAvailable: boolean;
  configFail: boolean;
  hold: boolean;
  release: (() => void) | null;
  agentStartFail: boolean;
} = {
  params: null, calls: [], answer: null, guides: [], fail: false,
  agentJob: null, jobStatuses: [], jobFail: false, jobPolls: 0, cancelled: [], trimmed: false,
  agentAvailable: true, configFail: false, hold: false, release: null, agentStartFail: false,
};

// claude 수정 (2026-12-11): 홈 첫 인사 — 전역 Host 가 useAuth 로 로그인 사용자 이름을 읽는다
const mockAuth: { user: { id: number; name: string } } = { user: { id: 7, name: '김의뢰' } };
const GREETED_KEY = `popybara_greeted_${mockAuth.user.id}`;

jest.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ currentUser: mockAuth.user }),
}));

// claude 수정 (2026-12-11): X/LLM 선택 — config(서버 X 사용 가능 여부) 목을 더하고, hold 면 LLM 답을 release() 할 때까지 붙잡아 둔다(오래 걸림 안내 검증)
jest.mock('../../api/client', () => ({
  popybaraAPI: {
    config: () => (mockState.configFail
      ? Promise.reject(new Error('x'))
      : Promise.resolve({ data: { agent_available: mockState.agentAvailable } })),
    ask: (params: AskParams) => {
      mockState.params = params;
      mockState.calls.push(params);
      if (mockState.fail) return Promise.reject(new Error('x'));
      // claude 수정 (2026-12-13): X 접수 실패 흉내 — agent_only 면 서버가 LLM 대신 agent_failed 를 준다
      if (mockState.agentStartFail && params.agent_only) return Promise.resolve({ data: { mode: 'agent_failed' } });
      if (mockState.hold) {
        return new Promise((resolve) => {
          mockState.release = () => resolve({
            data: {
              mode: 'llm', source: 'llm', answer: mockState.answer, llm_used: !!mockState.answer,
              history_trimmed: false, guides: mockState.guides,
            },
          });
        });
      }
      if (mockState.agentJob && !params.skip_agent) {
        return Promise.resolve({ data: { mode: 'agent', job: mockState.agentJob } });
      }
      return Promise.resolve({
        data: {
          mode: 'llm', source: 'llm', answer: mockState.answer, llm_used: !!mockState.answer,
          history_trimmed: mockState.trimmed, guides: mockState.guides,
        },
      });
    },
    job: () => {
      mockState.jobPolls += 1;
      if (mockState.jobFail) return Promise.reject(new Error('x'));
      const next = mockState.jobStatuses.length > 1 ? mockState.jobStatuses.shift() : mockState.jobStatuses[0];
      return Promise.resolve({ data: next ?? { status: 'running' } });
    },
    cancel: (job: string) => {
      mockState.cancelled.push(job);
      return Promise.resolve({ data: { interrupted: true } });
    },
  },
}));

const STEPS = ['의뢰 상세', 'MAP 정보', 'J-ayer 정보', 'O-ayer 정보', '뼈찜 정보'];
const ROUTE: RoutePreviewState = { zones: [['PL'], [], ['P', 'O', 'RA']], loading: false, error: false };

type Overrides = Partial<PopybaraRequestContext> & { onHide?: () => void };

const makeRequest = (o: Partial<PopybaraRequestContext> = {}): PopybaraRequestContext => ({
  step: 1,
  lastStep: 5,
  stepLabels: STEPS,
  requestPurpose: '',
  missingRequired: [],
  expectedPurpose: '',
  route: { zones: null, loading: false, error: false },
  errorEvent: null,
  errorTargetSelector: '.form-error',
  onOpenFeatureGuide: () => undefined,
  ...o,
});

/** 의뢰서 화면에 떠 있는 포피바라. rerenderWith 로 의뢰서 정보 일부를 바꿔 다시 그린다. */
const renderPopy = (o: Overrides = {}) => {
  const { onHide = () => undefined, ...req } = o;
  const request = makeRequest(req);
  const view = render(<Popybara pageKey="request" request={request} approvalDocId={null} onHide={onHide} />);
  const rerenderWith = (next: Partial<PopybaraRequestContext>) => view.rerender(
    <Popybara pageKey="request" request={{ ...request, ...next }} approvalDocId={null} onHide={onHide} />,
  );
  return { ...view, rerenderWith };
};

// jsdom 에는 PointerEvent 가 없어 fireEvent.pointer* 의 좌표·pointerId 가 버려진다 — 테스트에서만 MouseEvent 로 흉내 낸다.
class TestPointerEvent extends MouseEvent {
  pointerId: number;

  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init);
    this.pointerId = init.pointerId ?? 0;
  }
}

beforeAll(async () => {
  if (!window.PointerEvent) {
    (window as unknown as { PointerEvent: typeof TestPointerEvent }).PointerEvent = TestPointerEvent;
  }
  await i18n.changeLanguage('ko');
});

beforeEach(() => {
  jest.useFakeTimers();
  mockState.params = null;
  mockState.calls = [];
  mockState.answer = null;
  mockState.guides = [];
  mockState.fail = false;
  mockState.agentJob = null;
  mockState.jobStatuses = [];
  mockState.jobFail = false;
  mockState.jobPolls = 0;
  mockState.cancelled = [];
  mockState.trimmed = false;
  mockState.agentAvailable = true;
  mockState.configFail = false;
  mockState.hold = false;
  mockState.release = null;
  mockState.agentStartFail = false;
  localStorage.removeItem('popybara_size');
  mockAuth.user = { id: 7, name: '김의뢰' };
  localStorage.removeItem(GREETED_KEY);
});

afterEach(() => {
  jest.useRealTimers();
});

const flush = () => act(() => { jest.runOnlyPendingTimers(); });
const popyBox = () => screen.getByRole('complementary', { name: '포피바라' });
const charButton = () => screen.getByRole('button', { name: /말풍선 열고 닫기/ });

test('STEP1 안내와 빈 필수 칸을 말한다', () => {
  renderPopy({ missingRequired: ['라인', '조리법'] });
  flush();
  expect(screen.getByText(/의뢰 상세 단계예요/)).toBeTruthy();
  expect(screen.getByText('아직 비어 있는 필수 칸: 라인, 조리법')).toBeTruthy();
});

test('결재 경로 미리보기: 구역별 agent 와 빈 구역 "없음"을 보여 준다', () => {
  renderPopy({ requestPurpose: '신규', route: ROUTE });
  expect(screen.getByText('1구역')).toBeTruthy();
  expect(screen.getByText('PL')).toBeTruthy();
  expect(screen.getByText('없음')).toBeTruthy();
  expect(screen.getByText('RA').getAttribute('title')).toBe('R 후결자');
});

test('요청 목적을 고르기 전에는 경로 대신 안내 문구', () => {
  renderPopy();
  expect(screen.getByText('요청 목적을 고르면 결재 구역이 여기 나타나요.')).toBeTruthy();
});

test('짧은 경로 목적은 마지막 작성 단계를 알려 준다', () => {
  renderPopy({ requestPurpose: 'Only MAP', lastStep: 2 });
  flush();
  expect(screen.getByText(/2단계\(MAP 정보\)까지만 작성/)).toBeTruthy();
});

test('J-ayer 단계에서 요청 기준으로 계산한 목적이 다르면 변경을 예고한다', () => {
  const { rerenderWith } = renderPopy({ step: 3, requestPurpose: '신규', expectedPurpose: '신규' });
  flush();
  rerenderWith({ expectedPurpose: '차용' });
  flush();
  expect(screen.getByText(/"신규" → "차용"/)).toBeTruthy();
});

test('검증 오류를 받으면 건수·내용과 이동 버튼을 보여 준다', () => {
  const ev: PopybaraErrorEvent = { id: 1, messages: ['라인이 비어 있어요.', '조리법이 비어 있어요.'] };
  const { rerenderWith } = renderPopy();
  flush();
  expect(popyBox().classList.contains('mini')).toBe(true);
  rerenderWith({ errorEvent: ev });
  flush();
  expect(screen.getByText(/2건을 고쳐 주세요/)).toBeTruthy();
  expect(screen.getByText(/1\. 라인이 비어 있어요\./)).toBeTruthy();
  expect(screen.getByRole('button', { name: '첫 오류 칸으로 이동' })).toBeTruthy();
  // 접혀 있던 말풍선이 오류와 함께 펼쳐진다.
  expect(popyBox().classList.contains('mini')).toBe(false);
});

const GUIDE = { id: 3, title: '숫자 확인 필수', feature_key: 'step2_num_check', snippet: '기준값 이상이면 사진 2장' };

const askQuestion = (q: string) => {
  fireEvent.change(screen.getByLabelText(/포피바라에게 묻기/), { target: { value: q } });
  fireEvent.submit(screen.getByLabelText(/포피바라에게 묻기/).closest('form') as HTMLFormElement);
};

test('LLM 답변이 오면 LLM 답변 표시와 근거 가이드를 보여 주고, 단계·요청 목적 이름만 보낸다', async () => {
  mockState.answer = '기준값 이상이면 사진을 2장 이상 붙여요. (출처: 숫자 확인 필수)';
  mockState.guides = [GUIDE];
  renderPopy({ step: 2, requestPurpose: '신규' });
  flush();
  askQuestion('숫자 확인은 뭐예요?');
  await waitFor(() => expect(screen.getByText('LLM 답변')).toBeTruthy());
  expect(screen.getByText(/사진을 2장 이상 붙여요/)).toBeTruthy();
  expect(screen.getByText('근거 가이드')).toBeTruthy();
  expect(screen.getByText('숫자 확인 필수')).toBeTruthy();
  expect(screen.queryByText('기준값 이상이면 사진 2장')).toBeNull();
  expect(mockState.params).toEqual({ question: '숫자 확인은 뭐예요?', step_label: 'MAP 정보', request_purpose: '신규', history: [], agent_only: true });
});

test('LLM 답이 없으면 가이드 제목·미리보기와 기능 가이드 열기 버튼을 준다', async () => {
  mockState.guides = [GUIDE];
  const opened: string[] = [];
  renderPopy({ onOpenFeatureGuide: (fk) => { opened.push(fk); } });
  flush();
  askQuestion('숫자 확인');
  await waitFor(() => expect(screen.getByText('숫자 확인 필수')).toBeTruthy());
  expect(screen.queryByText('LLM 답변')).toBeNull();
  expect(screen.getByText('기준값 이상이면 사진 2장')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '가이드 열기' }));
  expect(opened).toEqual(['step2_num_check']);
});

test('가이드가 없으면 못 찾았다고 답한다', async () => {
  renderPopy();
  flush();
  askQuestion('없는 말');
  await waitFor(() => expect(screen.getByText(/관련 글을 못 찾았어요/)).toBeTruthy());
});

test('질문 API 가 실패하면 오류 문구를 보여 준다', async () => {
  mockState.fail = true;
  renderPopy();
  flush();
  askQuestion('MAP 목적');
  await waitFor(() => expect(screen.getByText(/가이드를 불러오지 못했어요/)).toBeTruthy());
});

// ----- X 에이전트 분석(2026-12-11) -----

/** 폴링 타이머를 한 번 돌리고 그 안의 비동기 조회가 끝나기를 기다린다. */
const pollOnce = async () => {
  await act(async () => { jest.advanceTimersByTime(2000); });
};

test('X 가 접수하면 분석 중 표시를 하고, 끝나면 AI 분석 답변 배지로 답을 보여 준다', async () => {
  mockState.agentJob = 'job-1';
  mockState.jobStatuses = [{ status: 'running' }, { status: 'done', answer: '다음 버튼을 누르면 돼요.', source: 'agent' }];
  renderPopy();
  flush();
  askQuestion('안녕');
  expect(await screen.findByText(/분석하고 있어요… \(0초\)/)).toBeTruthy();
  await pollOnce();
  expect(screen.getByText(/분석하고 있어요… \(2초\)/)).toBeTruthy();
  await pollOnce();
  expect(await screen.findByText('다음 버튼을 누르면 돼요.')).toBeTruthy();
  expect(screen.getByText('AI 분석 답변')).toBeTruthy();
  expect(screen.queryByText(/분석하고 있어요/)).toBeNull();
  expect(mockState.calls).toHaveLength(1);
  expect(mockState.calls[0].skip_agent).toBeUndefined();
  expect(mockState.cancelled).toEqual([]);
});

// claude 수정 (2026-12-11): AI 분석(X)으로 고정한 채팅에서는 X 가 실패해도 LLM 으로 넘기지 않는다 — [새 채팅]에서 LLM 을 고르라고 알린다
test('X 가 fallback 을 주면 LLM 에 다시 묻지 않고, 새 채팅에서 LLM 을 고르라고 알린다', async () => {
  mockState.agentJob = 'job-2';
  mockState.jobStatuses = [{ status: 'fallback' }];
  mockState.answer = '사진 2장이 필요해요.';
  renderPopy({ step: 2, requestPurpose: '신규' });
  flush();
  askQuestion('숫자 확인');
  await screen.findByText(/분석하고 있어요/);
  await pollOnce();
  expect(await screen.findByText('AI 분석이 답하지 못했어요. [새 채팅]에서 LLM을 골라 다시 물어보세요.')).toBeTruthy();
  expect(screen.queryByText('사진 2장이 필요해요.')).toBeNull();
  expect(screen.queryByText(/분석하고 있어요/)).toBeNull();
  expect(mockState.calls).toHaveLength(1);
});

// claude 수정 (2026-12-11): 'LLM 으로 바로 답 받기' 버튼을 없앴다 — 분석 중에는 경과 시간만 보인다
test('X 분석 중에는 경과 시간만 보이고 LLM 으로 바로 답받기 버튼은 없다', async () => {
  mockState.agentJob = 'job-3';
  renderPopy();
  flush();
  askQuestion('숫자 확인');
  expect(await screen.findByText(/분석하고 있어요/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: /LLM으로 바로 답 받기/ })).toBeNull();
});

test('X 결과 조회가 실패하면 중단을 알리고, LLM 에 다시 묻지 않고 답하지 못했다고 알린다', async () => {
  mockState.agentJob = 'job-4';
  mockState.jobFail = true;
  mockState.answer = '대신 답해요.';
  renderPopy();
  flush();
  askQuestion('숫자 확인');
  await screen.findByText(/분석하고 있어요/);
  await pollOnce();
  expect(await screen.findByText(/AI 분석이 답하지 못했어요/)).toBeTruthy();
  expect(screen.queryByText('대신 답해요.')).toBeNull();
  expect(mockState.calls).toHaveLength(1);
  expect(mockState.cancelled).toEqual(['job-4']);
});

test('분석 중에 새 질문을 하면 앞 작업을 중단한다', async () => {
  mockState.agentJob = 'job-5';
  renderPopy();
  flush();
  askQuestion('첫 질문');
  await screen.findByText(/분석하고 있어요/);
  askQuestion('둘째 질문');
  await waitFor(() => expect(mockState.cancelled).toEqual(['job-5']));
});

test('분석 중에 위젯이 사라지면 X 작업을 중단한다', async () => {
  mockState.agentJob = 'job-6';
  const { unmount } = renderPopy();
  flush();
  askQuestion('질문');
  await screen.findByText(/분석하고 있어요/);
  unmount();
  expect(mockState.cancelled).toEqual(['job-6']);
});

// ----- 채팅 기억·지금 상황(2026-12-11, 5단계) -----

test('같은 채팅에서는 앞 질문·답을 history 로 보낸다(X 답도 포함)', async () => {
  mockState.answer = '첫 답이에요.';
  renderPopy();
  flush();
  askQuestion('첫 질문');
  await screen.findByText('첫 답이에요.');
  mockState.answer = '둘째 답이에요.';
  askQuestion('둘째 질문');
  await screen.findByText('둘째 답이에요.');
  expect(mockState.calls[0].history).toEqual([]);
  expect(mockState.calls[1].history).toEqual([
    { role: 'user', content: '첫 질문' },
    { role: 'assistant', content: '첫 답이에요.' },
  ]);
});

test('X 가 답한 내용도 채팅 기록에 남는다', async () => {
  mockState.agentJob = 'job-7';
  mockState.jobStatuses = [{ status: 'done', answer: 'X 의 답', source: 'agent' }];
  renderPopy();
  flush();
  askQuestion('첫 질문');
  await screen.findByText(/분석하고 있어요/);
  await pollOnce();
  await screen.findByText('X 의 답');
  mockState.agentJob = null;
  askQuestion('둘째 질문');
  await waitFor(() => expect(mockState.calls).toHaveLength(2));
  expect(mockState.calls[1].history).toEqual([
    { role: 'user', content: '첫 질문' },
    { role: 'assistant', content: 'X 의 답' },
  ]);
});

test('오류 응답은 채팅 기록에 답으로 남기지 않는다', async () => {
  mockState.fail = true;
  renderPopy();
  flush();
  askQuestion('첫 질문');
  await screen.findByText(/가이드를 불러오지 못했어요/);
  mockState.fail = false;
  askQuestion('둘째 질문');
  await waitFor(() => expect(mockState.calls).toHaveLength(2));
  expect(mockState.calls[1].history).toEqual([{ role: 'user', content: '첫 질문' }]);
});

test('[새 채팅]을 누르면 대화와 기록을 지우고 다음 질문은 빈 history 로 보낸다', async () => {
  mockState.answer = '첫 답이에요.';
  renderPopy();
  flush();
  askQuestion('첫 질문');
  await screen.findByText('첫 답이에요.');
  fireEvent.click(screen.getByRole('button', { name: '새 채팅' }));
  expect(screen.queryByText('첫 답이에요.')).toBeNull();
  expect(screen.getByText(/새 채팅을 시작했어요/)).toBeTruthy();
  expect(screen.queryByText('첫 질문')).toBeNull();
  mockState.answer = '새 답이에요.';
  askQuestion('새 질문');
  await screen.findByText('새 답이에요.');
  expect(mockState.calls[1].history).toEqual([]);
});

test('새 채팅을 누르면 기다리던 X 작업을 중단한다', async () => {
  mockState.agentJob = 'job-8';
  renderPopy();
  flush();
  askQuestion('질문');
  await screen.findByText(/분석하고 있어요/);
  fireEvent.click(screen.getByRole('button', { name: '새 채팅' }));
  expect(mockState.cancelled).toEqual(['job-8']);
  expect(screen.queryByText(/분석하고 있어요/)).toBeNull();
});

test('서버가 앞부분을 뺐다고 하면 새 채팅을 권하는 안내를 붙인다', async () => {
  mockState.answer = '답이에요.';
  mockState.trimmed = true;
  renderPopy();
  flush();
  askQuestion('질문');
  await screen.findByText('답이에요.');
  expect(screen.getByText(/앞부분은 기억하지 못해요/)).toBeTruthy();
});

test('근거 가이드 없이 LLM 이 답하면 근거 가이드 머리글을 그리지 않는다', async () => {
  mockState.answer = '안녕하세요!';
  renderPopy();
  flush();
  askQuestion('안녕');
  await screen.findByText('안녕하세요!');
  expect(screen.getByText('LLM 답변')).toBeTruthy();
  expect(screen.queryByText('근거 가이드')).toBeNull();
});

test('의뢰서 화면의 최근 검증 오류 문구를 질문과 함께 보낸다', async () => {
  const { rerenderWith } = renderPopy();
  flush();
  rerenderWith({ errorEvent: { id: 1, messages: ['라인: 필수 입력 항목입니다.'] } });
  flush();
  askQuestion('이거 왜 나와요?');
  await waitFor(() => expect(mockState.calls).toHaveLength(1));
  expect(mockState.calls[0].error_messages).toEqual(['라인: 필수 입력 항목입니다.']);
  expect(mockState.calls[0].document_id).toBeUndefined();
});

/** 결재 현황 흉내 — 상세 창에 연 의뢰서 id 를 등록만 한다. */
const FakeApprovalPage: React.FC<{ docId: number | null }> = ({ docId }) => {
  usePopybaraApprovalDocument(docId);
  return null;
};

const renderApprovalHost = (docId: number | null) => render(
  <MemoryRouter initialEntries={['/approval']}>
    <PopybaraProvider>
      <FakeApprovalPage docId={docId} />
      <PopybaraHost />
    </PopybaraProvider>
  </MemoryRouter>,
);

test('전역 Host: 결재 현황에서 열어 둔 의뢰서 id 를 함께 보내고, 오류 문구는 보내지 않는다', async () => {
  localStorage.removeItem('popybara_hidden');
  renderApprovalHost(42);
  flush();
  askQuestion('이 의뢰서 왜 반려됐어요?');
  await waitFor(() => expect(mockState.calls).toHaveLength(1));
  expect(mockState.calls[0].document_id).toBe(42);
  expect(mockState.calls[0].error_messages).toBeUndefined();
});

test('전역 Host: 상세 창을 닫으면(null) 의뢰서 id 를 보내지 않는다', async () => {
  localStorage.removeItem('popybara_hidden');
  renderApprovalHost(null);
  flush();
  askQuestion('질문');
  await waitFor(() => expect(mockState.calls).toHaveLength(1));
  expect(mockState.calls[0].document_id).toBeUndefined();
});

test('숨기기 버튼은 onHide 를 부른다', () => {
  let hidden = false;
  renderPopy({ onHide: () => { hidden = true; } });
  fireEvent.click(screen.getByRole('button', { name: '포피바라 숨기기' }));
  expect(hidden).toBe(true);
});

// ----- 앱 전역 표시(2026-12-10) -----

test('의뢰서 밖 화면에서는 화면별 인사말을 하고 결재 경로 미리보기는 보이지 않는다', () => {
  render(<Popybara pageKey="history" request={null} approvalDocId={null} onHide={() => undefined} />);
  flush();
  expect(screen.getByText(/이력 조회예요/)).toBeTruthy();
  expect(screen.queryByText('결재 경로 미리보기')).toBeNull();
});

test('의뢰서 밖에서 질문하면 단계 대신 화면 이름을 보내고, 기능 가이드는 가이드 페이지 링크로 연다', async () => {
  mockState.guides = [GUIDE];
  render(<Popybara pageKey="approval" request={null} approvalDocId={null} onHide={() => undefined} />);
  flush();
  askQuestion('숫자 확인');
  expect(await screen.findByText('숫자 확인 필수')).toBeTruthy();
  expect(mockState.params).toEqual({ question: '숫자 확인', step_label: '결재 현황', request_purpose: '', history: [], agent_only: true });
  expect(screen.queryByRole('button', { name: '가이드 열기' })).toBeNull();
  expect(screen.getByRole('link', { name: '가이드 페이지에서 보기' }).getAttribute('href')).toBe('/guide');
});


// claude 수정 (2026-12-14): 옮긴 자리를 포피바라(오른쪽 아래 모서리) 기준 right/bottom 으로 확인한다 — jsdom 은 위젯 크기·자리가 0 이라 처음 오른쪽 끝 거리는 화면 폭이다
test('캐릭터를 끌면 그 자리로 옮겨지고, 끈 직후의 클릭으로는 말풍선이 펼쳐지지 않는다', () => {
  render(<Popybara pageKey="home" request={null} approvalDocId={null} onHide={() => undefined} />);
  const box = popyBox();
  expect(box.style.right).toBe('');
  fireEvent.pointerDown(charButton(), { button: 0, pointerId: 1, clientX: 100, clientY: 100 });
  fireEvent.pointerMove(charButton(), { pointerId: 1, clientX: 150, clientY: 130 });
  fireEvent.pointerUp(charButton(), { pointerId: 1, clientX: 150, clientY: 130 });
  fireEvent.click(charButton());
  expect(box.style.right).toBe(`${window.innerWidth - 50}px`);
  expect(box.style.bottom).toBe(`${window.innerHeight - 30}px`);
  expect(box.style.left).toBe('');
  expect(box.style.top).toBe('');
  expect(box.classList.contains('mini')).toBe(true);
});

test('옮긴 뒤 채팅창을 펼치고 접어도 포피바라 자리(right/bottom)는 그대로이고 left/top 으로 바뀌지 않는다', () => {
  render(<Popybara pageKey="home" request={null} approvalDocId={null} onHide={() => undefined} />);
  const box = popyBox();
  box.getBoundingClientRect = () => ({ left: 400, top: 300, right: 500, bottom: 400, width: 100, height: 100, x: 400, y: 300, toJSON: () => ({}) });
  fireEvent.pointerDown(charButton(), { button: 0, pointerId: 1, clientX: 100, clientY: 100 });
  fireEvent.pointerMove(charButton(), { pointerId: 1, clientX: 90, clientY: 80 });
  fireEvent.pointerUp(charButton(), { pointerId: 1, clientX: 90, clientY: 80 });
  // 끈 직후 브라우저가 보내는 클릭(무시된다)
  fireEvent.click(charButton());
  const right = `${window.innerWidth - 500 + 10}px`;
  const bottom = `${window.innerHeight - 400 + 20}px`;
  expect(box.style.right).toBe(right);
  expect(box.style.bottom).toBe(bottom);
  fireEvent.click(charButton());
  flush();
  expect(box.classList.contains('mini')).toBe(false);
  expect(box.style.right).toBe(right);
  expect(box.style.bottom).toBe(bottom);
  fireEvent.click(screen.getByRole('button', { name: '채팅 접기' }));
  expect(box.classList.contains('mini')).toBe(true);
  expect(box.style.right).toBe(right);
  expect(box.style.bottom).toBe(bottom);
  expect(box.style.left).toBe('');
  expect(box.style.top).toBe('');
});

test('조금만 움직인 클릭은 드래그가 아니라 말풍선을 펼친다', () => {
  render(<Popybara pageKey="home" request={null} approvalDocId={null} onHide={() => undefined} />);
  const box = popyBox();
  fireEvent.pointerDown(charButton(), { button: 0, pointerId: 1, clientX: 100, clientY: 100 });
  fireEvent.pointerMove(charButton(), { pointerId: 1, clientX: 102, clientY: 101 });
  fireEvent.pointerUp(charButton(), { pointerId: 1, clientX: 102, clientY: 101 });
  fireEvent.click(charButton());
  expect(box.style.right).toBe('');
  expect(box.classList.contains('mini')).toBe(false);
});

test('화면 밖으로 끌어도 화면 안에 붙잡힌다', () => {
  render(<Popybara pageKey="home" request={null} approvalDocId={null} onHide={() => undefined} />);
  const box = popyBox();
  fireEvent.pointerDown(charButton(), { button: 0, pointerId: 1, clientX: 100, clientY: 100 });
  fireEvent.pointerMove(charButton(), { pointerId: 1, clientX: -500, clientY: 99999 });
  fireEvent.pointerUp(charButton(), { pointerId: 1, clientX: -500, clientY: 99999 });
  expect(box.style.right).toBe(`${window.innerWidth - 8}px`);
  expect(box.style.bottom).toBe('8px');
});

/** 의뢰서 화면 흉내 — 단계 정보를 등록만 한다. */
const FakeRequestPage: React.FC = () => {
  usePopybaraRequest(makeRequest({ step: 2 }));
  return <Link to="/history">go-history</Link>;
};

test('전역 Host: 의뢰서 화면이 등록한 단계를 안내하고, 다른 화면으로 가면 경로 미리보기를 걷고 그 화면 인사말을 한다', () => {
  render(
    <MemoryRouter initialEntries={['/request']}>
      <PopybaraProvider>
        <FakeRequestPage />
        <PopybaraHost />
      </PopybaraProvider>
    </MemoryRouter>,
  );
  flush();
  expect(screen.getByText(/MAP 정보 단계예요/)).toBeTruthy();
  expect(screen.getByText('결재 경로 미리보기')).toBeTruthy();
  fireEvent.click(screen.getByText('go-history'));
  flush();
  expect(screen.getByText(/이력 조회예요/)).toBeTruthy();
  expect(screen.queryByText('결재 경로 미리보기')).toBeNull();
});

test('전역 Host: 숨기면 부르기 버튼만 남고, 누르면 다시 나타난다', () => {
  localStorage.removeItem('popybara_hidden');
  render(
    <MemoryRouter initialEntries={['/']}>
      <PopybaraProvider>
        <PopybaraHost />
      </PopybaraProvider>
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole('button', { name: '포피바라 숨기기' }));
  expect(screen.queryByRole('button', { name: /말풍선 열고 닫기/ })).toBeNull();
  expect(localStorage.getItem('popybara_hidden')).toBe('1');
  fireEvent.click(screen.getByRole('button', { name: /포피바라 부르기/ }));
  expect(charButton()).toBeTruthy();
  expect(localStorage.getItem('popybara_hidden')).toBeNull();
});

// ----- 홈 첫 인사(2026-12-11) -----

const renderHostAt = (path: string) => render(
  <MemoryRouter initialEntries={[path]}>
    <PopybaraProvider>
      <PopybaraHost />
    </PopybaraProvider>
  </MemoryRouter>,
);

const GREETING = /안녕하세요 김의뢰님! 저는 포피바라예요\. 모르는게 있으면 질문해주세요/;
// claude 수정 (2026-12-14): 이름 인사 다음에 끌어 옮기기·크기 조절 안내 말풍선을 하나 더 띄운다
const GREETING_GUIDE = '저를 끌어서 원하는 곳으로 자유롭게 옮겨 보세요. 말풍선 왼쪽 위 모서리를 끌면 크기도 바꿀 수 있어요.';

// claude 수정 (2026-12-11): 인사하는 날에는 홈 소개를 하지 않는다(인사말만)
test('홈 첫 인사: 그날 처음 홈에 오면 말풍선을 펼치고 이름을 불러 인사만 하고(홈 소개 없음), 손을 흔든다', () => {
  localStorage.removeItem('popybara_hidden');
  jest.setSystemTime(new Date(2026, 11, 11, 9, 0, 0));
  const { container } = renderHostAt('/');
  expect(popyBox().classList.contains('mini')).toBe(false);
  flush();
  expect(screen.getByText(GREETING)).toBeTruthy();
  expect(screen.getByText(GREETING_GUIDE)).toBeTruthy();
  expect(screen.queryByText(/홈이에요/)).toBeNull();
  // 손 흔들기는 SVG 의 CSS 클래스로만 드러나 DOM 으로 확인한다.
  // eslint-disable-next-line testing-library/no-container, testing-library/no-node-access
  expect(container.querySelector('.popy-svg.wave')).not.toBeNull();
  expect(localStorage.getItem(GREETED_KEY)).toBe('2026-12-11');
});

test('홈 첫 인사: 같은 날 다시 홈에 오면 인사하지 않고 말풍선도 접힌 채로 둔다', () => {
  localStorage.removeItem('popybara_hidden');
  jest.setSystemTime(new Date(2026, 11, 11, 9, 0, 0));
  localStorage.setItem(GREETED_KEY, '2026-12-11');
  renderHostAt('/');
  flush();
  expect(popyBox().classList.contains('mini')).toBe(true);
  expect(screen.queryByText(GREETING)).toBeNull();
});

test('홈 첫 인사: 날짜가 바뀌면 다시 인사한다', () => {
  localStorage.removeItem('popybara_hidden');
  jest.setSystemTime(new Date(2026, 11, 11, 23, 0, 0));
  const view = renderHostAt('/');
  flush();
  expect(screen.getByText(GREETING)).toBeTruthy();
  view.unmount();

  jest.setSystemTime(new Date(2026, 11, 12, 8, 0, 0));
  renderHostAt('/');
  flush();
  expect(screen.getByText(GREETING)).toBeTruthy();
  expect(localStorage.getItem(GREETED_KEY)).toBe('2026-12-12');
});

test('홈 첫 인사: 홈이 아닌 화면에서는 인사하지 않고, 인사한 날로 기록하지도 않는다', () => {
  localStorage.removeItem('popybara_hidden');
  renderHostAt('/history');
  flush();
  expect(screen.queryByText(GREETING)).toBeNull();
  expect(popyBox().classList.contains('mini')).toBe(true);
  expect(localStorage.getItem(GREETED_KEY)).toBeNull();
});

test('홈 첫 인사: 숨겨 둔 동안은 인사하지 않고, 다시 부르면 그때 인사한다', () => {
  localStorage.setItem('popybara_hidden', '1');
  renderHostAt('/');
  flush();
  expect(localStorage.getItem(GREETED_KEY)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /포피바라 부르기/ }));
  flush();
  expect(screen.getByText(GREETING)).toBeTruthy();
  localStorage.removeItem('popybara_hidden');
});

test('홈 첫 인사: 이름이 비어 있으면 이름 없이 인사한다', () => {
  localStorage.removeItem('popybara_hidden');
  mockAuth.user = { id: 7, name: '' };
  renderHostAt('/');
  flush();
  expect(screen.getByText(/^안녕하세요! 저는 포피바라예요/)).toBeTruthy();
});

test('홈 첫 인사: StrictMode 로 effect 가 두 번 돌아도 인사가 사라지지 않는다', () => {
  localStorage.removeItem('popybara_hidden');
  render(
    <React.StrictMode>
      <MemoryRouter initialEntries={['/']}>
        <PopybaraProvider>
          <PopybaraHost />
        </PopybaraProvider>
      </MemoryRouter>
    </React.StrictMode>,
  );
  flush();
  expect(screen.getByText(GREETING)).toBeTruthy();
  expect(screen.queryByText(/홈이에요/)).toBeNull();
});

// ----- 홈 첫 인사 자리(2026-12-11): '제품 소개 지도' 제목 오른쪽에 나타난다 -----

/** 홈 흉내 — 제목 글자에 기준점을 달고, 그 자리(getBoundingClientRect)를 정해 둔다. */
const FakeHomeTitle: React.FC = () => (
  <>
    <span
      data-popy-anchor="home-title"
      ref={(el) => {
        if (el) el.getBoundingClientRect = () => ({ left: 300, right: 500, top: 120, bottom: 180, width: 200, height: 60, x: 300, y: 120, toJSON: () => ({}) });
      }}
    >
      제품 소개 지도
    </span>
    <Link to="/history">go-history</Link>
  </>
);

const renderHomeWithTitle = () => render(
  <MemoryRouter initialEntries={['/']}>
    <PopybaraProvider>
      <FakeHomeTitle />
      <PopybaraHost />
    </PopybaraProvider>
  </MemoryRouter>,
);

// claude 수정 (2026-12-14): 펼친 채팅창 왼쪽 위가 제목 옆에 오도록 포피바라 자리(right/bottom)를 정한다 — jsdom 은 위젯 크기가 0 이라 화면 폭·높이에서 그 점까지의 거리가 된다
test('홈 첫 인사 자리: 인사할 때 제목 오른쪽 끝 + 간격, 제목 높이에 채팅창이 펼쳐지고, 다른 화면으로 가도 그 자리에 있다', () => {
  localStorage.removeItem('popybara_hidden');
  renderHomeWithTitle();
  flush();
  expect(screen.getByText(GREETING)).toBeTruthy();
  const right = `${window.innerWidth - 524}px`;
  const bottom = `${window.innerHeight - 120}px`;
  expect(popyBox().style.right).toBe(right);
  expect(popyBox().style.bottom).toBe(bottom);
  fireEvent.click(screen.getByText('go-history'));
  flush();
  expect(popyBox().style.right).toBe(right);
  expect(popyBox().style.bottom).toBe(bottom);
});

test('홈 첫 인사 자리: 같은 날 다시 오면(인사 안 함) 원래 자리(오른쪽 아래)에 있다', () => {
  localStorage.removeItem('popybara_hidden');
  localStorage.setItem(GREETED_KEY, (() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  })());
  renderHomeWithTitle();
  flush();
  expect(screen.queryByText(GREETING)).toBeNull();
  expect(popyBox().style.right).toBe('');
  expect(popyBox().style.bottom).toBe('');
});

test('홈 첫 인사 자리: 제목을 찾지 못하면 원래 자리(오른쪽 아래)에서 인사한다', () => {
  localStorage.removeItem('popybara_hidden');
  renderHostAt('/');
  flush();
  expect(screen.getByText(GREETING)).toBeTruthy();
  expect(popyBox().style.right).toBe('');
});

// ----- 채팅창 다듬기(2026-12-11): X/LLM 선택·대화 쌓기·오래 걸림 안내·크기 조절 -----

const modeButton = (name: string) => screen.getByRole('button', { name });
/** 대화 영역 — 키운 높이(inline style)를 확인하려고 DOM 으로 찾는다. */
// eslint-disable-next-line testing-library/no-node-access
const msgsBox = () => document.querySelector('.popy-msgs') as HTMLElement;

test('답변 방식: 기본은 AI 분석이 골라져 있고 설명이 보이며, X 로 물으면 skip_agent 없이 보낸다', async () => {
  mockState.answer = '답이에요.';
  renderPopy();
  await act(async () => { await Promise.resolve(); });
  expect(modeButton('AI 분석').getAttribute('aria-pressed')).toBe('true');
  expect(modeButton('LLM').getAttribute('aria-pressed')).toBe('false');
  expect(screen.getByText(/AI 분석: 문서를 살펴보며 자세히 분석해요/)).toBeTruthy();
  askQuestion('질문');
  await screen.findByText('답이에요.');
  expect(mockState.calls[0].skip_agent).toBeUndefined();
});

test('답변 방식: LLM 을 고르면 X 를 건너뛰고(skip_agent) 바로 LLM 에 묻는다', async () => {
  mockState.agentJob = 'job-9';
  mockState.answer = 'LLM 답이에요.';
  renderPopy();
  await act(async () => { await Promise.resolve(); });
  fireEvent.click(modeButton('LLM'));
  expect(modeButton('LLM').getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByText(/LLM: 빠르게 답해요/)).toBeTruthy();
  askQuestion('질문');
  expect(await screen.findByText('LLM 답이에요.')).toBeTruthy();
  expect(mockState.calls[0].skip_agent).toBe(true);
  expect(screen.queryByText(/분석하고 있어요/)).toBeNull();
});

test('답변 방식: 서버에 X 가 없으면 X 를 끄고 LLM 으로 고르며 쓸 수 없다고 알린다', async () => {
  mockState.agentAvailable = false;
  mockState.answer = 'LLM 답이에요.';
  renderPopy();
  await act(async () => { await Promise.resolve(); });
  expect((modeButton('AI 분석') as HTMLButtonElement).disabled).toBe(true);
  expect(modeButton('LLM').getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByText(/지금은 AI 분석을 쓸 수 없어요/)).toBeTruthy();
  askQuestion('질문');
  await screen.findByText('LLM 답이에요.');
  expect(mockState.calls[0].skip_agent).toBe(true);
});

test('답변 방식: X 사용 여부를 확인하지 못하면 X 를 고를 수 있게 둔다', async () => {
  mockState.configFail = true;
  renderPopy();
  await act(async () => { await Promise.resolve(); });
  expect((modeButton('AI 분석') as HTMLButtonElement).disabled).toBe(false);
  expect(modeButton('AI 분석').getAttribute('aria-pressed')).toBe('true');
});

test('대화 쌓기: 대화 기록 버튼이 없고, 질문·답·화면 안내가 지워지지 않고 아래로 쌓인다', async () => {
  mockState.answer = '첫 답이에요.';
  const { rerender } = render(<Popybara pageKey="approval" request={null} approvalDocId={null} onHide={() => undefined} />);
  flush();
  expect(screen.queryByRole('button', { name: '대화 기록' })).toBeNull();
  askQuestion('첫 질문');
  await screen.findByText('첫 답이에요.');
  rerender(<Popybara pageKey="history" request={null} approvalDocId={null} onHide={() => undefined} />);
  flush();
  mockState.answer = '둘째 답이에요.';
  askQuestion('둘째 질문');
  await screen.findByText('둘째 답이에요.');
  // 말이 쌓인 순서는 말풍선 DOM 순서로만 확인할 수 있다.
  // eslint-disable-next-line testing-library/no-node-access
  const texts = Array.from(document.querySelectorAll('.popy-mb')).map((el) => el.textContent ?? '');
  const order = ['결재 현황이에요', '첫 질문', '첫 답이에요.', '이력 조회예요', '둘째 질문', '둘째 답이에요.']
    .map((x) => texts.findIndex((tx) => tx.includes(x)));
  expect(order.every((i) => i >= 0)).toBe(true);
  expect([...order].sort((a, b) => a - b)).toEqual(order);
});

test('대화 쌓기: 답을 기다리는 동안 다른 화면으로 가도 답이 버려지지 않는다', async () => {
  mockState.hold = true;
  mockState.answer = '늦은 답이에요.';
  const { rerender } = render(<Popybara pageKey="approval" request={null} approvalDocId={null} onHide={() => undefined} />);
  flush();
  fireEvent.click(modeButton('LLM'));
  askQuestion('질문');
  rerender(<Popybara pageKey="history" request={null} approvalDocId={null} onHide={() => undefined} />);
  flush();
  await act(async () => { mockState.release?.(); });
  expect(await screen.findByText('늦은 답이에요.')).toBeTruthy();
  expect(screen.getByText(/이력 조회예요/)).toBeTruthy();
});

test('오래 걸림 안내: LLM 답을 10초 넘게 기다리면 사과 안내를 띄우고, 답이 오면 걷는다', async () => {
  mockState.hold = true;
  mockState.answer = '찾았어요.';
  renderPopy();
  await act(async () => { await Promise.resolve(); });
  fireEvent.click(modeButton('LLM'));
  askQuestion('질문');
  act(() => { jest.advanceTimersByTime(9000); });
  expect(screen.queryByText(/오래 걸려서 죄송해요/)).toBeNull();
  act(() => { jest.advanceTimersByTime(1000); });
  expect(screen.getByText('오래 걸려서 죄송해요. 금방 찾아드릴게요')).toBeTruthy();
  await act(async () => { mockState.release?.(); });
  expect(await screen.findByText('찾았어요.')).toBeTruthy();
  expect(screen.queryByText(/오래 걸려서 죄송해요/)).toBeNull();
});

test('오래 걸림 안내: X 분석이 10초 넘게 걸려도 띄우고, X 답이 오면 걷는다', async () => {
  mockState.agentJob = 'job-10';
  mockState.jobStatuses = [
    { status: 'running' }, { status: 'running' }, { status: 'running' }, { status: 'running' }, { status: 'running' },
    { status: 'done', answer: 'X 가 찾았어요.', source: 'agent' },
  ];
  renderPopy();
  flush();
  askQuestion('질문');
  await screen.findByText(/분석하고 있어요/);
  for (let i = 0; i < 5; i += 1) await pollOnce();
  expect(screen.getByText(/오래 걸려서 죄송해요/)).toBeTruthy();
  await pollOnce();
  expect(await screen.findByText('X 가 찾았어요.')).toBeTruthy();
  expect(screen.queryByText(/오래 걸려서 죄송해요/)).toBeNull();
});

test('크기 조절: 왼쪽 위 손잡이를 끌면 폭·대화 높이가 커지고, 브라우저에 기억해 다음에도 그 크기로 연다', () => {
  const view = render(<Popybara pageKey="history" request={null} approvalDocId={null} onHide={() => undefined} />);
  fireEvent.click(charButton());
  const handle = screen.getByRole('button', { name: '끌어서 채팅창 크기 바꾸기' });
  fireEvent.pointerDown(handle, { button: 0, pointerId: 3, clientX: 600, clientY: 500 });
  fireEvent.pointerMove(handle, { pointerId: 3, clientX: 100, clientY: 100 });
  fireEvent.pointerUp(handle, { pointerId: 3, clientX: 100, clientY: 100 });
  const msgs = msgsBox();
  expect(popyBox().style.width).toBe('500px');
  expect(msgs.style.height).toBe('400px');
  expect(JSON.parse(localStorage.getItem('popybara_size') ?? '{}')).toEqual({ width: 500, height: 400 });
  view.unmount();

  render(<Popybara pageKey="history" request={null} approvalDocId={null} onHide={() => undefined} />);
  fireEvent.click(charButton());
  expect(popyBox().style.width).toBe('500px');
  expect(msgsBox().style.height).toBe('400px');
});

test('크기 조절: 기본 크기보다 작게 줄일 수는 없다', () => {
  render(<Popybara pageKey="history" request={null} approvalDocId={null} onHide={() => undefined} />);
  fireEvent.click(charButton());
  const handle = screen.getByRole('button', { name: '끌어서 채팅창 크기 바꾸기' });
  fireEvent.pointerDown(handle, { button: 0, pointerId: 4, clientX: 100, clientY: 100 });
  fireEvent.pointerMove(handle, { pointerId: 4, clientX: 900, clientY: 700 });
  fireEvent.pointerUp(handle, { pointerId: 4, clientX: 900, clientY: 700 });
  expect(popyBox().style.width).toBe('380px');
  const minHeight = Math.round(Math.min(360, window.innerHeight * 0.44));
  expect(msgsBox().style.height).toBe(`${minHeight}px`);
});

// claude 수정 (2026-12-14): 옮겨 둔 위젯도 포피바라 기준 right/bottom 으로 놓여, 크기를 바꿔도 그 값이 그대로다
test('크기 조절: 옮겨 둔 위젯은 포피바라(오른쪽 아래) 자리를 그대로 두고 왼쪽 위로 늘어난다', () => {
  render(<Popybara pageKey="history" request={null} approvalDocId={null} onHide={() => undefined} />);
  fireEvent.click(charButton());
  const box = popyBox();
  box.getBoundingClientRect = () => ({ left: 400, top: 300, right: 780, bottom: 700, width: 380, height: 400, x: 400, y: 300, toJSON: () => ({}) });
  fireEvent.pointerDown(charButton(), { button: 0, pointerId: 5, clientX: 10, clientY: 10 });
  fireEvent.pointerMove(charButton(), { pointerId: 5, clientX: 20, clientY: 20 });
  fireEvent.pointerUp(charButton(), { pointerId: 5, clientX: 20, clientY: 20 });
  const right = `${window.innerWidth - 780 - 10}px`;
  const bottom = `${window.innerHeight - 700 - 10}px`;
  expect(box.style.right).toBe(right);
  expect(box.style.bottom).toBe(bottom);
  const handle = screen.getByRole('button', { name: '끌어서 채팅창 크기 바꾸기' });
  fireEvent.pointerDown(handle, { button: 0, pointerId: 6, clientX: 400, clientY: 300 });
  fireEvent.pointerMove(handle, { pointerId: 6, clientX: 300, clientY: 250 });
  fireEvent.pointerUp(handle, { pointerId: 6, clientX: 300, clientY: 250 });
  // 폭은 0(jsdom) → 100 이지만 가장 작은 폭 380 으로 붙잡힌다.
  expect(box.style.width).toBe('380px');
  expect(box.style.right).toBe(right);
  expect(box.style.bottom).toBe(bottom);
  expect(box.style.left).toBe('');
});

// ----- 한 채팅에 답변 방식 하나(2026-12-11) -----

test('답변 방식 고정: 첫 질문을 보내면 고르지 않은 쪽이 꺼지고 [새 채팅]에서 바꿀 수 있다고 알린다', async () => {
  mockState.answer = '답이에요.';
  renderPopy();
  await act(async () => { await Promise.resolve(); });
  expect(screen.queryByText(/답변 방식은 \[새 채팅\]에서 바꿀 수 있어요/)).toBeNull();
  askQuestion('질문');
  await screen.findByText('답이에요.');
  expect((modeButton('LLM') as HTMLButtonElement).disabled).toBe(true);
  expect((modeButton('AI 분석') as HTMLButtonElement).disabled).toBe(false);
  expect(modeButton('AI 분석').getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByText(/답변 방식은 \[새 채팅\]에서 바꿀 수 있어요/)).toBeTruthy();
  fireEvent.click(modeButton('LLM'));
  expect(modeButton('AI 분석').getAttribute('aria-pressed')).toBe('true');
});

test('답변 방식 고정: 답을 기다리는 도중에도 바꿀 수 없다', async () => {
  mockState.agentJob = 'job-11';
  renderPopy();
  flush();
  askQuestion('질문');
  await screen.findByText(/분석하고 있어요/);
  expect((modeButton('LLM') as HTMLButtonElement).disabled).toBe(true);
});

test('답변 방식 고정: [새 채팅]을 누르면 풀리고 마지막에 고른 방식이 그대로 남는다', async () => {
  mockState.answer = '답이에요.';
  renderPopy();
  await act(async () => { await Promise.resolve(); });
  fireEvent.click(modeButton('LLM'));
  askQuestion('질문');
  await screen.findByText('답이에요.');
  expect((modeButton('AI 분석') as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: '새 채팅' }));
  expect((modeButton('AI 분석') as HTMLButtonElement).disabled).toBe(false);
  expect(modeButton('LLM').getAttribute('aria-pressed')).toBe('true');
  expect(screen.queryByText(/답변 방식은 \[새 채팅\]에서 바꿀 수 있어요/)).toBeNull();
  fireEvent.click(modeButton('AI 분석'));
  expect(modeButton('AI 분석').getAttribute('aria-pressed')).toBe('true');
});

test('버튼 이름: [채팅 접기]·[포피바라 숨기기]', () => {
  render(<Popybara pageKey="history" request={null} approvalDocId={null} onHide={() => undefined} />);
  expect(screen.getByRole('button', { name: '채팅 접기' })).toBeTruthy();
  expect(screen.getByRole('button', { name: '포피바라 숨기기' })).toBeTruthy();
});

// ----- AI 분석 접수 실패(2026-12-13): 서버가 LLM 으로 넘기지 않고 agent_failed 를 준다 -----

test('AI 분석으로 물으면 agent_only 를 보내고, LLM 으로 물으면 skip_agent 만 보낸다', async () => {
  mockState.answer = '답이에요.';
  renderPopy();
  await act(async () => { await Promise.resolve(); });
  askQuestion('첫 질문');
  await screen.findByText('답이에요.');
  expect(mockState.calls[0].agent_only).toBe(true);
  expect(mockState.calls[0].skip_agent).toBeUndefined();
  fireEvent.click(screen.getByRole('button', { name: '새 채팅' }));
  fireEvent.click(modeButton('LLM'));
  askQuestion('둘째 질문');
  await waitFor(() => expect(mockState.calls).toHaveLength(2));
  expect(mockState.calls[1].skip_agent).toBe(true);
  expect(mockState.calls[1].agent_only).toBeUndefined();
});

test('AI 분석 접수가 실패하면(agent_failed) LLM 답 없이 새 채팅에서 LLM 을 고르라고 알린다', async () => {
  mockState.agentStartFail = true;
  mockState.answer = 'LLM 이 답했어요.';
  renderPopy();
  await act(async () => { await Promise.resolve(); });
  askQuestion('질문');
  expect(await screen.findByText('AI 분석이 답하지 못했어요. [새 채팅]에서 LLM을 골라 다시 물어보세요.')).toBeTruthy();
  expect(screen.queryByText('LLM 이 답했어요.')).toBeNull();
  expect(mockState.calls).toHaveLength(1);
  expect(screen.queryByText(/오래 걸려서 죄송해요/)).toBeNull();
});

/**
 * claude 수정 (2026-12-18): STEP1 특이사항·변경 요청 목적 — RichTextEditor(캡처 이미지 첨부) 전환 회귀 테스트.
 *
 * - 옛 일반 글 저장분은 줄바꿈을 지킨 문단으로 편집기에 보이고, 손대지 않으면 저장값이 그대로 나간다.
 * - 편집기는 readOnly 를 처음 만들 때만 반영한다. 편집 문서는 불러오기 전(라인 미선택=잠금)에 먼저 그려지므로,
 *   불러온 뒤 잠금이 풀리면 실제로 입력 가능(contenteditable=true)해야 한다.
 * - 새 문서(라인 미선택)는 잠겨 있다.
 * 실제 RichTextEditor 를 그대로 쓴다(대체하지 않는다).
 */
import React from 'react';
import { render, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import RequestPage from './index';
import { ToastProvider } from '../../components/Toast';
import { INITIAL_DETAIL } from './constants';
import i18n from '../../i18n';

beforeAll(async () => {
  await i18n.changeLanguage('ko');
  // jsdom 에는 배치 계산 API 가 없어 실제 편집기(ProseMirror)가 마운트 중 멈춘다 — 이 파일에서만 빈 값으로 채운다.
  const emptyRect = () => ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) });
  document.elementFromPoint = () => null;
  Range.prototype.getBoundingClientRect = emptyRect as unknown as () => DOMRect;
  Range.prototype.getClientRects = (() => []) as unknown as () => DOMRectList;
});

const LEGACY_NOTE = '첫 줄\n\n셋째 줄 A<B';

jest.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    currentUser: { name: '홍길동', email: 'hong@example.com', department: '개발팀', username: 'hong', role: 'PL' },
  }),
}));

const mockState: { captured: unknown | null; doc: unknown | null } = { captured: null, doc: null };

jest.mock('../../api/client', () => ({
  documentsAPI: {
    get: () => Promise.resolve({ data: mockState.doc }),
    update: (_id: number, payload: unknown) => { mockState.captured = payload; return Promise.resolve({ data: { id: 1 } }); },
    create: (payload: unknown) => { mockState.captured = payload; return Promise.resolve({ data: { id: 1 } }); },
    getApproved: () => Promise.resolve({ data: [] }),
  },
  linesAPI: { list: () => Promise.resolve([{ name: '라인A' }, { name: '라인B' }, { name: '라인C' }]) },
  formOptionsAPI: {
    getProcesses: () => Promise.resolve(['조합법A']),
    getProducts: () => Promise.resolve(['AAAAAAAA-0001', 'AAAAAAAA-0002', 'BBBBBBBB-0001', 'CCCCCCCC-0001']),
    getProcessId: () => Promise.resolve(['PROC_X1']),
    getLayerIds: () => Promise.resolve([]),
    getMapNames: (line: string) => Promise.resolve((({ 라인A: ['AAAAAAAA'], 라인B: ['BBBBBBBB'], 라인C: [] }) as Record<string, string[]>)[line] ?? []),
    getMapInfo: () => Promise.resolve({ AAA1: null, AAA2: null, AAA3: null }),
    getJobFileLayer: () => Promise.resolve([]),
    getOvlLayer: () => Promise.resolve([]),
    getBbExternalData: () => Promise.resolve([]),
    getBarcodeCandidates: () => Promise.resolve([]),
  },
  uploadImageAPI: { upload: () => Promise.resolve({}) },
  guidesAPI: { list: () => Promise.resolve({ data: { results: [], count: 0 } }) },
  usersAPI: { list: () => Promise.resolve({ data: [] }) },
  addressBooksAPI: { list: () => Promise.resolve([]) },
  userGroupsAPI: { list: () => Promise.resolve([]) },
}));

async function flushEffects(times = 15) {
  for (let i = 0; i < times; i += 1) {
    // eslint-disable-next-line no-await-in-loop
    // 마이크로태스크만 흘리면 waitFor(act 밖) 동안 React 스케줄러(매크로태스크)에 쌓인 렌더·effect 가
    // 남아 옵션 로드가 끝나기 전에 다음 단계로 넘어가는 간헐 실패가 난다 — setTimeout 0 으로 매크로태스크까지 양보한다.
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  }
}

/** 특이사항 라벨이 있는 form-group 안의 편집 영역(ProseMirror) */
function purposeNoteEditor(container: HTMLElement): HTMLElement {
  const labels = Array.from(container.querySelectorAll('label.form-label')) as HTMLElement[];
  const label = labels.find((l) => l.textContent?.trim() === i18n.t('request.change_purpose_note'));
  if (!label) throw new Error('특이사항 라벨을 찾지 못했다');
  const editor = label.parentElement?.querySelector('.ProseMirror');
  if (!editor) throw new Error('특이사항 편집기를 찾지 못했다');
  return editor as HTMLElement;
}

async function renderPage(editDoc: boolean) {
  mockState.doc = editDoc ? {
    id: 7,
    status: 'draft',
    additional_notes: JSON.stringify({
      detail: {
        ...INITIAL_DETAIL,
        line: '라인A',
        process_selection: '조합법A',
        partid_selection: 'AAAAAAAA-0001',
        process_id: 'PROC_X1',
        request_purpose: '신규',
        customer_requirement: '요구사항',
        map_type: 'NEW',
        change_purpose_note: LEGACY_NOTE,
      },
    }),
  } : null;
  const view = render(
    <MemoryRouter initialEntries={[editDoc ? { pathname: '/request', state: { editDocId: 7 } } : '/request']}>
      <ToastProvider>
        <RequestPage />
      </ToastProvider>
    </MemoryRouter>
  );
  await flushEffects(30);
  return view;
}

describe('STEP1 특이사항 — 이미지 첨부 편집기', () => {
  beforeEach(() => {
    mockState.captured = null;
    mockState.doc = null;
    localStorage.clear();
  });

  it('옛 일반 글 문서를 불러오면 문단으로 보이고, 잠금이 풀려 입력할 수 있다', async () => {
    const { container } = await renderPage(true);
    const editor = purposeNoteEditor(container);
    expect(editor.getAttribute('contenteditable')).toBe('true');
    const paragraphs = Array.from(editor.querySelectorAll('p')).map((p) => p.textContent);
    expect(paragraphs).toEqual(['첫 줄', '', '셋째 줄 A<B']);
  });

  it('손대지 않고 임시저장하면 옛 일반 글이 그대로 저장된다', async () => {
    await renderPage(true);
    const saveBtn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.includes('💾'));
    if (!saveBtn) throw new Error('임시저장 버튼을 찾지 못했다');
    await act(async () => { (saveBtn as HTMLButtonElement).click(); });
    await flushEffects();
    const payload = mockState.captured as { additional_notes: string } | null;
    if (!payload) throw new Error('임시저장 payload 를 캡처하지 못했다');
    expect(JSON.parse(payload.additional_notes).detail.change_purpose_note).toBe(LEGACY_NOTE);
  });

  it('새 문서(라인 미선택)에서는 특이사항 편집기가 잠겨 있다', async () => {
    const { container } = await renderPage(false);
    expect(purposeNoteEditor(container).getAttribute('contenteditable')).toBe('false');
  });
});

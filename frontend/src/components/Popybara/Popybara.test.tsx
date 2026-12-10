/**
 * claude 수정 (2026-12-10): 포피바라(의뢰서 작성 도우미) 테스트 신설 —
 * 단계 안내·결재 경로 미리보기 표시·요청 목적 변경 예고·오류 안내·가이드 질문·숨기기.
 *
 * ⚠️ CRA jest 설정은 resetMocks: true 라 jest.mock 은 평범한 함수 + mockState 로 쓴다.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import Popybara, { PopybaraErrorEvent } from './Popybara';
import { RoutePreviewState } from './useRoutePreview';
import i18n from '../../i18n';

const mockState: { search: string; guides: unknown[]; fail: boolean } = { search: '', guides: [], fail: false };

jest.mock('../../api/client', () => ({
  guidesAPI: {
    list: (params: { search?: string }) => {
      mockState.search = params.search ?? '';
      return mockState.fail
        ? Promise.reject(new Error('x'))
        : Promise.resolve({ data: { results: mockState.guides, count: mockState.guides.length } });
    },
  },
}));

const STEPS = ['의뢰 상세', 'MAP 정보', 'J-ayer 정보', 'O-ayer 정보', '뼈찜 정보'];
const ROUTE: RoutePreviewState = { zones: [['PL'], [], ['P', 'O', 'RA']], loading: false, error: false };

type Overrides = Partial<React.ComponentProps<typeof Popybara>>;

const renderPopy = (o: Overrides = {}) => {
  const props: React.ComponentProps<typeof Popybara> = {
    step: 1,
    lastStep: 5,
    stepLabels: STEPS,
    requestPurpose: '',
    missingRequired: [],
    expectedPurpose: '',
    route: { zones: null, loading: false, error: false },
    errorEvent: null,
    errorTargetSelector: '.form-error',
    scopeSelector: '[data-popy-scope]',
    onOpenFeatureGuide: () => undefined,
    onHide: () => undefined,
    ...o,
  };
  const view = render(<Popybara {...props} />);
  return { ...view, props };
};

beforeAll(async () => {
  await i18n.changeLanguage('ko');
});

beforeEach(() => {
  jest.useFakeTimers();
  mockState.search = '';
  mockState.guides = [];
  mockState.fail = false;
});

afterEach(() => {
  jest.useRealTimers();
});

const flush = () => act(() => { jest.runOnlyPendingTimers(); });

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
  const { rerender, props } = renderPopy({ step: 3, requestPurpose: '신규', expectedPurpose: '신규' });
  flush();
  rerender(<Popybara {...props} expectedPurpose="차용" />);
  flush();
  expect(screen.getByText(/"신규" → "차용"/)).toBeTruthy();
});

test('검증 오류를 받으면 건수·내용과 이동 버튼을 보여 준다', () => {
  const ev: PopybaraErrorEvent = { id: 1, messages: ['라인이 비어 있어요.', '조리법이 비어 있어요.'] };
  const { rerender, props } = renderPopy();
  flush();
  rerender(<Popybara {...props} errorEvent={ev} />);
  flush();
  expect(screen.getByText(/2건을 고쳐 주세요/)).toBeTruthy();
  expect(screen.getByText(/1\. 라인이 비어 있어요\./)).toBeTruthy();
  expect(screen.getByRole('button', { name: '가리키는 칸으로 이동' })).toBeTruthy();
});

test('질문하면 가이드를 검색해 제목·미리보기와 기능 가이드 열기 버튼을 준다', async () => {
  mockState.guides = [
    { id: 3, guide_type: 'feature', feature_key: 'step2_num_check', title: '숫자 확인 필수', content: '<p>기준값 <b>이상</b>이면 사진 2장</p>', author_name: 'a', author_role: 'MASTER', created_at: '', updated_at: '' },
  ];
  const opened: string[] = [];
  renderPopy({ onOpenFeatureGuide: (fk) => { opened.push(fk); } });
  flush();
  fireEvent.change(screen.getByLabelText(/포피바라에게 묻기/), { target: { value: '숫자 확인' } });
  fireEvent.submit(screen.getByLabelText(/포피바라에게 묻기/).closest('form') as HTMLFormElement);
  await waitFor(() => expect(screen.getByText('숫자 확인 필수')).toBeTruthy());
  expect(mockState.search).toBe('숫자 확인');
  expect(screen.getByText('기준값 이상이면 사진 2장')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '가이드 열기' }));
  expect(opened).toEqual(['step2_num_check']);
});

test('가이드가 없으면 못 찾았다고 답한다', async () => {
  renderPopy();
  flush();
  fireEvent.change(screen.getByLabelText(/포피바라에게 묻기/), { target: { value: '없는 말' } });
  fireEvent.submit(screen.getByLabelText(/포피바라에게 묻기/).closest('form') as HTMLFormElement);
  await waitFor(() => expect(screen.getByText(/관련 글을 못 찾았어요/)).toBeTruthy());
});

test('숨기기 버튼은 onHide 를 부른다', () => {
  let hidden = false;
  renderPopy({ onHide: () => { hidden = true; } });
  fireEvent.click(screen.getByRole('button', { name: '숨기기' }));
  expect(hidden).toBe(true);
});

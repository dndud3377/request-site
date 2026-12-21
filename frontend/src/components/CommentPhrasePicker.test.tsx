/**
 * 사유 입력 창 '내 문구' — 저장·선택(뒤에 이어 붙이기)·삭제·불러오기 상태.
 *
 * ⚠️ CRA jest 설정은 resetMocks: true 라 jest.fn 구현이 매 테스트마다 지워진다 → API 목은 평범한 함수 + 상태 객체로 쓴다.
 */
import React, { useState } from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import i18n from '../i18n';
import CommentPhrasePicker, { appendPhrase, COMMENT_PHRASE_MAX } from './CommentPhrasePicker';
import { ToastProvider } from './Toast';
import { CommentPhrase, CommentPhraseContext } from '../types';

const mockState: {
  phrases: CommentPhrase[];
  listCalls: CommentPhraseContext[];
  failList: boolean;
  nextId: number;
} = { phrases: [], listCalls: [], failList: false, nextId: 100 };

jest.mock('../api/client', () => ({
  commentPhrasesAPI: {
    list: (context: CommentPhraseContext) => {
      mockState.listCalls.push(context);
      if (mockState.failList) return Promise.reject(new Error('fail'));
      return Promise.resolve(mockState.phrases.filter((p) => p.context === context));
    },
    create: (context: CommentPhraseContext, text: string) => {
      const created = { id: mockState.nextId++, context, text };
      mockState.phrases.push(created);
      return Promise.resolve(created);
    },
    delete: (id: number) => {
      mockState.phrases = mockState.phrases.filter((p) => p.id !== id);
      return Promise.resolve();
    },
  },
}));

function Harness({ context = 'agree', initial = '' }: { context?: CommentPhraseContext; initial?: string }) {
  const [value, setValue] = useState(initial);
  return (
    <ToastProvider>
      <CommentPhrasePicker context={context} value={value} onChange={setValue} />
      <textarea aria-label="comment" value={value} onChange={(e) => setValue(e.target.value)} />
    </ToastProvider>
  );
}

const textarea = () => screen.getByLabelText('comment') as HTMLTextAreaElement;
const saveButton = () => screen.getByRole('button', { name: /지금 문구 저장/ });
const openDropdown = () => fireEvent.click(screen.getByRole('button', { name: /내 문구/ }));

beforeAll(async () => { await i18n.changeLanguage('ko'); });
beforeEach(() => {
  mockState.phrases = [];
  mockState.listCalls = [];
  mockState.failList = false;
  mockState.nextId = 100;
});

describe('appendPhrase', () => {
  test('빈 칸이면 문구만, 글이 있으면 줄을 바꿔 뒤에 붙인다(끝 공백·줄바꿈 정리)', () => {
    expect(appendPhrase('', '이상 없음')).toBe('이상 없음');
    expect(appendPhrase('   ', '이상 없음')).toBe('이상 없음');
    expect(appendPhrase('첫 줄\n\n', '이상 없음')).toBe('첫 줄\n이상 없음');
  });
});

describe('CommentPhrasePicker', () => {
  test('위치(context)별 목록만 불러오고, 고르면 칸 뒤에 이어 붙는다', async () => {
    mockState.phrases = [
      { id: 1, context: 'agree', text: '검토 결과 이상 없습니다.' },
      { id: 2, context: 'reject', text: '자료 보완 부탁드립니다.' },
    ];
    render(<Harness context="agree" initial="ST 확인" />);
    await waitFor(() => expect(mockState.listCalls).toEqual(['agree']));
    openDropdown();
    expect(screen.queryByText('자료 보완 부탁드립니다.')).toBeNull();
    fireEvent.click(await screen.findByRole('option', { name: '검토 결과 이상 없습니다.' }));
    expect(textarea().value).toBe('ST 확인\n검토 결과 이상 없습니다.');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  test('칸의 글(앞뒤 공백 제거)을 저장하면 목록에 추가되고 같은 문구는 다시 저장할 수 없다', async () => {
    render(<Harness />);
    await waitFor(() => expect(mockState.listCalls).toHaveLength(1));
    expect((saveButton() as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(textarea(), { target: { value: '  일정 확인 후 합의합니다.  ' } });
    fireEvent.click(saveButton());
    await screen.findByText('내 문구로 저장했습니다.');
    expect(mockState.phrases).toEqual([{ id: 100, context: 'agree', text: '일정 확인 후 합의합니다.' }]);
    expect((saveButton() as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('이미 저장된 문구입니다.')).toBeTruthy();
    openDropdown();
    expect(screen.getByRole('option', { name: '일정 확인 후 합의합니다.' })).toBeTruthy();
  });

  test(`${COMMENT_PHRASE_MAX}개가 차면 저장할 수 없다`, async () => {
    mockState.phrases = Array.from({ length: COMMENT_PHRASE_MAX }, (_, i) => ({ id: i + 1, context: 'pause' as const, text: `사유 ${i}` }));
    render(<Harness context="pause" initial="새 사유" />);
    await screen.findByText(`최대 ${COMMENT_PHRASE_MAX}개까지 저장할 수 있습니다.`);
    expect((saveButton() as HTMLButtonElement).disabled).toBe(true);
  });

  test('삭제는 한 번 확인한 뒤 지운다(취소하면 그대로)', async () => {
    mockState.phrases = [{ id: 1, context: 'withdraw', text: '중복 상신이라 철회합니다.' }];
    render(<Harness context="withdraw" />);
    await waitFor(() => expect(mockState.listCalls).toHaveLength(1));
    openDropdown();
    fireEvent.click(await screen.findByRole('button', { name: '삭제' }));
    expect(screen.getByText('이 문구를 삭제할까요?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '취소' }));
    expect(screen.getByRole('option', { name: '중복 상신이라 철회합니다.' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '삭제' }));
    fireEvent.click(screen.getByRole('button', { name: '삭제' }));
    await screen.findByText('내 문구를 삭제했습니다.');
    expect(mockState.phrases).toEqual([]);
    expect(textarea().value).toBe('');
  });

  test('불러오기 실패 시 오류와 다시 시도, 목록이 비면 안내를 보인다', async () => {
    mockState.failList = true;
    render(<Harness context="reject" />);
    openDropdown();
    await screen.findByText('내 문구를 불러오지 못했습니다.');
    mockState.failList = false;
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    await screen.findByText(/저장한 문구가 없습니다/);
    expect(mockState.listCalls).toEqual(['reject', 'reject']);
  });
});

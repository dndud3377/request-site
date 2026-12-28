/**
 * 담당자·검토자 검색 선택 칸(MemberSearchSelect) — 검색·제외·선택·없음·로딩·오류 표시.
 */
import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import MemberSearchSelect, { MemberSearchSelectProps } from './MemberSearchSelect';
import ReviewItems from './ReviewItems';
import { UserWithRole } from '../types';
import i18n from '../i18n';

const member = (loginid: string, name: string, deptname = '개발팀'): UserWithRole => ({
  id: loginid.length, loginid, name, deptname, role: 'TE_E', mail: `${loginid}@c.com`,
});
const MEMBERS = [member('kim01', '김하나'), member('lee02', '이두리', '설비팀'), member('park03', '박세찬')];

const setup = (props: Partial<MemberSearchSelectProps> = {}) => {
  const onSelect = jest.fn();
  render(
    <MemberSearchSelect members={MEMBERS} onSelect={onSelect} placeholder="검색" emptyText="후보 없음" {...props} />
  );
  return { onSelect, input: screen.getByRole('textbox') as HTMLInputElement };
};
const optionNames = () => Array.from(document.querySelectorAll('.member-search-item strong')).map((n) => n.textContent);

beforeAll(async () => { await i18n.changeLanguage('ko'); });

test('칸을 누르면 전체 목록이 열리고 이름·ID·이메일·부서로 좁혀진다', () => {
  const { input } = setup();
  expect(optionNames()).toEqual([]);
  fireEvent.focus(input);
  expect(optionNames()).toEqual(['김하나', '이두리', '박세찬']);
  fireEvent.change(input, { target: { value: '두리' } });
  expect(optionNames()).toEqual(['이두리']);
  fireEvent.change(input, { target: { value: 'PARK' } });
  expect(optionNames()).toEqual(['박세찬']);
  fireEvent.change(input, { target: { value: 'kim01@c' } });
  expect(optionNames()).toEqual(['김하나']);
  fireEvent.change(input, { target: { value: '설비' } });
  expect(optionNames()).toEqual(['이두리']);
  fireEvent.change(input, { target: { value: '없는사람' } });
  expect(screen.getByText('검색 결과 없음')).toBeTruthy();
});

test('여러 명을 쌓는 칸: 고르면 목록이 닫히고, 이어서 입력하면 제외된 사람 없이 다시 열린다', () => {
  const { input, onSelect } = setup({ excludeIds: ['kim01'] });
  fireEvent.focus(input);
  expect(optionNames()).toEqual(['이두리', '박세찬']);
  fireEvent.click(screen.getByText('이두리'));
  expect(onSelect).toHaveBeenCalledWith(MEMBERS[1]);
  expect(optionNames()).toEqual([]);
  fireEvent.change(input, { target: { value: '0' } });
  expect(optionNames()).toEqual(['이두리', '박세찬']);
});

test('한 명만 고르는 칸: 고른 이름을 보여 주고, 검색만 하다 벗어나면 기존 선택이 유지된다', () => {
  const { input } = setup({ selectedId: 'lee02' });
  expect(input.value).toBe('이두리');
  fireEvent.focus(input);
  expect(input.value).toBe('');
  fireEvent.change(input, { target: { value: '박' } });
  fireEvent.blur(input);
  expect(input.value).toBe('이두리');
  expect(optionNames()).toEqual([]);
});

test("'없음' 선택지는 미선택일 때 칸에 보이고, 검색 중에는 목록에서 빠진다", () => {
  const onSelectNone = jest.fn();
  const { input } = setup({ selectedId: '', noneLabel: '검토자 없음', onSelectNone });
  expect(input.value).toBe('검토자 없음');
  fireEvent.focus(input);
  expect(optionNames()[0]).toBe('검토자 없음');
  fireEvent.change(input, { target: { value: '김' } });
  expect(optionNames()).toEqual(['김하나']);
  fireEvent.change(input, { target: { value: '' } });
  fireEvent.click(screen.getByText('검토자 없음'));
  expect(onSelectNone).toHaveBeenCalledTimes(1);
});

test('불러오는 중·실패(다시 시도)·후보 없음을 각각 보여 준다', () => {
  const onRetry = jest.fn();
  const base = { members: [], onSelect: jest.fn(), placeholder: '검색', emptyText: '후보 없음', onRetry };
  const { rerender } = render(<MemberSearchSelect {...base} loading />);
  fireEvent.focus(screen.getByRole('textbox'));
  expect(screen.getByText('로딩 중...')).toBeTruthy();
  rerender(<MemberSearchSelect {...base} error />);
  fireEvent.click(screen.getByText('다시 시도'));
  expect(onRetry).toHaveBeenCalledTimes(1);
  rerender(<MemberSearchSelect {...base} />);
  expect(screen.getByText('후보 없음')).toBeTruthy();
});

test('포커스 없이 클릭만 해도 열리고 onOpen 은 한 번만 호출된다(가이드 투어 시연)', () => {
  const onOpen = jest.fn();
  const { input } = setup({ onOpen, optionTourId: 'assign-option' });
  act(() => input.click());
  act(() => input.click());
  expect(onOpen).toHaveBeenCalledTimes(1);
  expect(document.querySelectorAll('[data-tour="assign-option"]').length).toBe(1);
});

test('JOB 검토 항목: 이미 지정된 검토자를 빼고 검색해 지정한다', () => {
  const onAddReviewer = jest.fn();
  const noop = jest.fn();
  render(
    <ReviewItems
      items={[{
        id: 7, title: '항목', is_done: false,
        reviewers: [{ id: 1, loginid: 'kim01', name: '김하나', confirmed: false, confirmed_at: null }],
      } as unknown as React.ComponentProps<typeof ReviewItems>['items'][number]]}
      canEdit canConfirm currentLoginid="x" candidates={MEMBERS} notice={null}
      onAdd={noop} onRename={noop} onDelete={noop} onAddReviewer={onAddReviewer} onRemoveReviewer={noop} onConfirm={noop}
    />
  );
  fireEvent.focus(screen.getByLabelText('＋ 검토자 이름·ID 검색'));
  expect(optionNames()).toEqual(['이두리', '박세찬']);
  fireEvent.click(screen.getByText('박세찬'));
  expect(onAddReviewer).toHaveBeenCalledWith(7, 'park03');
});

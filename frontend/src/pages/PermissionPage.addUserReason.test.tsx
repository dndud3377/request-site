/**
 * claude 수정 (2026-12-28): '+ 사용자 추가'가 실패하면 실패한 사람마다 이름과 서버가 알려 준 이유를 보여 준다.
 */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import i18n from '../i18n';
import PermissionPage from './PermissionPage';
import { ToastProvider } from '../components/Toast';
import { usersAPI, userGroupsAPI } from '../api/client';
import { UserForAssignment } from '../types';

jest.mock('../contexts/AuthContext', () => {
  const currentUser = { id: 1, username: 'master', name: '관리자', role: 'MASTER', department: '', email: '' };
  return { useAuth: () => ({ currentUser, isLoading: false }) };
});
jest.mock('../api/client', () => ({
  ...jest.requireActual('../api/client'),
  usersAPI: { list: jest.fn(), forAssignment: jest.fn(), assignRole: jest.fn() },
  userGroupsAPI: { list: jest.fn() },
}));

const users = usersAPI as jest.Mocked<typeof usersAPI>;
const groups = userGroupsAPI as jest.Mocked<typeof userGroupsAPI>;

const candidate = (id: number, username: string, displayName: string): UserForAssignment => ({
  id, username, display_name: displayName, department: 'RFG', email: `${username}@company.com`, current_role: 'TE_R',
} as UserForAssignment);

const REASON = 'HTTP 400: 처리할 결재가 남아 있어 역할을 변경할 수 없습니다: 의뢰서A (RFG).';

/** 사용자 추가 창을 열어 이름으로 고르고 저장한다 */
const addUsers = async (names: string[]): Promise<void> => {
  render(<ToastProvider><PermissionPage /></ToastProvider>);
  fireEvent.click(await screen.findByText(`+ ${i18n.t('permission.add_user')}`));
  for (const name of names) {
    // 목록 검색칸과 안내 문구가 같다 — 추가 창의 검색칸은 뒤쪽이다
    const inputs = screen.getAllByPlaceholderText(i18n.t('permission.select_user_placeholder'));
    fireEvent.focus(inputs[inputs.length - 1]);
    fireEvent.mouseDown(await screen.findByText(name));
  }
  fireEvent.click(screen.getByRole('button', { name: i18n.t('permission.add_user') }));
};

beforeEach(async () => {
  await i18n.changeLanguage('ko');
  users.list.mockResolvedValue({ data: [] });
  users.forAssignment.mockResolvedValue({ data: [candidate(2, 'r1', '정국'), candidate(3, 'r2', '손흥민')] });
  groups.list.mockResolvedValue([]);
});

describe("권한 관리 — '+ 사용자 추가' 실패 이유", () => {
  it('모두 실패하면 이름과 서버가 알려 준 이유를 보여 준다', async () => {
    users.assignRole.mockRejectedValue(new Error(REASON));
    await addUsers(['정국']);
    expect(await screen.findByText(`정국: ${REASON}`)).toBeTruthy();
    expect(screen.queryByText(i18n.t('permission.add_success'))).toBeNull();
  });

  it('일부만 실패하면 인원 요약과 실패한 사람의 이유만 보여 준다', async () => {
    users.assignRole.mockImplementation(async (id: number) => {
      if (id === 2) throw new Error(REASON);
      return { data: {} as never };
    });
    await addUsers(['정국', '손흥민']);
    expect(await screen.findByText(`정국: ${REASON}`)).toBeTruthy();
    expect(screen.getByText(i18n.t('permission.add_partial_success', { succeeded: 1, failed: 1 }))).toBeTruthy();
    expect(screen.queryByText(new RegExp('^손흥민: '))).toBeNull();
  });

  it('모두 성공하면 성공 알림만 보여 준다', async () => {
    users.assignRole.mockResolvedValue({ data: {} as never });
    await addUsers(['정국']);
    expect(await screen.findByText(i18n.t('permission.add_success'))).toBeTruthy();
    await waitFor(() => expect(screen.queryByText(/^정국: /)).toBeNull());
  });
});

/**
 * claude 수정 (2026-12-10): STEP1 필수 칸 오류 문구가 내부 필드명(line·partid_selection) 대신
 * 화면 이름(라인·제품 이름)을 쓰는지 확인한다 — 토스트와 포피바라가 같은 문구를 보여 준다.
 */
import { render, screen, waitFor, act, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import RequestPage from './index';
import { ToastProvider } from '../../components/Toast';
import i18n from '../../i18n';

jest.mock('../../components/RichTextEditor', () => ({
  __esModule: true,
  default: ({ value }: { value: string }) => <div data-testid="rte">{value}</div>,
}));

jest.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    currentUser: { name: '홍길동', email: 'hong@example.com', department: '개발팀', username: 'hong', role: 'PL' },
  }),
}));

jest.mock('../../api/client', () => ({
  documentsAPI: {
    getApproved: () => Promise.resolve({ data: [] }),
    routePreview: () => Promise.resolve({ data: { zones: [] } }),
  },
  linesAPI: { list: () => Promise.resolve([{ name: '라인1' }]) },
  formOptionsAPI: {
    getProcesses: () => Promise.resolve([]),
    getProducts: () => Promise.resolve([]),
    getProcessId: () => Promise.resolve([]),
    getLayerIds: () => Promise.resolve([]),
    getMapNames: () => Promise.resolve([]),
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
  personalLayerFiltersAPI: { list: () => Promise.resolve([]), importItems: () => Promise.resolve([]) },
}));

beforeAll(async () => {
  await i18n.changeLanguage('ko');
});

test('STEP1 빈 필수 칸 오류 문구는 화면 이름을 쓴다', async () => {
  render(
    <MemoryRouter initialEntries={['/request']}>
      <ToastProvider>
        <RequestPage />
      </ToastProvider>
    </MemoryRouter>,
  );
  await act(async () => { await Promise.resolve(); });
  fireEvent.click(screen.getByRole('button', { name: /다음/ }));
  await waitFor(() => expect(screen.getAllByText('라인: 필수 입력 항목입니다.').length).toBeGreaterThan(0));
  expect(screen.getAllByText('제품 이름: 필수 입력 항목입니다.').length).toBeGreaterThan(0);
  expect(screen.queryByText(/^line: /)).toBeNull();
  expect(screen.queryByText(/partid_selection: /)).toBeNull();
});

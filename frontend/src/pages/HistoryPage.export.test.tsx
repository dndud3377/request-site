/**
 * claude 수정 (2026-12-26): 이력 조회 엑셀 다운로드 — 보이는 탭마다 시트 1장, 철회 시트는 MASTER 만.
 * 제목 옆 아이콘을 눌러 만들어진 통합 문서를 실제 xlsx 로 다시 읽어 확인한다.
 */
import React from 'react';
import ExcelJS from 'exceljs';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import HistoryPage from './HistoryPage';
import i18n from '../i18n';
import { documentsAPI, rejectionSnapshotsAPI, withdrawSnapshotsAPI } from '../api/client';
import { toSheetName } from '../utils/historyListExport';
import { formatDate, formatDateTime } from '../utils/date';

// CRA 의 resetMocks 가 테스트마다 jest.fn 구현을 지우므로 응답은 beforeEach 에서 넣는다.
jest.mock('../api/client', () => ({
  documentsAPI: { list: jest.fn(), get: jest.fn(), delete: jest.fn() },
  rejectionSnapshotsAPI: { list: jest.fn(), delete: jest.fn() },
  withdrawSnapshotsAPI: { list: jest.fn() },
  linesAPI: { list: () => Promise.resolve([{ id: 1, name: '라인1' }, { id: 2, name: 'A/B' }]) },
}));
jest.mock('../components/PagedDetailView', () => ({ __esModule: true, default: () => null }));
jest.mock('../components/ExportAllButton', () => ({ __esModule: true, default: () => null }));

const mockAuth = { currentUser: { id: 1, username: 'me', name: '나', role: 'PL', department: 'D', email: '' } };
jest.mock('../contexts/AuthContext', () => ({ useAuth: () => mockAuth }));
const mockToast = jest.fn();
jest.mock('../components/Toast', () => ({ useToast: () => mockToast }));

const PAGE_OVERFLOW_COUNT = 12; // 한 페이지(10건)를 넘는 건수
const SUBMITTED = '2026-12-01T03:00:00Z';
const ACTED = '2026-12-05T03:00:00Z';
const COMMON = ['번호', '라인', '목적', 'MAP 목적', '제목', '제품명', '의뢰자', '부서', '상태', '상신일'];

const notes = (line: string) => JSON.stringify({ detail: { line, request_purpose: '일반', map_type: 'NEW' } });
const makeDoc = (n: number) => ({
  id: n, title: `문서${n}`, requester_name: '홍길동', requester_department: 'PA1',
  requester_loginid: n === 1 ? 'me' : 'other', product_name: `P${n}`, status: 'approved',
  submitted_at: new Date(Date.parse(SUBMITTED) + n * 60000).toISOString(), created_at: SUBMITTED,
  additional_notes: notes(n % 2 ? '라인1' : 'A/B'),
  approval_steps: [{ id: n, agent: 'R', action: 'approved', acted_at: ACTED }],
});
const rejected = {
  id: 1, source_document_id: 50, title: '반려문서', product_name: 'PR', requester_name: '홍길동',
  requester_department: 'PA1', requester_loginid: 'me', submitted_at: SUBMITTED, additional_notes: notes('라인1'),
  approval_steps: [], round: 2, rejected_at: ACTED, rejected_agent: 'PV', rejected_by_name: '김반려',
  rejected_by_loginid: 'x', reject_comment: '값 오류', layer_drift_detected: false, layer_drift: null,
};
const withdrawn = {
  id: 1, source_document_id: 60, title: '철회문서', product_name: 'PW', requester_name: '홍길동',
  requester_department: 'PA1', requester_loginid: 'me', submitted_at: SUBMITTED, status_at_delete: 'under_review',
  additional_notes: notes('라인1'), approval_steps: [], round: 1, delete_path: 'master', reason: '비밀 철회 사유',
  confirmations: [], deleted_at: ACTED,
};

type Sheets = Record<string, string[][]>;
let captured: Blob | null = null;
let filename = '';

const setup = (role: string, docs: unknown[] = Array.from({ length: PAGE_OVERFLOW_COUNT }, (_, i) => makeDoc(i + 1)), rej: unknown[] = [rejected]) => {
  mockAuth.currentUser = { ...mockAuth.currentUser, role };
  (documentsAPI.list as jest.Mock).mockResolvedValue({ data: { results: docs } });
  (rejectionSnapshotsAPI.list as jest.Mock).mockResolvedValue({ data: rej });
  (withdrawSnapshotsAPI.list as jest.Mock).mockResolvedValue({ data: [withdrawn] });
  return render(<MemoryRouter><HistoryPage /></MemoryRouter>);
};
const exportButton = () => screen.getByRole<HTMLButtonElement>('button', { name: '엑셀 다운로드' });

/** 아이콘을 누르고, 내려받으려던 파일을 시트별 행 배열로 읽는다. */
const download = async (): Promise<Sheets> => {
  await waitFor(() => expect(exportButton().disabled).toBe(false));
  fireEvent.click(exportButton());
  await waitFor(() => expect(captured).not.toBeNull());
  const buf = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(captured as Blob);
  });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const out: Sheets = {};
  wb.eachSheet((ws) => {
    out[ws.name] = [];
    ws.eachRow((row) => out[ws.name].push((row.values as unknown[]).slice(1).map((v) => String(v))));
  });
  await waitFor(() => expect(exportButton().disabled).toBe(false));
  return out;
};

beforeEach(async () => {
  await i18n.changeLanguage('ko');
  captured = null;
  filename = '';
  URL.createObjectURL = (b: Blob | MediaSource) => { captured = b as Blob; return 'blob:test'; };
  URL.revokeObjectURL = () => undefined;
  HTMLAnchorElement.prototype.click = function click(this: HTMLAnchorElement) { filename = this.download; };
});

describe('이력 조회 엑셀 다운로드', () => {
  it('MASTER 가 아니면 철회 시트도 철회 내용도 없다', async () => {
    setup('PL');
    const sheets = await download();
    expect(Object.keys(sheets)).toEqual(['전체', 'MY', '라인1', 'A_B', '반려']);
    expect(JSON.stringify(sheets)).not.toContain('철회');
    expect(withdrawSnapshotsAPI.list).not.toHaveBeenCalled();
    expect(filename).toMatch(/^이력조회_\d{8}_\d{6}\.xlsx$/);
  });

  it('MASTER 는 마지막에 철회 시트가 붙는다', async () => {
    setup('MASTER');
    const sheets = await download();
    expect(Object.keys(sheets)).toEqual(['전체', 'MY', '라인1', 'A_B', '반려', '철회']);
    expect(sheets['철회']).toEqual([
      [...COMMON, '삭제일', '삭제 경로', '철회 사유'],
      ['1', '라인1', '일반', 'NEW', '철회문서', 'PW', '홍길동', 'PA1', i18n.t('common.status_under_review'),
        formatDateTime(SUBMITTED), formatDateTime(ACTED), 'MASTER 즉시 삭제', '비밀 철회 사유'],
    ]);
  });

  it('10건 페이지와 무관하게 탭별 전체 건수를 담고, 반려 시트에는 단계·반려자·사유·회차가 있다', async () => {
    setup('PL');
    const sheets = await download();
    expect(sheets['전체']).toHaveLength(PAGE_OVERFLOW_COUNT + 1);
    expect(sheets['전체'][0]).toEqual([...COMMON, '결재 완료일']);
    expect(sheets['전체'][1][10]).toBe(formatDate(ACTED));
    expect(sheets['MY'].slice(1).map((r) => r[4])).toEqual(['문서1']);
    expect(sheets['라인1'].slice(1).every((r) => r[1] === '라인1')).toBe(true);
    expect(sheets['라인1']).toHaveLength(PAGE_OVERFLOW_COUNT / 2 + 1);
    expect(sheets['반려'][0]).toEqual([...COMMON, '반려일', '반려 단계', '반려자', '반려 사유', '회차']);
    expect(sheets['반려'][1].slice(10)).toEqual([formatDate(ACTED), 'PHPSI 검토자', '김반려', '값 오류', '2']);
  });

  it('화면 정렬이 모든 시트에 적용된다', async () => {
    setup('PL');
    await waitFor(() => expect(exportButton().disabled).toBe(false));
    fireEvent.click(screen.getByText(/^상신일/));
    fireEvent.click(screen.getByText(/^상신일/)); // 내림차순
    const sheets = await download();
    expect(sheets['전체'][1][4]).toBe('문서12');
    expect(sheets['라인1'][1][4]).toBe('문서11');
  });

  it('보이는 이력이 하나도 없으면 누를 수 없다', async () => {
    setup('PL', [], []);
    await screen.findByText('조회된 이력이 없습니다.');
    expect(exportButton().disabled).toBe(true);
  });

  it('파일 생성이 실패하면 오류 토스트를 띄운다', async () => {
    setup('PL');
    await waitFor(() => expect(exportButton().disabled).toBe(false));
    URL.createObjectURL = () => { throw new Error('실패'); };
    fireEvent.click(exportButton());
    await waitFor(() => expect(mockToast).toHaveBeenCalledWith('엑셀 파일을 만들지 못했습니다. 다시 시도해 주세요.', 'error'));
  });
});

describe('toSheetName', () => {
  it('금지 문자·31자 초과·중복 이름을 정리한다', () => {
    const used = new Set<string>();
    expect(toSheetName('a/b:c', used)).toBe('a_b_c');
    expect(toSheetName('A_B_C', used)).toBe('A_B_C(2)');
    expect(toSheetName('x'.repeat(40), used)).toHaveLength(31);
    expect(toSheetName('x'.repeat(40), used)).toHaveLength(31);
  });
});

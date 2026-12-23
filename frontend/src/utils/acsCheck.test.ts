/**
 * claude 수정 (2026-12-22): ACS check 판정(중복 Layer 묶음·선택 완료·편집 가능·합의 차단)과 export 의 ACS 열 검증.
 */
import ExcelJS from 'exceljs';
import i18n from '../i18n';
import { acsDuplicateLayers, extraLayerBlocks, canEditAcsCheck, isAcsCheckBlocking, isAcsCheckDone, isAcsCheckNeeded, isAcsSelectionComplete } from './acsCheck';
import { exportExtraLayer } from './detailExport';
import type { ApprovalStepFrontend, ExtraLayerSnapshotRow, RequestDocument } from '../types';

const row = (stepseq: string, layerid: string): ExtraLayerSnapshotRow => ({
  line: 'line1', process: 'P', processid: 'P', stepseq, descript: `D${stepseq}`, recipeid: `R${stepseq}`, areaname: '', layerid, updated: '202612010900',
});
// 순번: 0=L10 / 1·2=L20(공백 차이) / 3·4·5=L50 / 6·7=빈 Layer
const ROWS = [row('01', '10'), row('02', '20'), row('03', ' 20 '), row('04', '50'), row('05', '50'), row('06', '50'), row('07', ''), row('08', '')];
const VALID = { 20: 2, 50: 3 };

const step = (agent: string, action: string, id: number, round = 1): ApprovalStepFrontend => ({ id, agent, action, acted_at: null, round } as ApprovalStepFrontend);
const makeDoc = (over: Partial<RequestDocument> = {}): RequestDocument => ({
  id: 1, title: 'acs', status: 'under_review', additional_notes: '{}', extra_layer_snapshot: ROWS, approval_steps: [step('P', 'pending', 1)], ...over,
} as RequestDocument);
const all = (): boolean => true;

describe('중복 Layer 판정', () => {
  it('공백은 무시하고 묶고, 빈 값과 1행짜리는 묶지 않는다', () => {
    expect(acsDuplicateLayers(ROWS)).toEqual([{ layerid: '20', indexes: [1, 2] }, { layerid: '50', indexes: [3, 4, 5] }]);
    expect(acsDuplicateLayers(undefined)).toEqual([]);
  });

  it('묶음마다 그 안의 행이 골라져야 완료다', () => {
    const groups = acsDuplicateLayers(ROWS);
    expect(isAcsSelectionComplete(groups, VALID)).toBe(true);
    expect(isAcsSelectionComplete(groups, { 20: 1 })).toBe(false);
    expect(isAcsSelectionComplete(groups, { 20: 0, 50: 3 })).toBe(false);
  });

  it('중복이 없으면 할 일이 없으므로 완료로 본다(acs_check 가 null 이어도)', () => {
    expect(isAcsCheckDone(makeDoc({ extra_layer_snapshot: [row('01', '10')], acs_check: null }))).toBe(true);
    expect(isAcsCheckDone(makeDoc({ acs_check: null }))).toBe(false);
  });
});

describe('표시 순서(extraLayerBlocks)', () => {
  // 순번 1·3 이 같은 Layer 인데 사이에 다른 행(2)이 끼어 있다
  const SPLIT = [row('01', '10'), row('02', '20'), row('03', '30'), row('04', '20')];

  it('떨어져 있는 같은 Layer 를 처음 나온 자리에 모은다', () => {
    expect(extraLayerBlocks(SPLIT)).toEqual([[0], [1, 3], [2]]);
    expect(extraLayerBlocks(undefined)).toEqual([]);
  });

  it('고른 행을 묶음 맨 위로 올리고 나머지는 원래 순서를 지킨다', () => {
    expect(extraLayerBlocks(SPLIT, { 20: 3 })).toEqual([[0], [3, 1], [2]]);
    expect(extraLayerBlocks(ROWS, { 20: 2, 50: 5 })).toEqual([[0], [2, 1], [5, 3, 4], [6], [7]]);
  });

  it('묶음에 없는 순번이 저장돼 있으면 무시한다', () => {
    expect(extraLayerBlocks(SPLIT, { 20: 2 })).toEqual([[0], [1, 3], [2]]);
  });
});

describe('누가 언제 고르나', () => {
  it('P 단계가 열려 있고 선택이 안 끝났을 때만 필요하다', () => {
    expect(isAcsCheckNeeded(makeDoc())).toBe(true);
    expect(isAcsCheckNeeded(makeDoc({ acs_check: { selections: VALID } }))).toBe(false);
    expect(isAcsCheckNeeded(makeDoc({ status: 'rejected' }))).toBe(false);
    expect(isAcsCheckNeeded(makeDoc({ approval_steps: [step('PL', 'pending', 1)] }))).toBe(false);
    // 지난 회차의 잔여 P 단계는 보지 않는다
    expect(isAcsCheckNeeded(makeDoc({ approval_steps: [step('P', 'pending', 1), step('PL', 'pending', 2, 2)] }))).toBe(false);
  });

  it('담당자 합의 뒤에는 검토자만 고르고, 검토자가 합의하면 굳는다', () => {
    const onlySecond = (s: ApprovalStepFrontend): boolean => s.id === 3;
    const reviewing = [step('P', 'approved', 1), step('PV', 'pending', 2), step('PV', 'pending', 3)];
    expect(canEditAcsCheck(makeDoc({ approval_steps: reviewing }), onlySecond)).toBe(true);
    expect(canEditAcsCheck(makeDoc({ approval_steps: reviewing }), () => false)).toBe(false);
    const oneDone = [step('P', 'approved', 1), step('PV', 'approved', 2), step('PV', 'pending', 3)];
    expect(canEditAcsCheck(makeDoc({ approval_steps: oneDone, acs_check: { selections: VALID } }), onlySecond)).toBe(false);
    // 기능 배포 전에 선택 없이 합의한 검토자가 있으면 남은 검토자가 고를 수 있어야 멈추지 않는다
    expect(canEditAcsCheck(makeDoc({ approval_steps: oneDone }), onlySecond)).toBe(true);
    expect(canEditAcsCheck(makeDoc({ approval_steps: [step('P', 'approved', 1)] }), all)).toBe(false);
  });

  it('중복이 없거나 중단·철회 확인 중이면 고를 수 없다', () => {
    expect(canEditAcsCheck(makeDoc({ extra_layer_snapshot: [] }), all)).toBe(false);
    expect(canEditAcsCheck(makeDoc({ status: 'pause' }), all)).toBe(false);
    expect(canEditAcsCheck(makeDoc({ pause_request: { state: 'requested' } as RequestDocument['pause_request'] }), all)).toBe(false);
  });

  it('담당자는 검토자를 지정하면 넘길 수 있지만 검토자는 반드시 마쳐야 한다', () => {
    const doc = makeDoc();
    expect(isAcsCheckBlocking(doc, step('P', 'pending', 1), false)).toBe(true);
    expect(isAcsCheckBlocking(doc, step('P', 'pending', 1), true)).toBe(false);
    expect(isAcsCheckBlocking(doc, step('PV', 'pending', 2), true)).toBe(true);
    expect(isAcsCheckBlocking(doc, step('J', 'pending', 3), false)).toBe(false);
    expect(isAcsCheckBlocking(makeDoc({ acs_check: { selections: VALID } }), step('PV', 'pending', 2), true)).toBe(false);
  });
});

describe('XXXXXX export 의 ACS 열', () => {
  const readRows = async (doc: RequestDocument): Promise<string[][]> => {
    let captured: Blob | null = null;
    URL.createObjectURL = (b: Blob | MediaSource) => { captured = b as Blob; return 'blob:test'; };
    URL.revokeObjectURL = () => undefined;
    HTMLAnchorElement.prototype.click = () => undefined;
    await exportExtraLayer(doc, i18n.t);
    const buf = await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(captured as unknown as Blob);
    });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    const ws = wb.worksheets[0];
    return Array.from({ length: ws.rowCount }, (_, r) => Array.from({ length: ws.columnCount }, (__, c) => ws.getRow(r + 1).getCell(c + 1).text));
  };

  beforeEach(async () => { await i18n.changeLanguage('ko'); });

  // 열 순서: Layer / (ACS check) / Update 날짜 / 조리법 / SP / SD / PP
  it('끝난 문서는 Layer 다음 ACS 열에 고른 행만 표시하고, 고른 행이 묶음 맨 위다', async () => {
    const rows = await readRows(makeDoc({ acs_check: { selections: VALID } }));
    expect(rows[0].slice(0, 2)).toEqual(['Layer', 'ACS check']);
    expect(rows.slice(1).map((r) => [r[0].trim(), r[1], r[4]])).toEqual([
      ['10', '', '01'], ['20', 'ACS', '03'], ['20', '', '02'], ['50', 'ACS', '04'], ['50', '', '05'], ['50', '', '06'], ['', '', '07'], ['', '', '08'],
    ]);
  });

  it('고르지 않은 문서는 ACS 열 없이 6개 열이다', async () => {
    const rows = await readRows(makeDoc());
    expect(rows[0]).toHaveLength(6);
    expect(rows[0][0]).toBe('Layer');
    expect(rows[1][3]).toBe('01');
  });
});

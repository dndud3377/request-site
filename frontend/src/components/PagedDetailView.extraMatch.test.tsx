/**
 * claude 수정 (2026-12-30): P 합의 뒤 변경 표시(상단 띠·탭 점·빨간 행·이력 확인) 추가. 상세 모달 XXXXXX '정규' 하위 탭 — 매칭 표 표시(선택 필요 행 먼저, J-ayer SP 순), P팀 선택(저장 전 상태), 조회 전용, 엑셀 시트.
 * 매칭 판정은 서버가 하므로(backend ExtraMatchTest) 여기서는 응답을 그대로 그리는지만 본다.
 */
import React, { useState } from 'react';
import { render, fireEvent, screen } from '@testing-library/react';
import ExcelJS from 'exceljs';
import PagedDetailView from './PagedDetailView';
import i18n from '../i18n';
import { exportExtraLayer } from '../utils/detailExport';
import { ExtraMatchDraft } from '../utils/extraMatch';
import { ExtraLayerMatch, ExtraMatchChanges, ExtraMatchExtraRow, ExtraMatchRow, RequestDocument } from '../types';

beforeAll(async () => { await i18n.changeLanguage('ko'); });

const EXTRA_TAB = 4;
const x = (key: string, layer: string, sp: string, sd: string, pp = `PP_${key}`) => ({ key, layer, sp, sd, pp });
const j = (key: string, layer: string, options: string[], pick: string, status: ExtraMatchRow['status'], changed = false): ExtraMatchRow => ({
  key, layer, sp: `SP_${key}`, sd: `${key} ADI CD`, pp: 'PP', options, pick, status, changed,
});

const MATCH: ExtraLayerMatch = {
  enabled: true, keywords: ['ADI'], confirmed: false, can_edit: true,
  rows: [
    j('j1', '10', ['x1'], 'x1', 'auto'), j('j2', '20', ['x2', 'x3'], '', 'need', true),
    j('j3', '30', ['x4'], 'x4', 'done'), j('j4', '30', ['x4'], '', 'none'), j('j5', '50', [], '', 'none'),
  ],
  extras: [x('x1', '10', 'CD10', 'ACT'), x('x2', '20', 'CD20', 'GATE'), x('x3', '20', 'CD20', 'GATE'), x('x4', '30', 'CD30', 'CONT')],
};

const makeDoc = (match?: ExtraLayerMatch): RequestDocument => ({
  id: 1, title: 'extra-match-doc', requester_name: '이의뢰', requester_email: 'req@company.com', requester_department: 'dept',
  product_name: 'FP1', reference_materials: '', status: 'under_review', production_date: null,
  additional_notes: JSON.stringify({ detail: { request_purpose: '신규', map_type: 'NEW' }, jayerRows: [], oayerRows: [], bbRows: [], history: [] }),
  created_at: '', updated_at: '', submitted_at: '', approval_steps: [], extra_layer_snapshot: [], extra_layer_match: match,
} as RequestDocument);

const onSave = jest.fn();
const Harness: React.FC<{ match?: ExtraLayerMatch; canEdit?: boolean }> = ({ match, canEdit }) => {
  const [pageIdx, setPageIdx] = useState(EXTRA_TAB);
  const [draft, setDraft] = useState<ExtraMatchDraft>({});
  return (
    <>
      <PagedDetailView
        doc={makeDoc(match)} role="TE_P" pageIdx={pageIdx} setPageIdx={setPageIdx}
        extraMatchEdit={canEdit === undefined ? undefined : { canEdit, draft, onDraftChange: setDraft, onSave, saving: false }}
      />
      <output data-testid="draft">{JSON.stringify(draft)}</output>
    </>
  );
};

const tabName = () => i18n.t('request.extra_match_tab');
const openMatch = () => fireEvent.click(screen.getByRole('button', { name: tabName() }));
const bodyRows = (): string[][] => Array.from(document.querySelectorAll('.extra-match-table tbody tr'))
  .map((tr) => Array.from(tr.querySelectorAll('td')).map((td) => td.textContent ?? ''));
const tableSps = (): string[][] => Array.from(document.querySelectorAll('.extra-match-table'))
  .map((table) => Array.from(table.querySelectorAll('tbody tr td:nth-child(2)')).map((td) => td.textContent ?? ''));
const tableSpsWithHistory = (): string[][] => Array.from(document.querySelectorAll('.extra-match-table'))
  .map((table) => Array.from(table.querySelectorAll('tbody tr td:nth-child(3)')).map((td) => td.textContent ?? ''));
const titles = () => Array.from(document.querySelectorAll('.extra-match-title')).map((h) => h.textContent);
const selectOf = (key: string) =>
  screen.getByLabelText(i18n.t('request.extra_match_select_label', { sp: `SP_${key}` })) as HTMLSelectElement;
const draft = () => JSON.parse(screen.getByTestId('draft').textContent ?? '');

describe("XXXXXX '정규' 하위 탭", () => {
  it('매칭 정보가 없거나 기능이 꺼져 있으면 하위 탭이 없다', () => {
    const { rerender } = render(<Harness />);
    expect(screen.queryByRole('button', { name: tabName() })).toBeNull();
    rerender(<Harness match={{ ...MATCH, enabled: false }} />);
    expect(screen.queryByRole('button', { name: tabName() })).toBeNull();
  });

  it('조회 전용: 6개 컬럼과 상태를 보여주고 드롭다운·저장 버튼이 없다', () => {
    render(<Harness match={MATCH} />);
    expect(document.querySelector('.ri-dot-open')).not.toBeNull();
    openMatch();
    expect(Array.from(document.querySelectorAll('.extra-match-table')[0].querySelectorAll('th')).map((th) => th.textContent))
      .toEqual(['Layer', 'J-ayer SP', 'J-ayer SD', 'XXXXXX-SP', 'XXXXXX-SD', '상태']);
    expect(bodyRows()).toEqual([
      ['20', 'SP_j2', 'j2 ADI CD', '-', '-', 'P 확인 필요내용 변경'],
      ['10', 'SP_j1', 'j1 ADI CD', 'CD10', 'ACT', '자동'],
      ['30', 'SP_j3', 'j3 ADI CD', 'CD30', 'CONT', 'P 확정'],
      ['30', 'SP_j4', 'j4 ADI CD', '대상 없음', '-', '대상 없음'],
      ['50', 'SP_j5', 'j5 ADI CD', '대상 없음', '-', '대상 없음'],
    ]);
    expect(document.querySelectorAll('.extra-match-table select')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: '저장' })).toBeNull();
    expect(screen.getByText(/J-ayer SD에 'ADI'가 들어가고/)).toBeTruthy();
  });

  it('선택이 필요한 행만 위 표에 모으고, 고르는 중에는 옮기지 않으며, 저장되면 아래 표로 내려간다', () => {
    const { rerender } = render(<Harness match={MATCH} canEdit />);
    openMatch();
    expect(titles()).toEqual(['선택 필요 1건', '그 외 4건']);
    expect(tableSps()).toEqual([['SP_j2'], ['SP_j1', 'SP_j3', 'SP_j4', 'SP_j5']]);
    fireEvent.change(selectOf('j2'), { target: { value: 'x3' } });
    expect(tableSps()[0]).toEqual(['SP_j2']);
    const saved = MATCH.rows.map((r) => (r.key === 'j2' ? j('j2', '20', ['x2', 'x3'], 'x3', 'done') : r));
    rerender(<Harness match={{ ...MATCH, rows: saved }} canEdit />);
    expect(titles()).toEqual([]);
    expect(tableSps()).toEqual([['SP_j1', 'SP_j2', 'SP_j3', 'SP_j4', 'SP_j5']]);
  });

  it('모든 행이 선택 필요면 아래 표를 만들지 않는다', () => {
    render(<Harness match={{ ...MATCH, rows: [MATCH.rows[1]] }} canEdit />);
    openMatch();
    expect(titles()).toEqual(['선택 필요 1건']);
    expect(tableSps()).toEqual([['SP_j2']]);
  });

  it('두 표 모두 Layer 가 아니라 J-ayer SP 순이다', () => {
    const at = (key: string, sp: string, layer: string, status: ExtraMatchRow['status']) =>
      ({ ...j(key, layer, status === 'need' ? ['x2', 'x3'] : [], '', status), sp });
    render(<Harness match={{ ...MATCH, rows: [
      at('a', 'AA0300', '10', 'none'), at('b', 'AA0200', '20', 'need'), at('c', 'AA0100', '30', 'none'), at('d', 'AA0050', '40', 'need'),
    ] }} canEdit />);
    openMatch();
    expect(tableSps()).toEqual([['AA0050', 'AA0200'], ['AA0100', 'AA0300']]);
  });

  it('수정 화면은 SP·SD 를 한 칸으로 합치고, 고른 뒤에도 SD 가 함께 보이며, 변경 취소로 되돌린다', () => {
    render(<Harness match={MATCH} canEdit />);
    openMatch();
    expect((screen.getByRole('button', { name: '저장' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(selectOf('j2'), { target: { value: 'x3' } });
    expect(draft()).toEqual({ j2: 'x3' });
    expect(Array.from(document.querySelectorAll('.extra-match-table')[0].querySelectorAll('th')).map((th) => th.textContent))
      .toEqual(['Layer', 'J-ayer SP', 'J-ayer SD', 'XXXXXX-SP · SD', '상태']);
    expect(selectOf('j2').selectedOptions[0].textContent).toBe('CD20 · GATE · PP_x3');
    expect(selectOf('j1').selectedOptions[0].textContent).toBe('CD10 · ACT');
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    expect(onSave).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: '변경 취소' }));
    expect(draft()).toEqual({});
  });

  it('저장된 값으로 되돌려 고르면 저장할 것이 없다', () => {
    render(<Harness match={MATCH} canEdit />);
    openMatch();
    fireEvent.change(selectOf('j1'), { target: { value: 'none' } });
    expect(draft()).toEqual({ j1: '' });
    fireEvent.change(selectOf('j1'), { target: { value: 'x1' } });
    expect(draft()).toEqual({});
  });

  it('다른 행이 쓰는 XXXXXX 는 고를 수 없고, 풀면 고를 수 있다', () => {
    render(<Harness match={MATCH} canEdit />);
    openMatch();
    const option = () => Array.from(selectOf('j4').options).find((o) => o.value === 'x4') as HTMLOptionElement;
    expect(option().disabled).toBe(true);
    expect(option().textContent).toContain('SP_j3에서 사용 중');
    fireEvent.change(selectOf('j3'), { target: { value: 'none' } });
    expect(option().disabled).toBe(false);
  });

  it('SP·SD 가 같은 XXXXXX 가 여러 개면 PP 를 붙여 구분하고, 짝이 없는 XXXXXX 를 따로 보여준다', () => {
    render(<Harness match={MATCH} canEdit />);
    openMatch();
    expect(Array.from(selectOf('j2').options).map((o) => o.textContent))
      .toEqual(['선택 (2개 중)', 'CD20 · GATE · PP_x2', 'CD20 · GATE · PP_x3', '대상 없음']);
    expect(screen.getByText('짝이 없는 XXXXXX 2건')).toBeTruthy();
  });

  it('최종 합의 뒤에는 잠금 안내를 보여준다', () => {
    render(<Harness match={{ ...MATCH, confirmed: true }} canEdit={false} />);
    openMatch();
    expect(screen.getByText(i18n.t('request.extra_match_locked_final'))).toBeTruthy();
  });
});

describe("XXXXXX export — '정규' 시트", () => {
  const run = async (match?: ExtraLayerMatch): Promise<ExcelJS.Workbook> => {
    let blob: Blob | null = null;
    URL.createObjectURL = (b: Blob | MediaSource) => { blob = b as Blob; return 'blob:test'; };
    URL.revokeObjectURL = () => undefined;
    HTMLAnchorElement.prototype.click = () => undefined;
    await exportExtraLayer(makeDoc(match), i18n.t.bind(i18n));
    const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(blob as unknown as Blob);
    });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    return wb;
  };

  it('시트의 행도 J-ayer SP 순이다', async () => {
    const ws = (await run({ ...MATCH, rows: [...MATCH.rows].reverse() })).getWorksheet('정규');
    expect([2, 3, 4, 5, 6].map((n) => ws?.getRow(n).getCell(2).value)).toEqual(['SP_j1', 'SP_j2', 'SP_j3', 'SP_j4', 'SP_j5']);
  });

  it('화면과 같은 값으로 시트를 추가하고, 기능이 꺼져 있으면 만들지 않는다', async () => {
    const ws = (await run(MATCH)).getWorksheet('정규');
    expect(ws?.getRow(2).values).toEqual([undefined, '10', 'SP_j1', 'j1 ADI CD', 'CD10', 'ACT', '자동']);
    expect(ws?.getRow(3).values).toEqual([undefined, '20', 'SP_j2', 'j2 ADI CD', '-', '-', 'P 확인 필요']);
    expect(ws?.getRow(5).values).toEqual([undefined, '30', 'SP_j4', 'j4 ADI CD', '대상 없음', '-', '대상 없음']);
    expect((await run()).worksheets.map((s) => s.name)).toEqual(['XXXXXX']);
  });

  describe('P 합의 뒤 변경 표시', () => {
    const jayer = (key: string, layer: string): ExtraMatchExtraRow => ({ key, layer, sp: `SP_${key}`, sd: `${key} ADI CD`, pp: 'PP' });
    const [x1, x2, x3, x4] = MATCH.extras;
    const CHANGES: ExtraMatchChanges = {
      count: 4, by: '다니엘', at: '2026-12-29T14:20:00+09:00',
      rows: { j1: { jayer: jayer('j1', '10'), extra: null }, j2: null, j4: { jayer: jayer('j4', '30'), extra: x4 } },
      removed: [{ jayer: jayer('j3b', '25'), extra: x2 }],
    };
    const CHANGED: ExtraLayerMatch = { ...MATCH, confirmed: true, changes: CHANGES };
    const redRows = () => Array.from(document.querySelectorAll<HTMLElement>('.extra-match-table tbody tr'))
      .filter((tr) => tr.style.outline !== '').map((tr) => tr.querySelectorAll('td')[2].textContent);
    const openHistory = (sp: string) => {
      const tr = Array.from(document.querySelectorAll<HTMLElement>('.extra-match-table tbody tr')).find((el) => el.textContent?.includes(sp));
      fireEvent.click(tr!.querySelector('button')!);
      const modal = Array.from(document.querySelectorAll('.modal')).find((m) => m.textContent?.includes('정규 매칭 변경 이력'))!;
      return Array.from(modal.querySelectorAll('tbody tr')).map((row) => Array.from(row.querySelectorAll('td')).map((td) => td.textContent));
    };

    it('바뀐 것이 없으면 띠·탭 점·이력 칸이 없다', () => {
      render(<Harness match={{ ...MATCH, confirmed: true, changes: null }} />);
      expect(document.querySelector('.extra-match-notice')).toBeNull();
      expect(document.querySelector('.ri-dot-info')).toBeNull();
      openMatch();
      expect(document.querySelector('.extra-match-col-history')).toBeNull();
    });

    it("띠에 건수·바꾼 사람·때가 나오고, 버튼은 '정규' 탭을 연다", () => {
      render(<Harness match={CHANGED} />);
      const notice = document.querySelector('.extra-match-notice')!;
      expect(notice.textContent).toContain('P 합의 후 정규 매칭 변경 4건');
      expect(notice.textContent).toContain('다니엘');
      expect(document.querySelectorAll('.ri-dot-info')).toHaveLength(1);
      fireEvent.click(screen.getByRole('button', { name: '의뢰 상세' }));
      expect(document.querySelector('.extra-match-notice')).not.toBeNull();
      expect(document.querySelector('.extra-match-table')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: '변경 내용 보기' }));
      expect(document.querySelector('.extra-match-table')).not.toBeNull();
    });

    it('바뀐 행은 SP 순 제자리에서 빨갛게 표시하고, 빠진 행도 제외됨으로 남긴다', () => {
      render(<Harness match={CHANGED} />);
      openMatch();
      expect(tableSpsWithHistory()).toEqual([['SP_j2'], ['SP_j1', 'SP_j3', 'SP_j3b', 'SP_j4', 'SP_j5']]);
      expect(redRows()).toEqual(['SP_j2', 'SP_j1', 'SP_j3b', 'SP_j4']);
      expect(bodyRows()[3]).toEqual(['이력 확인', '25', 'SP_j3b', 'j3b ADI CD', '-', '-', '제외됨']);
      expect(bodyRows()[2][0]).toBe('');
      expect(document.querySelector('.extra-match-bar')?.textContent).toContain('/ 전체 5건 P 합의 후 변경 4건');
    });

    it('이력 확인은 변경 전(P 합의 당시)·변경 후(현재) 두 줄이다', () => {
      render(<Harness match={CHANGED} />);
      openMatch();
      expect(openHistory('SP_j4')).toEqual([
        ['변경 전', '30', 'SP_j4', 'j4 ADI CD', 'CD30', 'CONT'], ['변경 후', '30', 'SP_j4', 'j4 ADI CD', '대상 없음', '-'],
      ]);
      fireEvent.click(screen.getAllByRole('button', { name: /닫기|✕/ })[0]);
      expect(openHistory('SP_j1')[0]).toEqual(['변경 전', '10', 'SP_j1', 'j1 ADI CD', '대상 없음', '-']);
      expect(openHistory('SP_j3b')[1]).toEqual(['변경 후', '25', 'SP_j3b', 'j3b ADI CD', '제외됨', '-']);
      expect(openHistory('SP_j2')).toEqual([
        ['변경 전', '(없음)', '(없음)', '(없음)', '(없음)', '(없음)'], ['변경 후', '20', 'SP_j2', 'j2 ADI CD', 'P 확인 필요', '-'],
      ]);
    });

    it('SP·SD 가 같고 PP 만 다른 XXXXXX 로 바뀌면 PP 까지 보여준다', () => {
      const rows = [j('j2', '20', ['x2', 'x3'], 'x3', 'done')];
      render(<Harness match={{ ...CHANGED, rows, changes: { ...CHANGES, count: 1, rows: { j2: { jayer: jayer('j2', '20'), extra: x2 } }, removed: [] } }} />);
      openMatch();
      expect(openHistory('SP_j2').map((row) => row[5])).toEqual([`GATE · ${x2.pp}`, `GATE · ${x3.pp}`]);
    });

    it('MASTER 수정 화면도 같은 표시이고, 빠진 행에는 드롭다운이 없다', () => {
      render(<Harness match={{ ...CHANGED, changes: { ...CHANGES, rows: { j1: { jayer: jayer('j1', '10'), extra: x1 } } } }} canEdit />);
      openMatch();
      expect(redRows()).toEqual(['SP_j1', 'SP_j3b']);
      expect(selectOf('j1').value).toBe('x1');
      expect(screen.queryByLabelText(i18n.t('request.extra_match_select_label', { sp: 'SP_j3b' }))).toBeNull();
    });
  });
});

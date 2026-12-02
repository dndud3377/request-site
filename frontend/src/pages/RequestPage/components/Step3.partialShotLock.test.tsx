/**
 * claude 수정 (2026-11-30): Partial Shot 잠금 폐지(사용자 결정) — 잠금 검증을 '항상 수정 가능' 검증으로 바꿨다.
 *
 * O(OVL) 합의 이력과 무관하게 편집 화면에서 Partial Shot 을 바꿀 수 있다. 합의한 O 는 내용이 바뀌면
 * 서버가 대기중으로 되돌린다(docs/APPROVAL.md Case M·U). 'Only MAP'·'MAP 삭제'(oayerInfoLocked)만 잠긴다.
 */
import React from 'react';
import { render, screen } from '@testing-library/react';
import Step3 from './Step3';
import '../../../i18n';
import { INITIAL_DETAIL } from '../constants';
import { CellSelectionApi } from '../../../hooks/useCellSelection';

const LOCK_ICON = '🔒';

const noop = (): void => undefined;

const cellSel: CellSelectionApi = {
  isCellSelected: () => false,
  onCellMouseDown: noop,
  onCellMouseEnter: noop,
  onCellPaste: noop,
  clearCellSelection: noop,
  selectCells: noop,
  containerRef: React.createRef<HTMLDivElement>(),
  isDragging: false,
};

const renderStep3 = (oayerInfoLocked: boolean) => render(
  <Step3
    oayerRows={[]}
    oayerFilterSets={[]}
    setOayerFilterModalOpen={noop}
    oayerInfoTab="info"
    setOayerInfoTab={noop}
    oayerInfoLocked={oayerInfoLocked}
    detail={{ ...INITIAL_DETAIL, partial_shot: 'O' }}
    setDetail={noop}
    errors={{}}
    setErrors={noop}
    tbvtlvSdsSelected={[]}
    setTbvtlvSdsSelected={noop}
    tbvtlvNoteRows={[]}
    setTbvtlvNoteRows={noop}
    // claude 수정 (2026-12-01): Step3 에 비고 TARGET prop 추가 반영
    tbvtlvTarget=""
    setTbvtlvTarget={noop}
    handleOayerSetAll={noop}
    handleOayerResetField={noop}
    handleOayerApplyFilter={noop}
    handleOayerChange={noop}
    cellSel={cellSel}
    GuideTourBadge={null}
    GuideBadge={() => null}
    stLocked={false}
  />,
);

const toggleButtons = (): HTMLButtonElement[] => ['O', 'X'].map(
  (val) => screen.getAllByRole('button', { name: val }).find((b) => b.classList.contains('map-type-btn')) as HTMLButtonElement,
);

describe('Step3 — Partial Shot 수정 가능 여부', () => {
  it('일반 요청서는 토글을 누를 수 있고 잠금 안내가 없다(O 합의 이력 잠금 폐지)', () => {
    renderStep3(false);
    toggleButtons().forEach((b) => expect(b.disabled).toBe(false));
    expect(screen.queryByText(LOCK_ICON, { exact: false })).toBeNull();
  });

  it('O-layer 정보를 쓰지 않는 목적(oayerInfoLocked)만 토글이 잠긴다', () => {
    renderStep3(true);
    toggleButtons().forEach((b) => expect(b.disabled).toBe(true));
  });
});

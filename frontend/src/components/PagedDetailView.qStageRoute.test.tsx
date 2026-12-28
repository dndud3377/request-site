/**
 * claude 수정 (2026-12-28): 결재 경로 탭 — P(PHPSI) 바로 다음의 Q(QQQ) 행.
 * P 가 끝나기 전에는 '대기', Q 도입 전에 P 가 끝난 회차·Only MAP 은 '해당없음'이다(백엔드 is_q_skipped 와 같은 판정).
 */
import React, { useState } from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import PagedDetailView from './PagedDetailView';
import i18n from '../i18n';
import { RequestDocument, ApprovalStepFrontend, AgentType, StepAction } from '../types';

const Q_LABEL = i18n.t('approval.agent_Q');
const NA = i18n.t('approval.step_na');
const PENDING = i18n.t('approval.step_pending');

const step = (id: number, agent: AgentType, action: StepAction, round: number): ApprovalStepFrontend => ({
  id, agent, action, acted_at: action === 'pending' ? null : '2026-11-01T00:00:00Z',
  assignee_name: action === 'pending' ? '' : `${agent}담당`, round,
});

const makeDoc = (requestPurpose: string, steps: ApprovalStepFrontend[]): RequestDocument => ({
  id: 1,
  title: 'q-stage-doc',
  requester_name: '이의뢰',
  requester_email: 'req@company.com',
  requester_department: 'dept',
  product_name: 'PROD-1',
  reference_materials: '',
  additional_notes: JSON.stringify({ detail: { request_purpose: requestPurpose, other_purpose: [] } }),
  status: 'under_review',
  production_date: null,
  created_at: '2026-11-01T00:00:00Z',
  updated_at: '2026-11-01T00:00:00Z',
  submitted_at: '2026-11-01T00:00:00Z',
  approval_steps: steps,
});

const Harness: React.FC<{ doc: RequestDocument }> = ({ doc }) => {
  const [pageIdx, setPageIdx] = useState(0);
  return <PagedDetailView doc={doc} role="PL" pageIdx={pageIdx} setPageIdx={setPageIdx} />;
};

/** 결재 경로 탭을 열고 Q 행을 돌려준다. */
const openQRow = (doc: RequestDocument): HTMLElement => {
  render(<Harness doc={doc} />);
  fireEvent.click(screen.getByRole('button', { name: i18n.t('approval.tab_route') }));
  return screen.getByText(Q_LABEL).parentElement as HTMLElement;
};
const before = [step(1, 'PL', 'approved', 1), step(2, 'R', 'approved', 1)];

describe('결재 경로 탭 — Q 행', () => {
  it('P 행 바로 다음에 있고, P 가 끝나기 전에는 대기다', () => {
    const row = openQRow(makeDoc('신규', [...before, step(3, 'P', 'approved', 1), step(4, 'PV', 'pending', 1)]));
    expect(within(row).getByText(PENDING)).toBeTruthy();
    expect(within(row.previousElementSibling as HTMLElement).getByText(i18n.t('approval.agent_P'))).toBeTruthy();
  });

  it('Q 담당자와 검토자(QV)를 한 행에 함께 보여준다', () => {
    const row = openQRow(makeDoc('신규', [
      ...before, step(3, 'P', 'approved', 1), step(4, 'Q', 'approved', 1),
      { ...step(5, 'QV', 'pending', 1), assignee_name: 'QV담당', assignee_loginid: 'qv' },
    ]));
    expect(within(row).getByText('Q담당')).toBeTruthy();
    expect(within(row).getByText('QV담당')).toBeTruthy();
  });

  it.each([
    ['Q 도입 전에 P 가 끝난 회차', '신규', [...before, step(3, 'P', 'approved', 1), step(4, 'O', 'pending', 1)]],
    ['Only MAP', 'Only MAP', [...before, step(3, 'RA', 'pending', 1)]],
  ])('%s 는 해당없음이다', (_name, purpose, steps) => {
    const row = openQRow(makeDoc(purpose, steps));
    expect(within(row).getByText(NA)).toBeTruthy();
    expect(within(row).queryByText(PENDING)).toBeNull();
  });
});

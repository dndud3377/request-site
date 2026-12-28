/** claude 수정 (2026-12-28): P 칸은 `PHPSI → QQQ` 를 각자 상태 배지와 함께 한 줄에 그린다. */
import React from 'react';
import { render } from '@testing-library/react';
import StageGrid from './StageGrid';
import i18n from '../i18n';

it('이어지는 단계가 있는 칸은 화살표로 이어 한 칸에 그린다', () => {
  const { container } = render(<StageGrid cells={[
    { slot: 'P', label: 'PHPSI', state: 'done', next: { slot: 'Q', label: 'QQQ', name: '카리나', state: 'review' } },
    { slot: 'J', label: 'JOB', state: 'wait' },
  ]} />);
  const cells = Array.from(container.querySelectorAll('.stage-cell')).map((c) => c.textContent);
  expect(cells).toEqual([
    `PHPSI${i18n.t('approval.stage_cell_done')}→QQQ(카리나)${i18n.t('common.status_under_review')}`,
    `JOB${i18n.t('approval.step_unassigned')}`,
  ]);
});

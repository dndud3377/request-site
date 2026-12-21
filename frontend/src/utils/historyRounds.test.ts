/**
 * claude 수정 (2026-12-21): MASTER 결재 유지 수정 — 변경 이력 회차 이름과 진행 중 화면의 비교 기준.
 */
import i18n from '../i18n';
import type { DetailFormState, HistorySnapshot } from '../types';
import { diffBaseSnapshot, historyRoundLabels } from './historyRounds';

beforeAll(async () => { await i18n.changeLanguage('ko'); });

const snap = (tag: string, masterName?: string): HistorySnapshot => ({
  timestamp: '2026-12-01T00:00:00.000Z',
  detail: { customer_requirement: tag } as unknown as DetailFormState,
  jayerRows: [], oayerRows: [], bbRows: [],
  ...(masterName ? { masterEdit: { name: masterName, loginid: 'm' } } : {}),
});

describe('historyRoundLabels', () => {
  it('MASTER 수정이 없으면 종전과 같다', () => {
    const { labels, current } = historyRoundLabels([snap('r1'), snap('r2')], i18n.t);
    expect(labels).toEqual(['1차 제출', '2차 제출']);
    expect(current).toBe('현재 (최신)');
  });

  it('MASTER 수정 뒤 내용은 회차 번호를 늘리지 않고, 다음 재상신부터 번호가 이어진다', () => {
    // 1차 → 2차 제출 → (2차 중 MASTER 수정) → 3차 재상신 → 현재
    const history = [snap('r1'), snap('r2-before', '마스터'), snap('r2-after')];
    const { labels, current } = historyRoundLabels(history, i18n.t);
    expect(labels).toEqual(['1차 제출', '2차 제출', '2차 제출 (MASTER 수정: 마스터)']);
    expect(current).toBe('현재 (최신)');
  });

  it('현재 내용이 MASTER 가 고친 내용이면 현재 이름에 표시한다(연속 수정 포함)', () => {
    const { labels, current } = historyRoundLabels([snap('r1-before', 'A'), snap('r1-edit1', 'B')], i18n.t);
    expect(labels).toEqual(['1차 제출', '1차 제출 (MASTER 수정: A)']);
    expect(current).toBe('현재 (최신 · MASTER 수정: B)');
  });
});

describe('diffBaseSnapshot', () => {
  it('이력이 없으면 null, MASTER 수정이 없으면 마지막 스냅샷', () => {
    expect(diffBaseSnapshot([])).toBeNull();
    const h = [snap('r1'), snap('r2')];
    expect(diffBaseSnapshot(h)).toBe(h[1]);
  });

  it('MASTER 수정 스냅샷은 건너뛰고 직전 회차를 기준으로 한다', () => {
    const h = [snap('r1'), snap('r2-before', 'A'), snap('r2-edit1', 'B')];
    expect(diffBaseSnapshot(h)).toBe(h[0]);
  });

  it('직전 회차가 없으면(1차 중 MASTER 수정) 처음 제출 내용을 기준으로 한다', () => {
    const h = [snap('r1-before', 'A')];
    expect(diffBaseSnapshot(h)).toBe(h[0]);
  });
});

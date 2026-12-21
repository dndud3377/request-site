import type { TFunction } from 'i18next';
import type { HistorySnapshot } from '../types';

// claude 수정 (2026-12-21): MASTER 수정 스냅샷(masterEdit)을 회차와 구분해 이름 붙이고, 진행 중 화면의 비교 기준에서 건너뛴다

/**
 * 변경 이력 스냅샷마다(그리고 현재 내용) 화면에 쓸 회차 이름을 만든다.
 *
 * 스냅샷 i 는 'i 번째 상태'의 내용이다. 직전 스냅샷에 `masterEdit` 가 있으면 i 번째 상태는
 * MASTER 가 같은 회차 안에서 고친 내용이므로 회차 번호를 늘리지 않고 'N차 제출 (MASTER 수정: 이름)'으로 부른다.
 * `masterEdit` 가 하나도 없으면 종전과 같이 '1차 제출, 2차 제출, …, 현재 (최신)' 이다.
 */
export function historyRoundLabels(
  history: HistorySnapshot[], t: TFunction,
): { labels: string[]; current: string } {
  let round = 0;
  const labelAfter = (prev: HistorySnapshot | undefined): string | null => (
    prev?.masterEdit ? t('request.round_master_edit_label', { n: round, name: prev.masterEdit.name }) : null
  );
  const labels = history.map((_, i) => {
    const edited = labelAfter(history[i - 1]);
    if (edited) return edited;
    round += 1;
    return t('request.round_submit_label', { n: round });
  });
  const last = history[history.length - 1];
  const current = last?.masterEdit
    ? t('request.current_round_master_edit_label', { name: last.masterEdit.name })
    : t('request.current_round_label');
  return { labels, current };
}

/**
 * 진행 중 화면(이력 조회가 아닌 화면)에서 '바뀐 값' 강조의 비교 기준 스냅샷.
 *
 * 종전 기준은 직전 회차(마지막 스냅샷)다. MASTER 수정 스냅샷은 같은 회차 안의 내용이라 건너뛰어,
 * 결재자가 보던 '직전 회차 대비 변경' 강조가 MASTER 수정 뒤에도 그대로 남고 MASTER 가 고친 값이 더해진다.
 * 직전 회차가 없으면(1차 제출 중 MASTER 수정) 처음 제출한 내용과 비교한다.
 */
export function diffBaseSnapshot(history: HistorySnapshot[]): HistorySnapshot | null {
  for (let i = history.length - 1; i >= 0; i -= 1) {
    if (!history[i].masterEdit) return history[i];
  }
  return history[0] ?? null;
}

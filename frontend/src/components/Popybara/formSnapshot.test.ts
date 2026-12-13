/**
 * claude 수정 (2026-12-13): 작성 중 의뢰서 스냅샷 — [#번호] 글·이동 대상·칸 이름표, 사람 정보 제외, 마지막 단계 이후 제외, 화면 요소 찾기.
 */
import i18n from '../../i18n';
import { INITIAL_DETAIL } from '../../pages/RequestPage/constants';
import { BbTableRow, JayerRow, OayerRow } from '../../types';
import {
  buildPopybaraFormSnapshot, findPopybaraFormTargetElement, popybaraValueText, PopybaraFormSource, POPYBARA_ROW_ATTR,
} from './formSnapshot';

const STEP_LABELS = ['의뢰 상세', 'MAP 정보', 'J-ayer 정보', 'O-ayer 정보', '뼈찜 정보'];

const jRow = (id: string, sortOrder: number, extra: Record<string, unknown> = {}) =>
  ({ id, sortOrder, ...extra } as unknown as JayerRow);
const oRow = (id: string, sortOrder: number, extra: Record<string, unknown> = {}) =>
  ({ id, sortOrder, ...extra } as unknown as OayerRow);
const bRow = (id: string, sortOrder: number, extra: Record<string, unknown> = {}) =>
  ({ id, sortOrder, ...extra } as unknown as BbTableRow);

const source = (o: Partial<PopybaraFormSource> = {}): PopybaraFormSource => ({
  detail: { ...INITIAL_DETAIL, line: 'L1', customer_name: '<p>고객 <b>A</b></p>' },
  jayerRows: [jRow('j-b', 2, { layerid: 'LB' }), jRow('j-a', 1, { layerid: 'LA', st: 'O' })],
  oayerRows: [oRow('o-1', 1)],
  bbRows: [bRow('b-1', 1, { remark: '비고' })],
  stepLabels: STEP_LABELS,
  lastStep: 5,
  ...o,
});

beforeAll(async () => {
  await i18n.changeLanguage('ko');
});

const build = (o: Partial<PopybaraFormSource> = {}) => buildPopybaraFormSnapshot(source(o), i18n.t);

test('줄마다 [#번호] STEP 단계 · 칸 이름: 값 형태이고, 빈 값은 (빈칸), HTML 은 글자만 남긴다', () => {
  const { text, targets } = build();
  const lines = text.split('\n');
  lines.forEach((line, idx) => expect(line.startsWith(`[#${idx + 1}] STEP`)).toBe(true));
  const lineNo = lines.findIndex((l) => l.includes(`· ${i18n.t('request.line')}: L1`)) + 1;
  expect(lineNo).toBeGreaterThan(0);
  expect(targets[lineNo]).toEqual({ kind: 'field', step: 1, label: i18n.t('request.line'), findText: i18n.t('request.line') });
  expect(text).toContain(`${i18n.t('request.customer_name')}: 고객 A`);
  expect(text).toContain(`${i18n.t('request.model_name')}: (빈칸)`);
});

test('사람 정보(후결자·합의자·작성자)는 넣지 않는다', () => {
  const { text, fieldLabels } = build({
    detail: { ...INITIAL_DETAIL, sales_agreer_none_reason: '사람이유XYZ' },
  });
  expect(text).not.toContain('사람이유XYZ');
  ['post_approvers', 'sales_agreers', 'sales_agreer_none_reason', 'requester_name', 'requester_email']
    .forEach((key) => expect(fieldLabels.detail[key]).toBeUndefined());
});

test('J-ayer 행은 sortOrder 순으로 번호를 매기고, 행 이동 대상에 행 id 를 남긴다', () => {
  const { text, targets } = build();
  const lines = text.split('\n');
  const first = lines.findIndex((l) => l.includes('J-ayer 정보 1행')) + 1;
  const second = lines.findIndex((l) => l.includes('J-ayer 정보 2행')) + 1;
  expect(lines[first - 1]).toContain('=LA');
  expect(lines[second - 1]).toContain('=LB');
  expect(targets[first]).toEqual({ kind: 'row', step: 3, rowId: 'j-a', label: 'J-ayer 정보 1행' });
  expect(targets[second]).toMatchObject({ kind: 'row', rowId: 'j-b' });
  expect(text).toContain('뼈찜 정보 1행');
});

test('마지막 단계(lastStep) 뒤 단계는 글에 넣지 않지만 칸 이름표는 모두 준다', () => {
  const { text, targets, fieldLabels } = build({ lastStep: 2 });
  expect(text).not.toMatch(/STEP[345]/);
  Object.values(targets).forEach((tg) => expect(tg.step).toBeLessThanOrEqual(2));
  expect(fieldLabels.jayer.layerid).toBeTruthy();
  expect(fieldLabels.bb.remark).toBeTruthy();
  expect(fieldLabels.detail.validation_system).toContain('STEP3');
});

test('값 글: 목록은 이어 붙이고, 빈 목록·객체는 빈칸, 너무 긴 값은 300자로 자른다', () => {
  expect(popybaraValueText(['a', 'b'])).toBe('a, b');
  expect(popybaraValueText([])).toBe('');
  expect(popybaraValueText({})).toBe('');
  expect(popybaraValueText(null)).toBe('');
  expect(popybaraValueText(true)).toBe('true');
  expect(popybaraValueText('x'.repeat(500))).toHaveLength(300);
});

test('화면 요소 찾기: 행은 행 id 로, 칸은 칸 이름으로 시작하는 라벨의 묶음 상자로 찾고, 없으면 null', () => {
  document.body.innerHTML = `
    <table><tbody><tr ${POPYBARA_ROW_ATTR}="j-a"><td>a</td></tr></tbody></table>
    <div class="form-group" id="box"><label class="form-label">라인 *</label><input /></div>`;
  const row = findPopybaraFormTargetElement({ kind: 'row', step: 3, rowId: 'j-a', label: '' });
  expect(row?.tagName).toBe('TR');
  const box = findPopybaraFormTargetElement({ kind: 'field', step: 1, label: '라인', findText: '라인' });
  expect(box?.id).toBe('box');
  expect(findPopybaraFormTargetElement({ kind: 'row', step: 3, rowId: 'nope', label: '' })).toBeNull();
  expect(findPopybaraFormTargetElement({ kind: 'field', step: 1, label: '없음', findText: '없음' })).toBeNull();
});

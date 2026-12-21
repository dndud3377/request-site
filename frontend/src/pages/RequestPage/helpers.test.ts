import {
  autoValidationSystem, isValidationKeywordRow, isValidationTarget, computeLayerMerge, MergeComparableRow,
  computeBeforeAfter, BaComparableRow,
  parseClipboardTable, detectAdiCdHeader, decideAdiCdPaste, buildAdiCdRows, validateAdiCdRows, balanceAdiCdRows,
  validateAdiCdTargets,
  requiresBbEntries, findBbEntryViolations, findEmptyStNocViolations, findNocBorrowItemIdViolations,
  findNocBorrowViolations, isItemIdOptionalPp,
  isMergeSideEmpty, normalizeMergeSide, deriveMergeKind, emptyMergeRowInfo, emptyMergePair,
  parseMergePasteRows, validateMergePairs, applyMergePaste, computeExpectedRequestPurpose,
  isPairAfterInactive, layeridFieldConsensus, soleParticipantByLayerid, LayerSyncRow, stClearExtra,
  matchLayerColor, buildFlowStepTitlePart, isInterAutoYesProcess, isNumericValue,
  mergeTableFromPp, resolveManualPairTable, syncManualPairTable, checkManualPairsAgainstLayers,
  deriveAutoOtherPurpose, sameOtherPurpose, computeRefDocStTargets, isRefDocStApplied, RefDocStRow,
  nocOptionsForSt, findStNocMismatchViolations, isNocEditable, stChangeExtra, soleStSyncRowByLayerid,
  stPastePatches, stPasteReactivatedIds,
  resolveFlowStepSeq, splitStepseq, findFlowStepOrderErrors, formatFlowStepText, sortRowsBySp,
  findAutoBorrowRowIds, titleDateFromTitle,
  findAutoNewRowIds,
} from './helpers';
import {
  VS_NA, VS_TARGET, NOC_LAYER_DELETE, NOC_NEW, NOC_REGISTERED, ADI_CD_STEP_ID_LABEL, ADI_CD_STEP_DESC_LABEL, MERGE_PP_PREFIXES,
  OTHER_PURPOSE_LAYER, OTHER_PURPOSE_STEPSEQ, OTHER_PURPOSE_OVERLAY, OTHER_PURPOSE_OVERLAY_LEGACY,
  ITEM_ID_OPTIONAL_PP_KEYWORDS,
} from './constants';
import { AdiCdStep, AdiCdTarget, FlowChartRow, MergePair, MergeRowInfo, ColorFilterSet } from '../../types';

// claude 수정 (2026-10-15): STEP2 X/Y·예외 구역 값 숫자 판정 테스트 추가
describe('isNumericValue', () => {
  it('숫자로 읽히는 값은 true — 음수·소수·0·앞뒤 점·공백 허용', () => {
    ['1.5', '-0.8', '0', '-0', '.5', '1.', '  2 ', '300'].forEach((v) => expect(isNumericValue(v)).toBe(true));
  });

  it("숫자로 읽히지 않는 값은 false — '.' '-' '-.' 빈 값", () => {
    ['', '   ', '.', '-', '-.', '1-2', 'abc'].forEach((v) => expect(isNumericValue(v)).toBe(false));
    expect(isNumericValue(null)).toBe(false);
    expect(isNumericValue(undefined)).toBe(false);
  });
});

// claude 수정 (2026-10-15): 조합법 기준 단어 → 3번(inter) 자동 YES 판정 테스트 추가
describe('isInterAutoYesProcess', () => {
  const prefixes = ['test', 'Abc'];

  it('기준 단어로 시작하면 true — 대소문자 무시', () => {
    expect(isInterAutoYesProcess('test_recipe', prefixes)).toBe(true);
    expect(isInterAutoYesProcess('TEST-01', prefixes)).toBe(true);
    expect(isInterAutoYesProcess('abcdef', prefixes)).toBe(true);
  });

  it('여러 기준 단어 중 하나만 맞아도 true', () => {
    expect(isInterAutoYesProcess('ABC_1', prefixes)).toBe(true);
  });

  it('중간이나 끝에만 포함되면 false', () => {
    expect(isInterAutoYesProcess('my_test', prefixes)).toBe(false);
    expect(isInterAutoYesProcess('xabc', prefixes)).toBe(false);
  });

  it('앞뒤 공백은 무시한다', () => {
    expect(isInterAutoYesProcess('  Test1 ', prefixes)).toBe(true);
    expect(isInterAutoYesProcess('t', [' T '])).toBe(true);
  });

  it('조합법이 비었거나 기준 단어가 빈 문자열이면 false', () => {
    expect(isInterAutoYesProcess('', prefixes)).toBe(false);
    expect(isInterAutoYesProcess('   ', prefixes)).toBe(false);
    expect(isInterAutoYesProcess('anything', ['', '  '])).toBe(false);
    expect(isInterAutoYesProcess('anything', [])).toBe(false);
  });

  it('기본 기준 단어 목록(INTER_AUTO_YES_PROCESS_PREFIXES)에는 test 가 들어 있다', () => {
    expect(isInterAutoYesProcess('Test_recipe')).toBe(true);
    expect(isInterAutoYesProcess('RECIPE_A')).toBe(false);
  });
});

describe('buildFlowStepTitlePart', () => {
  const flow = (id: string, location: string, product_name: string, process_id: string, step_from: string, step_to: string): FlowChartRow =>
    ({ id, location, product_name, process_id, step_from, step_to });

  it('기준 키와 일치하는 행이 하나면 [시작~끝]', () => {
    const rows = [flow('1', '라인1', 'P1', 'R1', '10', '20'), flow('2', '라인2', 'P2', 'R2', '30', '40')];
    expect(buildFlowStepTitlePart(rows, '라인1', 'P1', 'R1')).toBe('[10~20]');
  });

  it('일치하는 행이 여러 개면 행 순서대로 [..][..] 로 잇는다', () => {
    const rows = [
      flow('1', '라인1', 'P1', 'R1', '10', '20'),
      flow('2', '라인2', 'P2', 'R2', '30', '40'),
      flow('3', '라인1', 'P1', 'R1', '90', '100'),
    ];
    expect(buildFlowStepTitlePart(rows, '라인1', 'P1', 'R1')).toBe('[10~20][90~100]');
  });

  it('위치·제품 이름·조리법 중 하나라도 다르면 일치가 아니다', () => {
    const rows = [flow('1', '라인1', 'P1', 'R2', '10', '20'), flow('2', '라인1', 'P2', 'R1', '10', '20'), flow('3', '라인2', 'P1', 'R1', '10', '20')];
    expect(buildFlowStepTitlePart(rows, '라인1', 'P1', 'R1')).toBe('');
  });

  it('시작·끝 중 한쪽만 있으면 그 값만 쓰고, 둘 다 비면 건너뛴다', () => {
    const rows = [
      flow('1', '라인1', 'P1', 'R1', '10', ''),
      flow('2', '라인1', 'P1', 'R1', '', '20'),
      flow('3', '라인1', 'P1', 'R1', '', ''),
    ];
    expect(buildFlowStepTitlePart(rows, '라인1', 'P1', 'R1')).toBe('[10][20]');
  });

  it('흐름도가 비었거나 기준 값이 비어 있으면 빈 문자열', () => {
    expect(buildFlowStepTitlePart([], '라인1', 'P1', 'R1')).toBe('');
    expect(buildFlowStepTitlePart([flow('1', '', '', '', '', '')], '', '', '')).toBe('');
  });
});

describe('isValidationKeywordRow', () => {
  it('pp 가 판정 키워드를 포함하면 true', () => {
    expect(isValidationKeywordRow('PLEL')).toBe(true);
    expect(isValidationKeywordRow('xx-plel-01')).toBe(true);
  });

  it('대소문자를 구분하지 않는다', () => {
    expect(isValidationKeywordRow('PlEl')).toBe(true);
  });

  it('키워드가 없거나 값이 비어 있으면 false', () => {
    expect(isValidationKeywordRow('ABC')).toBe(false);
    expect(isValidationKeywordRow('')).toBe(false);
    expect(isValidationKeywordRow(undefined)).toBe(false);
  });
});

describe('matchLayerColor', () => {
  const sets: ColorFilterSet[] = [
    { id: '1', label: '판정/차용', words: { sp: [], sd: [{ word: '차용', color: '#42a5f5' }], pp: [{ word: 'plel', color: '#ffeb3b' }] } },
    { id: '2', label: '긴급', words: { sp: [{ word: 'S003', color: '#66bb6a' }], sd: [], pp: [] } },
  ];

  it('켜져 있는 필터의 키워드가 매칭되면 그 색을 돌려준다', () => {
    expect(matchLayerColor(sets, new Set(['1']), 'pp', 'PP01_plel')).toBe('#ffeb3b');
    expect(matchLayerColor(sets, new Set(['1']), 'sd', '차용특이')).toBe('#42a5f5');
  });

  it('대소문자를 구분하지 않고 부분 일치한다', () => {
    expect(matchLayerColor(sets, new Set(['1']), 'pp', 'PP02_PLEL')).toBe('#ffeb3b');
  });

  it('꺼져 있는 필터는 매칭에서 제외된다', () => {
    expect(matchLayerColor(sets, new Set(['2']), 'pp', 'PP01_plel')).toBeUndefined();
  });

  it('매칭되는 키워드가 없으면 undefined', () => {
    expect(matchLayerColor(sets, new Set(['1', '2']), 'sp', 'S001')).toBeUndefined();
  });

  it('값이 비어 있으면 undefined', () => {
    expect(matchLayerColor(sets, new Set(['1']), 'pp', undefined)).toBeUndefined();
    expect(matchLayerColor(sets, new Set(['1']), 'pp', '')).toBeUndefined();
  });

  it('여러 필터가 같은 셀에 매칭되면 목록 순서상 먼저 나온 필터가 우선한다', () => {
    const overlapping: ColorFilterSet[] = [
      { id: 'a', label: '첫번째', words: { sp: [{ word: 'S00', color: '#111111' }], sd: [], pp: [] } },
      { id: 'b', label: '두번째', words: { sp: [{ word: 'S003', color: '#222222' }], sd: [], pp: [] } },
    ];
    expect(matchLayerColor(overlapping, new Set(['a', 'b']), 'sp', 'S003')).toBe('#111111');
  });

  it('한 필터 안에서는 먼저 추가된 키워드가 우선한다', () => {
    const inOrder: ColorFilterSet[] = [
      { id: 'a', label: '필터', words: { sp: [{ word: 'S00', color: '#111111' }, { word: 'S003', color: '#222222' }], sd: [], pp: [] } },
    ];
    expect(matchLayerColor(inOrder, new Set(['a']), 'sp', 'S003')).toBe('#111111');
  });
});

describe('isValidationTarget', () => {
  it('활성 행 중 하나라도 키워드를 포함하면 대상', () => {
    expect(isValidationTarget([{ pp: 'ABC' }, { pp: 'PLEL' }])).toBe(true);
  });

  it('비활성(st===X) 행은 판정에서 제외한다', () => {
    expect(isValidationTarget([{ pp: 'PLEL', st: 'X' }])).toBe(false);
  });

  it('활성 행에 키워드가 없으면 비대상', () => {
    expect(isValidationTarget([{ pp: 'ABC' }, { pp: 'DEF', st: 'X' }])).toBe(false);
  });

  it('빈 배열이면 비대상', () => {
    expect(isValidationTarget([])).toBe(false);
  });

  it('pp 가 없는 행도 안전하게 처리한다', () => {
    expect(isValidationTarget([{}, { pp: undefined }])).toBe(false);
  });
});

describe('requiresBbEntries', () => {
  it("행에 st='O' 가 있으면 필수", () => {
    expect(requiresBbEntries([{ st: 'X' }, { st: 'O' }])).toBe(true);
  });

  it("'O (D)' 도 O 계열로 본다", () => {
    expect(requiresBbEntries([{ st: 'O (D)' }])).toBe(true);
  });

  it('O 계열 행이 없거나 표가 비면 필수가 아니다', () => {
    expect(requiresBbEntries([{ st: 'X' }])).toBe(false);
    expect(requiresBbEntries([])).toBe(false);
  });
});

describe('findBbEntryViolations', () => {
  const full = { id: 'a', location: 'L', product: 'P', process_id: 'C' };
  const partial = { id: 'b', location: 'L', product: '', process_id: '' };
  const empty = { id: 'c', location: '', product: '', process_id: '' };

  it('필수일 때는 빈 항목·부분 항목 모두 위반', () => {
    expect(findBbEntryViolations([full, partial, empty], true)).toEqual(['b', 'c']);
  });

  it('필수가 아니면 부분 입력 항목만 위반', () => {
    expect(findBbEntryViolations([full, partial, empty], false)).toEqual(['b']);
  });

  it('공백만 있는 값은 빈 값으로 본다', () => {
    expect(findBbEntryViolations([{ id: 'd', location: '  ', product: '', process_id: '' }], false)).toEqual([]);
  });

  it('모두 완전하면 위반 없음', () => {
    expect(findBbEntryViolations([full], true)).toEqual([]);
  });
});

describe('findEmptyStNocViolations', () => {
  it('활성 행의 st 또는 new_or_copy 가 비면 위반', () => {
    expect(findEmptyStNocViolations([
      { id: 'a', st: 'O', new_or_copy: '신규' },
      { id: 'b', st: '', new_or_copy: '신규' },
      { id: 'c', st: 'O', new_or_copy: '' },
    ])).toEqual(['b', 'c']);
  });

  it('st===X 행도 new_or_copy 가 공란이면 위반이다', () => {
    expect(findEmptyStNocViolations([{ id: 'a', st: 'X', new_or_copy: '' }])).toEqual(['a']);
  });

  it('st===X 행이라도 new_or_copy 가 채워져 있으면 위반이 아니다', () => {
    expect(findEmptyStNocViolations([{ id: 'a', st: 'X', new_or_copy: '기등록' }])).toEqual([]);
  });
});

describe('findNocBorrowItemIdViolations', () => {
  it("new_or_copy='차용' 활성 행 중 item_id 가 비면 위반", () => {
    expect(findNocBorrowItemIdViolations([
      { id: 'a', st: 'O', new_or_copy: '차용', item_id: 'IT-1', pp: 'PP01' },
      { id: 'b', st: 'O', new_or_copy: '차용', item_id: '', pp: 'PP02' },
      { id: 'c', st: 'O', new_or_copy: '신규', item_id: '', pp: 'PP03' },
    ])).toEqual(['b']);
  });

  it('비활성(st===X) 행은 제외한다', () => {
    expect(findNocBorrowItemIdViolations([
      { id: 'a', st: 'X', new_or_copy: '차용', item_id: '', pp: 'PP01' },
    ])).toEqual([]);
  });

  // claude 수정 (2026-10-22): pp 에 ID 선택 입력 문구(ITEM_ID_OPTIONAL_PP_KEYWORDS)가 든 차용 행은 item_id 필수 제외.
  it('pp 에 ID 선택 입력 문구가 포함되면(부분 일치) item_id 가 비어도 위반이 아니다', () => {
    expect(findNocBorrowItemIdViolations([
      { id: 'a', st: 'O', new_or_copy: '차용', item_id: '', pp: `AB_${ITEM_ID_OPTIONAL_PP_KEYWORDS[0]}_01` },
    ])).toEqual([]);
  });

  it('ID 선택 입력 문구 판정은 대소문자를 구분하지 않는다', () => {
    expect(findNocBorrowItemIdViolations([
      { id: 'a', st: 'O', new_or_copy: '차용', item_id: '', pp: ITEM_ID_OPTIONAL_PP_KEYWORDS[0].toLowerCase() },
    ])).toEqual([]);
  });

  it('ID 선택 입력 문구가 없는 차용 행은 그대로 위반이다', () => {
    expect(findNocBorrowItemIdViolations([
      { id: 'a', st: 'O', new_or_copy: '차용', item_id: '', pp: ITEM_ID_OPTIONAL_PP_KEYWORDS[0].slice(1) },
      { id: 'b', st: 'O', new_or_copy: '차용', item_id: '', pp: '' },
    ])).toEqual(['a', 'b']);
  });

  it('ID 선택 입력 문구가 있어도 product_name·step 필수는 그대로 검사한다', () => {
    const row = { id: 'a', st: 'O', new_or_copy: '차용', product_name: '', step: '', item_id: '', pp: ITEM_ID_OPTIONAL_PP_KEYWORDS[0] };
    expect(findNocBorrowItemIdViolations([row])).toEqual([]);
    expect(findNocBorrowViolations([row])).toEqual(['a']);
  });
});

describe('isItemIdOptionalPp', () => {
  it('ITEM_ID_OPTIONAL_PP_KEYWORDS 의 모든 문구를 판정한다', () => {
    ITEM_ID_OPTIONAL_PP_KEYWORDS.forEach((k) => expect(isItemIdOptionalPp(`X_${k}_Y`)).toBe(true));
  });

  it('빈 값·undefined 는 false', () => {
    expect(isItemIdOptionalPp('')).toBe(false);
    expect(isItemIdOptionalPp(undefined)).toBe(false);
  });
});

describe('computeExpectedRequestPurpose', () => {
  const row = (new_or_copy: string) => ({ new_or_copy });

  it('신규만 있으면 신규', () => {
    expect(computeExpectedRequestPurpose([row('신규')], [])).toBe('신규');
  });

  it('차용만 있으면 차용', () => {
    expect(computeExpectedRequestPurpose([], [row('차용')])).toBe('차용');
  });

  it('신규와 차용이 jayer/oayer 에 나뉘어 있어도 신규+차용', () => {
    expect(computeExpectedRequestPurpose([row('신규')], [row('차용')])).toBe('신규+차용');
  });

  it('기등록·layer삭제만 있으면 기타', () => {
    expect(computeExpectedRequestPurpose([row('기등록')], [row('layer삭제')])).toBe('기타');
  });

  it('미진행만 있으면 기타', () => {
    expect(computeExpectedRequestPurpose([row('미진행')], [])).toBe('기타');
  });

  it('신규 + 기등록이면 기등록은 무시하고 신규', () => {
    expect(computeExpectedRequestPurpose([row('신규'), row('기등록')], [])).toBe('신규');
  });

  it('활성 행이 없으면 null(판정 불가)', () => {
    expect(computeExpectedRequestPurpose([], [])).toBeNull();
  });
});

describe('layeridFieldConsensus', () => {
  const row = (id: string, layerid: string, st: string, new_or_copy: string): LayerSyncRow => ({ id, layerid, st, new_or_copy });

  it('같은 layerid 참여행이 1개뿐이면(합의가 자명) 그 값을 반환한다', () => {
    const pre = [row('a', '100', 'O', '신규')];
    const post = [row('a', '100', 'X', '신규')];
    expect(layeridFieldConsensus(pre, post, '100', 'st')).toBe('X');
  });

  it('같은 layerid 참여행 전원이 같은 값이면 그 값을 반환한다', () => {
    const pre = [row('a', '100', 'O', '신규'), row('b', '100', 'O', '신규')];
    const post = [row('a', '100', 'X', '신규'), row('b', '100', 'X', '신규')];
    expect(layeridFieldConsensus(pre, post, '100', 'st')).toBe('X');
  });

  it('같은 layerid 참여행이 서로 다른 값이면 undefined(합의 없음)', () => {
    const pre = [row('a', '100', 'O', '신규'), row('b', '100', 'O', '신규')];
    const post = [row('a', '100', 'X', '신규'), row('b', '100', 'O', '신규')]; // a만 바뀜
    expect(layeridFieldConsensus(pre, post, '100', 'st')).toBeUndefined();
  });

  it('조작 전 이미 비활성/기등록/layer삭제였던 행은 합의 판정에서 제외된다', () => {
    const pre = [row('a', '100', 'O', '신규'), row('b', '100', 'X', '')];
    const post = [row('a', '100', 'X', '신규'), row('b', '100', 'X', '')];
    // b 는 조작 전부터 비활성이라 eligible 하지 않다 — a 단독으로 합의 성립
    expect(layeridFieldConsensus(pre, post, '100', 'st')).toBe('X');
  });

  it('해당 layerid에 참여행이 하나도 없으면 undefined', () => {
    const pre = [row('a', '100', 'X', '')];
    const post = [row('a', '100', 'X', '')];
    expect(layeridFieldConsensus(pre, post, '100', 'st')).toBeUndefined();
  });
});

describe('soleParticipantByLayerid', () => {
  const row = (id: string, layerid: string, st: string, new_or_copy: string): LayerSyncRow => ({ id, layerid, st, new_or_copy });

  it('참여행이 정확히 1개면 그 행을 반환한다', () => {
    const rows = [row('a', '100', 'O', '신규'), row('b', '200', 'O', '신규')];
    expect(soleParticipantByLayerid(rows, '100')?.id).toBe('a');
  });

  it('참여행이 0개면 undefined', () => {
    const rows = [row('a', '100', 'X', ''), row('b', '200', 'O', '신규')];
    expect(soleParticipantByLayerid(rows, '100')).toBeUndefined();
  });

  it('참여행이 2개 이상이면 undefined(대상이 모호함)', () => {
    const rows = [row('a', '100', 'O', '신규'), row('b', '100', 'O', '차용')];
    expect(soleParticipantByLayerid(rows, '100')).toBeUndefined();
  });

  it('비활성·기등록·layer삭제 행은 후보에서 제외된다', () => {
    const rows = [row('a', '100', 'O', '신규'), row('b', '100', 'X', NOC_REGISTERED)];
    expect(soleParticipantByLayerid(rows, '100')?.id).toBe('a');
  });
});

describe('stClearExtra', () => {
  it("field가 'st'이고 value가 'X'면 new_or_copy/product_name/step을 초기화한다", () => {
    expect(stClearExtra('st', 'X', false)).toEqual({ new_or_copy: '', product_name: '', step: '' });
  });

  it("hasItemId=true면 item_id도 함께 초기화한다(J측)", () => {
    expect(stClearExtra('st', 'X', true)).toEqual({ new_or_copy: '', product_name: '', step: '', item_id: '' });
  });

  it("field가 'st'가 아니면 빈 객체", () => {
    expect(stClearExtra('new_or_copy', 'X', true)).toEqual({});
  });

  it("value가 'X'가 아니면 빈 객체", () => {
    expect(stClearExtra('st', 'O', true)).toEqual({});
  });
});

describe('computeLayerMerge', () => {
  // sp 만 다르게 주면 비교 키(process_id||sp||sd||pp)가 행마다 유일해진다.
  const row = (sp: string, over: Partial<MergeComparableRow> = {}): MergeComparableRow => ({
    id: `id_${sp}`,
    sortOrder: Number(sp),
    process_id: 'P1',
    sp,
    sd: `SD${sp}`,
    pp: `PP${sp}`,
    st: 'O',
    new_or_copy: '신규',
    ...over,
  });

  const find = (rows: MergeComparableRow[], sp: string) => rows.find((r) => r.sp === sp);

  it('③ A·B 양쪽에 있으면 기등록(X)', () => {
    const { merged, stats } = computeLayerMerge([row('10')], [row('10')]);
    expect(find(merged, '10')).toMatchObject({ st: 'X', new_or_copy: '기등록' });
    expect(stats).toEqual({ added: 0, registered: 1, deleted: 0 });
  });

  it('① B 에만 있으면 신규(O)', () => {
    const { merged, stats } = computeLayerMerge([row('40')], [row('10')]);
    expect(find(merged, '40')).toMatchObject({ st: 'O', new_or_copy: '신규' });
    expect(stats).toMatchObject({ added: 1, registered: 0 });
  });

  it('① B 에만 있는 차용 행도 신규로 덮어쓴다', () => {
    const { merged } = computeLayerMerge([row('40', { new_or_copy: '차용' })], []);
    expect(find(merged, '40')).toMatchObject({ st: 'O', new_or_copy: '신규' });
  });

  it('② A 에만 있으면 layer삭제(X) 행을 추가하고 원본 컬럼을 잠근다', () => {
    const { merged, stats } = computeLayerMerge([], [row('20', { new_or_copy: '차용' })]);
    expect(merged).toHaveLength(1);
    // A 의 원본 st/new_or_copy('O'/'차용')를 그대로 복사하지 않는다
    expect(merged[0]).toMatchObject({ st: 'X', new_or_copy: 'layer삭제', loaded: true });
    expect(stats).toEqual({ added: 0, registered: 0, deleted: 1 });
  });

  it('A 의 layer삭제 행은 부재로 보므로, 같은 행이 B 에 있으면 신규가 된다', () => {
    const { merged, stats } = computeLayerMerge(
      [row('30')],
      [row('30', { st: 'X', new_or_copy: 'layer삭제' })]
    );
    expect(find(merged, '30')).toMatchObject({ st: 'O', new_or_copy: '신규' });
    // A 에서 부재이므로 layer삭제 행을 새로 추가하지도 않는다
    expect(merged).toHaveLength(1);
    expect(stats).toEqual({ added: 1, registered: 0, deleted: 0 });
  });

  it('B 의 layer삭제 행은 부재로 보고 건드리지 않으며, 중복 행도 만들지 않는다', () => {
    const { merged, stats } = computeLayerMerge(
      [row('20', { st: 'X', new_or_copy: 'layer삭제' })],
      [row('20')]
    );
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ st: 'X', new_or_copy: 'layer삭제' });
    expect(stats).toEqual({ added: 0, registered: 0, deleted: 0 });
  });

  it('disabled 개념이 폐지돼 st=X 행도 layer삭제가 아니면 정상적으로 병합 판정에 참여한다', () => {
    const { merged, stats } = computeLayerMerge([row('10', { st: 'X', new_or_copy: '' })], []);
    expect(merged[0]).toMatchObject({ st: 'O', new_or_copy: '신규' });
    expect(stats).toEqual({ added: 1, registered: 0, deleted: 0 });
  });

  it('앞뒤 공백은 무시하고 같은 행으로 본다', () => {
    const { stats } = computeLayerMerge([row('10')], [row('10', { process_id: ' P1 ' })]);
    expect(stats).toMatchObject({ registered: 1, deleted: 0 });
  });

  it('추가되는 행마다 서로 다른 sortOrder 를 부여한다', () => {
    const { merged } = computeLayerMerge([], [row('10'), row('20'), row('30')]);
    expect(new Set(merged.map((r) => r.sortOrder)).size).toBe(3);
  });

  it('같은 A 로 다시 실행해도 결과가 같다(멱등)', () => {
    const cur = [row('10'), row('40')];
    const ref = [row('10'), row('20')];
    const once = computeLayerMerge(cur, ref);
    const twice = computeLayerMerge(once.merged, ref);
    const shape = (rows: MergeComparableRow[]) =>
      rows.map((r) => [r.sp, r.st, r.new_or_copy]).sort();
    expect(shape(twice.merged)).toEqual(shape(once.merged));
  });

  it('빈 표끼리는 아무 것도 하지 않는다', () => {
    expect(computeLayerMerge([], [])).toEqual({ merged: [], stats: { added: 0, registered: 0, deleted: 0 } });
  });

  it('③\' 참조(A)의 st 가 이미 X(이미 확정된 기등록)이면 cur 행을 건드리지 않는다', () => {
    const cur = [row('10', { st: 'O', new_or_copy: '차용' })]; // JOB FILE 자동채움 등으로 아직 미확정 상태
    const ref = [row('10', { st: 'X', new_or_copy: '기등록' })]; // 이전 세대에서 이미 확정됨
    const { merged, stats } = computeLayerMerge(cur, ref);
    // 강제로 X/기등록 으로 재도장하지 않고 cur 의 현재 값을 그대로 둔다.
    expect(find(merged, '10')).toMatchObject({ st: 'O', new_or_copy: '차용' });
    expect(stats).toEqual({ added: 0, registered: 1, deleted: 0 });
  });

  it('③ 참조(A)의 st 가 아직 X 가 아니면(처음 확정되는 시점) 기존대로 X/기등록 으로 재도장한다', () => {
    const cur = [row('10', { st: 'O', new_or_copy: '신규' })];
    const ref = [row('10', { st: 'O', new_or_copy: '신규' })]; // 아직 확정 전
    const { merged, stats } = computeLayerMerge(cur, ref);
    expect(find(merged, '10')).toMatchObject({ st: 'X', new_or_copy: '기등록' });
    expect(stats).toEqual({ added: 0, registered: 1, deleted: 0 });
  });

  it('시나리오: 기등록 1 / 신규 2 / layer삭제 1', () => {
    const cur = [row('10'), row('30'), row('40')];
    const ref = [row('10'), row('20'), row('30', { st: 'X', new_or_copy: 'layer삭제' })];
    const { merged, stats } = computeLayerMerge(cur, ref);
    expect(stats).toEqual({ added: 2, registered: 1, deleted: 1 });
    expect(find(merged, '10')).toMatchObject({ new_or_copy: '기등록' });
    expect(find(merged, '30')).toMatchObject({ new_or_copy: '신규' });
    expect(find(merged, '40')).toMatchObject({ new_or_copy: '신규' });
    expect(find(merged, '20')).toMatchObject({ new_or_copy: 'layer삭제' });
  });
});

describe('autoValidationSystem', () => {
  it('활성 행에 키워드가 있으면 대상', () => {
    expect(autoValidationSystem([{ pp: 'ABC' }, { pp: 'PLEL' }])).toBe(VS_TARGET);
  });

  it('키워드가 아예 없으면 해당없음 — 비대상이 아니다', () => {
    expect(autoValidationSystem([{ pp: 'ABC' }])).toBe(VS_NA);
  });

  it('비활성(st===X) 행에만 키워드가 있으면 해당없음', () => {
    expect(autoValidationSystem([{ pp: 'PLEL', st: 'X' }])).toBe(VS_NA);
  });

  it('빈 배열이면 해당없음', () => {
    expect(autoValidationSystem([])).toBe(VS_NA);
  });
});

describe('computeBeforeAfter', () => {
  // 비교 키는 process_id + layerid — 같은 layerid 를 여러 행에 주면 '모호한 그룹'이 된다.
  const r = (id: string, over: Partial<BaComparableRow> = {}): BaComparableRow => ({
    id,
    process_id: 'P1',
    sp: `SP_${id}`,
    sd: `SD_${id}`,
    pp: `PP_${id}`,
    layerid: `L_${id}`,
    ...over,
  });

  it('5개 값이 모두 같으면 어느 표에도 싣지 않는다', () => {
    const res = computeBeforeAfter([r('a')], [], [r('a')], []);
    expect(res.pairs).toEqual([]);
    expect(res.unmatchedBefore).toEqual([]);
    expect(res.unmatchedAfter).toEqual([]);
    expect(res.sameCount).toBe(1);
  });

  it('process_id·layerid 가 같고 sp 만 다르면 자동 1:1 (changed)', () => {
    const before = r('a');
    const after = { ...r('b'), layerid: 'L_a', sd: 'SD_a', pp: 'PP_a' };
    const res = computeBeforeAfter([before], [], [after], []);
    expect(res.pairs).toHaveLength(1);
    expect(res.pairs[0]).toMatchObject({ table: 'J', kind: 'changed', beforeId: 'J_a', afterId: 'J_b' });
    expect(res.pairs[0].before).toMatchObject({ sp: 'SP_a', layerid: 'L_a' });
    expect(res.pairs[0].after).toMatchObject({ sp: 'SP_b', layerid: 'L_a' });
    expect(res.unmatchedAfter).toEqual([]);
  });

  it('참조에만 있으면 AFTER 미등록(deleted) 으로 자동 확정', () => {
    const res = computeBeforeAfter([r('a')], [], [], []);
    expect(res.pairs).toHaveLength(1);
    expect(res.pairs[0]).toMatchObject({ kind: 'deleted', after: null, afterId: null });
    expect(res.pairs[0].before).toMatchObject({ layerid: 'L_a' });
  });

  it('현재 요청서에만 있으면 BEFORE 미등록(added) 으로 자동 확정', () => {
    const res = computeBeforeAfter([], [], [r('b')], []);
    expect(res.pairs).toHaveLength(1);
    expect(res.pairs[0]).toMatchObject({ kind: 'added', before: null, beforeId: null });
    expect(res.pairs[0].after).toMatchObject({ layerid: 'L_b' });
  });

  it('같은 그룹에 A 2행·B 2행이면 자동 매칭하지 않고 미매칭으로 분류한다', () => {
    const refs = [r('a1', { layerid: 'L1' }), r('a2', { layerid: 'L1' })];
    const curs = [r('b1', { layerid: 'L1' }), r('b2', { layerid: 'L1' })];
    const res = computeBeforeAfter(refs, [], curs, []);
    expect(res.pairs).toEqual([]);
    expect(res.unmatchedBefore.map((x) => x.id)).toEqual(['J_a1', 'J_a2']);
    expect(res.unmatchedAfter.map((x) => x.id)).toEqual(['J_b1', 'J_b2']);
  });

  it('완전 일치 짝이 있으면 같은 그룹에 다른 행이 있어도 BEFORE/AFTER 에 싣지 않는다', () => {
    // A=[X], B=[Y(X와 5개 값 동일), Z(process_id·layerid 만 같고 sp 다름)]
    const x = r('x', { layerid: 'L1' });
    const y = { ...r('y', { layerid: 'L1' }), sp: x.sp, sd: x.sd, pp: x.pp };
    const z = { ...r('z', { layerid: 'L1' }), sd: x.sd, pp: x.pp };
    const res = computeBeforeAfter([x], [], [y, z], []);
    expect(res.unmatchedBefore).toEqual([]);
    expect(res.unmatchedAfter).toEqual([]);
    expect(res.sameCount).toBe(1);
    // X 는 Y 에 소진됐으므로 Z 는 BEFORE 미등록(added) 으로 자동 확정된다.
    expect(res.pairs).toHaveLength(1);
    expect(res.pairs[0]).toMatchObject({ kind: 'added', beforeId: null, afterId: 'J_z' });
  });

  it('완전 일치 짝을 뺀 나머지가 1:1 이면 자동 changed 로 확정한다', () => {
    const a1 = r('a1', { layerid: 'L1' });
    const b1 = { ...r('b1', { layerid: 'L1' }), sp: a1.sp, sd: a1.sd, pp: a1.pp };  // a1 과 완전 일치
    const a2 = r('a2', { layerid: 'L1' });
    const b2 = { ...r('b2', { layerid: 'L1' }), sd: a2.sd, pp: a2.pp };             // a2 와 sp 만 다름
    const res = computeBeforeAfter([a1, a2], [], [b1, b2], []);
    expect(res.sameCount).toBe(1);
    expect(res.unmatchedBefore).toEqual([]);
    expect(res.unmatchedAfter).toEqual([]);
    expect(res.pairs).toHaveLength(1);
    expect(res.pairs[0]).toMatchObject({ kind: 'changed', beforeId: 'J_a2', afterId: 'J_b2' });
  });

  it('완전 일치를 뺀 나머지가 여전히 모호하면 그 잔여만 미매칭으로 남는다', () => {
    const a1 = r('a1', { layerid: 'L1' });
    const b1 = { ...r('b1', { layerid: 'L1' }), sp: a1.sp, sd: a1.sd, pp: a1.pp };  // a1 과 완전 일치
    const refs = [a1, r('a2', { layerid: 'L1' })];
    const curs = [b1, r('b2', { layerid: 'L1' }), r('b3', { layerid: 'L1' })];
    const res = computeBeforeAfter(refs, [], curs, []);
    expect(res.sameCount).toBe(1);
    expect(res.pairs).toEqual([]);
    expect(res.unmatchedBefore.map((x) => x.id)).toEqual(['J_a2']);
    expect(res.unmatchedAfter.map((x) => x.id)).toEqual(['J_b2', 'J_b3']);
  });

  it('완전 일치 A 행 1개가 동일한 B 행 2개를 모두 소진하지는 않는다', () => {
    const a1 = r('a1', { layerid: 'L1' });
    const same = { sp: a1.sp, sd: a1.sd, pp: a1.pp, layerid: 'L1' };
    const res = computeBeforeAfter([a1], [], [{ ...r('b1'), ...same }, { ...r('b2'), ...same }], []);
    expect(res.sameCount).toBe(1);
    // 남은 B 1행은 짝지을 A 가 없으므로 BEFORE 미등록(added) 으로 자동 확정된다.
    expect(res.pairs).toHaveLength(1);
    expect(res.pairs[0]).toMatchObject({ kind: 'added', afterId: 'J_b2' });
    expect(res.unmatchedAfter).toEqual([]);
  });

  it('A 3행·B 0행이면 모호성이 없으므로 3건 모두 자동 deleted', () => {
    const refs = [r('a1', { layerid: 'L1' }), r('a2', { layerid: 'L1' }), r('a3', { layerid: 'L1' })];
    const res = computeBeforeAfter(refs, [], [], []);
    expect(res.pairs).toHaveLength(3);
    expect(res.pairs.every((p) => p.kind === 'deleted')).toBe(true);
    expect(res.unmatchedBefore).toEqual([]);
  });

  it('layerid 가 빈 행은 비교에서 제외한다', () => {
    const res = computeBeforeAfter([r('a', { layerid: '' })], [], [r('b', { layerid: '  ' })], []);
    expect(res.pairs).toEqual([]);
    expect(res.unmatchedBefore).toEqual([]);
    expect(res.unmatchedAfter).toEqual([]);
  });

  it('J-ayer 와 O-ayer 는 독립 비교한다 (같은 키여도 섞이지 않는다)', () => {
    const jRef = [r('j1', { layerid: 'L1' })];
    const oCur = [r('o1', { layerid: 'L1' })];
    const res = computeBeforeAfter(jRef, [], [], oCur);
    expect(res.pairs).toHaveLength(2);
    expect(res.pairs.find((p) => p.table === 'J')).toMatchObject({ kind: 'deleted' });
    expect(res.pairs.find((p) => p.table === 'O')).toMatchObject({ kind: 'added' });
  });

  it('앞뒤 공백은 정규화해 비교한다', () => {
    const res = computeBeforeAfter(
      [r('a', { process_id: ' P1 ', layerid: ' L1 ', sp: ' S1 ', sd: 'D', pp: 'P' })],
      [],
      [r('b', { process_id: 'P1', layerid: 'L1', sp: 'S1', sd: 'D', pp: 'P' })],
      []
    );
    expect(res.pairs).toEqual([]);
    expect(res.sameCount).toBe(1);
  });

  it('같은 입력이면 항상 같은 결과를 낸다 (멱등)', () => {
    const refs = [r('a1', { layerid: 'L1' }), r('a2', { layerid: 'L2' })];
    const curs = [r('b1', { layerid: 'L2' }), r('b2', { layerid: 'L3' })];
    expect(computeBeforeAfter(refs, [], curs, [])).toEqual(computeBeforeAfter(refs, [], curs, []));
  });

  it('빈 표끼리는 아무 것도 만들지 않는다', () => {
    expect(computeBeforeAfter([], [], [], [])).toEqual({
      pairs: [], unmatchedBefore: [], unmatchedAfter: [], sameCount: 0,
    });
  });

  // 참조 요청서 체인(A→B→C...) — B가 A를 참조해 3-way 병합된 결과를 C가 다시 참조할 때,
  // B 안의 'layer삭제' 행(A→B 때 이미 확정된 삭제)이 C 비교에서 재등장하면 안 된다.
  it('참조(ref)의 layer삭제 행은 비교 대상에서 제외한다 — 없던 것으로 취급', () => {
    const res = computeBeforeAfter(
      [r('a', { new_or_copy: NOC_LAYER_DELETE })],
      [],
      [],
      []
    );
    expect(res.pairs).toEqual([]);
    expect(res.unmatchedBefore).toEqual([]);
    expect(res.unmatchedAfter).toEqual([]);
  });

  it('참조의 layer삭제 행과 같은 그룹에 있어도, cur 쪽 다른 행은 정상 비교된다', () => {
    // ref = [기등록 L1, layer삭제 L1]  (같은 layerid 그룹에 라벨만 다른 두 행)
    // cur = [L1 신규] → layer삭제 행은 제외되므로, 남은 기등록 L1과만 비교된다.
    const registered = r('a1', { layerid: 'L1', new_or_copy: NOC_NEW });
    const deleted = r('a2', { layerid: 'L1', new_or_copy: NOC_LAYER_DELETE });
    const cur = { ...r('b1', { layerid: 'L1' }), sp: registered.sp, sd: registered.sd, pp: registered.pp };
    const res = computeBeforeAfter([registered, deleted], [], [cur], []);
    expect(res.sameCount).toBe(1);
    expect(res.pairs).toEqual([]);
    expect(res.unmatchedBefore).toEqual([]);
    expect(res.unmatchedAfter).toEqual([]);
  });

  it('참조 시점에 layer삭제였던 layer가 cur 에 다시 나타나면 added(신규) 로 뜬다', () => {
    const res = computeBeforeAfter(
      [r('a', { layerid: 'L3', new_or_copy: NOC_LAYER_DELETE })],
      [],
      [r('b', { layerid: 'L3' })],
      []
    );
    expect(res.pairs).toHaveLength(1);
    expect(res.pairs[0]).toMatchObject({ kind: 'added', beforeId: null, afterId: 'J_b' });
    expect(res.pairs[0].after).toMatchObject({ layerid: 'L3' });
    expect(res.unmatchedBefore).toEqual([]);
    expect(res.unmatchedAfter).toEqual([]);
  });

  it('cur 쪽 layer삭제 라벨은 영향 없다 (ref 쪽만 제외 대상)', () => {
    // r() 기본값은 new_or_copy 가 없으므로(undefined), cur 에 명시적으로 layer삭제를 줘도
    // 필터 조건(layerid!=='' && new_or_copy!=='layer삭제')에 의해 제외된다 —
    // 실제 앱에서 cur 쪽에 layer삭제 라벨이 남아있을 일은 없지만(계속 작성 중인 표), 방어적으로 확인.
    const res = computeBeforeAfter([], [], [r('b', { new_or_copy: NOC_LAYER_DELETE })], []);
    expect(res.pairs).toEqual([]);
    expect(res.unmatchedBefore).toEqual([]);
    expect(res.unmatchedAfter).toEqual([]);
  });
});

describe('isPairAfterInactive', () => {
  const jayer = [{ id: 'j1', st: 'O', new_or_copy: '신규' }];
  const oayer = [{ id: 'o1', st: 'O', new_or_copy: '신규' }];

  it('afterId 가 null 이면 false (수기로 추가한 행)', () => {
    expect(isPairAfterInactive(null, jayer, oayer)).toBe(false);
  });

  it('연결된 행이 활성 + 기등록이 아니면 false', () => {
    expect(isPairAfterInactive('J_j1', jayer, oayer)).toBe(false);
  });

  it('연결된 행이 비활성(st===X)이면 true', () => {
    const rows = [{ id: 'j1', st: 'X', new_or_copy: '신규' }];
    expect(isPairAfterInactive('J_j1', rows, oayer)).toBe(true);
  });

  it('연결된 행이 기등록으로 바뀌면 true', () => {
    const rows = [{ id: 'j1', st: 'O', new_or_copy: NOC_REGISTERED }];
    expect(isPairAfterInactive('J_j1', rows, oayer)).toBe(true);
  });

  it('비활성을 해제하고 신규로 되돌리면 다시 false', () => {
    const inactive = [{ id: 'j1', st: 'X', new_or_copy: NOC_REGISTERED }];
    expect(isPairAfterInactive('J_j1', inactive, oayer)).toBe(true);
    const restored = [{ id: 'j1', st: 'O', new_or_copy: '신규' }];
    expect(isPairAfterInactive('J_j1', restored, oayer)).toBe(false);
  });

  it('O-layer 행도 동일하게 판정한다', () => {
    const rows = [{ id: 'o1', st: 'X', new_or_copy: '신규' }];
    expect(isPairAfterInactive('O_o1', jayer, rows)).toBe(true);
  });

  it('id 에 밑줄이 포함돼도(genId 형식) 올바르게 찾는다', () => {
    const rows = [{ id: '1699999999999_ab12cd', st: 'X', new_or_copy: '신규' }];
    expect(isPairAfterInactive('J_1699999999999_ab12cd', rows, oayer)).toBe(true);
  });

  it('연결된 행이 표에서 아예 지워졌으면 false', () => {
    expect(isPairAfterInactive('J_gone', jayer, oayer)).toBe(false);
  });
});

describe('parseClipboardTable', () => {
  it('탭으로 셀을 나눈다', () => {
    expect(parseClipboardTable('a\tb\tc')).toEqual([['a', 'b', 'c']]);
  });

  it('\\r\\n, \\r 을 \\n 으로 정규화한다', () => {
    expect(parseClipboardTable('a\tb\r\nc\td\re\tf')).toEqual([['a', 'b'], ['c', 'd'], ['e', 'f']]);
  });

  it('인용된 셀 안의 탭·이스케이프된 큰따옴표를 보존한다', () => {
    expect(parseClipboardTable('"a\tb"\t"say ""hi"""')).toEqual([['a\tb', 'say "hi"']]);
  });

  it('가장자리 완전 빈 행만 제거하고 중간 빈 행은 남긴다', () => {
    expect(parseClipboardTable('\n\na\tb\n\nc\td\n\n')).toEqual([['a', 'b'], [''], ['c', 'd']]);
  });
});

describe('detectAdiCdHeader', () => {
  it('첫 행에서 헤더를 찾는다', () => {
    expect(detectAdiCdHeader([[ADI_CD_STEP_ID_LABEL, ADI_CD_STEP_DESC_LABEL], ['S1', 'D1']]))
      .toEqual({ headerRow: 0, stepIdCol: 0, stepDescCol: 1 });
  });

  it('공백·언더스코어·대소문자를 정규화해 매칭한다', () => {
    expect(detectAdiCdHeader([['stepseq', 'step 설명']]))
      .toEqual({ headerRow: 0, stepIdCol: 0, stepDescCol: 1 });
  });

  it('열 순서가 뒤바뀌어도 인덱스로 정확히 잡는다', () => {
    expect(detectAdiCdHeader([[ADI_CD_STEP_DESC_LABEL, ADI_CD_STEP_ID_LABEL]]))
      .toEqual({ headerRow: 0, stepIdCol: 1, stepDescCol: 0 });
  });

  it('제목 행·빈 행이 섞여 있어도 최대 5행 안에서 찾는다', () => {
    expect(detectAdiCdHeader([['제목'], [''], ['번호', ADI_CD_STEP_ID_LABEL, ADI_CD_STEP_DESC_LABEL, '비고'], ['1', 'S1', 'D1', '']]))
      .toEqual({ headerRow: 2, stepIdCol: 1, stepDescCol: 2 });
  });

  it('5행을 넘어가면 찾지 못한다', () => {
    const grid = [['1'], ['2'], ['3'], ['4'], ['5'], [ADI_CD_STEP_ID_LABEL, ADI_CD_STEP_DESC_LABEL]];
    expect(detectAdiCdHeader(grid)).toBeNull();
  });

  it('헤더가 없으면 null', () => {
    expect(detectAdiCdHeader([['S1', 'D1']])).toBeNull();
  });
});

describe('decideAdiCdPaste', () => {
  it('2열 + 헤더 인식 성공 → 모달 불필요', () => {
    const d = decideAdiCdPaste([[ADI_CD_STEP_ID_LABEL, ADI_CD_STEP_DESC_LABEL], ['S1', 'D1']]);
    expect(d.needsModal).toBe(false);
    expect(d.columnCount).toBe(2);
  });

  it('2열 + 헤더 없음 → 모달 불필요(2열이면 헤더 유무와 무관하게 즉시 적용)', () => {
    const d = decideAdiCdPaste([['S1', 'D1']]);
    expect(d.needsModal).toBe(false);
    expect(d.header).toBeNull();
  });

  it('3열 이상 + 헤더 인식 성공 → 모달 필요(단, 인식된 열 정보는 함께 돌려준다)', () => {
    const d = decideAdiCdPaste([['번호', ADI_CD_STEP_ID_LABEL, ADI_CD_STEP_DESC_LABEL], ['1', 'S1', 'D1']]);
    expect(d.needsModal).toBe(true);
    expect(d.header).toEqual({ headerRow: 0, stepIdCol: 1, stepDescCol: 2 });
  });

  it('3열 이상 + 헤더 없음 → 모달 필요, header 는 null', () => {
    const d = decideAdiCdPaste([['1', 'S1', 'D1']]);
    expect(d.needsModal).toBe(true);
    expect(d.header).toBeNull();
  });
});

describe('buildAdiCdRows', () => {
  it('지정한 시작 행부터 두 열만 취해 trim 한다', () => {
    const rows = buildAdiCdRows(
      [[ADI_CD_STEP_ID_LABEL, ADI_CD_STEP_DESC_LABEL], [' S1 ', ' D1 '], ['S2', 'D2']],
      { stepIdCol: 0, stepDescCol: 1 },
      1
    );
    expect(rows.map((r) => ({ step_id: r.step_id, step_desc: r.step_desc }))).toEqual([
      { step_id: 'S1', step_desc: 'D1' },
      { step_id: 'S2', step_desc: 'D2' },
    ]);
  });

  it('두 값이 모두 빈 행은 미등록 행으로 만든다(드롭하지 않는다)', () => {
    const rows = buildAdiCdRows([['', ''], ['S1', 'D1'], [' ', ' ']], { stepIdCol: 0, stepDescCol: 1 }, 0);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({ step_id: '', step_desc: '', unregistered: true });
    expect(rows[1]).toMatchObject({ step_id: 'S1', step_desc: 'D1', unregistered: false });
    expect(rows[2]).toMatchObject({ step_id: '', step_desc: '', unregistered: true });
  });

  it('한쪽만 빈 행은 미등록으로 만들지 않고 값 그대로 채운다', () => {
    const rows = buildAdiCdRows([['', 'B'], ['A', '']], { stepIdCol: 0, stepDescCol: 1 }, 0);
    expect(rows[0]).toMatchObject({ step_id: '', step_desc: 'B', unregistered: false });
    expect(rows[1]).toMatchObject({ step_id: 'A', step_desc: '', unregistered: false });
  });

  it('매핑된 두 열 외 나머지 열은 버린다', () => {
    const rows = buildAdiCdRows([['1', 'S1', 'D1', '비고']], { stepIdCol: 1, stepDescCol: 2 }, 0);
    expect(rows[0].step_id).toBe('S1');
    expect(rows[0].step_desc).toBe('D1');
  });

  it('각 행에 고유 id 를 부여한다', () => {
    const rows = buildAdiCdRows([['S1', 'D1'], ['S2', 'D2']], { stepIdCol: 0, stepDescCol: 1 }, 0);
    expect(rows[0].id).not.toBe(rows[1].id);
  });
});

describe('validateAdiCdRows', () => {
  const step = (over: Partial<AdiCdStep>): AdiCdStep => ({ id: `id_${Math.random()}`, step_id: '', step_desc: '', ...over });

  it('완전히 빈 행(미등록 아님)은 불완전으로 잡는다', () => {
    const blank = step({ id: 'r0' });
    const result = validateAdiCdRows([blank, step({ step_id: 'S1', step_desc: 'D1' })]);
    expect(result.incompleteIds).toEqual(['r0']);
    expect(result.duplicateIds).toEqual([]);
    expect(result.validCount).toBe(1);
  });

  it('완전히 빈 행이라도 미등록이면 유효로 잡는다', () => {
    expect(validateAdiCdRows([step({ unregistered: true }), step({ step_id: 'S1', step_desc: 'D1' })])).toEqual({
      incompleteIds: [], duplicateIds: [], validCount: 2,
    });
  });

  it('한쪽만 채워진 행은 불완전으로 잡는다', () => {
    const r = step({ id: 'r1', step_id: 'S1', step_desc: '' });
    expect(validateAdiCdRows([r])).toEqual({ incompleteIds: ['r1'], duplicateIds: [], validCount: 0 });
  });

  it('STEP_ID 가 중복되면 두 행 모두 잡는다', () => {
    const a = step({ id: 'a', step_id: 'DUP', step_desc: 'D1' });
    const b = step({ id: 'b', step_id: 'DUP', step_desc: 'D2' });
    const result = validateAdiCdRows([a, b]);
    expect(result.duplicateIds.sort()).toEqual(['a', 'b']);
    expect(result.validCount).toBe(2);
  });

  it('정상 표는 전부 0개, validCount 는 행 수만큼', () => {
    const rows = [step({ step_id: 'S1', step_desc: 'D1' }), step({ step_id: 'S2', step_desc: 'D2' })];
    expect(validateAdiCdRows(rows)).toEqual({ incompleteIds: [], duplicateIds: [], validCount: 2 });
  });

  it('빈 배열이면 전부 0', () => {
    expect(validateAdiCdRows([])).toEqual({ incompleteIds: [], duplicateIds: [], validCount: 0 });
  });
});

describe('balanceAdiCdRows', () => {
  const step = (over: Partial<AdiCdStep> = {}): AdiCdStep => ({ id: `id_${Math.random()}`, step_id: '', step_desc: '', ...over });

  it('길이가 같으면 원본을 그대로(참조 동일) 돌려준다', () => {
    const before = [step(), step()];
    const after = [step(), step()];
    const result = balanceAdiCdRows(before, after);
    expect(result.before).toBe(before);
    expect(result.after).toBe(after);
  });

  it('변경전이 더 길면 변경후 끝에 빈 행을 채운다', () => {
    const before = [step({ step_id: 'A' }), step({ step_id: 'B' }), step({ step_id: 'C' })];
    const after = [step({ step_id: 'X' })];
    const result = balanceAdiCdRows(before, after);
    expect(result.before).toBe(before); // 짧은 쪽만 조정, 긴 쪽은 원본 그대로
    expect(result.after).toHaveLength(3);
    expect(result.after[0].step_id).toBe('X');
    expect(result.after[1]).toMatchObject({ step_id: '', step_desc: '', unregistered: false });
    expect(result.after[2]).toMatchObject({ step_id: '', step_desc: '', unregistered: false });
  });

  it('변경후가 더 길면 변경전 끝에 빈 행을 채운다', () => {
    const before = [step({ step_id: 'A' })];
    const after = [step({ step_id: 'X' }), step({ step_id: 'Y' })];
    const result = balanceAdiCdRows(before, after);
    expect(result.after).toBe(after);
    expect(result.before).toHaveLength(2);
    expect(result.before[1]).toMatchObject({ step_id: '', step_desc: '' });
  });

  it('채워 넣은 빈 행마다 서로 다른 id 를 부여한다', () => {
    const result = balanceAdiCdRows([], [step(), step(), step()]);
    const ids = new Set(result.before.map((r) => r.id));
    expect(ids.size).toBe(3);
  });
});

describe('validateAdiCdTargets', () => {
  const target = (over: Partial<AdiCdTarget> = {}): AdiCdTarget => ({ id: `id_${Math.random()}`, partid_selection: '', process_id: '', ...over });
  const first = { partid_selection: 'PART_1', process_id: 'PROC_1' };

  it('추가 행이 없으면 둘 다 false', () => {
    expect(validateAdiCdTargets(first, [])).toEqual({ hasIncomplete: false, hasDuplicate: false });
  });

  it('추가 행이 모두 완전하고 중복 없으면 둘 다 false', () => {
    const extras = [target({ partid_selection: 'PART_2', process_id: 'PROC_2' })];
    expect(validateAdiCdTargets(first, extras)).toEqual({ hasIncomplete: false, hasDuplicate: false });
  });

  it('제품 이름·조리법 중 하나만 채운 행이 있으면 hasIncomplete', () => {
    const extras = [target({ partid_selection: 'PART_2', process_id: '' })];
    expect(validateAdiCdTargets(first, extras).hasIncomplete).toBe(true);
  });

  it('완전히 빈 행은 미완성으로 치지 않는다', () => {
    const extras = [target()];
    expect(validateAdiCdTargets(first, extras).hasIncomplete).toBe(false);
  });

  it('추가 행이 1행(first)과 같은 조합이면 hasDuplicate', () => {
    const extras = [target({ partid_selection: first.partid_selection, process_id: first.process_id })];
    expect(validateAdiCdTargets(first, extras).hasDuplicate).toBe(true);
  });

  it('추가 행끼리 같은 조합이면 hasDuplicate', () => {
    const extras = [
      target({ partid_selection: 'PART_2', process_id: 'PROC_2' }),
      target({ partid_selection: 'PART_2', process_id: 'PROC_2' }),
    ];
    expect(validateAdiCdTargets(first, extras).hasDuplicate).toBe(true);
  });

  it('미완성 행은 중복 판정에서 제외된다', () => {
    const extras = [
      target({ partid_selection: 'PART_2', process_id: '' }),
      target({ partid_selection: 'PART_2', process_id: '' }),
    ];
    expect(validateAdiCdTargets(first, extras).hasDuplicate).toBe(false);
  });
});

// ===== 변경전/변경후 표 직접 입력 =====

const info = (over: Partial<MergeRowInfo> = {}): MergeRowInfo => ({ ...emptyMergeRowInfo(), ...over });

const pair = (over: Partial<MergePair> = {}): MergePair => ({ ...emptyMergePair(), ...over });

describe('isMergeSideEmpty / normalizeMergeSide', () => {
  it('null 과 4칸이 모두 빈 값은 미등록', () => {
    expect(isMergeSideEmpty(null)).toBe(true);
    expect(isMergeSideEmpty(info())).toBe(true);
    expect(isMergeSideEmpty(info({ process_id: '  ' }))).toBe(true);
  });

  it('layerid 만 있는 쪽도 미등록 — layerid 는 수기 입력 대상이 아니다', () => {
    expect(isMergeSideEmpty(info({ layerid: 'L1' }))).toBe(true);
  });

  it('4칸 중 하나라도 값이 있으면 미등록이 아니다', () => {
    expect(isMergeSideEmpty(info({ sd: 'SD1' }))).toBe(false);
  });

  it('normalizeMergeSide 는 빈 쪽을 null 로 접고 값이 있으면 그대로 둔다', () => {
    expect(normalizeMergeSide(info())).toBeNull();
    const filled = info({ pp: 'PP1' });
    expect(normalizeMergeSide(filled)).toBe(filled);
  });
});

describe('deriveMergeKind', () => {
  it('양쪽 미등록 → empty', () => {
    expect(deriveMergeKind(null, null)).toBe('empty');
    expect(deriveMergeKind(info(), info())).toBe('empty');
  });

  it('변경전만 미등록 → added', () => {
    expect(deriveMergeKind(null, info({ process_id: 'A' }))).toBe('added');
  });

  it('변경후만 미등록 → deleted', () => {
    expect(deriveMergeKind(info({ process_id: 'A' }), null)).toBe('deleted');
  });

  it('양쪽 값 있음 → changed', () => {
    expect(deriveMergeKind(info({ process_id: 'A' }), info({ process_id: 'B' }))).toBe('changed');
  });
});

describe('parseMergePasteRows', () => {
  it('4열 × 3행을 그대로 파싱한다', () => {
    const raw = 'A1\tSP1\tSD1\tPP1\nA2\tSP2\tSD2\tPP2\nA3\tSP3\tSD3\tPP3';
    expect(parseMergePasteRows(raw)).toEqual([
      ['A1', 'SP1', 'SD1', 'PP1'],
      ['A2', 'SP2', 'SD2', 'PP2'],
      ['A3', 'SP3', 'SD3', 'PP3'],
    ]);
  });

  it('5열 이상은 앞 4열만 쓴다', () => {
    expect(parseMergePasteRows('A1\tSP1\tSD1\tPP1\tL1\tX')).toEqual([['A1', 'SP1', 'SD1', 'PP1']]);
  });

  it('4열보다 적으면 없는 칸은 undefined 로 남긴다', () => {
    expect(parseMergePasteRows('A1\tSP1')).toEqual([['A1', 'SP1', undefined, undefined]]);
  });

  it('빈 줄은 버리고 각 칸의 공백은 정리한다', () => {
    expect(parseMergePasteRows('  A1 \t SP1\t\t\n\nA2\tSP2\tSD2\tPP2\n')).toEqual([
      ['A1', 'SP1', '', ''],
      ['A2', 'SP2', 'SD2', 'PP2'],
    ]);
  });

  it('빈 문자열이면 빈 배열', () => {
    expect(parseMergePasteRows('')).toEqual([]);
  });
});

describe('emptyMergePair', () => {
  it('양쪽 미등록·판정 empty·기본 구분 J 로 시작한다', () => {
    const p = emptyMergePair();
    expect(p.before).toBeNull();
    expect(p.after).toBeNull();
    expect(p.kind).toBe('empty');
    expect(p.table).toBe('J');
    expect(p.beforeId).toBeNull();
    expect(p.afterId).toBeNull();
    expect(p.id).toBeTruthy();
  });

  it('구분을 지정하면 그대로 쓴다', () => {
    expect(emptyMergePair('O').table).toBe('O');
  });
});

describe('validateMergePairs', () => {
  it('양쪽 미등록 행은 blankRows 로만 세고 4칸 검사는 하지 않는다', () => {
    expect(validateMergePairs([pair()])).toEqual({ incompleteCells: 0, blankRows: 1, validCount: 0 });
  });

  it('미등록이 아닌 쪽의 빈 칸을 센다 (4칸 필수)', () => {
    const p = pair({ before: info({ process_id: 'A', sp: 'SP1' }) });
    expect(validateMergePairs([p])).toEqual({ incompleteCells: 2, blankRows: 0, validCount: 1 });
  });

  it('미등록 쪽은 검사에서 제외한다', () => {
    const p = pair({ before: null, after: info({ process_id: 'A', sp: 'SP1', sd: 'SD1', pp: 'PP1' }) });
    expect(validateMergePairs([p])).toEqual({ incompleteCells: 0, blankRows: 0, validCount: 1 });
  });

  it('layerid 가 비어 있어도 오류가 아니다 — 수기 입력 대상이 아니다', () => {
    const full = info({ process_id: 'A', sp: 'SP1', sd: 'SD1', pp: 'PP1' });
    const p = pair({ before: full, after: full });
    expect(validateMergePairs([p]).incompleteCells).toBe(0);
  });

  it('여러 행을 합산한다', () => {
    const rows = [
      pair(),
      pair({ before: info({ process_id: 'A' }) }),
      pair({ before: info({ process_id: 'A', sp: 'S', sd: 'D', pp: 'P' }), after: info({ process_id: 'B', sp: 'S', sd: 'D', pp: 'P' }) }),
    ];
    expect(validateMergePairs(rows)).toEqual({ incompleteCells: 3, blankRows: 1, validCount: 2 });
  });

  it('빈 배열이면 전부 0', () => {
    expect(validateMergePairs([])).toEqual({ incompleteCells: 0, blankRows: 0, validCount: 0 });
  });
});

describe('applyMergePaste', () => {
  const paste = (raw: string) => parseMergePasteRows(raw);
  const row = (n: number) => `A${n}\tSP${n}\tSD${n}\tPP${n}`;

  it('4열 10행을 변경전에 붙여넣으면 10행이 되고 변경후는 모두 미등록(삭제)이 된다', () => {
    const start = [emptyMergePair()];
    const raw = Array.from({ length: 10 }, (_, i) => row(i + 1)).join('\n');
    const next = applyMergePaste(start, start[0].id, 'before', paste(raw));
    expect(next).toHaveLength(10);
    expect(next.every((p) => p.after === null)).toBe(true);
    // 변경전만 채웠으므로 변경후가 미등록 → 판정은 '삭제'
    expect(next.every((p) => p.kind === 'deleted')).toBe(true);
    expect(next[0].before).toEqual({ process_id: 'A1', sp: 'SP1', sd: 'SD1', pp: 'PP1', layerid: '' });
    expect(next[9].before?.process_id).toBe('A10');
  });

  it('변경전 3행 상태에서 변경후 3번째 행에 4행을 붙여넣으면 6행이 되고 변경전도 함께 늘어난다', () => {
    // 변경전 3행 (요청 6번의 시나리오)
    const seed = [emptyMergePair()];
    const before3 = applyMergePaste(seed, seed[0].id, 'before', paste([row(1), row(2), row(3)].join('\n')));
    expect(before3).toHaveLength(3);

    // 변경후 3번째 행부터 4행 붙여넣기 → 3,4,5,6 행
    const after4 = applyMergePaste(before3, before3[2].id, 'after', paste([row(7), row(8), row(9), row(10)].join('\n')));
    expect(after4).toHaveLength(6);
    // 3번째 행은 양쪽 값이 있어 '변경'
    expect(after4[2].kind).toBe('changed');
    expect(after4[2].before?.process_id).toBe('A3');
    expect(after4[2].after?.process_id).toBe('A7');
    // 새로 생긴 4~6행은 변경전이 미등록 → '추가'
    expect(after4.slice(3).every((p) => p.before === null && p.kind === 'added')).toBe(true);
    // 1~2행은 그대로
    expect(after4[0].before?.process_id).toBe('A1');
    expect(after4[1].after).toBeNull();
  });

  it('새로 만든 행은 직전 행의 구분을 따라간다', () => {
    const seed = [{ ...emptyMergePair(), table: 'O' as const }];
    const next = applyMergePaste(seed, seed[0].id, 'before', paste([row(1), row(2)].join('\n')));
    expect(next.map((p) => p.table)).toEqual(['O', 'O']);
  });

  it('없는 행 id 나 빈 그리드면 원본을 그대로 돌려준다', () => {
    const seed = [emptyMergePair()];
    expect(applyMergePaste(seed, 'nope', 'before', paste(row(1)))).toBe(seed);
    expect(applyMergePaste(seed, seed[0].id, 'before', [])).toBe(seed);
  });

  it('열이 모자란 줄은 채운 칸만 덮어쓰고 나머지 값은 유지한다', () => {
    const seed = [emptyMergePair()];
    const filled = applyMergePaste(seed, seed[0].id, 'before', paste(row(1)));
    const partial = applyMergePaste(filled, filled[0].id, 'before', paste('B1\tSPX'));
    expect(partial[0].before).toEqual({ process_id: 'B1', sp: 'SPX', sd: 'SD1', pp: 'PP1', layerid: '' });
  });
});

// claude 수정 (2026-10-16): 참조 요청서 '없음' 모드 — PP 접두사 구분 판정 + 현재 J/O 표 대조(검증만)
// 접두사는 운영 값으로 바뀌므로 테스트는 상수의 첫 값을 그대로 쓴다.
const J_PREFIX = MERGE_PP_PREFIXES.J[0];
const O_PREFIX = MERGE_PP_PREFIXES.O[0];

describe('mergeTableFromPp', () => {
  it('J/O 접두사로 시작하면 그 구분을 돌려준다', () => {
    expect(mergeTableFromPp(`${J_PREFIX}_TTT`)).toBe('J');
    expect(mergeTableFromPp(`${O_PREFIX}_EEE`)).toBe('O');
  });

  it('앞뒤 공백·대소문자를 무시한다', () => {
    expect(mergeTableFromPp(`  ${J_PREFIX.toLowerCase()}_ttt  `)).toBe('J');
    expect(mergeTableFromPp(O_PREFIX.toLowerCase())).toBe('O');
  });

  it('접두사로 시작하지 않으면(중간에 포함돼도) null', () => {
    expect(mergeTableFromPp('PP01')).toBeNull();
    expect(mergeTableFromPp(`X_${J_PREFIX}`)).toBeNull();
  });

  it('빈 값은 null', () => {
    expect(mergeTableFromPp('')).toBeNull();
    expect(mergeTableFromPp('   ')).toBeNull();
    expect(mergeTableFromPp(undefined)).toBeNull();
  });
});

describe('resolveManualPairTable / syncManualPairTable', () => {
  const full = (pp: string, over: Partial<MergeRowInfo> = {}) =>
    info({ process_id: 'P1', sp: 'SP1', sd: 'SD1', pp, ...over });

  it('한쪽만 값이 있으면 그 PP 로 정한다', () => {
    expect(resolveManualPairTable(pair({ before: null, after: full(`${O_PREFIX}_A`) }))).toEqual({ table: 'O', error: null });
    expect(resolveManualPairTable(pair({ before: full(`${J_PREFIX}_A`), after: null }))).toEqual({ table: 'J', error: null });
  });

  it('양쪽 PP 가 같은 구분이면 그 구분', () => {
    expect(resolveManualPairTable(pair({ before: full(`${J_PREFIX}_A`), after: full(`${J_PREFIX}_B`) })))
      .toEqual({ table: 'J', error: null });
  });

  it('양쪽 PP 의 구분이 다르면 mismatch', () => {
    expect(resolveManualPairTable(pair({ before: full(`${J_PREFIX}_A`), after: full(`${O_PREFIX}_B`) })))
      .toEqual({ table: null, error: 'mismatch' });
  });

  it('접두사에 해당하지 않는 PP 가 있으면 unknown', () => {
    expect(resolveManualPairTable(pair({ before: full('PP01'), after: null }))).toEqual({ table: null, error: 'unknown' });
    expect(resolveManualPairTable(pair({ before: full(`${J_PREFIX}_A`), after: full('PP02') })))
      .toEqual({ table: null, error: 'unknown' });
  });

  it('판정할 PP 가 없으면(양쪽 미등록·PP 빈 칸) 오류 없이 null', () => {
    expect(resolveManualPairTable(pair())).toEqual({ table: null, error: null });
    expect(resolveManualPairTable(pair({ before: info({ process_id: 'P1' }) }))).toEqual({ table: null, error: null });
  });

  it('syncManualPairTable 은 판정된 구분으로 맞추고, 판정할 수 없으면 기존 값을 둔다', () => {
    const toO = pair({ table: 'J', after: full(`${O_PREFIX}_A`) });
    expect(syncManualPairTable(toO).table).toBe('O');
    const unknown = pair({ table: 'O', after: full('PP01') });
    expect(syncManualPairTable(unknown)).toBe(unknown);
    const same = pair({ table: 'J', after: full(`${J_PREFIX}_A`) });
    expect(syncManualPairTable(same)).toBe(same);
  });
});

describe('checkManualPairsAgainstLayers', () => {
  const row = (pp: string, over: Record<string, string> = {}) => ({ process_id: 'P1', sp: 'SP1', sd: 'SD1', pp, ...over });
  const side = (pp: string, over: Partial<MergeRowInfo> = {}) =>
    info({ process_id: 'P1', sp: 'SP1', sd: 'SD1', pp, ...over });
  const J_IN = `${J_PREFIX}_IN`;     // J 표에 있는 값
  const J_OUT = `${J_PREFIX}_OUT`;   // J 표에 없는 값
  const O_IN = `${O_PREFIX}_IN`;
  const jayer = [row(J_IN)];
  const oayer = [row(O_IN)];

  it('변경전은 표에 없고 변경후는 표에 있으면 오류가 없다', () => {
    const p = pair({ id: 'p1', before: side(J_OUT), after: side(J_IN) });
    const res = checkManualPairsAgainstLayers([p], jayer, oayer);
    expect(res.byPair.p1).toEqual({
      table: 'J', tableError: null, ppError: { before: false, after: false }, beforeExists: false, afterMissing: false,
    });
    expect([res.unknownRows, res.mismatchRows, res.beforeExistsRows, res.afterMissingRows]).toEqual([0, 0, 0, 0]);
  });

  it('변경전 값이 표에 있으면 beforeExists', () => {
    const p = pair({ id: 'p1', before: side(J_IN), after: null });
    const res = checkManualPairsAgainstLayers([p], jayer, oayer);
    expect(res.byPair.p1.beforeExists).toBe(true);
    expect(res.beforeExistsRows).toBe(1);
  });

  it('변경후 값이 표에 없으면 afterMissing', () => {
    const p = pair({ id: 'p1', before: null, after: side(J_OUT) });
    const res = checkManualPairsAgainstLayers([p], jayer, oayer);
    expect(res.byPair.p1.afterMissing).toBe(true);
    expect(res.afterMissingRows).toBe(1);
  });

  it('PP 구분에 해당하는 표하고만 대조한다(O 값은 O 표에서 찾는다)', () => {
    const p = pair({ id: 'p1', before: null, after: side(O_IN) });
    expect(checkManualPairsAgainstLayers([p], jayer, oayer).byPair.p1.afterMissing).toBe(false);
    // 같은 값이 J 표에만 있으면 O 표에 없는 것이다
    expect(checkManualPairsAgainstLayers([p], [row(O_IN)], []).byPair.p1.afterMissing).toBe(true);
  });

  it('4값(process_id·SP·SD·PP)이 모두 같아야 같은 데이터다', () => {
    const p = pair({ id: 'p1', before: null, after: side(J_IN, { sd: 'SD9' }) });
    expect(checkManualPairsAgainstLayers([p], jayer, oayer).byPair.p1.afterMissing).toBe(true);
  });

  it('앞뒤 공백·대소문자를 무시하고 비교한다', () => {
    const p = pair({ id: 'p1', before: null, after: side(` ${J_IN.toLowerCase()} `, { process_id: 'p1 ', sp: 'sp1' }) });
    expect(checkManualPairsAgainstLayers([p], jayer, oayer).byPair.p1.afterMissing).toBe(false);
  });

  it('st·요청 기준과 무관하게 같은 데이터가 있으면 있다(layer삭제·st=X 행 포함)', () => {
    const rows = [{ ...row(J_IN), st: 'X', new_or_copy: NOC_LAYER_DELETE }];
    const before = pair({ id: 'b', before: side(J_IN), after: null });
    const after = pair({ id: 'a', before: null, after: side(J_IN) });
    const res = checkManualPairsAgainstLayers([before, after], rows, []);
    expect(res.byPair.b.beforeExists).toBe(true);
    expect(res.byPair.a.afterMissing).toBe(false);
  });

  it('구분을 판정할 수 없으면 존재 대조는 하지 않고 PP 칸에 오류를 표시한다', () => {
    const unknown = pair({ id: 'u', before: side(J_IN), after: side('PP01') });
    const mismatch = pair({ id: 'm', before: side(J_OUT), after: side(O_IN) });
    const res = checkManualPairsAgainstLayers([unknown, mismatch], jayer, oayer);
    expect(res.byPair.u).toMatchObject({ tableError: 'unknown', ppError: { before: false, after: true }, beforeExists: false, afterMissing: false });
    expect(res.byPair.m).toMatchObject({ tableError: 'mismatch', ppError: { before: true, after: true }, beforeExists: false, afterMissing: false });
    expect([res.unknownRows, res.mismatchRows]).toEqual([1, 1]);
  });

  it('4칸이 다 차지 않은 쪽은 대조하지 않는다(4칸 필수 검사가 잡는다)', () => {
    const p = pair({ id: 'p1', before: null, after: side(J_OUT, { sd: '' }) });
    expect(checkManualPairsAgainstLayers([p], jayer, oayer).byPair.p1.afterMissing).toBe(false);
  });

  it('J/O 표가 비어 있으면 변경후 값은 모두 없는 것이다', () => {
    const p = pair({ id: 'p1', before: side(J_OUT), after: side(J_IN) });
    const res = checkManualPairsAgainstLayers([p], [], []);
    expect(res.byPair.p1).toMatchObject({ beforeExists: false, afterMissing: true });
  });
});

// claude 수정 (2026-10-15): 흐름도 Step stepseq 순서 검증 헬퍼.
describe('흐름도 Step stepseq 검증', () => {
  const opts = [
    { layerid: 'L01', stepseq: 'AAAA1234' },
    { layerid: 'L02', stepseq: 'AAAA1236' },
    { layerid: 'L01', stepseq: 'AAAA1240' },
  ];

  // claude 수정 (2026-10-19): 알파벳 접미 stepseq 도 인식(접미는 버림) — 'A1B' 는 이제 null 이 아니다.
  it('splitStepseq: 접두어 + 숫자 + 알파벳 접미(선택)로 나누고 접미는 버린다, 인식할 수 없으면 null', () => {
    expect(splitStepseq('AAAA1234')).toEqual({ prefix: 'AAAA', num: 1234 });
    expect(splitStepseq('0100')).toEqual({ prefix: '', num: 100 });
    expect(splitStepseq('AAAA1234A')).toEqual({ prefix: 'AAAA', num: 1234 });
    expect(splitStepseq('AAAA1234AB')).toEqual({ prefix: 'AAAA', num: 1234 });
    expect(splitStepseq('A1B')).toEqual({ prefix: 'A', num: 1 });
    expect(splitStepseq('A1B2')).toEqual({ prefix: 'A1B', num: 2 });
    expect(splitStepseq('AAAA1234-A')).toBeNull();
    expect(splitStepseq('AAAA')).toBeNull();
    expect(splitStepseq('')).toBeNull();
  });

  // claude 수정 (2026-10-28): J/O/bb 표 SP 자동 정렬 규칙 테스트 추가
  describe('sortRowsBySp', () => {
    const rows = (sps: string[]) => sps.map((sp, i) => ({ id: `r${i}`, sortOrder: i, sp }));
    const ids = (rs: { id: string }[]) => rs.map((r) => r.id);
    const sps = (rs: { sp: string }[]) => rs.map((r) => r.sp);

    it('숫자 자릿수가 달라도 앞 4자리 → 나머지 자리 순으로 정렬한다', () => {
      expect(sps(sortRowsBySp(rows(['AAAA1235', 'AAAA12345', 'AAAA1234', 'AAAA0100']), (r) => r.sp)))
        .toEqual(['AAAA0100', 'AAAA1234', 'AAAA12345', 'AAAA1235']);
    });

    it('접두어가 다르면 접두어(대소문자 무시) 순으로 먼저 묶는다', () => {
      expect(sps(sortRowsBySp(rows(['bbbb0100', 'AAAA9000', 'BBBB0050']), (r) => r.sp)))
        .toEqual(['AAAA9000', 'BBBB0050', 'bbbb0100']);
    });

    it('SP 가 비었거나 읽을 수 없는 행은 맨 위에 두고 그 행들끼리는 기존 순서를 유지한다', () => {
      const sorted = sortRowsBySp(rows(['AAAA0200', '', 'AAAA0100', 'AAAA', 'AAAA1-X']), (r) => r.sp);
      expect(ids(sorted)).toEqual(['r1', 'r3', 'r4', 'r2', 'r0']);
    });

    it('같은 SP 는 입력 배열 순서를 유지하고, 결과 sortOrder 를 0부터 다시 매긴다', () => {
      const input = [
        { id: 'a', sortOrder: 9, sp: 'AAAA0200' },
        { id: 'c', sortOrder: 9, sp: 'AAAA0100' },
        { id: 'b', sortOrder: 9, sp: 'AAAA0100' },
      ];
      const sorted = sortRowsBySp(input, (r) => r.sp);
      expect(ids(sorted)).toEqual(['c', 'b', 'a']);
      expect(sorted.map((r) => r.sortOrder)).toEqual([0, 1, 2]);
      expect(ids(input)).toEqual(['a', 'c', 'b']); // 원본은 바꾸지 않는다
      expect(input.map((r) => r.sortOrder)).toEqual([9, 9, 9]);
    });

    it('getSp 로 정렬 기준 칸을 고른다(bb 는 ss)', () => {
      const bb = [{ id: 'x', sortOrder: 0, ss: 'AAAA0300' }, { id: 'y', sortOrder: 0, ss: 'AAAA0100' }];
      expect(ids(sortRowsBySp(bb, (r) => r.ss))).toEqual(['y', 'x']);
    });
  });

  it('resolveFlowStepSeq: 저장된 seq 가 맞으면 그대로, layerid 가 한 번뿐이면 그 seq, 여러 번이면 모호', () => {
    expect(resolveFlowStepSeq('L01', 'AAAA1240', opts)).toEqual({ kind: 'ok', seq: 'AAAA1240' });
    expect(resolveFlowStepSeq('L02', '', opts)).toEqual({ kind: 'ok', seq: 'AAAA1236' });
    expect(resolveFlowStepSeq('L01', '', opts)).toEqual({ kind: 'ambiguous' });
    expect(resolveFlowStepSeq('L01', 'AAAA9999', opts)).toEqual({ kind: 'ambiguous' });
    expect(resolveFlowStepSeq('LXX', '', opts)).toEqual({ kind: 'not_in_list' });
  });

  it('resolveFlowStepSeq: 값이 없거나 목록이 비면 검증하지 않고 저장값을 쓴다', () => {
    expect(resolveFlowStepSeq('', 'X1', opts)).toEqual({ kind: 'skip', seq: 'X1' });
    expect(resolveFlowStepSeq('ANY', undefined, [])).toEqual({ kind: 'skip', seq: '' });
  });

  const rows = (...ranges: [string, string][]) => ranges.map(([fromSeq, toSeq], i) => ({ id: `r${i + 1}`, fromSeq, toSeq }));

  it('같은 접두어: 아래 행이 위 행 구간 안·경계·앞에서 시작하면 overlap', () => {
    ['AAAA1237', 'AAAA1238', 'AAAA1230'].forEach((start) => {
      const errs = findFlowStepOrderErrors(rows(['AAAA1234', 'AAAA1238'], [start, 'AAAA1239']));
      expect(errs).toEqual([
        { rowId: 'r2', field: 'step_from', kind: 'overlap', refRowNo: 1, refRange: 'AAAA1234~AAAA1238' },
      ]);
    });
  });

  it('같은 접두어라도 위 행 끝 다음부터 시작하면 통과, 다른 접두어는 비교하지 않는다', () => {
    expect(findFlowStepOrderErrors(rows(['AAAA1234', 'AAAA1238'], ['AAAA1239', 'AAAA1250']))).toEqual([]);
    expect(findFlowStepOrderErrors(rows(['AAAA1234', 'AAAA1238'], ['BBBB1237', 'BBBB1240']))).toEqual([]);
  });

  it('세 번째 행은 접두어가 같은 모든 위 행과 비교한다(중간에 다른 접두어 행이 있어도)', () => {
    const errs = findFlowStepOrderErrors(rows(['AAAA1234', 'AAAA1238'], ['BBBB1000', 'BBBB1010'], ['AAAA1235', 'AAAA1236']));
    expect(errs).toEqual([{ rowId: 'r3', field: 'step_from', kind: 'overlap', refRowNo: 1, refRange: 'AAAA1234~AAAA1238' }]);
  });

  it('한 행 안: 시작·끝 접두어가 다르거나 끝이 시작보다 앞서면 step_to 오류', () => {
    expect(findFlowStepOrderErrors(rows(['AAAA1234', 'BBBB1238']))).toEqual([{ rowId: 'r1', field: 'step_to', kind: 'prefix_mismatch' }]);
    expect(findFlowStepOrderErrors(rows(['AAAA1238', 'AAAA1234']))).toEqual([{ rowId: 'r1', field: 'step_to', kind: 'reversed' }]);
    expect(findFlowStepOrderErrors(rows(['AAAA1234', 'AAAA1234']))).toEqual([]);
  });

  // claude 수정 (2026-10-19): 알파벳 접미는 순서 비교에서 무시한다 — 번호만 같으면 같은 위치로 본다.
  it('알파벳 접미 stepseq: 접미를 무시하고 접두어·번호로 검증한다', () => {
    expect(findFlowStepOrderErrors(rows(['AAAA1234A', 'AAAA1234B']))).toEqual([]);
    expect(findFlowStepOrderErrors(rows(['AAAA1238A', 'AAAA1234B']))).toEqual([{ rowId: 'r1', field: 'step_to', kind: 'reversed' }]);
    expect(findFlowStepOrderErrors(rows(['AAAA1234A', 'BBBB1238A']))).toEqual([{ rowId: 'r1', field: 'step_to', kind: 'prefix_mismatch' }]);
    expect(findFlowStepOrderErrors(rows(['AAAA1234A', 'AAAA1238A'], ['AAAA1238B', 'AAAA1240']))).toEqual([
      { rowId: 'r2', field: 'step_from', kind: 'overlap', refRowNo: 1, refRange: 'AAAA1234A~AAAA1238A' },
    ]);
    expect(findFlowStepOrderErrors(rows(['AAAA1234', 'AAAA1238'], ['AAAA1236C', 'AAAA1240']))).toEqual([
      { rowId: 'r2', field: 'step_from', kind: 'overlap', refRowNo: 1, refRange: 'AAAA1234~AAAA1238' },
    ]);
    expect(findFlowStepOrderErrors(rows(['AAAA1234A', 'AAAA1238A'], ['AAAA1239A', 'AAAA1240B']))).toEqual([]);
  });

  // claude 수정 (2026-10-19): 숫자 자릿수가 서로 다르면 앞 4자리 → 나머지 자리 순으로 비교한다(AAAA1234 < AAAA12345 < AAAA1235).
  it('splitStepseq: 숫자는 앞 4자리를 정수부, 5번째 자리부터를 소수부로 둔 값이다', () => {
    expect(splitStepseq('AAAA12345')).toEqual({ prefix: 'AAAA', num: 1234.5 });
    expect(splitStepseq('AAAA123405')).toEqual({ prefix: 'AAAA', num: 1234.05 });
    expect(splitStepseq('AAAA12345B')).toEqual({ prefix: 'AAAA', num: 1234.5 });
    expect(splitStepseq('AAAA1235')).toEqual({ prefix: 'AAAA', num: 1235 });
  });

  it('자릿수가 다른 stepseq: 앞 4자리를 먼저, 같으면 나머지 자리로 순서를 검증한다', () => {
    // 한 행: 12345 → 1234.5 < 1235 이므로 통과, 반대 방향은 역순
    expect(findFlowStepOrderErrors(rows(['AAAA12345', 'AAAA1235']))).toEqual([]);
    expect(findFlowStepOrderErrors(rows(['AAAA1235', 'AAAA12345']))).toEqual([{ rowId: 'r1', field: 'step_to', kind: 'reversed' }]);
    expect(findFlowStepOrderErrors(rows(['AAAA1234', 'AAAA12345']))).toEqual([]);
    // 행 사이: 1행 끝 1234 다음 12345(1234.5) 시작은 통과, 1행 끝 1235 다음 12345 시작은 앞 번호라 overlap
    expect(findFlowStepOrderErrors(rows(['AAAA1230', 'AAAA1234'], ['AAAA12345', 'AAAA1240']))).toEqual([]);
    expect(findFlowStepOrderErrors(rows(['AAAA1230', 'AAAA1235'], ['AAAA12345', 'AAAA1240']))).toEqual([
      { rowId: 'r2', field: 'step_from', kind: 'overlap', refRowNo: 1, refRange: 'AAAA1230~AAAA1235' },
    ]);
  });

  it('stepseq 가 없는 칸(직접 입력)은 건너뛴다', () => {
    expect(findFlowStepOrderErrors(rows(['AAAA1234', 'AAAA1238'], ['', '']))).toEqual([]);
  });
});

// claude 수정 (2026-10-16): 흐름도 Step 글자 표기(이력 확인 창·상세 내보내기).
// claude 수정 (2026-10-21): stepseq 를 표기하지 않고 Layer ID 만 — 기대값 변경.
describe('formatFlowStepText', () => {
  type StepRow = Pick<FlowChartRow, 'step_from' | 'step_to' | 'step_from_seq' | 'step_to_seq'>;
  it('stepseq 가 있어도 표기하지 않고 layerid 만', () => {
    const both: StepRow = { step_from: 'L01', step_to: 'L03', step_from_seq: 'AAAA1234', step_to_seq: 'AAAA1238' };
    const fromOnlySeq: StepRow = { step_from: 'L01', step_to: 'L03', step_from_seq: 'AAAA1234', step_to_seq: '' };
    expect(formatFlowStepText(both)).toBe('L01 ~ L03');
    expect(formatFlowStepText({ step_from: 'L01', step_to: 'L03' })).toBe('L01 ~ L03');
    expect(formatFlowStepText(fromOnlySeq)).toBe('L01 ~ L03');
  });
  it('한쪽만 있으면 그 칸만, 둘 다 없으면 빈 문자열', () => {
    const fromOnly: StepRow = { step_from: 'L01', step_to: '', step_from_seq: 'AAAA1234' };
    expect(formatFlowStepText(fromOnly)).toBe('L01');
    expect(formatFlowStepText({ step_from: '', step_to: '' })).toBe('');
  });
});

// claude 수정 (2026-10-19): 참조 요청서 '없음' 표의 구분·판정 → 상세 목적 자동 선택
describe('deriveAutoOtherPurpose', () => {
  const FIRST_A = 'FirstA 변경';
  const info = (pp: string): MergeRowInfo => ({ process_id: 'P1', sp: 'SP', sd: 'SD', pp, layerid: '' });
  const pair = (before: MergeRowInfo | null, after: MergeRowInfo | null, id = 'p1'): MergePair => ({
    id, table: 'J', beforeId: null, before, afterId: null, after, kind: 'changed',
  });
  const J = `${J_PREFIX}_A`;
  const O = `${O_PREFIX}_A`;

  it('판정 가능한 행이 없으면 null(미작성 행·구분 판정 불가 행은 보지 않는다)', () => {
    expect(deriveAutoOtherPurpose([], [OTHER_PURPOSE_LAYER])).toBeNull();
    expect(deriveAutoOtherPurpose([pair(null, null)], [OTHER_PURPOSE_LAYER])).toBeNull();
    expect(deriveAutoOtherPurpose([pair(null, info('PP01'))], [OTHER_PURPOSE_LAYER])).toBeNull();
    expect(deriveAutoOtherPurpose([pair(info(J), info(O))], [OTHER_PURPOSE_LAYER])).toBeNull();
  });

  it('구분이 O 뿐이면 판정과 무관하게 Overlay만 변경 단독 — 다른 상세 목적도 뺀다', () => {
    expect(deriveAutoOtherPurpose([pair(info(O), info(O))], [FIRST_A, OTHER_PURPOSE_LAYER])).toEqual([OTHER_PURPOSE_OVERLAY]);
    expect(deriveAutoOtherPurpose([pair(null, info(O))], [OTHER_PURPOSE_STEPSEQ])).toEqual([OTHER_PURPOSE_OVERLAY]);
    expect(deriveAutoOtherPurpose([pair(info(O), null)], [OTHER_PURPOSE_OVERLAY_LEGACY])).toEqual([OTHER_PURPOSE_OVERLAY]);
  });

  it('J 가 있으면 Overlay만 변경(구 값 포함)을 빼고 추가·삭제 → Layer 추가/삭제, 변경 → STEPSEQ 변경', () => {
    expect(deriveAutoOtherPurpose([pair(null, info(J))], [OTHER_PURPOSE_OVERLAY])).toEqual([OTHER_PURPOSE_LAYER]);
    expect(deriveAutoOtherPurpose([pair(info(J), null)], [OTHER_PURPOSE_OVERLAY_LEGACY])).toEqual([OTHER_PURPOSE_LAYER]);
    expect(deriveAutoOtherPurpose([pair(info(J), info(J))], [OTHER_PURPOSE_LAYER])).toEqual([OTHER_PURPOSE_STEPSEQ]);
    expect(deriveAutoOtherPurpose(
      [pair(info(J), info(J), 'p1'), pair(null, info(O), 'p2')],
      [OTHER_PURPOSE_OVERLAY],
    )).toEqual([OTHER_PURPOSE_LAYER, OTHER_PURPOSE_STEPSEQ]);
  });

  it('J 가 있으면 Merge 와 무관한 상세 목적은 그대로 둔다', () => {
    expect(deriveAutoOtherPurpose([pair(info(J), info(J))], [FIRST_A, OTHER_PURPOSE_LAYER])).toEqual([FIRST_A, OTHER_PURPOSE_STEPSEQ]);
  });
});

describe('sameOtherPurpose', () => {
  it('순서와 무관하게 같은 항목이면 true', () => {
    expect(sameOtherPurpose([OTHER_PURPOSE_LAYER, OTHER_PURPOSE_STEPSEQ], [OTHER_PURPOSE_STEPSEQ, OTHER_PURPOSE_LAYER])).toBe(true);
    expect(sameOtherPurpose([OTHER_PURPOSE_LAYER], [OTHER_PURPOSE_LAYER, OTHER_PURPOSE_STEPSEQ])).toBe(false);
    expect(sameOtherPurpose([OTHER_PURPOSE_OVERLAY], [OTHER_PURPOSE_OVERLAY_LEGACY])).toBe(false);
  });
});

// claude 수정 (2026-10-20): 참조 요청서 '없음' 확정 — 변경전/변경후 표로 J/O st 를 정하는 함수
describe('computeRefDocStTargets / isRefDocStApplied', () => {
  const layer = (id: string, pp: string, over: Partial<RefDocStRow> = {}): RefDocStRow =>
    ({ id, process_id: 'P1', sp: 'SP1', sd: 'SD1', pp, st: '', new_or_copy: '', ...over });
  const side = (pp: string) => info({ process_id: 'P1', sp: 'SP1', sd: 'SD1', pp });
  const J_ADD = `${J_PREFIX}_ADD`;
  const J_NEW = `${J_PREFIX}_NEW`;
  const J_OLD = `${J_PREFIX}_OLD`;
  const J_ETC = `${J_PREFIX}_ETC`;
  const O_ADD = `${O_PREFIX}_ADD`;
  const O_ETC = `${O_PREFIX}_ETC`;

  it('추가 행: 변경후 값과 같은 J 행은 O, 나머지 J·O 행은 모두 X', () => {
    const pairs = [pair({ id: 'p1', before: null, after: side(J_ADD) })];
    const res = computeRefDocStTargets(pairs, [layer('j1', J_ADD), layer('j2', J_ETC)], [layer('o1', O_ETC)]);
    expect(res.jayer).toEqual({ j1: 'O', j2: 'X' });
    expect(res.oayer).toEqual({ o1: 'X' });
    expect(res.nocConflicts).toEqual([]);
  });

  it('변경 행: 변경후 값만 O 가 되고 변경전 값은 O 가 되지 않는다', () => {
    const pairs = [pair({ id: 'p1', before: side(J_OLD), after: side(J_NEW) })];
    const res = computeRefDocStTargets(pairs, [layer('j1', J_NEW), layer('j2', J_OLD)], []);
    expect(res.jayer).toEqual({ j1: 'O', j2: 'X' });
  });

  it('삭제 행만 있으면 J/O 행이 모두 X', () => {
    const pairs = [pair({ id: 'p1', before: side(J_OLD), after: null })];
    const res = computeRefDocStTargets(pairs, [layer('j1', J_ETC)], [layer('o1', O_ETC)]);
    expect(res.jayer).toEqual({ j1: 'X' });
    expect(res.oayer).toEqual({ o1: 'X' });
  });

  it('O 구분 행은 O-ayer 표에서만 찾는다 — 같은 값이 J 표에 있어도 J 행은 X', () => {
    const pairs = [pair({ id: 'p1', before: null, after: side(O_ADD) })];
    const res = computeRefDocStTargets(pairs, [layer('j1', O_ADD)], [layer('o1', O_ADD)]);
    expect(res.jayer).toEqual({ j1: 'X' });
    expect(res.oayer).toEqual({ o1: 'O' });
  });

  it('4값 비교는 앞뒤 공백·대소문자를 무시한다', () => {
    const pairs = [pair({ id: 'p1', before: null, after: side(` ${J_ADD.toLowerCase()} `) })];
    const res = computeRefDocStTargets(pairs, [layer('j1', J_ADD, { sp: ' sp1 ' })], []);
    expect(res.jayer).toEqual({ j1: 'O' });
  });

  it('변경후 4칸이 다 차지 않은 행은 O 대상을 만들지 않는다', () => {
    const pairs = [pair({ id: 'p1', before: null, after: info({ process_id: 'P1', sp: 'SP1', sd: '', pp: J_ADD }) })];
    expect(computeRefDocStTargets(pairs, [layer('j1', J_ADD)], []).jayer).toEqual({ j1: 'X' });
  });

  it('O 가 될 행의 요청 기준이 기등록/layer삭제/미진행이면 nocConflicts 로 알려준다', () => {
    const pairs = [pair({ id: 'p1', before: null, after: side(J_ADD) })];
    const res = computeRefDocStTargets(pairs, [layer('j1', J_ADD, { new_or_copy: NOC_LAYER_DELETE }), layer('j2', J_ETC, { new_or_copy: NOC_REGISTERED })], []);
    // X 가 될 행(j2)은 요청 기준과 무관하다
    expect(res.nocConflicts).toEqual([{ table: 'J', id: 'j1' }]);
  });

  it('isRefDocStApplied: st 가 확정 결과와 모두 같을 때만 true', () => {
    const pairs = [pair({ id: 'p1', before: null, after: side(J_ADD) })];
    const jayer = [layer('j1', J_ADD, { st: 'O' }), layer('j2', J_ETC, { st: 'X' })];
    const oayer = [layer('o1', O_ETC, { st: 'X' })];
    const targets = computeRefDocStTargets(pairs, jayer, oayer);
    expect(isRefDocStApplied(targets, jayer, oayer)).toBe(true);
    // 'O (D)' 는 확정 값('O')과 다르다
    expect(isRefDocStApplied(targets, [{ ...jayer[0], st: 'O (D)' }, jayer[1]], oayer)).toBe(false);
    // 확정 뒤 새로 추가된 행(st 미입력)이 있으면 어긋난다
    const added = [...jayer, layer('j3', J_ETC)];
    expect(isRefDocStApplied(computeRefDocStTargets(pairs, added, oayer), added, oayer)).toBe(false);
  });
});

// claude 수정 (2026-10-20): ST ↔ 요청 기준 짝 규칙
describe('nocOptionsForSt / findStNocMismatchViolations', () => {
  // claude 수정 (2026-11-06): ST 를 먼저 골라야 요청 기준을 입력한다 — 미선택이면 선택지 없음(칸 비활성)
  it('ST 가 O 계열이면 신규·차용, X 면 기등록·layer삭제·미진행, 미선택이면 없음', () => {
    expect(nocOptionsForSt('O')).toEqual(['신규', '차용']);
    expect(nocOptionsForSt('O (D)')).toEqual(['신규', '차용']);
    expect(nocOptionsForSt('X')).toEqual(['기등록', 'layer삭제', '미진행']);
    expect(nocOptionsForSt(' X ')).toEqual(['기등록', 'layer삭제', '미진행']);
    expect(nocOptionsForSt('')).toEqual([]);
    expect(nocOptionsForSt(undefined)).toEqual([]);
    expect(isNocEditable('')).toBe(false);
    expect(isNocEditable(' ')).toBe(false);
    expect(isNocEditable('O')).toBe(true);
    expect(isNocEditable('X')).toBe(true);
  });

  it('stChangeExtra: X→O·ST 공란은 요청 기준을 비우고, O↔O (D) 는 유지, O→X 는 요청 기준·제품 이름·STEP(·ID)을 비운다', () => {
    expect(stChangeExtra('X', 'O', '기등록', true)).toEqual({ new_or_copy: '' });
    expect(stChangeExtra('X', 'O (D)', '미진행', false)).toEqual({ new_or_copy: '' });
    expect(stChangeExtra('O', '', '신규', false)).toEqual({ new_or_copy: '' });
    expect(stChangeExtra('X', '', 'layer삭제', false)).toEqual({ new_or_copy: '' });
    expect(stChangeExtra('O', 'O (D)', '차용', true)).toEqual({});
    expect(stChangeExtra('', 'O', '신규', true)).toEqual({});
    expect(stChangeExtra('X', 'O', '', true)).toEqual({});
    expect(stChangeExtra('O', 'X', '신규', true)).toEqual({ new_or_copy: '', product_name: '', step: '', item_id: '' });
    expect(stChangeExtra('O', 'X', '신규', false)).toEqual({ new_or_copy: '', product_name: '', step: '' });
    expect(stChangeExtra('X', 'X', '기등록', true)).toEqual({});
    expect(stChangeExtra('O', 'O', '기등록', true)).toEqual({});
  });

  it('soleStSyncRowByLayerid: ST X 행까지 포함해 기등록/layer삭제/미진행이 아닌 행이 정확히 1개일 때만 돌려준다', () => {
    const rows = [
      { id: 'a', layerid: 'L1', st: 'X', new_or_copy: '' },
      { id: 'b', layerid: 'L2', st: 'X', new_or_copy: '기등록' },
      { id: 'c', layerid: 'L3', st: 'O', new_or_copy: '신규' },
      { id: 'd', layerid: 'L3', st: 'X', new_or_copy: '' },
    ];
    expect(soleStSyncRowByLayerid(rows, 'L1')?.id).toBe('a');
    expect(soleStSyncRowByLayerid(rows, 'L2')).toBeUndefined();
    expect(soleStSyncRowByLayerid(rows, 'L3')).toBeUndefined();
  });

  it('stPastePatches: 붙여넣은 ST 로 X 가 되면 직접 선택과 같이 비우되, 같이 붙여넣은 맞는 요청 기준은 남긴다', () => {
    const rows = [
      { id: 'o', layerid: 'L1', st: 'O', new_or_copy: '신규' },
      { id: 'x', layerid: 'L2', st: 'X', new_or_copy: '기등록' },
      { id: 'e', layerid: 'L3', st: '', new_or_copy: '' },
    ];
    const p = stPastePatches(rows, [
      { rowId: 'o', values: { st: 'X' } },
      { rowId: 'x', values: { st: 'O' } },
      { rowId: 'e', values: { st: 'O' } },
    ], true);
    expect(p.get('o')).toEqual({ new_or_copy: '', product_name: '', step: '', item_id: '' });
    expect(p.get('x')).toEqual({ new_or_copy: '' });
    expect(p.has('e')).toBe(false);
    const q = stPastePatches(rows, [
      { rowId: 'o', values: { st: 'X', new_or_copy: '미진행' } },
      { rowId: 'x', values: { st: 'O', new_or_copy: '신규' } },
      { rowId: 'e', values: { product_name: 'P' } },
    ], false);
    expect(q.get('o')).toEqual({ product_name: '', step: '' });
    expect(q.has('x')).toBe(false);
    expect(q.has('e')).toBe(false);
    expect(stPastePatches(rows, [{ rowId: 'o', values: { st: 'X', new_or_copy: '신규' } }], false).get('o'))
      .toEqual({ new_or_copy: '', product_name: '', step: '' });
  });

  it('stPasteReactivatedIds: 붙여넣기 전 X 이고 붙여넣은 ST 가 X 가 아닌 행만', () => {
    const rows = [
      { id: 'x1', layerid: 'L1', st: 'X', new_or_copy: '' },
      { id: 'x2', layerid: 'L2', st: 'X', new_or_copy: '' },
      { id: 'o1', layerid: 'L3', st: 'O', new_or_copy: '신규' },
    ];
    expect(stPasteReactivatedIds(rows, [
      { rowId: 'x1', values: { st: 'O' } },
      { rowId: 'x2', values: { st: 'X' } },
      { rowId: 'o1', values: { st: 'O (D)' } },
    ])).toEqual(['x1']);
  });

  it('layeridFieldConsensus: includeIds 로 넣은 X 행도 합의에 들어간다', () => {
    const pre = [{ id: 'a', layerid: 'L1', st: 'X', new_or_copy: '' }];
    const post = [{ id: 'a', layerid: 'L1', st: 'O', new_or_copy: '' }];
    expect(layeridFieldConsensus(pre, post, 'L1', 'st')).toBeUndefined();
    expect(layeridFieldConsensus(pre, post, 'L1', 'st', ['a'])).toBe('O');
  });

  it('ST 와 맞지 않는 요청 기준 행만 찾고, 공란·목록 밖 값은 제외한다', () => {
    const rows = [
      { id: 'ok_o', st: 'O', new_or_copy: '신규' },
      { id: 'ok_od', st: 'O (D)', new_or_copy: '차용' },
      { id: 'ok_x', st: 'X', new_or_copy: '미진행' },
      { id: 'bad_x', st: 'X', new_or_copy: '신규' },
      { id: 'bad_o', st: 'O', new_or_copy: '기등록' },
      { id: 'bad_od', st: 'O (D)', new_or_copy: 'layer삭제' },
      { id: 'empty_st', st: '', new_or_copy: '신규' },
      { id: 'empty_noc', st: 'X', new_or_copy: '' },
      { id: 'other', st: 'X', new_or_copy: '기타값' },
    ];
    expect(findStNocMismatchViolations(rows)).toEqual(['bad_x', 'bad_o', 'bad_od']);
  });
});

// claude 수정 (2026-11-12): 제품 이름이 STEP1 제품 이름과 다른 행의 요청 기준 '차용' 자동 변경 대상 판정
describe('findAutoBorrowRowIds', () => {
  const BASE = 'PART_1000';
  const row = (id: string, st: string, new_or_copy: string, product_name: string) => ({ id, st, new_or_copy, product_name });

  it('ST O 계열이고 제품 이름이 STEP1 과 다른 신규 행만 고른다', () => {
    const rows = [
      row('diff_o', 'O', '신규', 'PART_2000'),
      row('diff_od', 'O (D)', '신규', 'PART_3000'),
      row('same', 'O', '신규', 'PART_1000'),
      row('empty_pn', 'O', '신규', ''),
      row('already_borrow', 'O', '차용', 'PART_2000'),
    ];
    expect(findAutoBorrowRowIds(rows, BASE)).toEqual(['diff_o', 'diff_od']);
  });

  it('앞뒤 공백·대소문자는 무시하고 비교한다', () => {
    const rows = [
      row('spaced', 'O', '신규', '  PART_1000  '),
      row('lower', 'O', '신규', 'part_1000'),
      row('diff', 'O', '신규', 'part_1001'),
    ];
    expect(findAutoBorrowRowIds(rows, ' Part_1000 ')).toEqual(['diff']);
  });

  it('ST X·공란 행은 건드리지 않는다', () => {
    const rows = [
      row('x', 'X', '미진행', 'PART_2000'),
      row('blank_st', '', '', 'PART_2000'),
    ];
    expect(findAutoBorrowRowIds(rows, BASE)).toEqual([]);
  });

  it('요청 기준이 비어 있는 ST O 행도 대상이다', () => {
    expect(findAutoBorrowRowIds([row('noc_empty', 'O', '', 'PART_2000')], BASE)).toEqual(['noc_empty']);
  });

  it('STEP1 제품 이름이 비어 있으면 비교 기준이 없어 빈 목록', () => {
    expect(findAutoBorrowRowIds([row('a', 'O', '신규', 'PART_2000')], '  ')).toEqual([]);
  });
});

// claude 수정 (2026-12-21): MASTER 결재 유지 수정 — 제목 끝 상신일을 그대로 두기 위해 지금 제목에서 읽는다
describe('titleDateFromTitle', () => {
  it('제목 끝 _YYMMDD 를 YYYY-MM-DD 로 읽는다(중복 번호 _N 이 붙어도)', () => {
    expect(titleDateFromTitle('라인1(일반)_MAP(NEW)_R_P_X_요청서_261105')).toBe('2026-11-05');
    expect(titleDateFromTitle('라인1(일반)_MAP(NEW)_R_P_X_[10~20]_261105_3')).toBe('2026-11-05');
  });

  it('날짜가 없으면 undefined', () => {
    expect(titleDateFromTitle('기존 제목')).toBeUndefined();
    expect(titleDateFromTitle('')).toBeUndefined();
    expect(titleDateFromTitle(undefined)).toBeUndefined();
  });
});

// claude 수정 (2026-12-21): 제품 이름이 STEP1 제품 이름과 같은 행의 요청 기준 '신규' 자동 변경 대상 판정
describe('findAutoNewRowIds', () => {
  const BASE = 'PART_1000';
  const row = (id: string, st: string, new_or_copy: string, product_name: string) => ({ id, st, new_or_copy, product_name });

  it('ST O 계열이고 제품 이름이 STEP1 과 같은 차용 행만 고른다', () => {
    const rows = [
      row('same_o', 'O', '차용', 'PART_1000'),
      row('same_od', 'O (D)', '차용', 'PART_1000'),
      row('diff', 'O', '차용', 'PART_2000'),
      row('empty_pn', 'O', '차용', ''),
      row('already_new', 'O', '신규', 'PART_1000'),
    ];
    expect(findAutoNewRowIds(rows, BASE)).toEqual(['same_o', 'same_od']);
  });

  it('앞뒤 공백·대소문자는 무시하고 비교한다', () => {
    const rows = [
      row('spaced', 'O', '차용', '  PART_1000  '),
      row('lower', 'O', '차용', 'part_1000'),
      row('diff', 'O', '차용', 'part_1001'),
    ];
    expect(findAutoNewRowIds(rows, ' Part_1000 ')).toEqual(['spaced', 'lower']);
  });

  it('ST X·공란 행은 건드리지 않는다', () => {
    const rows = [
      row('x', 'X', '미진행', 'PART_1000'),
      row('blank_st', '', '', 'PART_1000'),
    ];
    expect(findAutoNewRowIds(rows, BASE)).toEqual([]);
  });

  it('요청 기준이 비어 있는 ST O 행도 대상이다', () => {
    expect(findAutoNewRowIds([row('noc_empty', 'O', '', 'PART_1000')], BASE)).toEqual(['noc_empty']);
  });

  it('STEP1 제품 이름이 비어 있으면 비교 기준이 없어 빈 목록', () => {
    expect(findAutoNewRowIds([row('a', 'O', '차용', '')], '  ')).toEqual([]);
  });
});

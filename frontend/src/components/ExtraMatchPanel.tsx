import React from 'react';
import { useTranslation } from 'react-i18next';
import { ExtraLayerMatch, ExtraMatchExtraRow, ExtraMatchRow } from '../types';
import { EXTRA_MATCH_NONE, EXTRA_MATCH_STATUS_KEYS, effectivePick, ExtraMatchDraft, extrasByKey } from '../utils/extraMatch';

/** '정규' 탭 수정용 props — 호출부(ApprovalPage)가 저장 전 선택값을 들고 있다(탭을 옮겨도 남는다). */
export interface ExtraMatchEditProps {
  canEdit: boolean;
  draft: ExtraMatchDraft;
  onDraftChange: (draft: ExtraMatchDraft) => void;
  onSave: () => void;
  saving: boolean;
}

interface ExtraMatchPanelProps {
  match: ExtraLayerMatch;
  /** 넘기지 않으면 조회 전용이다(이력 조회) */
  edit?: ExtraMatchEditProps;
}

// <select> 에서 '아직 고르지 않음'('')과 '대상 없음' 을 구분하기 위한 옵션 값
const NONE_OPTION_VALUE = 'none';
const UNSET_OPTION_VALUE = '';
const EMPTY_CELL = '-';
const NO_DRAFT: ExtraMatchDraft = {};

const pairName = (x: ExtraMatchExtraRow): string => `${x.sp} · ${x.sd}`;

// claude 수정 (2026-12-28): 신설 — 상세 XXXXXX '정규' 하위 탭. J-ayer 행마다 같은 Layer 의 XXXXXX 를 하나씩 짝짓는다
/** XXXXXX '정규' 탭 — 대상 J-ayer 행을 Layer 순으로 한 줄씩 보여주고, P팀은 드롭다운으로 짝을 고른다. */
const ExtraMatchPanel: React.FC<ExtraMatchPanelProps> = ({ match, edit }) => {
  const { t } = useTranslation();
  const editable = !!edit?.canEdit;
  const draft = edit?.draft ?? NO_DRAFT;
  const extras = extrasByKey(match);
  const needCount = match.rows.filter((r) => r.status === 'need').length;
  const dirtyCount = Object.keys(draft).length;
  const usedBy = new Map<string, ExtraMatchRow>();
  match.rows.forEach((row) => {
    const pick = effectivePick(row, draft);
    if (pick) usedBy.set(pick, row);
  });
  const unused = match.extras.filter((x) => !usedBy.has(x.key));

  const changePick = (row: ExtraMatchRow, value: string) => {
    if (!edit) return;
    const pick = value === NONE_OPTION_VALUE ? EXTRA_MATCH_NONE : value;
    const next = { ...edit.draft };
    if (row.status !== 'need' && pick === row.pick) delete next[row.key];
    else next[row.key] = pick;
    edit.onDraftChange(next);
  };

  const renderSelect = (row: ExtraMatchRow) => {
    const pick = effectivePick(row, draft);
    const options = row.options.map((key) => extras.get(key)).filter((x): x is ExtraMatchExtraRow => !!x);
    const names = options.map(pairName);
    return (
      <select
        className={`form-control extra-match-select${row.key in draft ? ' dirty' : ''}`}
        aria-label={t('request.extra_match_select_label', { sp: row.sp })}
        value={pick === null ? UNSET_OPTION_VALUE : pick || NONE_OPTION_VALUE}
        disabled={edit?.saving}
        onChange={(e) => changePick(row, e.target.value)}
      >
        <option value={UNSET_OPTION_VALUE} disabled>{t('request.extra_match_placeholder', { count: options.length })}</option>
        {options.map((x) => {
          const isDuplicateName = names.filter((n) => n === pairName(x)).length > 1;
          const user = usedBy.get(x.key);
          const usedElsewhere = !!user && user.key !== row.key;
          const name = `${pick === x.key ? x.sp : pairName(x)}${isDuplicateName ? ` · ${x.pp}` : ''}`;
          return (
            <option key={x.key} value={x.key} disabled={usedElsewhere}>
              {usedElsewhere ? `${name} ${t('request.extra_match_used_by', { sp: user.sp })}` : name}
            </option>
          );
        })}
        <option value={NONE_OPTION_VALUE}>{t('request.extra_match_status_none')}</option>
      </select>
    );
  };

  const renderExtraSp = (row: ExtraMatchRow) => {
    if (row.options.length === 0) return t('request.extra_match_status_none');
    if (editable) return renderSelect(row);
    if (row.status === 'none') return t('request.extra_match_status_none');
    return extras.get(row.pick)?.sp ?? EMPTY_CELL;
  };

  return (
    <div>
      <div className="extra-match-bar">
        <span>
          {t('request.extra_match_need_label')}{' '}
          <strong className={needCount > 0 ? 'extra-match-count-need' : 'extra-match-count-done'}>
            {t('request.extra_match_need_count', { count: needCount })}
          </strong>{' '}
          <span className="extra-match-muted">{t('request.extra_match_total', { count: match.rows.length })}</span>
        </span>
        <span className="extra-match-actions">
          {edit && editable ? (
            <>
              {dirtyCount > 0 && <span className="extra-match-dirty">{t('request.extra_match_unsaved', { count: dirtyCount })}</span>}
              <button type="button" className="btn btn-secondary btn-sm" disabled={dirtyCount === 0 || edit.saving} onClick={() => edit.onDraftChange({})}>
                {t('request.extra_match_undo')}
              </button>
              <button type="button" className="btn btn-primary btn-sm" disabled={dirtyCount === 0 || edit.saving} onClick={edit.onSave}>
                {t('request.extra_match_save')}
              </button>
            </>
          ) : (
            <span className="extra-match-muted">
              {t(match.confirmed ? 'request.extra_match_locked_final' : 'request.extra_match_locked_role')}
            </span>
          )}
        </span>
      </div>
      <p className="extra-match-rule">
        <strong>{t('request.extra_match_rule_title')}</strong> · {t('request.extra_match_rule', { keywords: match.keywords.map((w) => `'${w}'`).join(', ') })}
      </p>
      {match.rows.length === 0 ? (
        <p className="extra-match-muted">{t('request.extra_match_empty')}</p>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table className="table table-compact extra-match-table">
            <thead>
              <tr>
                <th>{t('request.col_layer')}</th>
                <th>{t('request.extra_match_col_jayer_sp')}</th>
                <th>{t('request.extra_match_col_jayer_sd')}</th>
                <th>{t('request.extra_match_col_extra_sp')}</th>
                <th>{t('request.extra_match_col_extra_sd')}</th>
                <th>{t('request.extra_match_col_status')}</th>
              </tr>
            </thead>
            <tbody>
              {match.rows.map((row) => {
                const picked = extras.get(effectivePick(row, draft) ?? EXTRA_MATCH_NONE);
                return (
                  <tr key={row.key} className={row.status === 'need' ? 'extra-match-need-row' : undefined}>
                    <td>{row.layer}</td>
                    <td>{row.sp}</td>
                    <td>{row.sd}</td>
                    <td>{renderExtraSp(row)}</td>
                    <td>{picked?.sd ?? EMPTY_CELL}</td>
                    <td>
                      <span className={`extra-match-badge ${row.status}`}>{t(EXTRA_MATCH_STATUS_KEYS[row.status])}</span>
                      {row.changed && <span className="extra-match-changed">{t('request.extra_match_changed')}</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {unused.length > 0 && (
        <details className="extra-match-unused">
          <summary>{t('request.extra_match_unused', { count: unused.length })}</summary>
          {unused.map((x) => (
            <div key={x.key}>{t('request.extra_match_unused_row', { layer: x.layer, name: pairName(x) })}</div>
          ))}
        </details>
      )}
    </div>
  );
};

export default ExtraMatchPanel;

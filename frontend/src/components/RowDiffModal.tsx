/**
 * claude 수정 (2026-12-30): 신설 — J/O/XXXXXX/뼈찜 표의 변경 행 표시·'이력 확인' 창을 '정규' 매칭 표도 그대로 쓰도록 PagedDetailView 에서 옮겼다(내용 변경 없음).
 */
import React from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import Modal from './Modal';

export const changedRowStyle: React.CSSProperties = {
  outline: '2px solid #dc3545',
  outlineOffset: '-2px',
  background: 'rgba(220,53,69,0.04)',
};

export const histBtnStyle: React.CSSProperties = {
  fontSize: '0.68rem', padding: '2px 7px', borderRadius: 4,
  background: 'none', border: '1px solid #dc3545',
  color: '#dc3545', cursor: 'pointer', fontWeight: 700,
  whiteSpace: 'nowrap',
};

export interface DiffField { key: string; label: string; format?: (v: any) => string; }

/** 이력 표에서 그 회차에 대응하는 행이 없을 때 쓰는 표시값(화면용) */
export const noRowMark = (t: TFunction) => `(${t('request.value_none')})`;

// 표 행 변경 전/후를 원본 표와 동일한 가로 형식(헤더=필드, 변경 전/후 2행)으로 비교
function RowDiffModal({
  title, fields, curRow, prevRow, onClose,
}: {
  title: string;
  fields: DiffField[];
  curRow: Record<string, any>;
  /** 이전 회차에 짝이 없는 행(이번에 새로 생긴 행)이면 null — 변경 전 칸을 '(없음)' 으로 채운다. */
  prevRow: Record<string, any> | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const cell = (f: DiffField, row: Record<string, any> | null) => {
    if (!row) return noRowMark(t);
    return (f.format ? f.format(row[f.key]) : String(row[f.key] ?? '')) || '';
  };
  const thS: React.CSSProperties = {
    padding: '5px 10px', fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)',
    borderBottom: '1px solid var(--border)', background: 'var(--bg-secondary)',
    whiteSpace: 'nowrap', textAlign: 'center',
  };
  const rowHeadS: React.CSSProperties = {
    padding: '5px 12px', fontSize: '0.78rem', fontWeight: 800, whiteSpace: 'nowrap',
    background: 'var(--bg-secondary)', textAlign: 'left',
  };
  const tdS: React.CSSProperties = { padding: '5px 10px', fontSize: '0.82rem', textAlign: 'center', whiteSpace: 'nowrap' };
  const changed = fields.map((f) => cell(f, prevRow) !== cell(f, curRow));
  return (
    <Modal isOpen onClose={onClose} title={title}>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ borderCollapse: 'collapse', minWidth: 420 }}>
          <thead>
            <tr>
              <th style={thS}></th>
              {fields.map((f, i) => (
                <th key={f.key} style={{ ...thS, color: changed[i] ? '#dc3545' : 'var(--text-muted)' }}>{f.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <td style={{ ...rowHeadS, color: '#dc3545' }}>{t('request.before_label')}</td>
              {fields.map((f, i) => (
                <td key={f.key} style={{ ...tdS, color: changed[i] ? '#dc3545' : 'var(--text-primary)', background: changed[i] ? 'rgba(220,53,69,0.06)' : undefined }}>{cell(f, prevRow) || '-'}</td>
              ))}
            </tr>
            <tr>
              <td style={{ ...rowHeadS, color: '#155724' }}>{t('request.after_label')}</td>
              {fields.map((f, i) => (
                <td key={f.key} style={{ ...tdS, color: changed[i] ? '#155724' : 'var(--text-primary)', fontWeight: changed[i] ? 700 : 400, background: changed[i] ? 'rgba(21,87,36,0.06)' : undefined }}>{cell(f, curRow) || '-'}</td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </Modal>
  );
}

export default RowDiffModal;

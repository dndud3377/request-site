import React from 'react';
import { useTranslation } from 'react-i18next';

interface StatusBadgeProps {
  status: string;
}

// claude 수정 (2026-12-26): 이력 조회 엑셀 '상태' 칸이 배지와 같은 문구를 쓰도록 export
export const STATUS_I18N_KEY: Record<string, string> = {
  draft: 'common.status_draft',
  submitted: 'common.status_submitted',
  under_review: 'common.status_under_review',
  unassigned: 'approval.step_unassigned',
  pause: 'common.status_pause',
  approved: 'common.status_approved',
  rejected: 'common.status_rejected',
  checking: 'voc.status_checking',
  completed: 'voc.status_completed',
};

export default function StatusBadge({ status }: StatusBadgeProps): React.ReactElement {
  const { t } = useTranslation();
  const i18nKey = STATUS_I18N_KEY[status];
  const label = i18nKey ? t(i18nKey as any) : status;

  return <span className={`badge badge-${status}`}>{label}</span>;
}

import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { documentsAPI, linesAPI, rejectionSnapshotsAPI, withdrawSnapshotsAPI } from '../api/client';
import StatusBadge from '../components/StatusBadge';
import Modal, { ConfirmModal } from '../components/Modal';
import LayerDriftModal from '../components/LayerDriftModal';
import PagedDetailView, { ReviewItemsPanelProps, PagedDetailViewHandle } from '../components/PagedDetailView';
import { useToast } from '../components/Toast';
import { useAuth } from '../contexts/AuthContext';
import { OPTION_LINE } from './RequestPage/constants';
import { getDocDetailFields } from '../utils/approvalTable';
import { AgentType, RejectionSnapshot, RequestDocument, WithdrawDeletePath, WithdrawSnapshot } from '../types';
import { formatDate, formatDateTime } from '../utils/date';
import ExportAllButton from '../components/ExportAllButton';
import { exportHistoryList, HistoryExportSheet } from '../utils/historyListExport';

// ===== 필터 탭 키 =====
// 전체/MY/라인N 은 결재 완료 문서(docs)를, 반려는 반려 이력(snapshots)을 대상으로 한다.
const FILTER_ALL = '';
const FILTER_MY = 'my';
const FILTER_REJECTED = 'rejected';
// claude 수정 (2026-11-22): 철회·삭제된 의뢰서 이력 탭(MASTER 전용)
const FILTER_WITHDRAWN = 'withdrawn';
const LINE_FILTER_PREFIX = 'line_';

// 이력 조회 목록 페이지네이션 — 결재 현황(ApprovalPage)과 동일한 구성(페이지당 표시 건수)
const HISTORY_LIST_PAGE_SIZE = 10;
// 숫자 페이지 버튼 표시 시 현재 페이지 앞뒤로 보여줄 개수(그 밖은 '…'로 생략)
const HISTORY_PAGE_WINDOW = 2;

/** 페이지네이션 숫자 버튼 목록. 1·마지막 페이지는 항상 포함하고, 현재 페이지 앞뒤로
 * HISTORY_PAGE_WINDOW 개만 보여준 뒤 나머지 구간은 'ellipsis' 로 접는다(ApprovalPage.buildPageNumbers 와 동일 로직). */
const buildPageNumbers = (current: number, total: number): (number | 'ellipsis')[] => {
  const pages = new Set<number>([1, total]);
  for (let p = current - HISTORY_PAGE_WINDOW; p <= current + HISTORY_PAGE_WINDOW; p++) {
    if (p >= 1 && p <= total) pages.add(p);
  }
  const sorted = Array.from(pages).sort((a, b) => a - b);
  const result: (number | 'ellipsis')[] = [];
  let prev = 0;
  for (const p of sorted) {
    if (prev && p - prev > 1) result.push('ellipsis');
    result.push(p);
    prev = p;
  }
  return result;
};

/**
 * 라인 선택값 → i18n 키 접미사.
 * 라인 목록은 마스터 데이터(`GET /api/lines/`)라 여기 없는 이름이 얼마든지 올 수 있다.
 * 그런 라인은 번역 키가 없으므로 이름을 그대로 라벨로 쓴다(`lineLabel` 참조).
 */
const LINE_I18N_SUFFIX: Record<string, string> = {
  라인1: '1',
  라인2: '2',
  라인3: '3',
  라인4: '4',
  라인5: '5',
  nv: 'nv',
};

// claude 수정 (2026-10-20): 정렬에 쓰도록 완료 시각(원본값) 추출을 분리 — 표시(날짜만)와 달리 시:분까지 비교한다
const getApprovalCompletedAt = (doc: RequestDocument): string | null => {
  const approved = (doc.approval_steps ?? []).filter((s) => s.action === 'approved' && s.acted_at);
  if (!approved.length) return null;
  const latest = approved.reduce((a, b) =>
    new Date(a.acted_at!) > new Date(b.acted_at!) ? a : b
  );
  return latest.acted_at ?? null;
};

const getApprovalCompletedDate = (doc: RequestDocument): string => {
  const completedAt = getApprovalCompletedAt(doc);
  return completedAt ? formatDate(completedAt) : '-';
};

// claude 수정 (2026-10-20): 상신일/결재 완료일(반려 탭은 반려일) 헤더 클릭 정렬.
// 'completed' 는 탭에 따라 결재 완료일 또는 반려일을 뜻한다(마지막 컬럼과 같은 자리).
type HistorySortKey = 'submitted' | 'completed';
type HistorySort = { key: HistorySortKey; dir: 'asc' | 'desc' };

/** 날짜 기준 정렬. 날짜가 없는 행은 방향과 무관하게 항상 맨 아래에 두고, 같은 시각끼리는 원래 순서를 유지한다. */
const sortByDate = <T,>(rows: T[], getDate: (row: T) => string | null | undefined, dir: HistorySort['dir']): T[] => {
  const withTime = rows.map((row) => {
    const value = getDate(row);
    return { row, time: value ? Date.parse(value) : NaN };
  });
  const dated = withTime.filter((r) => !Number.isNaN(r.time));
  const undated = withTime.filter((r) => Number.isNaN(r.time));
  dated.sort((a, b) => (dir === 'asc' ? a.time - b.time : b.time - a.time));
  return [...dated, ...undated].map((r) => r.row);
};

/** 의뢰서에 선택된 라인. 제목이 아니라 원본 detail 값을 본다.
 * 목록 응답(detail_summary)과 반려 스냅샷(additional_notes)을 함께 다루므로 공용 헬퍼를 쓴다. */
const getDocLine = (doc: RequestDocument): string => getDocDetailFields(doc).line;

/**
 * 반려 이력을 상세 모달(PagedDetailView)이 받는 문서 모양으로 변환한다.
 * 내용·결재 경로 모두 스냅샷 값이라, 이후 재상신으로 원본이 바뀌어도 이 화면은 반려 당시 그대로다.
 */
const snapshotToDocument = (snap: RejectionSnapshot): RequestDocument => ({
  id: snap.source_document_id,
  title: snap.title,
  requester_name: snap.requester_name,
  requester_email: '',
  requester_department: snap.requester_department,
  product_name: snap.product_name,
  reference_materials: '',
  additional_notes: snap.additional_notes,
  status: 'rejected',
  production_date: null,
  created_at: snap.rejected_at,
  updated_at: snap.rejected_at,
  submitted_at: snap.submitted_at,
  approval_steps: snap.approval_steps,
  requester_loginid: snap.requester_loginid,
});

// claude 수정 (2026-11-22): 철회 이력 → 상세 모달 문서 모양. 삭제 직전 내용·결재 경로 그대로다.
const withdrawSnapshotToDocument = (snap: WithdrawSnapshot): RequestDocument => ({
  id: snap.source_document_id,
  title: snap.title,
  requester_name: snap.requester_name,
  requester_email: '',
  requester_department: snap.requester_department,
  product_name: snap.product_name,
  reference_materials: '',
  additional_notes: snap.additional_notes,
  status: snap.status_at_delete,
  production_date: null,
  created_at: snap.deleted_at,
  updated_at: snap.deleted_at,
  submitted_at: snap.submitted_at,
  approval_steps: snap.approval_steps,
  requester_loginid: snap.requester_loginid,
});

/** 철회 이력 삭제 경로 라벨 키 */
// claude 수정 (2026-11-23): 'draft' 경로 제거(임시저장은 이력 없음). 목록에 없는 옛 값은 원래 값을 그대로 보여준다(withdrawPathLabel)
const WITHDRAW_PATH_LABEL_KEY: Record<WithdrawDeletePath, `history.withdraw_path_${WithdrawDeletePath}`> = {
  no_target: 'history.withdraw_path_no_target',
  confirmed: 'history.withdraw_path_confirmed',
  master: 'history.withdraw_path_master',
  delete_api: 'history.withdraw_path_delete_api',
};

// claude 수정 (2026-12-28): Q 단계(Q·QV) 팀 이름 키 추가. PA 는 2026-12-01 추가
/** 철회 확인 기록의 팀 이름 키 */
const AGENT_LABEL_KEY: Record<AgentType, `approval.agent_${AgentType}`> = {
  PL: 'approval.agent_PL', SA: 'approval.agent_SA', R: 'approval.agent_R', RV: 'approval.agent_RV',
  P: 'approval.agent_P', PV: 'approval.agent_PV',
  Q: 'approval.agent_Q', QV: 'approval.agent_QV', J: 'approval.agent_J', O: 'approval.agent_O',
  E: 'approval.agent_E', EV: 'approval.agent_EV', RA: 'approval.agent_RA', PA: 'approval.agent_PA',
  RS: 'approval.agent_RS',
};

// claude 수정 (2026-12-28): 엑셀 '반려 단계' 칸 — 검토자(RV/PV/QV/EV)는 라벨이 모두 '검토자'라 앞에 팀 이름을 붙여 구분한다
const REVIEWER_TEAM: Partial<Record<AgentType, AgentType>> = { RV: 'R', PV: 'P', QV: 'Q', EV: 'E' };

/** 엑셀 시트에서 탭마다 다른 컬럼의 폭 */
const EXPORT_WIDTH_DATE = 20;
const EXPORT_WIDTH_SHORT = 16;
const EXPORT_WIDTH_LONG = 50;

/** 엑셀 다운로드 아이콘(표 문서 + 아래 화살표) */
const ExcelDownloadIcon = (): React.ReactElement => (
  <svg
    width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
  >
    <path d="M20 11V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h6" />
    <path d="M3 9h17M3 14.5h9M9 3v17" />
    <path d="M18 14v7M15 18.5l3 3 3-3" />
  </svg>
);

/** 삭제 확인 대상 — 문서와 반려 이력은 지우는 API 가 다르다. */
type DeleteTarget =
  | { kind: 'doc'; doc: RequestDocument }
  | { kind: 'snapshot'; snapshot: RejectionSnapshot };

export default function HistoryPage(): React.ReactElement {
  const { t, i18n } = useTranslation();
  const addToast = useToast();
  const location = useLocation();
  const { currentUser } = useAuth();
  const isMaster = currentUser.role === 'MASTER';
  const isNone = currentUser.role === 'NONE';
  const [docs, setDocs] = useState<RequestDocument[]>([]);
  const [snapshots, setSnapshots] = useState<RejectionSnapshot[]>([]);
  // claude 수정 (2026-11-22): 철회 이력(MASTER 만 조회 — 서버도 403 으로 막는다)
  const [withdrawSnaps, setWithdrawSnaps] = useState<WithdrawSnapshot[]>([]);
  const [selectedWithdraw, setSelectedWithdraw] = useState<WithdrawSnapshot | null>(null);
  // 라인 탭 목록. 의뢰서 작성 화면과 같은 마스터를 쓰고, 조회 전·실패 시에는 기본 선택지로 둔다.
  const [lineOptions, setLineOptions] = useState<string[]>(OPTION_LINE as unknown as string[]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState(FILTER_ALL);
  const [selected, setSelected] = useState<RequestDocument | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [pageIdx, setPageIdx] = useState(0);
  // 목록 페이지네이션 — 필터 탭·검색어가 바뀌면 항상 1페이지로 돌아간다(검색 결과가
  // 몇 페이지 뒤에 있든 즉시 보이도록, ApprovalPage 와 동일 패턴).
  const [listPage, setListPage] = useState(1);
  // claude 수정 (2026-10-20): 헤더 정렬 상태. 탭을 바꿔도 유지하고, 정렬이 바뀌면 1페이지로 돌아간다.
  const [colSort, setColSort] = useState<HistorySort | null>(null);
  useEffect(() => { setListPage(1); }, [filter, search, colSort]);
  // 전체 export(제목 옆 버튼) — 상세 정보/MAP 정보 탭을 화면 그대로 캡처하는 핸들.
  const pagedDetailViewRef = useRef<PagedDetailViewHandle>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  // 반려 이력 제목 옆 '변경 감지' 배지를 누르면, 반려 시점에 저장된 diff 를 모달로 보여준다.
  const [layerDriftSnap, setLayerDriftSnap] = useState<RejectionSnapshot | null>(null);
  const [exporting, setExporting] = useState(false);

  const isRejectedTab = filter === FILTER_REJECTED;
  const isWithdrawnTab = filter === FILTER_WITHDRAWN;

  // fetchDocs 는 search 가 바뀔 때마다 재실행되는데, 응답이 요청 순서와 다르게
  // 도착할 수 있다. 시퀀스 토큰으로 "가장 최근에 보낸 요청"의 응답만 반영한다.
  const fetchSeqRef = useRef(0);

  // 탭 전환은 클라이언트 필터로만 처리하므로, 진입·검색 시 두 목록을 한 번에 받아둔다.
  const fetchDocs = useCallback(() => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    setError(false);
    const docParams: Record<string, string> = { status: 'approved' };
    const snapParams: Record<string, string> = {};
    if (search) {
      docParams.search = search;
      snapParams.search = search;
    }
    // claude 수정 (2026-11-22): MASTER 는 철회 이력도 함께 받는다(그 외 역할은 호출하지 않는다)
    const withdrawReq = isMaster
      ? withdrawSnapshotsAPI.list(snapParams)
      : Promise.resolve({ data: [] as WithdrawSnapshot[] });
    Promise.all([documentsAPI.list(docParams), rejectionSnapshotsAPI.list(snapParams), withdrawReq])
      .then(([docRes, snapRes, withdrawRes]) => {
        if (seq !== fetchSeqRef.current) return; // 이미 더 최신 요청이 나간 뒤 도착한 응답 — 무시
        const data = docRes.data;
        setDocs(Array.isArray(data) ? data : (data as { results?: RequestDocument[] }).results ?? []);
        setSnapshots(snapRes.data);
        setWithdrawSnaps(withdrawRes.data);
      })
      .catch(() => {
        if (seq !== fetchSeqRef.current) return;
        setError(true); setDocs([]); setSnapshots([]); setWithdrawSnaps([]);
      })
      .finally(() => {
        if (seq !== fetchSeqRef.current) return;
        setLoading(false);
      });
  }, [search, isMaster]);

  useEffect(() => {
    fetchDocs();
  }, [fetchDocs]);

  useEffect(() => {
    linesAPI.list()
      .then((lines) => { if (lines.length > 0) setLineOptions(lines.map((l) => l.name)); })
      .catch(() => { /* 폴백 유지 */ });
  }, []);

  /**
   * MY: 내가 의뢰자이거나, 결재 단계 담당자였던 문서.
   * 이력 조회는 결재가 끝난 문서라 진행 중 단계가 없으므로, 결재 현황의 MY(내 pending 단계)와 달리
   * 합의·반려 여부를 가리지 않고 "관여했는가"로 판정한다. 역할과 무관하게 동작한다.
   */
  const isMyDoc = useCallback((doc: RequestDocument): boolean => {
    const loginid = currentUser.username;
    if (!loginid) return false;
    if (doc.requester_loginid === loginid) return true;
    // claude 수정 (2026-11-12): 대신 처리한 처리자(acted_by)도 '관여'로 본다
    return (doc.approval_steps ?? []).some((s) => s.assignee_loginid === loginid || s.acted_by_loginid === loginid);
  }, [currentUser.username]);

  const filterDocs = useCallback((all: RequestDocument[], key: string): RequestDocument[] => {
    if (key === FILTER_MY) return all.filter(isMyDoc);
    if (key.startsWith(LINE_FILTER_PREFIX)) {
      const line = key.slice(LINE_FILTER_PREFIX.length);
      return all.filter((d) => getDocLine(d) === line);
    }
    return all;
  }, [isMyDoc]);

  /**
   * 라인 탭 라벨. 번역 키가 있는 라인은 번역문을, 없는 라인은 마스터의 이름을 그대로 쓴다.
   * (키 존재 여부를 확인하지 않으면 i18next 가 없는 키를 그대로 반환해 `history.filter_line_…`
   *  같은 원문이 탭에 노출된다.)
   */
  const lineLabel = useCallback((line: string): string => {
    const suffix = LINE_I18N_SUFFIX[line];
    if (!suffix) return line;
    const key = `history.filter_line_${suffix}`;
    return i18n.exists(key) ? t(key as 'history.filter_line_1') : line;
  }, [t, i18n]);

  // claude 수정 (2026-12-26): 화면 탭과 엑셀 시트가 같은 목록을 쓰도록 분리 — 보이지 않는 탭(MASTER 외 철회)은 엑셀에도 나가지 않는다
  const visibleTabs = useMemo(() => [
    { key: FILTER_ALL, label: t('history.filter_all') },
    { key: FILTER_MY, label: t('history.filter_my') },
    ...lineOptions.map((line) => ({
      key: `${LINE_FILTER_PREFIX}${line}`,
      label: lineLabel(line),
    })),
    { key: FILTER_REJECTED, label: t('history.filter_rejected') },
    ...(isMaster ? [{ key: FILTER_WITHDRAWN, label: t('history.filter_withdrawn') }] : []),
  ], [t, isMaster, lineOptions, lineLabel]);

  const filterTabs = useMemo(() => {
    const countOf = (key: string): number => {
      if (key === FILTER_REJECTED) return snapshots.length;
      if (key === FILTER_WITHDRAWN) return withdrawSnaps.length;
      return filterDocs(docs, key).length;
    };
    return visibleTabs.map(({ key, label }) => {
      const count = countOf(key);
      return { key, label: count > 0 ? `${label}(${count})` : label };
    });
  }, [visibleTabs, docs, snapshots, withdrawSnaps, filterDocs]);

  const visibleDocs = useMemo(
    () => (isRejectedTab || isWithdrawnTab ? [] : filterDocs(docs, filter)),
    [isRejectedTab, isWithdrawnTab, filterDocs, docs, filter]
  );
  const isEmpty = isRejectedTab
    ? snapshots.length === 0
    : isWithdrawnTab ? withdrawSnaps.length === 0 : visibleDocs.length === 0;

  // claude 수정 (2026-10-20): 필터 → 정렬 → 페이지 자르기 순서. 정렬 해제 시 서버가 내려준 순서 그대로.
  // claude 수정 (2026-12-26): 엑셀 다운로드가 모든 탭에 같은 정렬을 적용하도록 정렬 함수를 분리
  const sortDocs = useCallback((rows: RequestDocument[]): RequestDocument[] => {
    if (!colSort) return rows;
    const getDate = colSort.key === 'submitted'
      ? (d: RequestDocument) => d.submitted_at
      : getApprovalCompletedAt;
    return sortByDate(rows, getDate, colSort.dir);
  }, [colSort]);
  const sortedDocs = useMemo(() => sortDocs(visibleDocs), [sortDocs, visibleDocs]);
  const sortedSnapshots = useMemo(() => {
    if (!colSort) return snapshots;
    const getDate = colSort.key === 'submitted'
      ? (s: RejectionSnapshot) => s.submitted_at
      : (s: RejectionSnapshot) => s.rejected_at;
    return sortByDate(snapshots, getDate, colSort.dir);
  }, [snapshots, colSort]);
  const sortedWithdrawSnaps = useMemo(() => {
    if (!colSort) return withdrawSnaps;
    const getDate = colSort.key === 'submitted'
      ? (s: WithdrawSnapshot) => s.submitted_at
      : (s: WithdrawSnapshot) => s.deleted_at;
    return sortByDate(withdrawSnaps, getDate, colSort.dir);
  }, [withdrawSnaps, colSort]);

  // 오름차순 → 내림차순 → 해제 3단 순환(결재 현황 컬럼 헤더 정렬과 동일).
  const toggleColSort = (key: HistorySortKey) => {
    setColSort((prev) => {
      if (!prev || prev.key !== key) return { key, dir: 'asc' };
      if (prev.dir === 'asc') return { key, dir: 'desc' };
      return null;
    });
  };

  const colSortIndicator = (key: HistorySortKey) => {
    if (colSort?.key !== key) return <span style={{ color: 'var(--text-muted)' }}> ⇅</span>;
    return colSort.dir === 'asc' ? ' ▲' : ' ▼';
  };

  // 현재 탭의 대상 건수만큼 10건 단위로 잘라 보여준다(ApprovalPage 와 동일한 클라이언트 측 페이지네이션).
  const totalRows = isRejectedTab
    ? snapshots.length
    : isWithdrawnTab ? withdrawSnaps.length : visibleDocs.length;
  const totalListPages = Math.max(1, Math.ceil(totalRows / HISTORY_LIST_PAGE_SIZE));
  const pagedSnapshots = useMemo(
    () => sortedSnapshots.slice((listPage - 1) * HISTORY_LIST_PAGE_SIZE, listPage * HISTORY_LIST_PAGE_SIZE),
    [sortedSnapshots, listPage]
  );
  const pagedWithdrawSnaps = useMemo(
    () => sortedWithdrawSnaps.slice((listPage - 1) * HISTORY_LIST_PAGE_SIZE, listPage * HISTORY_LIST_PAGE_SIZE),
    [sortedWithdrawSnaps, listPage]
  );
  const pagedDocs = useMemo(
    () => sortedDocs.slice((listPage - 1) * HISTORY_LIST_PAGE_SIZE, listPage * HISTORY_LIST_PAGE_SIZE),
    [sortedDocs, listPage]
  );
  // 삭제 등으로 목록이 줄어 지금 보던 페이지가 사라지면 마지막 페이지로 보정한다.
  useEffect(() => {
    if (listPage > totalListPages) setListPage(totalListPages);
  }, [listPage, totalListPages]);

  /**
   * 이력 조회의 검토 항목은 **읽기 전용**이다 — 결재가 끝난 문서라 편집·확인이 모두 닫혀 있다.
   * J 권한자(TE_J/MASTER)에게만 서브탭을 노출하고, 항목이 없으면 아예 띄우지 않는다.
   */
  const reviewItemsReadonly = (doc: RequestDocument): ReviewItemsPanelProps | undefined => {
    const isJ = currentUser.role === 'TE_J' || currentUser.role === 'MASTER';
    const items = doc.review_items ?? [];
    if (!isJ || items.length === 0) return undefined;
    const noop = (): void => undefined;
    return {
      items,
      canEdit: false,
      canConfirm: false,
      currentLoginid: currentUser.username,
      candidates: [],
      notice: 'approved',
      onAdd: noop,
      onRename: noop,
      onDelete: noop,
      onAddReviewer: noop,
      onRemoveReviewer: noop,
      onConfirm: noop,
    };
  };

  // 목록 응답에는 검토 항목이 없으므로 상세를 한 번 더 받아 연다(실패하면 목록 행 그대로).
  const openDetail = async (doc: RequestDocument) => {
    try {
      const detail = await documentsAPI.get(doc.id);
      setSelected(detail.data);
    } catch {
      setSelected(doc);
    }
    setSelectedWithdraw(null);
    setPageIdx(0);
    setModalOpen(true);
  };

  // 반려 이력은 이미 받아둔 스냅샷만으로 연다 — 원본 문서를 다시 읽으면 반려 당시가 아니게 된다.
  const openSnapshotDetail = (snap: RejectionSnapshot) => {
    setSelected(snapshotToDocument(snap));
    setSelectedWithdraw(null);
    setPageIdx(0);
    setModalOpen(true);
  };

  // claude 수정 (2026-11-23): 삭제 경로 라벨 — 알 수 없는 값(제거된 옛 경로 등)은 원래 값을 그대로 보여준다
  const withdrawPathLabel = (path: string): string => {
    const key = WITHDRAW_PATH_LABEL_KEY[path as WithdrawDeletePath];
    return key ? t(key) : path;
  };

  // claude 수정 (2026-12-26): 이력 조회 엑셀 다운로드 — 보이는 탭 전부를 탭마다 시트 1장으로, 페이지 구분 없이 담는다
  const rejectedStageLabel = (agent: string): string => {
    const key = AGENT_LABEL_KEY[agent as AgentType];
    if (!key) return agent || '-';
    const team = REVIEWER_TEAM[agent as AgentType];
    return team ? `${t(AGENT_LABEL_KEY[team])} ${t(key)}` : t(key);
  };

  const buildExportSheet = (key: string, name: string): HistoryExportSheet => {
    if (key === FILTER_REJECTED) {
      return {
        name,
        extraColumns: [
          { header: t('history.col_rejected'), width: EXPORT_WIDTH_DATE },
          { header: t('history.export_col_rejected_agent'), width: EXPORT_WIDTH_SHORT },
          { header: t('history.export_col_rejected_by'), width: EXPORT_WIDTH_SHORT },
          { header: t('history.export_col_reject_comment'), width: EXPORT_WIDTH_LONG },
          { header: t('history.export_col_round'), width: EXPORT_WIDTH_SHORT },
        ],
        rows: sortedSnapshots.map((snap) => ({
          doc: snapshotToDocument(snap),
          extra: [
            formatDate(snap.rejected_at),
            rejectedStageLabel(snap.rejected_agent),
            snap.rejected_by_name || '-',
            snap.reject_comment || '-',
            snap.round,
          ],
        })),
      };
    }
    if (key === FILTER_WITHDRAWN) {
      return {
        name,
        extraColumns: [
          { header: t('history.col_deleted'), width: EXPORT_WIDTH_DATE },
          { header: t('history.col_delete_path'), width: EXPORT_WIDTH_DATE },
          { header: t('history.col_withdraw_reason'), width: EXPORT_WIDTH_LONG },
        ],
        rows: sortedWithdrawSnaps.map((snap) => ({
          doc: withdrawSnapshotToDocument(snap),
          extra: [formatDateTime(snap.deleted_at), withdrawPathLabel(snap.delete_path), snap.reason || '-'],
        })),
      };
    }
    return {
      name,
      extraColumns: [{ header: t('history.col_approved'), width: EXPORT_WIDTH_DATE }],
      rows: sortDocs(filterDocs(docs, key)).map((doc) => ({ doc, extra: [getApprovalCompletedDate(doc)] })),
    };
  };

  const hasExportRows = docs.length > 0 || snapshots.length > 0 || (isMaster && withdrawSnaps.length > 0);
  const exportLabel = exporting ? t('history.export_generating') : t('history.export_btn');

  const handleExport = async () => {
    setExporting(true);
    try {
      await exportHistoryList(visibleTabs.map(({ key, label }) => buildExportSheet(key, label)), t);
    } catch {
      addToast(t('history.export_error'), 'error');
    } finally {
      setExporting(false);
    }
  };

  // claude 수정 (2026-11-22): 철회 이력은 원본이 지워졌으므로 스냅샷만으로 열고, 철회 정보를 함께 보여준다
  const openWithdrawDetail = (snap: WithdrawSnapshot) => {
    setSelected(withdrawSnapshotToDocument(snap));
    setSelectedWithdraw(snap);
    setPageIdx(0);
    setModalOpen(true);
  };

  // 메일 딥링크(?id=) — 해당 문서를 직접 조회해 상세 모달을 열고, 배경 목록도 그
  // 문서 제목으로 자동 검색되게 한다(필터 탭은 검색과 충돌하지 않도록 전체로 리셋).
  useEffect(() => {
    const id = new URLSearchParams(location.search).get('id');
    if (!id) return;
    documentsAPI.get(Number(id))
      .then((res) => {
        openDetail(res.data);
        setFilter(FILTER_ALL);
        setSearch(res.data.title);
      })
      .catch(() => { /* 존재하지 않거나 접근 불가한 문서 — 조용히 무시 */ });
  }, [location.search]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      if (deleteTarget.kind === 'doc') {
        await documentsAPI.delete(deleteTarget.doc.id);
        addToast(t('history.delete_success'), 'success');
      } else {
        await rejectionSnapshotsAPI.delete(deleteTarget.snapshot.id);
        addToast(t('history.delete_snapshot_success'), 'success');
      }
      fetchDocs();
    } catch {
      addToast(t('common.process_error'), 'error');
    } finally {
      setDeleteTarget(null);
    }
  };

  const confirmTitle = deleteTarget?.kind === 'snapshot'
    ? t('history.delete_snapshot_title')
    : t('history.delete_title');
  const confirmMessage = deleteTarget?.kind === 'snapshot'
    ? t('history.delete_snapshot_confirm', {
        title: deleteTarget.snapshot.title,
        round: deleteTarget.snapshot.round,
      })
    : t('history.delete_confirm', { title: deleteTarget?.doc.title ?? '' });

  const titleCell = (label: string, onOpen: () => void) => (
    isNone ? (
      <span style={{ fontWeight: 600 }}>{label}</span>
    ) : (
      <span
        style={{ color: 'var(--accent)', fontWeight: 600, cursor: 'pointer' }}
        onClick={onOpen}
      >
        {label}
      </span>
    )
  );

  return (
    <div className="container page">
      <div className="page-header">
        {/* claude 수정 (2026-12-26): 제목 옆 엑셀 다운로드 아이콘 */}
        <h1 style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {t('history.title')}
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleExport}
            disabled={loading || error || exporting || !hasExportRows}
            title={exportLabel}
            aria-label={exportLabel}
          >
            <ExcelDownloadIcon />
          </button>
        </h1>
        <p>{t('history.subtitle')}</p>
      </div>

      <div className="toolbar">
        <div className="search-box">
          <span className="search-icon">🔍</span>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('history.search_placeholder')}
          />
        </div>
        <div className="filter-tabs">
          {filterTabs.map((tab) => (
            <button
              key={tab.key}
              className={`filter-tab ${filter === tab.key ? 'active' : ''}`}
              onClick={() => setFilter(tab.key)}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="empty-state">
          <p>{t('common.loading')}</p>
        </div>
      ) : error ? (
        <div className="empty-state">
          <div className="empty-state-icon">⚠️</div>
          <p>{t('common.load_error')}</p>
          <button className="btn" onClick={fetchDocs}>{t('common.retry')}</button>
        </div>
      ) : isEmpty ? (
        <div className="empty-state">
          <div className="empty-state-icon">📂</div>
          <p>{isRejectedTab
            ? t('history.no_data_rejected')
            : isWithdrawnTab ? t('history.no_data_withdrawn') : t('history.no_data')}</p>
        </div>
      ) : (
        <div className="table-wrapper">
          <table className="table">
            <thead>
              <tr>
                <th>{t('history.col_id')}</th>
                <th>{t('history.col_title')}</th>
                <th>{t('history.col_product')}</th>
                <th>{t('history.col_requester')}</th>
                <th>{t('history.col_status')}</th>
                {/* claude 수정 (2026-10-20): 상신일·결재 완료일(반려일) 헤더 클릭 정렬 */}
                <th
                  className="sortable-col"
                  onClick={() => toggleColSort('submitted')}
                  title={t('history.col_sort_hint')}
                >
                  {t('history.col_submitted')}{colSortIndicator('submitted')}
                </th>
                <th
                  className="sortable-col"
                  onClick={() => toggleColSort('completed')}
                  title={t('history.col_sort_hint')}
                >
                  {isRejectedTab
                    ? t('history.col_rejected')
                    : isWithdrawnTab ? t('history.col_deleted') : t('history.col_approved')}{colSortIndicator('completed')}
                </th>
                {isWithdrawnTab && <th>{t('history.col_delete_path')}</th>}
                {isWithdrawnTab && <th>{t('history.col_withdraw_reason')}</th>}
                {isMaster && !isWithdrawnTab && <th></th>}
              </tr>
            </thead>
            <tbody>
              {/* claude 수정 (2026-11-22): 철회 탭 — 삭제 당시 상태·삭제일·삭제 경로·사유(이력 자체는 지우지 않는다) */}
              {isWithdrawnTab && pagedWithdrawSnaps.map((snap, index) => (
                <tr key={snap.id}>
                  <td style={{ color: 'var(--text-muted)' }}>{(listPage - 1) * HISTORY_LIST_PAGE_SIZE + index + 1}</td>
                  <td>{titleCell(snap.title, () => openWithdrawDetail(snap))}</td>
                  <td>{snap.product_name}</td>
                  <td>
                    <div>{snap.requester_name}</div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                      {snap.requester_department}
                    </div>
                  </td>
                  <td>
                    <StatusBadge status={snap.status_at_delete} />
                  </td>
                  <td>{formatDateTime(snap.submitted_at)}</td>
                  <td>{formatDateTime(snap.deleted_at)}</td>
                  <td>{withdrawPathLabel(snap.delete_path)}</td>
                  <td style={{ maxWidth: 260, whiteSpace: 'pre-wrap' }}>{snap.reason || '-'}</td>
                </tr>
              ))}
              {!isWithdrawnTab && (isRejectedTab
                ? pagedSnapshots.map((snap, index) => (
                  <tr key={snap.id}>
                    <td style={{ color: 'var(--text-muted)' }}>{(listPage - 1) * HISTORY_LIST_PAGE_SIZE + index + 1}</td>
                    <td>
                      {titleCell(snap.title, () => openSnapshotDetail(snap))}
                      {snap.layer_drift_detected && (
                        <button
                          type="button"
                          className="badge badge-layer-drift"
                          style={{ cursor: 'pointer', marginLeft: 8 }}
                          title={t('approval.layer_drift_badge_tooltip')}
                          onClick={() => setLayerDriftSnap(snap)}
                        >
                          {t('approval.layer_drift_badge')}
                        </button>
                      )}
                    </td>
                    <td>{snap.product_name}</td>
                    <td>
                      <div>{snap.requester_name}</div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        {snap.requester_department}
                      </div>
                    </td>
                    <td>
                      <StatusBadge status="rejected" />
                    </td>
                    <td>{formatDateTime(snap.submitted_at)}</td>
                    <td>{formatDate(snap.rejected_at)}</td>
                    {isMaster && (
                      <td>
                        <button
                          className="btn btn-danger btn-sm"
                          onClick={() => setDeleteTarget({ kind: 'snapshot', snapshot: snap })}
                        >
                          {t('history.delete')}
                        </button>
                      </td>
                    )}
                  </tr>
                ))
                : pagedDocs.map((doc, index) => (
                  <tr key={doc.id}>
                    <td style={{ color: 'var(--text-muted)' }}>{(listPage - 1) * HISTORY_LIST_PAGE_SIZE + index + 1}</td>
                    <td>{titleCell(doc.title, () => openDetail(doc))}</td>
                    <td>{doc.product_name}</td>
                    <td>
                      <div>{doc.requester_name}</div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        {doc.requester_department}
                      </div>
                    </td>
                    <td>
                      <StatusBadge status={doc.status} />
                    </td>
                    <td>{formatDateTime(doc.submitted_at)}</td>
                    <td>{getApprovalCompletedDate(doc)}</td>
                    {isMaster && (
                      <td>
                        <button
                          className="btn btn-danger btn-sm"
                          onClick={() => setDeleteTarget({ kind: 'doc', doc })}
                        >
                          {t('history.delete')}
                        </button>
                      </td>
                    )}
                  </tr>
                )))}
            </tbody>
          </table>
        </div>
      )}

      {!loading && !error && totalRows > 0 && totalListPages > 1 && (
        <div className="pagination" role="navigation" aria-label={t('history.pagination_nav')}>
          <button
            type="button"
            className="pagination-btn"
            onClick={() => setListPage((p) => Math.max(1, p - 1))}
            disabled={listPage === 1}
            aria-label={t('common.prev')}
          >
            ◀
          </button>
          {buildPageNumbers(listPage, totalListPages).map((item, idx) =>
            item === 'ellipsis' ? (
              <span key={`ellipsis-${idx}`} className="pagination-ellipsis">…</span>
            ) : (
              <button
                key={item}
                type="button"
                className={`pagination-btn ${item === listPage ? 'active' : ''}`}
                onClick={() => setListPage(item)}
                aria-current={item === listPage ? 'page' : undefined}
                aria-label={t('history.pagination_go_to_page', { page: item })}
              >
                {item}
              </button>
            )
          )}
          <button
            type="button"
            className="pagination-btn"
            onClick={() => setListPage((p) => Math.min(totalListPages, p + 1))}
            disabled={listPage === totalListPages}
            aria-label={t('common.next')}
          >
            ▶
          </button>
        </div>
      )}

      {/* 상세 모달 (읽기 전용) */}
      {selected && (
        <Modal
          isOpen={modalOpen}
          onClose={() => setModalOpen(false)}
          title={selected.title}
          // claude 수정 (2026-11-13): 전체 export 버튼을 공용 ExportAllButton 으로 교체(오류·진행 중·일부 캡처 실패 처리)
          titleExtra={(
            <ExportAllButton doc={selected} pagedDetailViewRef={pagedDetailViewRef} />
          )}
          size="lg"
          footer={
            <button className="btn btn-secondary" onClick={() => setModalOpen(false)}>
              {t('common.close')}
            </button>
          }
        >
          {/* claude 수정 (2026-11-22): 철회 이력 — 사유·요청자·확인한 팀·삭제 처리자 */}
          {selectedWithdraw && (
            <div className="pause-banner withdraw-banner" style={{ marginBottom: 12 }}>
              <div style={{ fontSize: '1.2rem', lineHeight: 1.2 }} aria-hidden="true">🗑️</div>
              <div style={{ flex: 1, fontSize: '0.85rem' }}>
                <p className="pause-banner-title">
                  {t('history.withdraw_info_title')} · {withdrawPathLabel(selectedWithdraw.delete_path)}
                </p>
                {selectedWithdraw.reason && (
                  <p className="pause-banner-reason">“{selectedWithdraw.reason}”</p>
                )}
                <div>
                  {t('history.withdraw_info_requested_by')}: {selectedWithdraw.requested_by_name || '-'}
                  {' '}({formatDateTime(selectedWithdraw.requested_at)})
                </div>
                <div>
                  {t('history.withdraw_info_deleted_by')}: {selectedWithdraw.deleted_by_name || '-'}
                  {' '}({formatDateTime(selectedWithdraw.deleted_at)})
                </div>
                <div>
                  {t('history.withdraw_info_status_at_delete')}: <StatusBadge status={selectedWithdraw.status_at_delete} />
                </div>
                <div>
                  {t('history.withdraw_info_confirmations')}:{' '}
                  {selectedWithdraw.confirmations.length === 0
                    ? t('history.withdraw_info_no_confirmations')
                    : selectedWithdraw.confirmations
                      .map((c) => `${t(AGENT_LABEL_KEY[c.agent])} ${c.name} (${formatDateTime(c.at)})`)
                      .join(', ')}
                </div>
              </div>
            </div>
          )}
          <PagedDetailView
            ref={pagedDetailViewRef}
            doc={selected}
            role="MASTER"
            pageIdx={pageIdx}
            setPageIdx={setPageIdx}
            reviewItems={reviewItemsReadonly(selected)}
            // 결재가 끝난 문서 — 한 번이라도 바뀐 항목을 회차별로 볼 수 있게 한다.
            historyMode
          />
        </Modal>
      )}

      {layerDriftSnap && (
        <LayerDriftModal
          data={layerDriftSnap.layer_drift}
          loading={false}
          onClose={() => setLayerDriftSnap(null)}
        />
      )}

      <ConfirmModal
        isOpen={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title={confirmTitle}
        message={confirmMessage}
        confirmLabel={t('history.delete')}
        danger
      />
    </div>
  );
}

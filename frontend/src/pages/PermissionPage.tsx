import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../contexts/AuthContext';
import { usersAPI, userGroupsAPI } from '../api/client';
import { useToast } from '../components/Toast';
import Modal, { ConfirmModal } from '../components/Modal';
import { UserRole, UserWithRole, UserForAssignment, UserGroup, UserGroupMember, AvailableGroupMember, GuideFeatureKey } from '../types';
import GuideSlidePanel from '../components/GuideSlidePanel';
import { GUIDE_DEMO_KEYS } from '../components/guideDemos';
import StepGuideTour, { StepGuideGroup } from '../components/StepGuideTour';
import { OPTION_LINE } from './RequestPage/constants';

const PERMISSION_GUIDE_KEY: GuideFeatureKey = 'permission_user_group';

// claude 수정 (2026-12-28): TE_Q 추가 — TE_P 와 같은 설정(라인 메일·'상신 받기')을 쓴다
const ALL_ROLES: UserRole[] = ['PL', 'PL_GL', 'TE_R', 'TE_P', 'TE_Q', 'TE_J', 'TE_O', 'TE_E', 'MASTER', 'NONE'];

// 라인별 메일 수신 설정('이메일 설정' 컬럼)을 쓰는 역할.
// 백엔드 UserProfile.MAIL_LINE_FILTER_ROLES 와 같아야 한다 — PL·PL_GL·NONE 은 이 설정을 쓰지 않는다.
const MAIL_LINE_ROLES: UserRole[] = ['TE_R', 'TE_P', 'TE_Q', 'TE_J', 'TE_O', 'TE_E', 'MASTER'];

/** '상신 받기' 토글을 쓰는 역할 — 백엔드 UserProfile.P_TEAM_ROLES 와 같다 */
const SUBMIT_MAIL_ROLES: UserRole[] = ['TE_P', 'TE_Q'];

// 사용자 추가 시 배정 가능한 실제 역할(NONE 제외) — MASTER 역할 선택 드롭다운에 사용
const ADD_ROLES: UserRole[] = ['PL', 'PL_GL', 'TE_R', 'TE_P', 'TE_Q', 'TE_J', 'TE_O', 'TE_E', 'MASTER'];

// claude 수정 (2026-10-26): SSE 대신 사용자 목록을 주기적으로 다시 조회한다 — 조회 간격
const USERS_POLL_INTERVAL_MS = 30 * 1000;


// ===== Shared styles =====

const thStyle: React.CSSProperties = {
  textAlign: 'left',
  padding: '10px 12px',
  fontWeight: 600,
  fontSize: 13,
  color: '#4a5568',
};

// 스크롤 컨테이너 안에서 헤더 고정용(배경 채워 아래 행이 비쳐 보이지 않게)
const stickyThStyle: React.CSSProperties = {
  ...thStyle,
  position: 'sticky',
  top: 0,
  background: 'var(--bg-card, #fff)',
};

const tdStyle: React.CSSProperties = {
  padding: '10px 12px',
  fontSize: 14,
};


// ===== User Table =====

const ASSIGNABLE_ROLES: UserRole[] = ['PL', 'PL_GL', 'TE_R', 'TE_P', 'TE_Q', 'TE_J', 'TE_O', 'TE_E', 'MASTER', 'NONE'];

interface UserTableProps {
  users: UserWithRole[];
  canModify: boolean;
  isMaster: boolean;
  onRequestDelete: (user: UserWithRole) => void;
  onRoleChange: (user: UserWithRole, newRole: UserRole) => void;
  deletingId: number | null;
  changingRoleId: number | null;
  /** '이메일 설정' 컬럼 표시 여부 — 라인 필터를 쓰는 역할 탭에서만 true */
  showMailLines: boolean;
  /** 그 행의 라인 설정을 바꿀 수 있는지 (본인 행이거나 MASTER) */
  canEditMailLines: (user: UserWithRole) => boolean;
  onToggleMailLine: (user: UserWithRole, line: string) => void;
  /** '전체 받기' 버튼 클릭 — 이미 켜져 있으면 아무 일도 하지 않는다 */
  onReceiveAll: (user: UserWithRole) => void;
  savingMailLinesId: number | null;
  /** VOC 토글 표시 여부 — MASTER 탭에서만 true(VOC 등록 메일은 MASTER 전원 발송 대상이라) */
  showVocMail: boolean;
  onToggleVocMail: (user: UserWithRole) => void;
  savingVocMailId: number | null;
  /** '상신 받기' 토글 표시 여부 — TE_P·TE_Q 탭에서만 true */
  showSubmitMail: boolean;
  onToggleSubmitMail: (user: UserWithRole) => void;
  savingSubmitMailId: number | null;
}

function UserTable({
  users,
  canModify,
  isMaster,
  onRequestDelete,
  onRoleChange,
  deletingId,
  changingRoleId,
  showMailLines,
  canEditMailLines,
  onToggleMailLine,
  onReceiveAll,
  savingMailLinesId,
  showVocMail,
  onToggleVocMail,
  savingVocMailId,
  showSubmitMail,
  onToggleSubmitMail,
  savingSubmitMailId,
}: UserTableProps): React.ReactElement {
  const { t } = useTranslation();

  if (users.length === 0) {
    return (
      <div style={{ textAlign: 'center', padding: '40px 0', color: '#999' }}>
        {t('permission.no_users')}
      </div>
    );
  }

  const showActionCol = isMaster || canModify;

  return (
    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
      <thead style={{ position: 'sticky', top: 0, zIndex: 1, background: 'var(--bg-card, #fff)' }}>
        <tr style={{ borderBottom: '2px solid var(--color-border, #e2e8f0)' }}>
          <th style={stickyThStyle}>{t('permission.field_loginid')}</th>
          <th style={stickyThStyle}>{t('permission.field_name')}</th>
          <th style={stickyThStyle}>{t('permission.field_email')}</th>
          <th style={stickyThStyle}>{t('permission.field_department')}</th>
          {showMailLines && <th style={stickyThStyle}>{t('permission.field_mail_lines')}</th>}
          {showActionCol && <th style={{ ...stickyThStyle, width: isMaster ? 200 : 80 }}></th>}
        </tr>
      </thead>
      <tbody>
        {users.map((user) => (
          <tr key={user.id} style={{ borderBottom: '1px solid var(--color-border, #e2e8f0)' }}>
            <td style={tdStyle}>{user.loginid}</td>
            <td style={tdStyle}>{user.name || '-'}</td>
            <td style={tdStyle}>{user.mail || '-'}</td>
            <td style={tdStyle}>{user.deptname || '-'}</td>
            {showMailLines && (
              <td style={tdStyle}>
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                  {/* 전체 받기 — 켜져 있으면 개별 라인은 모두 꺼진 상태로 표시된다 */}
                  <button
                    type="button"
                    className={`map-type-btn mail-line-btn${user.receive_all_mail ? ' active' : ''}`}
                    onClick={() => onReceiveAll(user)}
                    disabled={!canEditMailLines(user) || savingMailLinesId === user.id}
                    aria-pressed={!!user.receive_all_mail}
                  >
                    {t('permission.mail_line_all')}
                  </button>
                  {OPTION_LINE.map((line) => {
                    const on = !user.receive_all_mail && (user.mail_lines ?? []).includes(line);
                    return (
                      <button
                        key={line}
                        type="button"
                        className={`map-type-btn mail-line-btn${on ? ' active' : ''}`}
                        onClick={() => onToggleMailLine(user, line)}
                        disabled={!canEditMailLines(user) || savingMailLinesId === user.id}
                        aria-pressed={on}
                      >
                        {line}
                      </button>
                    );
                  })}
                  {showVocMail && (
                    <>
                      <span
                        aria-hidden="true"
                        style={{ width: 1, alignSelf: 'stretch', background: 'var(--color-border, #e2e8f0)', margin: '0 2px' }}
                      />
                      <button
                        type="button"
                        className={`map-type-btn mail-line-btn${user.receive_voc_mail ? ' active' : ''}`}
                        onClick={() => onToggleVocMail(user)}
                        disabled={!canEditMailLines(user) || savingVocMailId === user.id}
                        aria-pressed={!!user.receive_voc_mail}
                      >
                        {t('permission.voc_mail_label')}
                      </button>
                    </>
                  )}
                  {showSubmitMail && (
                    <>
                      <span
                        aria-hidden="true"
                        style={{ width: 1, alignSelf: 'stretch', background: 'var(--color-border, #e2e8f0)', margin: '0 2px' }}
                      />
                      <button
                        type="button"
                        className={`map-type-btn mail-line-btn${user.receive_submit_mail ? ' active' : ''}`}
                        onClick={() => onToggleSubmitMail(user)}
                        disabled={!canEditMailLines(user) || savingSubmitMailId === user.id}
                        aria-pressed={!!user.receive_submit_mail}
                      >
                        {t('permission.submit_mail_label')}
                      </button>
                    </>
                  )}
                </div>
              </td>
            )}
            {showActionCol && (
              <td style={{ ...tdStyle, textAlign: 'right' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 8 }}>
                  {isMaster && (
                    <select
                      value={user.role}
                      onChange={(e) => onRoleChange(user, e.target.value as UserRole)}
                      disabled={changingRoleId === user.id}
                      style={{
                        fontSize: 12,
                        padding: '3px 6px',
                        borderRadius: 4,
                        border: '1px solid #cbd5e0',
                        background: 'var(--bg-modal, #fff)',
                        cursor: changingRoleId === user.id ? 'not-allowed' : 'pointer',
                      }}
                    >
                      {ASSIGNABLE_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {t(`permission.role_${r}`)}
                        </option>
                      ))}
                    </select>
                  )}
                  {(isMaster || canModify) && (
                    <button
                      className="btn btn-danger"
                      style={{ padding: '3px 12px', fontSize: 12 }}
                      onClick={() => onRequestDelete(user)}
                      disabled={deletingId === user.id}
                    >
                      {deletingId === user.id ? '...' : t('permission.delete')}
                    </button>
                  )}
                </div>
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}


// ===== AddGroupMemberModal =====

interface AddGroupMemberModalProps {
  isOpen: boolean;
  onClose: () => void;
  group: UserGroup;
  onMemberAdded: (updated: UserGroup) => void;
}

function AddGroupMemberModal({ isOpen, onClose, group, onMemberAdded }: AddGroupMemberModalProps): React.ReactElement {
  const { t } = useTranslation();
  const addToast = useToast();

  const [candidates, setCandidates] = useState<AvailableGroupMember[]>([]);
  const [selected, setSelected] = useState<AvailableGroupMember[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setSelected([]);
    setSearchQuery('');
    userGroupsAPI.availableMembers(group.id)
      .then(setCandidates)
      .catch(() => setCandidates([]));
  }, [isOpen, group.id]);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const filtered = candidates.filter(u => {
    if (selected.some(s => s.id === u.id)) return false;
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      u.loginid.toLowerCase().includes(q) ||
      u.name.toLowerCase().includes(q) ||
      u.mail.toLowerCase().includes(q) ||
      (u.deptname && u.deptname.toLowerCase().includes(q))
    );
  });

  const handleSelect = (u: AvailableGroupMember) => {
    setSelected(prev => [...prev, u]);
    setSearchQuery('');
    setDropdownOpen(false);
  };

  const handleSubmit = async () => {
    if (selected.length === 0) return;
    setSubmitting(true);
    try {
      let lastUpdated: UserGroup = group;
      const results = await Promise.allSettled(
        selected.map(m => userGroupsAPI.addMember(group.id, m.id))
      );
      for (const r of results) {
        if (r.status === 'fulfilled') lastUpdated = r.value;
      }
      const succeeded = results.filter(r => r.status === 'fulfilled').length;
      const failed = results.filter(r => r.status === 'rejected').length;
      if (succeeded > 0) {
        onMemberAdded(lastUpdated);
        if (failed === 0) {
          addToast(t('group.add_member_success'), 'success');
        } else {
          addToast(t('group.add_member_error'), 'error');
        }
        onClose();
      } else {
        addToast(t('group.add_member_error'), 'error');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`${t('group.add_member_modal_title')} — ${group.name}`}
      size="md"
      style={{ minHeight: 360 }}
      footer={
        <>
          <button className="btn btn-secondary" onClick={onClose} disabled={submitting}>
            {t('common.cancel')}
          </button>
          <button className="btn btn-primary" onClick={handleSubmit} disabled={submitting || selected.length === 0}>
            {submitting ? t('common.loading') : t('group.add_member')}
          </button>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingBottom: 200 }}>
        <div ref={searchRef} style={{ position: 'relative' }}>
          <input
            type="text"
            className="form-control"
            value={searchQuery}
            onChange={e => { setSearchQuery(e.target.value); setDropdownOpen(true); }}
            onFocus={() => setDropdownOpen(true)}
            placeholder={t('group.add_member_placeholder')}
            style={{ fontSize: 13 }}
          />
          {dropdownOpen && (
            <ul style={{
              position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 9999,
              background: 'var(--bg-modal, #fff)',
              border: '1px solid var(--color-border, #e2e8f0)',
              borderRadius: 4, boxShadow: '0 4px 12px rgba(0,0,0,0.12)',
              margin: 0, padding: 0, listStyle: 'none',
              maxHeight: 200, overflowY: 'auto',
            }}>
              {filtered.length === 0 ? (
                <li style={{ padding: '10px 12px', color: '#999', fontSize: 13 }}>
                  {t('group.no_available_members')}
                </li>
              ) : filtered.map(u => (
                <li
                  key={u.id}
                  onMouseDown={e => { e.preventDefault(); handleSelect(u); }}
                  style={{ padding: '8px 12px', cursor: 'pointer', fontSize: 13 }}
                  onMouseEnter={e => { (e.currentTarget as HTMLLIElement).style.background = 'var(--bg-secondary, #f7fafc)'; }}
                  onMouseLeave={e => { (e.currentTarget as HTMLLIElement).style.background = 'transparent'; }}
                >
                  <strong>{u.loginid}</strong>
                  <span style={{ color: '#718096', marginLeft: 8, fontSize: 12 }}>
                    {u.name} · {u.deptname || t('permission.no_department')} · {u.mail}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
        {selected.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {selected.map(u => (
              <span
                key={u.id}
                style={{
                  display: 'inline-flex', alignItems: 'center',
                  background: '#e3f2fd', padding: '3px 8px',
                  borderRadius: 3, fontSize: 13,
                }}
              >
                <strong>{u.loginid}</strong>
                <span style={{ color: '#718096', marginLeft: 4, fontSize: 12 }}>
                  {u.name}
                </span>
                <button
                  type="button"
                  onClick={() => setSelected(prev => prev.filter(s => s.id !== u.id))}
                  style={{ marginLeft: 6, border: 'none', background: 'none', cursor: 'pointer', color: '#666', padding: 0, fontSize: 12, lineHeight: 1 }}
                >
                  ✕
                </button>
              </span>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}


// ===== CreateGroupModal =====

interface CreateGroupModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentRole: UserRole;
  currentLoginid: string;
  onCreated: (group: UserGroup) => void;
}

function CreateGroupModal({ isOpen, onClose, currentRole, currentLoginid, onCreated }: CreateGroupModalProps): React.ReactElement {
  const { t } = useTranslation();
  const addToast = useToast();

  const [groupName, setGroupName] = useState('');
  const [candidates, setCandidates] = useState<AvailableGroupMember[]>([]);
  const [selected, setSelected] = useState<AvailableGroupMember[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [nameError, setNameError] = useState('');
  const searchRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setGroupName('');
    setSelected([]);
    setSearchQuery('');
    setNameError('');
    // Load same-role users (excluding self)
    usersAPI.list(currentRole)
      .then(res => {
        const data = res.data as UserWithRole[];
        setCandidates(
          data
            .filter(u => u.loginid !== currentLoginid)
            .map(u => ({ id: u.id, loginid: u.loginid, name: u.name, mail: u.mail, deptname: u.deptname }))
        );
      })
      .catch(() => setCandidates([]));
  }, [isOpen, currentRole, currentLoginid]);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const filtered = candidates.filter(u => {
    if (selected.some(s => s.id === u.id)) return false;
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      u.loginid.toLowerCase().includes(q) ||
      u.name.toLowerCase().includes(q) ||
      u.mail.toLowerCase().includes(q) ||
      (u.deptname && u.deptname.toLowerCase().includes(q))
    );
  });

  const handleSelect = (u: AvailableGroupMember) => {
    setSelected(prev => [...prev, u]);
    setSearchQuery('');
    setDropdownOpen(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = groupName.trim();
    if (!name) { setNameError(t('group.name_required_error')); return; }
    setNameError('');
    setSubmitting(true);
    try {
      const group = await userGroupsAPI.create(name);
      if (selected.length > 0) {
        await Promise.allSettled(selected.map(m => userGroupsAPI.addMember(group.id, m.id)));
      }
      const finalGroup = await userGroupsAPI.get(group.id);
      onCreated(finalGroup);
      addToast(t('group.create_success'), 'success');
      onClose();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : t('group.create_error');
      setNameError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={t('group.create_modal_title')}
      size="md"
      style={{ minHeight: 400 }}
      footer={
        <>
          <button className="btn btn-secondary" onClick={onClose} disabled={submitting}>
            {t('common.cancel')}
          </button>
          <button className="btn btn-primary" onClick={handleSubmit} disabled={submitting}>
            {submitting ? t('common.loading') : t('group.create')}
          </button>
        </>
      }
    >
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16, paddingBottom: 200 }}>
        <div className="form-group">
          <label className="form-label">{t('group.create_placeholder')} <span className="required">*</span></label>
          <input
            type="text"
            className="form-control"
            value={groupName}
            onChange={e => { setGroupName(e.target.value); setNameError(''); }}
            placeholder={t('group.create_placeholder')}
            autoFocus
            style={{ fontSize: 14 }}
          />
          {nameError && <p style={{ color: '#e53e3e', fontSize: 12, marginTop: 4 }}>{nameError}</p>}
        </div>

        <div className="form-group">
          <label className="form-label">{t('group.add_member')}</label>
          <div ref={searchRef} style={{ position: 'relative' }}>
            <input
              type="text"
              className="form-control"
              value={searchQuery}
              onChange={e => { setSearchQuery(e.target.value); setDropdownOpen(true); }}
              onFocus={() => setDropdownOpen(true)}
              placeholder={t('group.add_member_placeholder')}
              style={{ fontSize: 13 }}
            />
            {dropdownOpen && (
              <ul style={{
                position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 9999,
                background: 'var(--bg-modal, #fff)',
                border: '1px solid var(--color-border, #e2e8f0)',
                borderRadius: 4, boxShadow: '0 4px 12px rgba(0,0,0,0.12)',
                margin: 0, padding: 0, listStyle: 'none',
                maxHeight: 200, overflowY: 'auto',
              }}>
                {filtered.length === 0 ? (
                  <li style={{ padding: '10px 12px', color: '#999', fontSize: 13 }}>
                    {t('group.no_available_members')}
                  </li>
                ) : filtered.map(u => (
                  <li
                    key={u.id}
                    onMouseDown={e => { e.preventDefault(); handleSelect(u); }}
                    style={{ padding: '8px 12px', cursor: 'pointer', fontSize: 13 }}
                    onMouseEnter={e => { (e.currentTarget as HTMLLIElement).style.background = 'var(--bg-secondary, #f7fafc)'; }}
                    onMouseLeave={e => { (e.currentTarget as HTMLLIElement).style.background = 'transparent'; }}
                  >
                    <strong>{u.loginid}</strong>
                    <span style={{ color: '#718096', marginLeft: 8, fontSize: 12 }}>
                      {u.name} · {u.deptname || t('permission.no_department')} · {u.mail}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {selected.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
              {selected.map(u => (
                <span
                  key={u.id}
                  style={{
                    display: 'inline-flex', alignItems: 'center',
                    background: '#e3f2fd', padding: '3px 8px',
                    borderRadius: 3, fontSize: 13,
                  }}
                >
                  <strong>{u.loginid}</strong>
                  <span style={{ color: '#718096', marginLeft: 4, fontSize: 12 }}>
                    {u.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelected(prev => prev.filter(s => s.id !== u.id))}
                    style={{ marginLeft: 6, border: 'none', background: 'none', cursor: 'pointer', color: '#666', padding: 0, fontSize: 12, lineHeight: 1 }}
                  >
                    ✕
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      </form>
    </Modal>
  );
}


// ===== GroupTabContent =====

interface GroupTabContentProps {
  group: UserGroup;
  currentLoginid: string;
  onGroupUpdated: (updated: UserGroup) => void;
  onGroupDeleted: (id: number) => void;
}

function GroupTabContent({ group, currentLoginid, onGroupUpdated, onGroupDeleted }: GroupTabContentProps): React.ReactElement {
  const { t } = useTranslation();
  const addToast = useToast();

  const [addMemberOpen, setAddMemberOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [renameError, setRenameError] = useState('');
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<UserGroupMember | null>(null);
  const [removing, setRemoving] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);

  const tourGroups: StepGuideGroup[] = [
    {
      selectors: ['[data-tour="group-rename"]'],
      title: t('guide.tour.group.groups.g1.title'),
      description: t('guide.tour.group.groups.g1.desc'),
    },
    {
      selectors: ['[data-tour="group-delete"]'],
      title: t('guide.tour.group.groups.g2.title'),
      description: t('guide.tour.group.groups.g2.desc'),
    },
    {
      selectors: ['[data-tour="group-add-member"]'],
      title: t('guide.tour.group.groups.g3.title'),
      description: t('guide.tour.group.groups.g3.desc'),
    },
    {
      selectors: ['[data-tour="group-member-table"]'],
      title: t('guide.tour.group.groups.g4.title'),
      description: t('guide.tour.group.groups.g4.desc'),
    },
  ];

  const handleRename = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = renameValue.trim();
    if (!name) { setRenameError(t('group.name_required_error')); return; }
    setRenameError('');
    setRenaming(true);
    try {
      const updated = await userGroupsAPI.rename(group.id, name);
      onGroupUpdated(updated);
      setRenameOpen(false);
      addToast(t('group.rename_success'), 'success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : t('group.rename_error');
      setRenameError(msg);
    } finally {
      setRenaming(false);
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await userGroupsAPI.delete(group.id);
      onGroupDeleted(group.id);
      addToast(t('group.delete_success'), 'success');
    } catch {
      addToast(t('group.delete_error'), 'error');
    } finally {
      setDeleting(false);
    }
  };

  const handleRemoveMember = async () => {
    if (!removeTarget) return;
    setRemoving(true);
    try {
      const updated = await userGroupsAPI.removeMember(group.id, removeTarget.id);
      if (removeTarget.loginid === currentLoginid) {
        onGroupDeleted(group.id);
      } else {
        onGroupUpdated(updated);
      }
      setRemoveTarget(null);
      addToast(t('group.remove_member_success'), 'success');
    } catch {
      addToast(t('group.remove_member_error'), 'error');
    } finally {
      setRemoving(false);
    }
  };

  const isSelfRemove = removeTarget?.loginid === currentLoginid;

  return (
    <div
      style={{
        background: '#fff',
        border: '1px solid var(--color-border, #e2e8f0)',
        borderRadius: 8,
        padding: '16px 20px',
      }}
    >
      {/* Header row */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <h2 style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>{group.name}</h2>
          <span style={{ color: '#718096', fontSize: 13 }}>
            {t('group.member_count', { count: group.members.length })}
          </span>
          <span
            role="button"
            tabIndex={0}
            onClick={(e) => { e.stopPropagation(); setTourOpen(true); }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setTourOpen(true); }
            }}
            className={`guide-video-badge${tourOpen ? ' active' : ''}`}
          >
            {t('guide.video_btn')}
          </span>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            className="btn btn-secondary"
            data-tour="group-rename"
            style={{ padding: '5px 14px', fontSize: 13 }}
            onClick={() => { setRenameValue(group.name); setRenameError(''); setRenameOpen(true); }}
          >
            {t('group.rename')}
          </button>
          <button
            className="btn btn-danger"
            data-tour="group-delete"
            style={{ padding: '5px 14px', fontSize: 13 }}
            onClick={() => setDeleteConfirmOpen(true)}
          >
            {t('group.delete')}
          </button>
          <button
            className="btn btn-primary"
            data-tour="group-add-member"
            style={{ padding: '5px 14px', fontSize: 13 }}
            onClick={() => setAddMemberOpen(true)}
          >
            + {t('group.add_member')}
          </button>
        </div>
      </div>

      <StepGuideTour
        isOpen={tourOpen}
        title={t('group.section_title')}
        groups={tourGroups}
        onRestoreBase={() => {}}
        onClose={() => setTourOpen(false)}
      />

      {/* Member table */}
      <table data-tour="group-member-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr style={{ borderBottom: '2px solid var(--color-border, #e2e8f0)' }}>
            <th style={thStyle}>{t('permission.field_loginid')}</th>
            <th style={thStyle}>{t('permission.field_name')}</th>
            <th style={thStyle}>{t('permission.field_email')}</th>
            <th style={thStyle}>{t('permission.field_department')}</th>
            <th style={{ ...thStyle, width: 100 }}></th>
          </tr>
        </thead>
        <tbody>
          {group.members.map(member => {
            const isSelf = member.loginid === currentLoginid;
            return (
              <tr key={member.id} style={{ borderBottom: '1px solid var(--color-border, #e2e8f0)' }}>
                <td style={tdStyle}><strong>{member.loginid}</strong></td>
                <td style={tdStyle}>{member.name || '-'}</td>
                <td style={tdStyle}>{member.mail || '-'}</td>
                <td style={tdStyle}>{member.deptname || '-'}</td>
                <td style={{ ...tdStyle, textAlign: 'right' }}>
                  <button
                    className="btn btn-danger"
                    style={{ padding: '2px 10px', fontSize: 12 }}
                    onClick={() => setRemoveTarget(member)}
                  >
                    {isSelf ? t('group.leave_group') : t('group.remove_member')}
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {/* Rename modal */}
      <Modal
        isOpen={renameOpen}
        onClose={() => setRenameOpen(false)}
        title={t('group.rename')}
        size="sm"
        footer={
          <>
            <button className="btn btn-secondary" onClick={() => setRenameOpen(false)} disabled={renaming}>
              {t('common.cancel')}
            </button>
            <button className="btn btn-primary" onClick={handleRename} disabled={renaming}>
              {renaming ? t('common.loading') : t('common.save')}
            </button>
          </>
        }
      >
        <form onSubmit={handleRename} style={{ padding: '8px 0' }}>
          <input
            type="text"
            className="form-control"
            value={renameValue}
            onChange={e => { setRenameValue(e.target.value); setRenameError(''); }}
            placeholder={t('group.rename_placeholder')}
            autoFocus
            style={{ fontSize: 14 }}
          />
          {renameError && <p style={{ color: '#e53e3e', fontSize: 12, marginTop: 4 }}>{renameError}</p>}
        </form>
      </Modal>

      {/* Delete group confirm */}
      <ConfirmModal
        isOpen={deleteConfirmOpen}
        onClose={() => setDeleteConfirmOpen(false)}
        onConfirm={handleDelete}
        title={t('group.delete_confirm_title')}
        message={t('group.delete_confirm_body', { name: group.name })}
        confirmLabel={t('group.delete')}
        danger
        loading={deleting}
      />

      {/* Remove / Leave member confirm */}
      <ConfirmModal
        isOpen={removeTarget !== null}
        onClose={() => setRemoveTarget(null)}
        onConfirm={handleRemoveMember}
        title={isSelfRemove ? t('group.leave_confirm_title') : t('group.remove_member_confirm_title')}
        message={isSelfRemove ? t('group.leave_confirm_body') : t('group.remove_member_confirm_body')}
        confirmLabel={isSelfRemove ? t('group.leave_group') : t('group.remove_member')}
        danger
        loading={removing}
      />

      {/* Add member modal */}
      <AddGroupMemberModal
        isOpen={addMemberOpen}
        onClose={() => setAddMemberOpen(false)}
        group={group}
        onMemberAdded={updated => { onGroupUpdated(updated); setAddMemberOpen(false); }}
      />
    </div>
  );
}


// ===== Main Page =====

export default function PermissionPage(): React.ReactElement {
  const { t } = useTranslation();
  const { currentUser, isLoading: authLoading } = useAuth();
  const addToast = useToast();

  const [users, setUsers] = useState<UserWithRole[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<UserRole>(() =>
    currentUser.role === 'MASTER' ? 'PL' : (currentUser.role || 'NONE')
  );
  const [usersForAssignment, setUsersForAssignment] = useState<UserForAssignment[]>([]);
  const [formOpen, setFormOpen] = useState(false);
  // 사용자 추가 대상 역할(MASTER는 모달에서 선택, 비-MASTER는 본인 역할 고정)
  const [formRole, setFormRole] = useState<UserRole>(() =>
    currentUser.role === 'MASTER' ? 'PL' : ((currentUser.role as UserRole) || 'PL')
  );
  const [selectedUsers, setSelectedUsers] = useState<UserForAssignment[]>([]);
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const [searchDropdownOpen, setSearchDropdownOpen] = useState(false);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const [submitting, setSubmitting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<UserWithRole | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [guidePanelOpen, setGuidePanelOpen] = useState(false);
  const [changingRoleId, setChangingRoleId] = useState<number | null>(null);
  const [tabSearchQuery, setTabSearchQuery] = useState('');
  // 라인별 메일 수신 설정 — 저장 중인 행, 그리고 해제 확인 모달 대상
  const [savingMailLinesId, setSavingMailLinesId] = useState<number | null>(null);
  const [mailLineOffTarget, setMailLineOffTarget] = useState<{ user: UserWithRole; line: string } | null>(null);
  // 전체 받기가 켜진 상태에서 개별 라인을 고를 때의 확인 대상
  const [mailLineAllOffTarget, setMailLineAllOffTarget] = useState<{ user: UserWithRole; line: string } | null>(null);
  // VOC 메일 수신 설정 — 저장 중인 행, 그리고 해제 확인 모달 대상
  const [savingVocMailId, setSavingVocMailId] = useState<number | null>(null);
  const [vocMailOffTarget, setVocMailOffTarget] = useState<UserWithRole | null>(null);
  // '상신 받기' 메일 수신 설정 — 저장 중인 행, 그리고 해제 확인 모달 대상
  const [savingSubmitMailId, setSavingSubmitMailId] = useState<number | null>(null);
  const [submitMailOffTarget, setSubmitMailOffTarget] = useState<UserWithRole | null>(null);

  // Group state
  const [groups, setGroups] = useState<UserGroup[]>([]);
  const [activeGroupId, setActiveGroupId] = useState<number | null>(null);
  const [createGroupOpen, setCreateGroupOpen] = useState(false);

  const isMaster = currentUser.role === 'MASTER';
  // 역할이 있는 사용자면(MASTER 포함) 사용자 추가 가능 — 비-MASTER는 본인 역할로만.
  const canAddUser = isMaster || (currentUser.role !== 'NONE' && !!currentUser.role);
  // 실제 배정 대상 역할: MASTER는 선택값(formRole), 비-MASTER는 본인 역할.
  const addTargetRole: UserRole = isMaster ? formRole : (currentUser.role as UserRole);

  const openAddModal = () => {
    if (isMaster && activeTab !== 'NONE') setFormRole(activeTab);
    setSelectedUsers([]);
    setUserSearchQuery('');
    setSearchDropdownOpen(false);
    setFormOpen(true);
  };

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target as Node)) {
        setSearchDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const fetchUsers = useCallback(() => {
    setLoading(true);
    usersAPI
      .list()
      .then((r) => setUsers(r.data))
      .catch(() => setUsers([]))
      .finally(() => setLoading(false));
  }, []);

  const fetchUsersForAssignment = useCallback((role?: string) => {
    usersAPI
      .forAssignment(role)
      .then((r) => setUsersForAssignment(r.data))
      .catch(() => setUsersForAssignment([]));
  }, []);

  const fetchGroups = useCallback(() => {
    userGroupsAPI.list()
      .then(setGroups)
      .catch(() => setGroups([]));
  }, []);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  // 추가 후보는 대상 역할 기준으로 로드(MASTER는 선택 역할, 비-MASTER는 NONE 사용자만).
  useEffect(() => {
    fetchUsersForAssignment(isMaster ? formRole : undefined);
  }, [fetchUsersForAssignment, isMaster, formRole]);

  useEffect(() => {
    if (authLoading) return;
    fetchGroups();
  }, [fetchGroups, authLoading]);

  // claude 수정 (2026-10-26): SSE(워커별 메모리 브로드캐스트라 다른 워커 탭에 유실 + 연결마다 스레드 점유)를 폴링으로 교체.
  // 로딩 표시 없이 목록만 바꾸고, 실패하면 기존 목록을 유지한다. 탭이 숨겨진 동안은 건너뛰고 다시 보이면 즉시 조회한다.
  const refreshUsersSilently = useCallback(() => {
    usersAPI
      .list()
      .then((r) => setUsers(r.data))
      .catch(() => undefined);
    usersAPI
      .forAssignment(isMaster ? formRole : undefined)
      .then((r) => setUsersForAssignment(r.data))
      .catch(() => undefined);
  }, [isMaster, formRole]);

  useEffect(() => {
    const poll = () => {
      if (document.visibilityState === 'visible') refreshUsersSilently();
    };
    const timer = window.setInterval(poll, USERS_POLL_INTERVAL_MS);
    document.addEventListener('visibilitychange', poll);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', poll);
    };
  }, [refreshUsersSilently]);

  const usersForTab = users
    .filter((u) => {
      if (u.role !== activeTab) return false;
      if (!tabSearchQuery.trim()) return true;
      const q = tabSearchQuery.toLowerCase();
      return (
        (u.loginid && u.loginid.toLowerCase().includes(q)) ||
        (u.name && u.name.toLowerCase().includes(q)) ||
        (u.mail && u.mail.toLowerCase().includes(q)) ||
        (u.deptname && u.deptname.toLowerCase().includes(q))
      );
    })
    // 최근 배정순(내림차순). 배정 시각 없는 사용자(과거 데이터)는 맨 아래로.
    .sort((a, b) => {
      const ta = a.role_assigned_at ? Date.parse(a.role_assigned_at) : -Infinity;
      const tb = b.role_assigned_at ? Date.parse(b.role_assigned_at) : -Infinity;
      if (tb !== ta) return tb - ta;
      return b.id - a.id; // 동시각/무시각이면 id 큰(최근 계정) 순
    });

  const canModifyTab = activeTab !== 'NONE' && (isMaster || currentUser.role === activeTab);
  const canCreateGroup =
    activeGroupId === null &&
    currentUser.role === activeTab &&
    currentUser.role !== 'NONE' &&
    currentUser.role !== 'MASTER';

  const filteredUsers = usersForAssignment.filter((u) => {
    if (selectedUsers.some((s) => s.id === u.id)) return false;
    if (!userSearchQuery.trim()) return true;
    const q = userSearchQuery.toLowerCase();
    return (
      u.display_name.toLowerCase().includes(q) ||
      u.username.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      (u.department && u.department.toLowerCase().includes(q))
    );
  });

  const handleSelectUser = (user: UserForAssignment) => {
    if (selectedUsers.some((s) => s.id === user.id)) return;
    setSelectedUsers((prev) => [...prev, user]);
    setUserSearchQuery('');
    setSearchDropdownOpen(false);
  };

  const handleRemoveUser = (userId: number) => {
    setSelectedUsers((prev) => prev.filter((u) => u.id !== userId));
  };

  // claude 수정 (2026-12-28): 추가에 실패하면 실패한 사람마다 이름과 서버가 알려 준 이유(예: 처리할 결재가 남은 의뢰서)를 보여 준다
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedUsers.length === 0) {
      addToast(t('permission.select_user_error'), 'error');
      return;
    }
    setSubmitting(true);
    try {
      const results = await Promise.allSettled(
        selectedUsers.map((user) => usersAPI.assignRole(user.id, addTargetRole))
      );
      const succeeded = results.filter((r) => r.status === 'fulfilled').length;
      const failed = results.filter((r) => r.status === 'rejected').length;

      if (succeeded > 0) {
        fetchUsers();
        fetchUsersForAssignment(isMaster ? formRole : undefined);
      }

      if (failed === 0) {
        addToast(t('permission.add_success'), 'success');
        setFormOpen(false);
        // 방금 추가한 사람이 보이도록 대상 역할 탭으로 전환
        setActiveTab(addTargetRole);
        setActiveGroupId(null);
      } else if (succeeded > 0) {
        const failedUsers = selectedUsers.filter((_, i) => results[i].status === 'rejected');
        setSelectedUsers(failedUsers);
        addToast(t('permission.add_partial_success', { succeeded, failed }), 'error');
      }
      results.forEach((result, i) => {
        if (result.status !== 'rejected') return;
        const user = selectedUsers[i];
        addToast(t('permission.add_fail_reason', {
          name: user.display_name || user.username,
          reason: result.reason instanceof Error ? result.reason.message : t('permission.add_error'),
        }), 'error');
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleRoleChange = async (user: UserWithRole, newRole: UserRole) => {
    if (newRole === user.role) return;
    setChangingRoleId(user.id);
    try {
      const { data: updated } = await usersAPI.assignRole(user.id, newRole);
      setUsers(prev => prev.map(u => u.id === updated.id ? updated : u));
      setUsersForAssignment(prev => prev.filter(u => u.id !== updated.id));
      addToast(t('permission.role_change_success'), 'success');
    } catch (err: unknown) {
      addToast(err instanceof Error ? err.message : t('permission.role_change_error'), 'error');
    } finally {
      setChangingRoleId(null);
    }
  };

  // ===== 라인별 메일 수신 설정 =====

  // 본인 행은 본인이, 그 외에는 MASTER 만 바꿀 수 있다(백엔드 mail-lines 엔드포인트와 같은 규칙).
  const canEditMailLines = useCallback(
    (user: UserWithRole) => isMaster || user.loginid === currentUser.username,
    [isMaster, currentUser.username]
  );

  const applyMailLines = useCallback(async (user: UserWithRole, receiveAll: boolean, nextLines: string[]) => {
    setSavingMailLinesId(user.id);
    try {
      const { data } = await usersAPI.updateMailLines(user.id, receiveAll, nextLines);
      setUsers((prev) => prev.map((u) => (
        u.id === user.id
          ? { ...u, receive_all_mail: data.receive_all_mail, mail_lines: data.mail_lines }
          : u
      )));
    } catch (err: unknown) {
      addToast(err instanceof Error ? err.message : t('permission.mail_line_error'), 'error');
    } finally {
      setSavingMailLinesId(null);
    }
  }, [addToast, t]);

  // 개별 라인: 켤 때는 바로 저장, 끌 때는 확인 모달을 거친다.
  // 전체 받기가 켜진 상태에서 라인을 고르면 '전체 받기 해제' 확인 모달을 먼저 띄운다.
  const handleToggleMailLine = useCallback((user: UserWithRole, line: string) => {
    if (user.receive_all_mail) {
      setMailLineAllOffTarget({ user, line });
      return;
    }
    const current = user.mail_lines ?? [];
    if (current.includes(line)) {
      setMailLineOffTarget({ user, line });
      return;
    }
    applyMailLines(user, false, [...current, line]);
  }, [applyMailLines]);

  const handleConfirmMailLineOff = useCallback(async () => {
    if (!mailLineOffTarget) return;
    const { user, line } = mailLineOffTarget;
    setMailLineOffTarget(null);
    await applyMailLines(user, false, (user.mail_lines ?? []).filter((l) => l !== line));
  }, [mailLineOffTarget, applyMailLines]);

  // 전체 받기 해제 확인 → 전체 받기를 끄고 방금 고른 라인만 켠다.
  const handleConfirmMailLineAllOff = useCallback(async () => {
    if (!mailLineAllOffTarget) return;
    const { user, line } = mailLineAllOffTarget;
    setMailLineAllOffTarget(null);
    await applyMailLines(user, false, [line]);
  }, [mailLineAllOffTarget, applyMailLines]);

  // 전체 받기 버튼 — 이미 켜져 있으면 아무 일도 하지 않는다(항상 무언가는 선택된 상태 유지).
  const handleReceiveAll = useCallback((user: UserWithRole) => {
    if (user.receive_all_mail) return;
    applyMailLines(user, true, []);
  }, [applyMailLines]);

  // ===== VOC 메일 수신 설정 =====

  const applyVocMail = useCallback(async (user: UserWithRole, receiveVocMail: boolean) => {
    setSavingVocMailId(user.id);
    try {
      const { data } = await usersAPI.updateVocMail(user.id, receiveVocMail);
      setUsers((prev) => prev.map((u) => (
        u.id === user.id ? { ...u, receive_voc_mail: data.receive_voc_mail } : u
      )));
    } catch (err: unknown) {
      addToast(err instanceof Error ? err.message : t('permission.voc_mail_error'), 'error');
    } finally {
      setSavingVocMailId(null);
    }
  }, [addToast, t]);

  // 켤 때는 바로 저장, 끌 때는 확인 모달을 거친다.
  const handleToggleVocMail = useCallback((user: UserWithRole) => {
    if (user.receive_voc_mail) {
      setVocMailOffTarget(user);
      return;
    }
    applyVocMail(user, true);
  }, [applyVocMail]);

  const handleConfirmVocMailOff = useCallback(async () => {
    if (!vocMailOffTarget) return;
    const target = vocMailOffTarget;
    setVocMailOffTarget(null);
    await applyVocMail(target, false);
  }, [vocMailOffTarget, applyVocMail]);

  // ===== '상신 받기' 메일 수신 설정 =====

  const applySubmitMail = useCallback(async (user: UserWithRole, receiveSubmitMail: boolean) => {
    setSavingSubmitMailId(user.id);
    try {
      const { data } = await usersAPI.updateSubmitMail(user.id, receiveSubmitMail);
      setUsers((prev) => prev.map((u) => (
        u.id === user.id ? { ...u, receive_submit_mail: data.receive_submit_mail } : u
      )));
    } catch (err: unknown) {
      addToast(err instanceof Error ? err.message : t('permission.submit_mail_error'), 'error');
    } finally {
      setSavingSubmitMailId(null);
    }
  }, [addToast, t]);

  // 켤 때는 바로 저장, 끌 때는 확인 모달을 거친다.
  const handleToggleSubmitMail = useCallback((user: UserWithRole) => {
    if (user.receive_submit_mail) {
      setSubmitMailOffTarget(user);
      return;
    }
    applySubmitMail(user, true);
  }, [applySubmitMail]);

  const handleConfirmSubmitMailOff = useCallback(async () => {
    if (!submitMailOffTarget) return;
    const target = submitMailOffTarget;
    setSubmitMailOffTarget(null);
    await applySubmitMail(target, false);
  }, [submitMailOffTarget, applySubmitMail]);

  // claude 수정 (2026-10-27): 삭제된 사용자가 그룹 생성자·멤버였으면 그룹 이관·멤버 수가 바뀌므로 그룹 탭도 다시 불러온다(B-31)
  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeletingId(deleteTarget.id);
    try {
      await usersAPI.remove(deleteTarget.id);
      setUsers((prev) => prev.filter((u) => u.id !== deleteTarget.id));
      fetchGroups();
      setDeleteTarget(null);
      addToast(t('permission.delete_success'), 'success');
    } catch (err: unknown) {
      addToast(err instanceof Error ? err.message : t('permission.delete_error'), 'error');
    } finally {
      setDeletingId(null);
    }
  };

  const activeGroup = groups.find(g => g.id === activeGroupId) ?? null;

  const tabButtonStyle = (isActive: boolean): React.CSSProperties => ({
    padding: '8px 18px',
    fontSize: 14,
    fontWeight: isActive ? 700 : 400,
    border: 'none',
    background: 'transparent',
    cursor: 'pointer',
    borderBottom: isActive ? '2px solid var(--color-primary, #3182ce)' : '2px solid transparent',
    color: isActive ? 'var(--color-primary, #3182ce)' : '#4a5568',
    marginBottom: -2,
    whiteSpace: 'nowrap' as const,
    flexShrink: 0,
  });

  return (
    <div className="container" style={{ padding: '32px 24px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, marginBottom: 24 }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, marginBottom: 4 }}>
            {t('permission.title')}
          </h1>
          <p style={{ color: '#718096', fontSize: 14 }}>
            {t('permission.subtitle')}
          </p>
        </div>
        {canAddUser && (
          <button
            className="btn btn-primary"
            style={{ padding: '8px 18px', fontSize: 14, whiteSpace: 'nowrap', flexShrink: 0 }}
            onClick={openAddModal}
          >
            + {t('permission.add_user')}
          </button>
        )}
      </div>

      {/* Tab bar — role tabs + group tabs, horizontally scrollable */}
      <div style={{
        display: 'flex',
        gap: 4,
        flexWrap: 'nowrap',
        overflowX: 'auto',
        scrollbarWidth: 'none',
        borderBottom: '2px solid var(--color-border, #e2e8f0)',
        paddingBottom: 0,
        marginBottom: 20,
      }}>
        {ALL_ROLES.map((role) => (
          <button
            key={role}
            onClick={() => { setActiveTab(role); setActiveGroupId(null); setTabSearchQuery(''); }}
            style={tabButtonStyle(activeGroupId === null && activeTab === role)}
          >
            {t(`permission.role_${role}`)}
            <span
              style={{
                marginLeft: 6,
                background: (activeGroupId === null && activeTab === role) ? 'var(--color-primary, #3182ce)' : '#e2e8f0',
                color: (activeGroupId === null && activeTab === role) ? '#fff' : '#4a5568',
                borderRadius: 10,
                padding: '1px 7px',
                fontSize: 11,
              }}
            >
              {users.filter((u) => u.role === role).length}
            </span>
          </button>
        ))}

        {groups.map(group => (
          <button
            key={`group_${group.id}`}
            onClick={() => { setActiveGroupId(group.id); setTabSearchQuery(''); }}
            style={tabButtonStyle(activeGroupId === group.id)}
          >
            {group.name}
            <span
              style={{
                marginLeft: 6,
                background: activeGroupId === group.id ? 'var(--color-primary, #3182ce)' : '#e2e8f0',
                color: activeGroupId === group.id ? '#fff' : '#4a5568',
                borderRadius: 10,
                padding: '1px 7px',
                fontSize: 11,
              }}
            >
              {group.members.length}
            </span>
          </button>
        ))}
      </div>

      {/* Tab content */}
      {activeGroupId !== null && activeGroup !== null ? (
        <GroupTabContent
          group={activeGroup}
          currentLoginid={currentUser.username}
          onGroupUpdated={updated => setGroups(prev => prev.map(g => g.id === updated.id ? updated : g))}
          onGroupDeleted={id => {
            setGroups(prev => prev.filter(g => g.id !== id));
            setActiveGroupId(null);
          }}
        />
      ) : (
        <div
          style={{
            background: '#fff',
            border: '1px solid var(--color-border, #e2e8f0)',
            borderRadius: 8,
            padding: '16px 20px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <h2 style={{ fontSize: 16, fontWeight: 600 }}>
              {t(`permission.role_${activeTab}`)} {t('permission.users_label')}
            </h2>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              {GUIDE_DEMO_KEYS.includes(PERMISSION_GUIDE_KEY) && (
                <span
                  role="button"
                  tabIndex={0}
                  onClick={(e) => { e.stopPropagation(); setGuidePanelOpen((v) => !v); }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setGuidePanelOpen((v) => !v); }
                  }}
                  className={`guide-video-badge${guidePanelOpen ? ' active' : ''}`}
                >
                  {t('guide.video_btn')}
                </span>
              )}
              {canCreateGroup && (
                <button
                  className="btn btn-secondary"
                  style={{ padding: '6px 16px', fontSize: 13 }}
                  onClick={() => setCreateGroupOpen(true)}
                >
                  + {t('group.create')}
                </button>
              )}
            </div>
          </div>

          <GuideSlidePanel
            featureKey={PERMISSION_GUIDE_KEY}
            featureTitle={t('guide.feat.permission_user_group')}
            isOpen={guidePanelOpen}
            onClose={() => setGuidePanelOpen(false)}
          />

          <div style={{ marginBottom: 12 }}>
            <input
              type="text"
              className="form-control"
              value={tabSearchQuery}
              onChange={(e) => setTabSearchQuery(e.target.value)}
              placeholder={t('permission.search_placeholder')}
              style={{ maxWidth: 320, fontSize: 13 }}
            />
          </div>

          {loading ? (
            <div style={{ textAlign: 'center', padding: '40px 0', color: '#999' }}>
              {t('common.loading')}
            </div>
          ) : (
            /* 목록이 길면 화면의 약 2/3 높이 안에서 스크롤 */
            <div style={{ maxHeight: '66vh', overflowY: 'auto' }}>
              <UserTable
                users={usersForTab}
                canModify={canModifyTab}
                isMaster={isMaster}
                onRequestDelete={setDeleteTarget}
                onRoleChange={handleRoleChange}
                deletingId={deletingId}
                changingRoleId={changingRoleId}
                showMailLines={MAIL_LINE_ROLES.includes(activeTab)}
                canEditMailLines={canEditMailLines}
                onToggleMailLine={handleToggleMailLine}
                onReceiveAll={handleReceiveAll}
                savingMailLinesId={savingMailLinesId}
                showVocMail={activeTab === 'MASTER'}
                onToggleVocMail={handleToggleVocMail}
                savingVocMailId={savingVocMailId}
                showSubmitMail={SUBMIT_MAIL_ROLES.includes(activeTab)}
                onToggleSubmitMail={handleToggleSubmitMail}
                savingSubmitMailId={savingSubmitMailId}
              />
            </div>
          )}
        </div>
      )}

      {/* Delete Confirmation Modal */}
      <ConfirmModal
        isOpen={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title={t('permission.delete_modal_title')}
        message={t('permission.delete_modal_body')}
        confirmLabel={t('permission.delete_yes')}
        danger
        loading={deletingId !== null}
      />

      {/* 라인 메일 수신 해제 확인 */}
      <ConfirmModal
        isOpen={mailLineOffTarget !== null}
        onClose={() => setMailLineOffTarget(null)}
        onConfirm={handleConfirmMailLineOff}
        title={t('permission.mail_line_off_title')}
        message={t('permission.mail_line_off_confirm', { line: mailLineOffTarget?.line ?? '' })}
        confirmLabel={t('permission.mail_line_off_yes')}
        danger
        loading={savingMailLinesId !== null}
      />

      {/* 전체 받기 해제 확인 (전체 받기 → 개별 라인 선택) */}
      <ConfirmModal
        isOpen={mailLineAllOffTarget !== null}
        onClose={() => setMailLineAllOffTarget(null)}
        onConfirm={handleConfirmMailLineAllOff}
        title={t('permission.mail_line_all_off_title')}
        message={t('permission.mail_line_all_off_confirm', { line: mailLineAllOffTarget?.line ?? '' })}
        confirmLabel={t('permission.mail_line_all_off_yes')}
        loading={savingMailLinesId !== null}
      />

      {/* VOC 메일 수신 해제 확인 */}
      <ConfirmModal
        isOpen={vocMailOffTarget !== null}
        onClose={() => setVocMailOffTarget(null)}
        onConfirm={handleConfirmVocMailOff}
        title={t('permission.voc_mail_off_title')}
        message={t('permission.voc_mail_off_confirm')}
        confirmLabel={t('permission.voc_mail_off_yes')}
        danger
        loading={savingVocMailId !== null}
      />

      {/* '상신 받기' 메일 수신 해제 확인 */}
      <ConfirmModal
        isOpen={submitMailOffTarget !== null}
        onClose={() => setSubmitMailOffTarget(null)}
        onConfirm={handleConfirmSubmitMailOff}
        title={t('permission.submit_mail_off_title')}
        message={t('permission.submit_mail_off_confirm')}
        confirmLabel={t('permission.submit_mail_off_yes')}
        danger
        loading={savingSubmitMailId !== null}
      />

      {/* Add User Modal */}
      <Modal
        isOpen={formOpen}
        onClose={() => setFormOpen(false)}
        title={`${t('permission.add_user')} — ${t(`permission.role_${addTargetRole}`)}`}
        size="md"
        style={{ minHeight: 240 }}
        footer={
          <>
            <button className="btn btn-secondary" onClick={() => setFormOpen(false)} disabled={submitting}>
              {t('common.cancel')}
            </button>
            <button className="btn btn-primary" onClick={handleSubmit} disabled={submitting}>
              {submitting ? t('common.loading') : t('permission.add_user')}
            </button>
          </>
        }
      >
        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16, paddingBottom: 120 }}>
          <div className="form-group">
            <label className="form-label">{t('permission.add_target_role')}</label>
            {isMaster ? (
              <select
                className="form-control"
                value={formRole}
                onChange={(e) => setFormRole(e.target.value as UserRole)}
              >
                {ADD_ROLES.map((r) => (
                  <option key={r} value={r}>{t(`permission.role_${r}`)}</option>
                ))}
              </select>
            ) : (
              <p style={{ margin: 0, fontSize: 14 }}>
                <strong>{t(`permission.role_${addTargetRole}`)}</strong>
                <span style={{ color: '#718096', marginLeft: 8, fontSize: 13 }}>{t('permission.add_target_own')}</span>
              </p>
            )}
          </div>
          <div className="form-group">
            <label className="form-label">{t('permission.select_user')} <span className="required">*</span></label>

            <div ref={searchContainerRef} style={{ position: 'relative' }}>
              <input
                type="text"
                className="form-control"
                value={userSearchQuery}
                placeholder={t('permission.select_user_placeholder')}
                autoComplete="off"
                onChange={(e) => {
                  setUserSearchQuery(e.target.value);
                  setSearchDropdownOpen(true);
                }}
                onFocus={() => setSearchDropdownOpen(true)}
              />
              {searchDropdownOpen && (
                <ul
                  style={{
                    position: 'absolute',
                    top: '100%',
                    left: 0,
                    right: 0,
                    zIndex: 9999,
                    background: 'var(--bg-modal, #fff)',
                    border: '1px solid var(--color-border, #e2e8f0)',
                    borderRadius: 4,
                    boxShadow: '0 4px 12px rgba(0,0,0,0.12)',
                    margin: 0,
                    padding: 0,
                    listStyle: 'none',
                    maxHeight: 220,
                    overflowY: 'auto',
                  }}
                >
                  {filteredUsers.length === 0 ? (
                    <li style={{ padding: '10px 12px', color: '#999', fontSize: 13 }}>
                      {t('permission.no_users_for_assignment')}
                    </li>
                  ) : filteredUsers.map((user) => (
                    <li
                      key={user.id}
                      onMouseDown={(e) => { e.preventDefault(); handleSelectUser(user); }}
                      style={{ padding: '8px 12px', cursor: 'pointer', fontSize: '0.9rem' }}
                      onMouseEnter={(e) => { (e.currentTarget as HTMLLIElement).style.background = 'var(--bg-secondary, #f7fafc)'; }}
                      onMouseLeave={(e) => { (e.currentTarget as HTMLLIElement).style.background = 'transparent'; }}
                    >
                      <span style={{ fontWeight: 600 }}>{user.display_name}</span>
                      <span style={{ color: '#718096', marginLeft: 8, fontSize: 12 }}>
                        {user.username} · {user.email} · {user.department || t('permission.no_department')}
                        {user.current_role && (
                          <span style={{ marginLeft: 6, color: '#3182ce', fontWeight: 500 }}>
                            ({t(`permission.role_${user.current_role}`)})
                          </span>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {usersForAssignment.length === 0 && (
              <p style={{ fontSize: 13, color: '#718096', marginTop: 8 }}>
                {t('permission.no_users_for_assignment')}
              </p>
            )}

            {selectedUsers.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                {selectedUsers.map((user) => (
                  <span
                    key={user.id}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      background: '#e3f2fd',
                      padding: '3px 8px',
                      borderRadius: 3,
                      fontSize: 13,
                    }}
                  >
                    <strong>{user.display_name}</strong>
                    <span style={{ color: '#718096', marginLeft: 4, fontSize: 12 }}>
                      {user.username} · {user.department || t('permission.no_department')}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRemoveUser(user.id)}
                      style={{
                        marginLeft: 6,
                        border: 'none',
                        background: 'none',
                        cursor: 'pointer',
                        color: '#666',
                        padding: 0,
                        fontSize: 12,
                        lineHeight: 1,
                      }}
                    >
                      ✕
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        </form>
      </Modal>

      {/* Create Group Modal */}
      <CreateGroupModal
        isOpen={createGroupOpen}
        onClose={() => setCreateGroupOpen(false)}
        currentRole={activeTab}
        currentLoginid={currentUser.username}
        onCreated={group => {
          setGroups(prev => [...prev, group]);
          setActiveGroupId(group.id);
        }}
      />
    </div>
  );
}

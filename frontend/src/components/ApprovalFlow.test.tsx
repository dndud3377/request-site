/**
 * claude 수정 (2026-12-28): TE_P·TE_Q 는 P·Q 두 단계를 함께 담당한다 — 검토중 선점·취소·합의·검토자 지정 판정.
 */
import { canUserAgree, canUserAssign, canUserClaim, canUserPickReviewers, canUserUnclaim, roleHandlesAgent } from './ApprovalFlow';
import { AgentType, ApprovalStepFrontend, UserRole } from '../types';

const step = (agent: AgentType, assignee?: string): ApprovalStepFrontend => ({
  id: 1, agent, action: 'pending', acted_at: null, round: 1, assignee_loginid: assignee,
});
const user = (role: UserRole, username = 'me') => ({ role, username });

describe('P·Q 단계 권한', () => {
  const cases: [UserRole, AgentType][] = [['TE_P', 'P'], ['TE_P', 'Q'], ['TE_Q', 'P'], ['TE_Q', 'Q']];

  it.each(cases)('%s 는 %s 단계를 선점하고, 팀원이 선점한 단계도 합의할 수 있다', (role, agent) => {
    expect(canUserClaim(user(role), step(agent))).toBe(true);
    expect(canUserAssign(user(role), step(agent))).toBe(false);
    expect(canUserAgree(user(role), step(agent))).toBe(false);
    expect(canUserAgree(user(role), step(agent, 'other'))).toBe(true);
  });

  it('선점한 본인만 취소·검토자 지정을 할 수 있다', () => {
    expect(canUserUnclaim(user('TE_Q'), step('Q', 'me'))).toBe(true);
    expect(canUserUnclaim(user('TE_Q'), step('Q', 'other'))).toBe(false);
    expect(canUserPickReviewers(user('TE_P'), step('Q', 'me'))).toBe(true);
    expect(canUserPickReviewers(user('TE_P'), step('Q', 'other'))).toBe(false);
  });

  it('다른 팀은 Q 를 처리할 수 없고, Q 검토자(QV)는 지정된 본인만 합의한다', () => {
    (['TE_R', 'TE_J', 'TE_O', 'TE_E', 'PL'] as UserRole[]).forEach((role) => {
      expect(roleHandlesAgent(role, 'Q')).toBe(false);
      expect(canUserClaim(user(role), step('Q'))).toBe(false);
      expect(canUserAgree(user(role), step('Q', 'other'))).toBe(false);
    });
    expect(canUserAgree(user('TE_Q'), step('QV', 'me'))).toBe(true);
    expect(canUserAgree(user('TE_Q'), step('QV', 'other'))).toBe(false);
  });
});

# claude 수정 (2026-12-01): 후결자 분리 — 기존 RA 중 고정 후결자가 아닌 단계(추가 후결자)를 PA(제품 후결자)로 옮긴다
"""후결자 분리 데이터 마이그레이션.

예전에는 고정 후결자(settings.POST_APPROVER_LOGINID, RFG 팀)와 작성자가 지정한 추가 후결자(PL)가
모두 agent='RA' 였다. 이제 RA 는 R 후결자(고정) 전용이고 추가 후결자는 PA(제품 후결자)다.

판정 기준: 실행 시점의 POST_APPROVER_LOGINID (고정 후결자가 바뀐 적이 없다 — 사용자 확인 2026-12-01).
- ApprovalStep: agent='RA' 이고 담당자 loginid 가 고정이 아니면 PA. 담당자가 비어 있는(탈퇴 등 SET_NULL)
  단계는 누구였는지 알 수 없어 RA 로 둔다.
- RejectionSnapshot.rejected_agent: 'RA' 이고 반려자 loginid 가 고정이 아니면 PA.
- Rejection/WithdrawSnapshot.approval_steps(JSON 텍스트): agent='RA' 이고 assignee_loginid 가 있고 고정이 아니면 PA.
- WithdrawRequest.confirmed_by / WithdrawSnapshot.confirmations: step_id 로 위에서 바뀐 단계를 찾아 agent 를 맞춘다.
POST_APPROVER_LOGINID 가 비어 있으면(개발·운영은 비면 기동하지 않으므로 테스트 DB 뿐) 아무것도 바꾸지 않는다.
되돌리기는 PA 를 모두 RA 로 되돌린다.
"""
import json

from django.conf import settings
from django.db import migrations

RA = 'RA'
PA = 'PA'


def _fixed_loginid():
    return (getattr(settings, 'POST_APPROVER_LOGINID', '') or '').strip()


def _convert_steps_json(text, fixed_lid, src, dst):
    """결재 단계 JSON 텍스트에서 src→dst 로 바꿀 단계를 바꾼다. (새 텍스트, 바뀐 step id 집합) 반환."""
    if not text:
        return text, set()
    try:
        steps = json.loads(text)
    except (TypeError, ValueError):
        return text, set()
    if not isinstance(steps, list):
        return text, set()
    changed = set()
    for s in steps:
        if not isinstance(s, dict) or s.get('agent') != src:
            continue
        lid = (s.get('assignee_loginid') or '').strip()
        if src == RA and (not lid or lid == fixed_lid):
            continue
        s['agent'] = dst
        changed.add(s.get('id'))
    if not changed:
        return text, set()
    return json.dumps(steps, ensure_ascii=False), changed


def _convert_confirmations(entries, changed_ids, dst):
    """확인 기록 리스트에서 바뀐 step id 의 agent 를 dst 로 맞춘다. 바뀌었으면 새 리스트, 아니면 None."""
    if not isinstance(entries, list) or not changed_ids:
        return None
    touched = False
    out = []
    for e in entries:
        if isinstance(e, dict) and e.get('step_id') in changed_ids and e.get('agent') != dst:
            e = dict(e, agent=dst)
            touched = True
        out.append(e)
    return out if touched else None


def _run(apps, src, dst):
    fixed_lid = _fixed_loginid()
    if not fixed_lid:
        return
    ApprovalStep = apps.get_model('api', 'ApprovalStep')
    RejectionSnapshot = apps.get_model('api', 'RejectionSnapshot')
    WithdrawSnapshot = apps.get_model('api', 'WithdrawSnapshot')
    WithdrawRequest = apps.get_model('api', 'WithdrawRequest')

    step_qs = ApprovalStep.objects.filter(agent=src)
    if src == RA:
        step_qs = step_qs.filter(assignee__isnull=False).exclude(assignee__loginid=fixed_lid)
    changed_step_ids = set(step_qs.values_list('id', flat=True))
    ApprovalStep.objects.filter(id__in=changed_step_ids).update(agent=dst)

    rej_qs = RejectionSnapshot.objects.filter(rejected_agent=src)
    if src == RA:
        rej_qs = rej_qs.exclude(rejected_by_loginid=fixed_lid)
    rej_qs.update(rejected_agent=dst)

    for snap in RejectionSnapshot.objects.filter(approval_steps__contains=f'"{src}"'):
        text, changed = _convert_steps_json(snap.approval_steps, fixed_lid, src, dst)
        if changed:
            snap.approval_steps = text
            snap.save(update_fields=['approval_steps'])

    for snap in WithdrawSnapshot.objects.filter(approval_steps__contains=f'"{src}"'):
        text, changed = _convert_steps_json(snap.approval_steps, fixed_lid, src, dst)
        if not changed:
            continue
        snap.approval_steps = text
        update_fields = ['approval_steps']
        confirmations = _convert_confirmations(snap.confirmations, changed, dst)
        if confirmations is not None:
            snap.confirmations = confirmations
            update_fields.append('confirmations')
        snap.save(update_fields=update_fields)

    if changed_step_ids:
        for wr in WithdrawRequest.objects.all():
            confirmed_by = _convert_confirmations(wr.confirmed_by, changed_step_ids, dst)
            if confirmed_by is not None:
                wr.confirmed_by = confirmed_by
                wr.save(update_fields=['confirmed_by'])


def forwards(apps, schema_editor):
    _run(apps, RA, PA)


def backwards(apps, schema_editor):
    _run(apps, PA, RA)


class Migration(migrations.Migration):

    dependencies = [
        ("api", "0070_approvalstep_agent_pa"),
    ]

    operations = [
        migrations.RunPython(forwards, backwards),
    ]

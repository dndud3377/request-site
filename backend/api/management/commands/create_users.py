"""
사용자 시드 데이터 생성 커맨드
프론트엔드 AuthContext.tsx 의 MOCK_USERS 와 동일한 사용자 생성
(해외 제품 담당자 PL_GL 2명 포함 — 국내/해외 분리 동작 확인용)

Usage:
    python manage.py create_users
"""
from django.core.management.base import BaseCommand
from django.contrib.auth import get_user_model

USERS = [
  {'loginid': 'pl_user',   'name': 'RM',    'role': 'PL',     'deptname': 'PA1',      'mail': 'pl.user@company.com'},
  {'loginid': 'pl_user2',  'name': '진',    'role': 'PL',     'deptname': 'PA2',      'mail': 'pl.user@company.com'},
  {'loginid': 'pl_user3',  'name': '슈가',  'role': 'PL',     'deptname': 'PA3',      'mail': 'pl.user@company.com'},
  {'loginid': 'pl_user4',  'name': '제이홉','role': 'PL',     'deptname': 'PA4',      'mail': 'pl.user@company.com'},
  {'loginid': 'pl_user5',  'name': '지민',  'role': 'PL',     'deptname': 'YE',       'mail': 'pl.user@company.com'},
  {'loginid': 'pl_user6',  'name': '뷔',    'role': 'PL',     'deptname': 'sensorPA', 'mail': 'pl.user@company.com'},
  {'loginid': 'pl_gl1',    'name': '해외RM','role': 'PL_GL',  'deptname': 'GLOBAL PA1','mail': 'pl.gl1@company.com'},
  {'loginid': 'pl_gl2',    'name': '해외진','role': 'PL_GL',  'deptname': 'GLOBAL PA2','mail': 'pl.gl2@company.com'},
  {'loginid': 'pl_gl3',    'name': '해외슈가','role': 'PL_GL','deptname': 'GLOBAL PA3','mail': 'pl.gl3@company.com'},
  {'loginid': 'pl_gl4',    'name': '해외제이홉','role': 'PL_GL','deptname': 'GLOBAL PA4','mail': 'pl.gl4@company.com'},
  {'loginid': 'pl_gl5',    'name': '해외지민','role': 'PL_GL', 'deptname': 'GLOBAL YE', 'mail': 'pl.gl5@company.com'},
  {'loginid': 'agent_r1',  'name': '정국',  'role': 'TE_R',   'deptname': 'RFG',      'mail': 'agent.r1@company.com'},
  {'loginid': 'agent_r2',  'name': '손흥민','role': 'TE_R',   'deptname': 'RFG',      'mail': 'agent.r2@company.com'},
  {'loginid': 'agent_r3',  'name': '박지성','role': 'TE_R',   'deptname': 'RFG',      'mail': 'agent.r3@company.com'},
  {'loginid': 'agent_p1',  'name': '원이',  'role': 'TE_P',   'deptname': 'PHPSI',    'mail': 'agent.p1@company.com'},
  {'loginid': 'agent_p2',  'name': '미나미','role': 'TE_P',   'deptname': 'PHPSI',    'mail': 'agent.p2@company.com'},
  {'loginid': 'agent_p3',  'name': '제나',  'role': 'TE_P',   'deptname': 'PHPSI',    'mail': 'agent.p3@company.com'},
  # claude 수정 (2026-12-28): TE_Q 개발용 계정 추가
  {'loginid': 'agent_q1',  'name': '카리나','role': 'TE_Q',   'deptname': 'PHPSI',    'mail': 'agent.q1@company.com'},
  {'loginid': 'agent_q2',  'name': '윈터',  'role': 'TE_Q',   'deptname': 'PHPSI',    'mail': 'agent.q2@company.com'},
  {'loginid': 'agent_q3',  'name': '닝닝',  'role': 'TE_Q',   'deptname': 'PHPSI',    'mail': 'agent.q3@company.com'},
  {'loginid': 'agent_j1',  'name': '차범근','role': 'TE_J',   'deptname': 'JOB',      'mail': 'agent.j1@company.com'},
  {'loginid': 'agent_j2',  'name': '제니',  'role': 'TE_J',   'deptname': 'JOB',      'mail': 'agent.j2@company.com'},
  {'loginid': 'agent_j3',  'name': '지수',  'role': 'TE_J',   'deptname': 'JOB',      'mail': 'agent.j3@company.com'},
  {'loginid': 'agent_o1',  'name': '로제',  'role': 'TE_O',   'deptname': 'OVL',      'mail': 'agent.o1@company.com'},
  {'loginid': 'agent_o2',  'name': '리사',  'role': 'TE_O',   'deptname': 'OVL',      'mail': 'agent.o2@company.com'},
  {'loginid': 'agent_o3',  'name': '민지',  'role': 'TE_O',   'deptname': 'OVL',      'mail': 'agent.o3@company.com'},
  {'loginid': 'agent_e1',  'name': '하니',  'role': 'TE_E',   'deptname': 'EUV',      'mail': 'agent.e1@company.com'},
  {'loginid': 'agent_e2',  'name': '해린',  'role': 'TE_E',   'deptname': 'EUV',      'mail': 'agent.e2@company.com'},
  {'loginid': 'agent_e3',  'name': '혜인',  'role': 'TE_E',   'deptname': 'EUV',      'mail': 'agent.e3@company.com'},
  {'loginid': 'master',    'name': '다니엘','role': 'MASTER',  'deptname': '관리팀',   'mail': 'master@company.com'},
]

PASSWORD = 'pass1234'


class Command(BaseCommand):
    help = '프론트엔드 MOCK_USERS와 동일한 사용자를 생성합니다.'

    def handle(self, *args, **options):
        User = get_user_model()
        created = 0
        updated = 0

        for u in USERS:
            user, is_new = User.objects.get_or_create(loginid=u['loginid'])
            user.mail = u['mail']
            user.set_password(PASSWORD)
            user.role = u['role']
            user.deptname = u['deptname']
            user.username = u['name']
            user.save()

            if is_new:
                created += 1
                self.stdout.write(self.style.SUCCESS(f"  생성: {u['loginid']} ({u['name']}, {u['role']})"))
            else:
                updated += 1
                self.stdout.write(f"  업데이트: {u['loginid']} ({u['name']}, {u['role']})")

        self.stdout.write(
            self.style.SUCCESS(f'\n완료: {created}명 생성, {updated}명 업데이트 (비밀번호: {PASSWORD})')
        )

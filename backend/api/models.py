"""
⚠️ MASKING 처리된 파일

이 파일에 포함된 비즈니스 용어는 {{ko.json}} 키로 마스킹되어 있습니다.
원래 용어를 확인하려면 다음 파일을 참조하세요:
- frontend/src/locales/ko.json
"""
import json
from decimal import Decimal, InvalidOperation
from django.conf import settings
from django.db import models
from django.core.validators import RegexValidator
from django.contrib.auth import get_user_model
from django.contrib.auth.models import AbstractBaseUser, BaseUserManager


class UserProfileManager(BaseUserManager):
    def create_user(self, loginid, password=None, **extra_fields):
        if not loginid:
            raise ValueError('loginid는 필수입니다.')
        user = self.model(loginid=loginid, **extra_fields)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_superuser(self, loginid, password=None, **extra_fields):
        return self.create_user(loginid, password, **extra_fields)


class UserProfile(AbstractBaseUser):
    # claude 수정 (2026-12-28): TE_Q 권한 추가 — 권한은 TE_P 와 모두 같다(사용자 결정)
    ROLE_CHOICES = [
        ('NONE', 'NONE'), ('PL', 'PL'), ('PL_GL', 'PL_GL'), ('TE_R', 'TE_R'), ('TE_P', 'TE_P'), ('TE_Q', 'TE_Q'),
        ('TE_J', 'TE_J'), ('TE_O', 'TE_O'), ('TE_E', 'TE_E'), ('MASTER', 'MASTER'),
    ]

    # claude 수정 (2026-12-28): P팀 = TE_P + TE_Q. 같은 팀이고 검증 목적만 달라, 둘 다 P·Q 단계를 모두 처리한다
    P_TEAM_ROLES = ('TE_P', 'TE_Q')

    # ===== 국내/해외 제품 담당자 =====
    # 'PL_GL'(해외 제품 담당자)은 PL 과 **권한은 동일**하고 조회 범위만 다르다 —
    # 해외 의뢰서(RequestDocument.is_overseas)와 본인이 올린 문서만 본다
    # (RequestDocumentViewSet.get_queryset). 국내 PL·TE_*·MASTER 의 조회 범위는
    # 종전 그대로라 **격리는 단방향**이다(국내 → 해외 문서 조회 가능, 해외 → 국내 불가).
    # 문서가 어느 지역인지는 의뢰자의 역할로 판정하며, 최초 상신 시점에 문서에 고정한다.
    DOMESTIC_PL_ROLE = 'PL'
    OVERSEAS_PL_ROLE = 'PL_GL'
    # 제품 담당자 계열 역할 전체 — 지정 PL·영업합의자(SA)·후결자(RA) 후보가 되는 역할이다.
    PL_ROLES = (DOMESTIC_PL_ROLE, OVERSEAS_PL_ROLE)

    @classmethod
    def pl_role_for(cls, is_overseas):
        """해당 지역의 의뢰서에서 결재선 후보가 될 수 있는 제품 담당자 역할."""
        return cls.OVERSEAS_PL_ROLE if is_overseas else cls.DOMESTIC_PL_ROLE

    # 라인별 메일 수신 설정(mail_lines)을 적용받는 역할. PL·NONE 은 설정 대상이 아니며
    # 라인과 무관하게 기존대로 메일을 받는다(권한 관리 화면에서도 칸을 그리지 않는다).
    MAIL_LINE_FILTER_ROLES = ('TE_R', 'TE_P', 'TE_Q', 'TE_J', 'TE_O', 'TE_E', 'MASTER')
    loginid  = models.CharField(max_length=150, unique=True, verbose_name='로그인 ID')
    mail     = models.EmailField(blank=True, default='', verbose_name='이메일')
    username = models.CharField(max_length=150, blank=True, default='', verbose_name='표시 이름')
    deptname = models.CharField(max_length=200, blank=True, default='', verbose_name='부서명')
    role     = models.CharField(max_length=10, choices=ROLE_CHOICES, default='NONE', verbose_name='역할')
    # 역할이 마지막으로 배정된 시각(권한 관리에서 '최근 추가순' 정렬용). NONE→역할 배정 시 갱신.
    role_assigned_at = models.DateTimeField(null=True, blank=True, verbose_name='역할 배정 시각')
    # 권한 관리 '이메일 설정'의 '전체 받기' — 켜져 있으면 라인 구분 없이 모든 의뢰서 메일을 받는다.
    # 기본값이자 신규 사용자의 시작 상태다. 이 값이 True 인 동안 mail_lines 는 쓰이지 않는다.
    receive_all_mail = models.BooleanField(default=True, verbose_name='메일 전체 받기')
    # 전체 받기를 껐을 때 메일을 받을 라인 목록.
    # 의뢰서의 detail.line 이 여기 없으면 그 사람에게는 메일을 보내지 않는다(mailer._filter_by_mail_lines).
    # ⚠️ 전체 받기가 꺼진 상태의 빈 집합은 '본인이 전부 껐다 = 메일 0통'을 뜻한다.
    mail_lines = models.ManyToManyField(
        'Line', blank=True, related_name='subscribers', verbose_name='메일 수신 라인'
    )
    # claude 수정 (2026-11-20): VOC 메일 수신 여부 — MASTER 는 VOC 등록 알림, AGENT 팀원(TE_R/P/Q/J/O/E)은
    # 같은 팀원이 쓴 VOC 의 등록·답글 '팀 발송'에 적용된다(mailer._voc_team_emails). 본인이 답글을 단 VOC 의
    # 답글 알림은 이 값과 무관하게 받는다. 라인 설정(mail_lines)과 별개(권한 관리 '이메일 설정' 컬럼의 VOC 토글).
    receive_voc_mail = models.BooleanField(default=True, verbose_name='VOC 메일 수신')
    # 의뢰서 상신·재상신 시 통보처와 동일한 메일(notify_submitted)을 받을지 여부. TE_P·TE_Q 만
    # 의미가 있으며, 전체 받기/라인 설정(mail_lines)과 별개로 켜고 끈다(권한 관리 '이메일
    # 설정' 컬럼의 '상신 받기' 토글, 2026-08 신설). 신규 opt-in 기능이라 기본값은 False.
    receive_submit_mail = models.BooleanField(default=False, verbose_name='상신 메일 수신')
    # password, last_login → AbstractBaseUser 자동 포함

    USERNAME_FIELD = 'loginid'
    REQUIRED_FIELDS = []
    objects = UserProfileManager()

    class Meta:
        verbose_name = '사용자'
        verbose_name_plural = '사용자 목록'

    def __str__(self):
        return f"{self.loginid} ({self.username})"

    def uses_mail_line_filter(self):
        """이 사용자의 메일에 라인 수신 설정을 적용해야 하는가."""
        return self.role in self.MAIL_LINE_FILTER_ROLES


User = get_user_model()


class RequestDocument(models.Model):
    """의뢰서 모델 - 프론트엔드 RequestDocument 타입과 1:1 매핑"""

    STATUS_CHOICES = [
        ('draft', '임시저장'),
        ('submitted', '상신됨'),
        ('under_review', '검토중'),
        ('pause', '중단'),
        ('approved', '승인됨'),
        ('rejected', '반려됨'),
    ]

    # 요청 목적 'Only MAP' 값 (결재 경로를 R 단계까지만 진행)
    ONLY_MAP_PURPOSE = 'Only MAP'

    # 요청 목적 'MAP 삭제' 값 (PL 합의 후 P·R·J·O 를 병렬로 진행)
    # 프론트엔드 `RequestPage/constants.ts` 의 MAP_DELETE_EDIT_PURPOSE 와 같은 값이어야 한다.
    # (2026-08) '수정'이 빠지면서 저장값이 예전 'MAP 삭제/수정' 에서 'MAP 삭제' 로 바뀌었다.
    MAP_DELETE_EDIT_PURPOSE = 'MAP 삭제'

    # 요청 목적 'ADI CD 변경' 값 (PL 검토 후 R·O 없이 P·J 만 병렬로 진행).
    # 프론트엔드 `RequestPage/constants.ts` 의 ADI_CD_CHANGE_PURPOSE 와 같은 값이어야 한다.
    # (2026-08) 기타 목적이었다가 단독 요청 목적으로 승격됐다.
    ADI_CD_CHANGE_PURPOSE = 'ADI CD 변경'

    # 기타 목적 '연구소 제품' — C가문과 마찬가지로 상신 시 후결자 지정이 필수다.
    OTHER_PURPOSE_LAB = '연구소 제품'

    # 예외 구역(ea_change/ea_value) — 기본값은 C가문 여부로 갈린다(일반 300 / C가문 500).
    # 프론트엔드 `RequestPage/constants.ts` 의 EA_* 상수와 같은 값이어야 한다.
    EA_HAS_CHANGE = '변경 있음'
    EA_DEFAULT_NORMAL = '300'
    EA_DEFAULT_PRODC = '500'

    # 기타 목적 'Overlay만 변경' — 이것 **하나만** 선택되면 결재 경로에서 J 단계를 뺀다.
    # 프론트엔드 `RequestPage/constants.ts` 의 OPTION_OTHER_PURPOSE 항목과 같은 값이어야 한다.
    # claude 수정 (2026-10-15): 'Overlay 변경' → 'Overlay만 변경' 저장값 변경 — 기존 문서의 구 값도 같은 항목으로 인정한다
    OTHER_PURPOSE_OVERLAY = 'Overlay만 변경'
    OTHER_PURPOSE_OVERLAY_LEGACY = 'Overlay 변경'
    OTHER_PURPOSE_OVERLAY_VALUES = (OTHER_PURPOSE_OVERLAY, OTHER_PURPOSE_OVERLAY_LEGACY)
    # claude 수정 (2026-12-07): 'Overlay만 변경' 단독이라도 R 을 빼는 것은 기존 MAP 을 그대로 쓰는 EXISTING 일 때만이다
    # MAP 목적(detail.map_type) 'EXISTING' — 프론트엔드 `RequestPage/constants.ts` 의 MAP_TYPE_EXISTING 과 같은 값이어야 한다.
    MAP_TYPE_EXISTING = 'EXISTING'

    # J-layer 행의 pp 에 이 키워드가 있으면 E(MASK) 단계가 결재 경로에 포함된다(대소문자 무관).
    # 프론트엔드 `RequestPage/constants.ts` 의 VALIDATION_KEYWORD 와 같은 값이어야 한다.
    VALIDATION_KEYWORD = 'plel'

    title = models.CharField(max_length=600, verbose_name='의뢰서 제목')
    requester = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True,
        related_name='requests', verbose_name='의뢰자'
    )
    requester_name = models.CharField(max_length=100, verbose_name='의뢰자 이름')
    requester_email = models.EmailField(verbose_name='의뢰자 이메일')
    requester_department = models.CharField(max_length=100, verbose_name='부서')
    product_name = models.CharField(max_length=200, verbose_name='{{request.partid_selection}}')
    reference_materials = models.TextField(blank=True, verbose_name='참고 자료')
    # 상세 폼 데이터를 JSON 문자열로 저장 (detail.e_lps 등 포함)
    additional_notes = models.TextField(blank=True, verbose_name='추가 정보(JSON)')

    status = models.CharField(
        max_length=20, choices=STATUS_CHOICES, default='draft', verbose_name='상태'
    )
    production_date = models.DateField(null=True, blank=True, verbose_name='실제 생산 진행 날짜')
    # POP3 로 수신하는 '[Smart] ... 완료 알림' 메일 제목에 이 문서의 product_name 이 포함된 적이
    # 있으면 True. 한 번 True 가 되면 scheduler.check_map_completion_mail() 은 이 문서를 다시
    # 확인하지 않는다(docs/MAP_COMPLETION_MAIL.md 참고).
    mail_completion_matched = models.BooleanField(default=False, verbose_name='완료 메일 매칭 여부')
    designated_pl = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True,
        related_name='designated_reviews', verbose_name='지정 PL'
    )
    designated_pl_name = models.CharField(max_length=100, blank=True, verbose_name='지정 PL 이름')
    # 임시저장(draft) 공유 대상 그룹. 작성자가 자기가 속한 그룹 중 **하나**를 지정한다.
    # null 이면 아무에게도 공유하지 않는다(작성자 본인과 MASTER 만 조회 가능).
    # 그룹이 삭제되면 SET_NULL 로 공유가 끊기고 문서 자체는 남는다.
    shared_group = models.ForeignKey(
        'UserGroup', on_delete=models.SET_NULL, null=True, blank=True,
        related_name='shared_documents', verbose_name='임시저장 공유 그룹'
    )
    # 해외 의뢰서 여부 — 의뢰자가 해외 제품 담당자(UserProfile.OVERSEAS_PL_ROLE)인가.
    # 작성 시 작성자 역할로 잠정 기록하고 **최초 상신(submit) 시점에 의뢰자 역할로 확정**한다.
    # 확정 후에는 재상신·역할 변경으로도 바뀌지 않는다(문서의 소속 지역이 도중에 넘어가면
    # 결재선에 이미 배정된 담당자가 문서를 못 보게 되기 때문). 해외 제품 담당자는 이 값이
    # True 인 문서와 본인이 올린 문서만 조회할 수 있다 — RequestDocumentViewSet.get_queryset.
    is_overseas = models.BooleanField(default=False, verbose_name='해외 의뢰서 여부')
    created_at = models.DateTimeField(auto_now_add=True, verbose_name='생성일')
    updated_at = models.DateTimeField(auto_now=True, verbose_name='수정일')
    submitted_at = models.DateTimeField(null=True, blank=True, verbose_name='상신일')
    # 재상신 시 2구역(R)을 생략해야 할 회차 번호(1회용 플래그). `resubmit()`이 조건 성립 시
    # 새 회차 번호를 기록하고, PL 전원 합의 시점(`_open_stage_after_pl`)에 그 회차와 일치하면
    # R을 만들지 않고 바로 3구역을 생성한 뒤 소진(None)한다. 평소엔 항상 null.
    r_skip_round = models.PositiveIntegerField(null=True, blank=True, verbose_name='R 생략 회차')
    # 영업/기술지원 합의자(SA)를 지정하지 않은 사유의 회차별 기록 — `{"1": "사유", "3": "사유"}`.
    # 키는 회차 번호(문자열). 상신 계열 액션(submit/resubmit/requester_resubmit)이 새 회차를 만들 때
    # 서버가 `requires_sales_agreer()` 이고 합의자가 0명인 경우에만 기록한다(그 외 회차는 키가 없다).
    # additional_notes 에는 최신 회차 값 하나만 남아 지난 회차 사유를 읽을 수 없어 따로 둔다.
    sales_agreer_none_reasons = models.JSONField(default=dict, blank=True, verbose_name='합의자 미지정 사유(회차별)')
    # claude 수정 (2026-12-07): 상세 '공정' 탭 '적용된 Map Option' 회차별 기록 — 3구역이 열릴 때 applied_map_option.capture_snapshot 이 한 번 쓴다.
    # (MAP 목적 detail.map_type 과 헷갈리지 않게 'Map Type' 에서 이름을 바꿨다)
    # `{"1": {"status": "matched"|"no_entry", "aaa5": "...", "options": [3, 5], "partid": "...", "captured_at": "ISO"}}`
    # null=True: blue/green 배포 중 이 컬럼을 모르는 이전 코드의 INSERT 가 깨지지 않게 한다(docs/DEPLOY.md §5). 읽을 때 None 은 {} 로 본다.
    applied_map_option_snapshots = models.JSONField(default=dict, null=True, blank=True, verbose_name='적용된 Map Option 기록(회차별)')

    # J-layer/O-layer 자동 채움 값이 마스터 DB(PhotoStepS*)와 달라졌는지 여부 — `layer_drift.py`가
    # 스케줄러 동기화(sync_rtdb_options, 10분 주기) 직후 결재 진행중 문서 전체를 다시 계산해 갱신한다.
    # 재상신 시(submit/resubmit/requester_resubmit/peer_submit)에는 무조건 초기화된다(docs/REQUEST.md 참고).
    layer_drift_detected = models.BooleanField(default=False, verbose_name='레이어 정보 변경 감지 여부')
    layer_drift_detail = models.TextField(blank=True, verbose_name='레이어 정보 변경 상세(JSON)')
    layer_drift_checked_at = models.DateTimeField(null=True, blank=True, verbose_name='레이어 정보 변경 감지 확인 시각')
    # XXXXXX(CD, eqptype 임시값) 전용 — 요청서에 사용자가 편집하는 표가 없어 "저장값"이 없으므로,
    # 상신 계열 액션 시점의 마스터 DB 값을 여기 스냅샷으로 캡처해 저장값 대용으로 쓴다
    # (`layer_drift.capture_extra_layer_snapshot`/`reset_document_drift` 참고).
    extra_layer_snapshot = models.TextField(blank=True, verbose_name='XXXXXX 레이어 상신 시점 스냅샷(JSON)')
    # claude 수정 (2026-12-28): XXXXXX '정규' 탭 — J-ayer 행과 XXXXXX 행의 매칭(P팀 선택값 + P 단계 완료 시 확정 결과). 형식은 extra_match.py.
    # null=True: blue/green 배포 중 이 컬럼을 모르는 이전 코드의 INSERT 가 깨지지 않게 한다(docs/DEPLOY.md §5). 읽을 때 None 은 {} 로 본다.
    extra_layer_match = models.JSONField(default=dict, null=True, blank=True, verbose_name='XXXXXX-J-ayer 매칭')

    class Meta:
        verbose_name = '의뢰서'
        verbose_name_plural = '의뢰서 목록'
        ordering = ['-created_at']

    def __str__(self):
        return f"[{self.status}] {self.title}"

    @staticmethod
    def overseas_by_role(user):
        """이 사용자가 올리는 의뢰서가 해외 의뢰서인가 — 역할 하나로만 판정한다.

        사용자가 없으면(비인증 개발 모드 등) 국내로 본다.
        """
        return getattr(user, 'role', '') == UserProfile.OVERSEAS_PL_ROLE

    def pl_role(self):
        """이 의뢰서의 결재선(지정 PL·SA·RA) 후보가 될 수 있는 제품 담당자 역할."""
        return UserProfile.pl_role_for(self.is_overseas)

    def get_detail(self):
        """additional_notes JSON 파싱"""
        try:
            return json.loads(self.additional_notes or '{}')
        except (json.JSONDecodeError, TypeError):
            return {}

    def is_only_map(self):
        """요청 목적이 'Only MAP' 인지 여부.

        Only MAP 의뢰서는 결재 경로를 R 단계까지만 진행하고, R 합의 시 바로 승인된다.
        request_purpose 는 additional_notes JSON 의 `detail` 하위에 저장된다.
        """
        inner_detail = self.get_detail().get('detail', {})
        return inner_detail.get('request_purpose') == self.ONLY_MAP_PURPOSE

    def is_map_delete_edit(self):
        """요청 목적이 'MAP 삭제' 인지 여부.

        이 의뢰서는 MAP 의 삭제 이유만 담으므로 결재 경로가 다르다 —
        PL 합의 직후 2구역(P·J·O, P 가 끝나면 Q)을 병렬로 만들고, 모두 합의하면 3구역(R)을 연다.
        R 합의로 최종 승인된다. E(MASK)와 후결자(RA)는 생성하지 않는다
        (고정 후결자도 붙지 않는 유일한 경로).
        """
        inner_detail = self.get_detail().get('detail', {})
        return inner_detail.get('request_purpose') == self.MAP_DELETE_EDIT_PURPOSE

    def is_adi_cd_change(self):
        """요청 목적이 'ADI CD 변경' 인지 여부.

        이 의뢰서는 ADI CD 변경전/변경후 표만 채우고 MAP 정보·J-layer·O-layer·Backbone 을
        작성하지 않으므로 결재 경로가 다르다 — PL 합의 후 R·O 없이 P·J 만 병렬로 진행하고,
        둘 다 합의하면 승인한다. E(MASK)와 후결자(RA)는 생성하지 않는다
        (Jayer 가 비어 있어 판정 키워드가 없고, other_purpose 가 비어 있어 후결자 조건도 없다).
        """
        inner_detail = self.get_detail().get('detail', {})
        return inner_detail.get('request_purpose') == self.ADI_CD_CHANGE_PURPOSE

    @staticmethod
    def adi_cd_targets_from_detail(detail):
        """ADI CD 변경 '동일 변경 적용 대상' 전체를 `[{partid_selection, process_id}]` 로 돌려준다.

        첫 대상은 위쪽 필드(detail.partid_selection / process_id)이고, 2번째부터는
        detail.adi_cd_extra_targets 에 저장돼 있다(프론트 `AdiCdTargetsPanel`·`approvalTable.ts` 와 같은 규약).
        목록 응답(detail_summary)과 결재 현황 검색(search_filters)이 같은 값을 읽도록 한 곳에 둔다.
        요청 목적이 ADI CD 변경이 아니거나 값이 모두 비어 있으면 그 행/목록은 싣지 않는다.

        detail: additional_notes JSON 의 `detail` 하위 dict (이미 꺼낸 값)
        """
        if not isinstance(detail, dict):
            return []
        if detail.get('request_purpose') != RequestDocument.ADI_CD_CHANGE_PURPOSE:
            return []
        extras = detail.get('adi_cd_extra_targets')
        rows = [detail] + [e for e in (extras if isinstance(extras, list) else []) if isinstance(e, dict)]
        targets = []
        for row in rows:
            partid = row.get('partid_selection') or ''
            process_id = row.get('process_id') or ''
            if partid or process_id:
                targets.append({'partid_selection': partid, 'process_id': process_id})
        return targets

    def is_map_type_new(self):
        """MAP 목적(detail.map_type)이 'NEW' 인지 여부.

        프론트엔드 결재현황 목록의 MAP 목적 컬럼(`approvalTable.ts` getDocDetailFields().mapType)과
        같은 값을 읽는다. 완료 메일 매칭(`scheduler.check_map_completion_mail`) 대상 판정에 쓰인다.
        """
        inner_detail = self.get_detail().get('detail', {})
        return inner_detail.get('map_type') == 'NEW'

    def requires_post_approver(self):
        """상신 시 후결자 지정이 필수인가 — C가문(only_prodc=YES) 또는 기타 목적 '연구소 제품'.

        결재 경로·후결자 생성 로직은 그대로이고 '필수 판정 조건'만 넓힌 것이다.
        프론트엔드의 requiresPostApprover 와 같은 기준이어야 한다.
        """
        inner_detail = self.get_detail().get('detail', {}) or {}
        if inner_detail.get('only_prodc') == 'Yes':
            return True
        other = inner_detail.get('other_purpose') or []
        if isinstance(other, str):
            other = [other]
        return self.OTHER_PURPOSE_LAB in other

    def _ea_value_state(self):
        """예외 구역이 '변경 있음'이고 값이 있을 때 (값이 기본값과 숫자로 같은가)를, 아니면 None 을 돌려준다.

        기본값은 일반 300 / C가문 500. `300`·`300.0`·`0300` 처럼 표기가 달라도 숫자로 같으면 같은 값이다.
        숫자로 해석할 수 없는 값은 문자열 그대로 비교한다.
        """
        inner_detail = self.get_detail().get('detail', {}) or {}
        if inner_detail.get('ea_change') != self.EA_HAS_CHANGE:
            return None
        value = str(inner_detail.get('ea_value', '') or '').strip()
        if not value:
            return None
        default = (self.EA_DEFAULT_PRODC if inner_detail.get('only_prodc') == 'Yes'
                   else self.EA_DEFAULT_NORMAL)
        try:
            return Decimal(value) == Decimal(default)
        except InvalidOperation:
            return value == default

    def is_ea_change_with_default_value(self):
        """예외 구역을 '변경 있음'으로 두고 값은 기본값(일반 300 / C가문 500)과 같게 적었는가.

        '바꿨다'고 선택했는데 값은 그대로라 읽는 사람에게 혼란을 주므로 상신할 수 없다.
        프론트엔드 `RequestPage/index.tsx` 의 validate(ea_value) 와 같은 기준이어야 한다.
        """
        return self._ea_value_state() is True

    def requires_sales_agreer(self):
        """상신 시 영업/기술지원 합의자(SA) 지정이 필수인가.

        예외 구역을 '변경 있음'으로 두고 값까지 기본값(일반 300 / C가문 500)과 다르게 바꾼
        의뢰서만 해당한다. '변경 없음'이거나 기본값 그대로면 합의 대상이 아니다
        ('변경 있음'+기본값은 `is_ea_change_with_default_value()` 로 상신 자체가 막힌다).
        프론트엔드 `RequestPage/index.tsx` 의 requiresSalesAgreer 와 같은 기준이어야 한다.
        """
        return self._ea_value_state() is False

    # claude 수정 (2026-12-01): docstring 의 'MAP 삭제' 경로 설명을 현재 구역 구성(P·J·O → R)에 맞춤
    # (2026-10-15: 저장값 변경('Overlay만 변경')에 맞춰 구 값 'Overlay 변경' 단독 문서도 계속 J 를 뺀다)
    def skip_j_stage(self):
        """결재 경로에서 J(JOB) 단계를 빼는 의뢰서인가 — 기타 목적이 'Overlay만 변경' **하나뿐**일 때.

        2026-10-15 이전 문서는 같은 항목이 'Overlay 변경'으로 저장돼 있으므로 두 값 모두 인정한다
        (OTHER_PURPOSE_OVERLAY_VALUES). 화면에서는 2026-10-15 부터 이 항목을 단독으로만 고를 수 있다.
        여러 개를 함께 골랐으면(예: Overlay 변경 + STEPSEQ 변경 — 그 이전 문서·API 직접 호출) 다른 목적의 검토가 남아 있으므로
        J 를 그대로 둔다. 적용 범위는 **일반 경로만**이다 — 'MAP 삭제' 은 J 가 2구역(P·J·O 병렬)의
        고정 구성원이라 제외하고, 'Only MAP' 은 원래부터 J 를 만들지 않아 판정 대상이 아니다.
        other_purpose 는 배열이지만 구버전 문서는 문자열일 수 있어 양쪽 모두 처리한다
        (requires_post_approver 와 같은 정규화).
        """
        if self.is_map_delete_edit():
            return False
        inner_detail = self.get_detail().get('detail', {}) or {}
        other = inner_detail.get('other_purpose') or []
        if isinstance(other, str):
            other = [other]
        return len(other) == 1 and other[0] in self.OTHER_PURPOSE_OVERLAY_VALUES

    # claude 수정 (2026-12-07): MAP 목적이 EXISTING 일 때만 R 을 뺀다 — NEW·CLONE 은 새 MAP 을 만들어야 해 R 합의가 필요하다
    def skip_r_stage(self):
        """결재 경로에서 2구역(R/RV ∥ RS)을 빼는 의뢰서인가 — 기타 목적 'Overlay만 변경' 단독
        (`skip_j_stage()`, 일반 경로만)이면서 MAP 목적(`detail.map_type`)이 **EXISTING** 일 때만 참.

        NEW·CLONE 은 새 MAP 을 만들어야 하므로 R 합의가 필요하다 — 일반 경로와 똑같이 R/RV ∥ RS 를 거친다
        (J 는 `skip_j_stage()` 로 계속 빠진다). 빈 값·알 수 없는 값도 R 을 거친다(사용자 결정, 2026-12-07).

        참이면 PL(+SA) 전원 합의 직후 R 없이 곧바로 3구역(P ∥ O ∥ [E] ∥ RA ∥ PA)을 연다
        (`RequestDocumentViewSet._open_stage_after_pl`). 판정은 J 와 마찬가지로 **단계 생성 시점**에
        이뤄진다 — 이미 R step 이 생성된 진행 중 문서는 그대로 R 을 거친다.
        """
        if not self.skip_j_stage():
            return False
        inner_detail = self.get_detail().get('detail', {}) or {}
        return inner_detail.get('map_type') == self.MAP_TYPE_EXISTING

    def has_ppid_plel(self):
        """J-layer 행의 pp 중 하나라도 판정 키워드(plel)를 포함하는지 여부.

        참이면 E(MASK) 단계가 결재 경로에 포함된다 — MASK 팀이 Validation System
        대상/비대상 판정이 맞는지 검증한다. 거짓이면(키워드가 아예 없으면) 판정
        자체가 성립하지 않으므로('해당없음') E 단계를 생성하지 않는다.
        jayerRows 는 additional_notes JSON 최상위에 저장되며, 비활성(st=='X')
        행도 함께 저장되므로 여기서 직접 걸러야 한다.
        """
        jayer_rows = self.get_detail().get('jayerRows', [])
        for row in jayer_rows:
            if row.get('st') == 'X':
                continue
            pp = row.get('pp', '') or ''
            if self.VALIDATION_KEYWORD in pp.lower():
                return True
        return False

    # "의뢰 상세" 폼에서 R(RFG) 판정에 실제로 영향을 주는 4개 필드.
    # 반려 후 재상신 시 2구역(R) 생략 여부 판정에 쓰인다(아래 RequestDocumentViewSet
    # ._should_skip_r_stage 참고) — MAP 정보(MAP_INFO_FIELDS)와는 별개 구간이다.
    DETAIL_LINE_TO_PROCESS_ID_FIELDS = (
        'line', 'process_selection', 'partid_selection', 'process_id',
    )

    def is_r_skipped(self, round=None):
        """지정(또는 현재) 회차에서 2구역(R)이 생략된 채 3구역으로 바로 진행됐는지 여부.

        R(+RV) step이 없는데 3구역(P/Q/J/O/E/RA/PA) step은 있으면 생략된 것으로 본다
        (`RequestDocumentViewSet._should_skip_r_stage` 조건 성립 시의 결과 — 결재
        경로 탭·메일 카드에서 R을 '대기'가 아니라 '해당없음'으로 표시하기 위한 판정).
        """
        if round is None:
            round = self.approval_steps.aggregate(models.Max('round'))['round__max'] or 1
        steps = self.approval_steps.filter(round=round)
        has_r = steps.filter(agent__in=('R', 'RV')).exists()
        # claude 수정 (2026-12-28): Q 단계 추가 — P 다음에 열리는 3구역 단계
        has_zone3 = steps.filter(agent__in=('P', 'Q', 'J', 'O', 'E', 'RA', 'PA')).exists()
        return (not has_r) and has_zone3

    # claude 수정 (2026-11-04): O 재합의 생략(Case U) 판정 — 비교 구간 정의와 회차 판정 추가
    # O(OVL) 재합의 생략 판정에서 비교하는 표 — 이 표와 MAP 정보·Partial Shot·TBV/TLV 가 모두
    # 그대로일 때만 O 가 이전에 마친 합의를 유지한다(R 생략의 비교 구간과는 별개 규칙).
    # claude 수정 (2026-12-17): Jayer 재포함 — 반려 후 재상신에서 Jayer 가 바뀌면 O 도 다시 합의한다(사용자 결정, 재개 규칙은 그대로)
    O_REVIEW_ROW_KEYS = ('oayerRows', 'jayerRows')

    # claude 수정 (2026-11-30): id·updated 추가 — J/O '최신값 다시 불러오기'로 행 id 가 새로 생겨도 내용이 같으면 R·O 를 다시 거치지 않게
    # 화면 전용 키 — sortOrder 는 표시 순서(2026-10-28 상신 시 SP 자동 정렬이 0,1,2… 로 다시 매긴다),
    # loaded 는 편집 잠금 표시(편집 화면 로드 시 옛 행에 채워 넣는다), id 는 화면이 행을 만들 때 붙이는 식별자,
    # updated 는 마스터 행의 수정일(값이 실제로 바뀌면 sp·sd·pp·layerid 에서 잡힌다). 모두 R·O 가 검토하는 내용이 아니다.
    LAYER_ROW_NON_CONTENT_KEYS = ('sortOrder', 'loaded', 'id', 'updated')

    # claude 수정 (2026-11-20): sortOrder 재부여·행 순서 변경만으로 R/O 가 다시 생성되던 문제 수정용 공용 비교
    @classmethod
    def layer_rows_content_same(cls, prev_rows, curr_rows):
        """두 J/O 표(행 dict 리스트)의 내용이 같은가 — R 생략·O 생략 판정 공용.

        `LAYER_ROW_NON_CONTENT_KEYS`(sortOrder·loaded·id·updated)는 빼고 비교하며, 행 순서는 무시한다
        (사용자 결정 2026-11-20 — 행 순서는 상신 시 SP 자동 정렬이 정하므로 내용 변경이 아니다).
        같은 행이 여러 번 있으면 개수까지 같아야 한다.
        """
        def canonical(rows):
            out = []
            for row in rows or []:
                if isinstance(row, dict):
                    row = {k: v for k, v in row.items() if k not in cls.LAYER_ROW_NON_CONTENT_KEYS}
                out.append(json.dumps(row, sort_keys=True, ensure_ascii=False, default=str))
            return sorted(out)
        return canonical(prev_rows) == canonical(curr_rows)

    # claude 수정 (2026-11-30): J/O 화면 내용 비교 정의 추가 — 합의한 J/O 의 내용이 바뀌면 그 팀만 대기중으로 되돌린다
    # 'Step 3 · J-ayer 정보' 화면 중 J팀이 검토하는 내용(Validation System 은 E팀 값이라 뺀다).
    J_PAGE_ROW_KEYS = ('jayerRows',)
    # 'Step 4 · O-ayer 정보' 화면(코드 컴포넌트 Step3.tsx) 전체 — Oayer 표 + OVL 정보 탭(Partial Shot·TBV/TLV).
    O_PAGE_ROW_KEYS = ('oayerRows',)
    O_PAGE_DETAIL_FIELDS = ('partial_shot', 'tbvtlv_thickness', 'tbvtlv_entries')

    @staticmethod
    def _empty_to_none(value):
        """'' · [] · {} · None 을 같은 '값 없음'으로 본다 — 편집 화면 저장이 빈 키를 새로 채워도 변경으로 보지 않게."""
        return None if value in ('', None, [], {}) else value

    @classmethod
    def _page_content_same(cls, prev_data, curr_data, row_keys, detail_fields):
        prev_data = prev_data or {}
        curr_data = curr_data or {}
        for key in row_keys:
            if not cls.layer_rows_content_same(prev_data.get(key), curr_data.get(key)):
                return False
        prev_detail = prev_data.get('detail') or {}
        curr_detail = curr_data.get('detail') or {}
        return all(
            cls._empty_to_none(prev_detail.get(f)) == cls._empty_to_none(curr_detail.get(f))
            for f in detail_fields
        )

    @classmethod
    def j_page_content_same(cls, prev_data, curr_data):
        """두 additional_notes(파싱된 dict)의 J-ayer 화면 내용(J팀 검토 대상)이 같은가."""
        return cls._page_content_same(prev_data, curr_data, cls.J_PAGE_ROW_KEYS, ())

    @classmethod
    def o_page_content_same(cls, prev_data, curr_data):
        """두 additional_notes(파싱된 dict)의 O-ayer 화면 내용(Oayer 표·Partial Shot·TBV/TLV)이 같은가."""
        return cls._page_content_same(prev_data, curr_data, cls.O_PAGE_ROW_KEYS, cls.O_PAGE_DETAIL_FIELDS)

    # claude 수정 (2026-12-17): 비교 구간에 Jayer 를 다시 넣었다(O_REVIEW_ROW_KEYS) — Jayer 가 바뀌면 O 를 다시 거친다(사용자 결정)
    @classmethod
    def o_review_content_same(cls, prev_data, curr_data):
        """두 additional_notes(파싱된 dict)의 O 검토 대상 구간이 같은가.

        비교 구간 = `oayerRows`·`jayerRows`(O_REVIEW_ROW_KEYS) + 상세의 `MAP_INFO_REVIEWED_FIELDS`(MAP 정보 중 CC 적용 여부
        `mshot_change_cc` 제외, 2026-11-27) + `O_PAGE_DETAIL_FIELDS`(Partial Shot·TBV/TLV, 2026-11-30 —
        Partial Shot 잠금을 풀어 O 합의 뒤에도 바뀔 수 있게 됐다). `jayerRows` 는 2026-11-30 에 뺐다가
        2026-12-17 에 다시 넣었다(Jayer 가 바뀌어도 O 가 확인해야 한다). 그 외 필드(의뢰 상세 line~process_id, Backbone 등)는
        O 생략 판정에 영향을 주지 않는다. 표는
        `layer_rows_content_same` 으로 내용만 비교한다(sortOrder·loaded·id·updated·행 순서 무시).
        """
        prev_data = prev_data or {}
        curr_data = curr_data or {}
        for key in cls.O_REVIEW_ROW_KEYS:
            if not cls.layer_rows_content_same(prev_data.get(key), curr_data.get(key)):
                return False
        prev_detail = prev_data.get('detail') or {}
        curr_detail = curr_data.get('detail') or {}
        if not all(prev_detail.get(f) == curr_detail.get(f) for f in cls.MAP_INFO_REVIEWED_FIELDS):
            return False
        return cls._page_content_same(prev_data, curr_data, (), cls.O_PAGE_DETAIL_FIELDS)

    def is_o_skipped(self, round=None):
        """지정(또는 현재) 회차에서 O 재합의가 생략됐는지 여부(Case U).

        O 가 있는 경로(일반·'Overlay만 변경' 단독·'MAP 삭제')에서는 P 와 O 가 항상 같은 시점에
        함께 만들어진다. 그래서 P step 은 있는데 O step 이 없으면 생략된 것으로 본다.
        O 가 원래 없는 'Only MAP'·'ADI CD 변경'은 항상 False(별도의 '해당없음' 규칙을 탄다).
        """
        if self.is_only_map() or self.is_adi_cd_change():
            return False
        if round is None:
            round = self.approval_steps.aggregate(models.Max('round'))['round__max'] or 1
        steps = self.approval_steps.filter(round=round)
        return steps.filter(agent='P').exists() and not steps.filter(agent='O').exists()

    # claude 수정 (2026-11-16): J/O-ayer '자동 미진행' 키워드(.env)와 그 결과로 J/O 결재를 건너뛰는 판정 추가
    # 표 키 — 'J' = Jayer(JOB), 'O' = Oayer(OVL). 키워드 목록은 settings.LAYER_NP_KEYWORDS[표].
    LAYER_ROWS_KEYS = {'J': 'jayerRows', 'O': 'oayerRows'}
    # 키워드 행에 강제하는 값 — 프론트 `RequestPage/constants.ts` ST_X / NOC_NOT_PROCEEDING 과 같아야 한다.
    NP_ST = 'X'
    NP_NEW_OR_COPY = '미진행'

    @staticmethod
    def matches_np_keyword(table, sd, pp):
        """SD 또는 PP 가 그 표의 '자동 미진행' 키워드 중 하나를 포함하는가(대소문자 무관·부분 일치).

        키워드가 비어 있으면(기능 꺼짐) 항상 False. 프론트 `helpers.ts` matchesNpKeyword 와 같은 규칙이다.
        """
        words = (getattr(settings, 'LAYER_NP_KEYWORDS', {}) or {}).get(table) or {}
        sd_l = str(sd or '').lower()
        pp_l = str(pp or '').lower()
        return (any(w.lower() in sd_l for w in words.get('sd') or [] if w)
                or any(w.lower() in pp_l for w in words.get('pp') or [] if w))

    @classmethod
    def is_np_row(cls, row):
        """행이 이미 ST 'X' + 요청 기준 '미진행' 인가."""
        return (str(row.get('st') or '').strip() == cls.NP_ST
                and str(row.get('new_or_copy') or '').strip() == cls.NP_NEW_OR_COPY)

    def np_keyword_violations(self, table):
        """키워드에 걸리는데 ST 'X' + '미진행' 이 아닌 저장 행 목록(상신 서버 검증용)."""
        rows = self.get_detail().get(self.LAYER_ROWS_KEYS[table]) or []
        return [
            r for r in rows
            if self.matches_np_keyword(table, r.get('sd'), r.get('pp')) and not self.is_np_row(r)
        ]

    # claude 수정 (2026-12-22): 변경 감지의 미진행 행 비교 예외가 J 공유 필터 행으로 좁혀져 docstring 의 근거 문구를 맞춤
    def layer_rows_allow_skip(self, table, master_rows):
        """저장된 J/O 표와 지금 마스터 DB 행(`master_rows`, layer_drift._row_dict 형식)으로 그 표의 결재 단계를
        건너뛸 수 있는지 판정한다(순수 판정 — 조회·경로 확인은 호출부 책임).

        - 0행 표: 마스터 DB 도 0건일 때만 건너뛴다(화면 버그·조회 실패로 행이 사라진 채 상신된 경우를 막는다).
        - 그 밖: 저장 행과 마스터 행의 stepseq 목록이 **정확히 같고**, 마스터 행이 모두 키워드에 걸리며
          (마스터의 SD·PP 기준), 저장 행이 모두 ST 'X' + '미진행' 일 때만 건너뛴다.
          변경 감지(`layer_drift._diff_rows`)는 미진행 행을 비교에서 뺀다(예외는 같은 J 표에 같은 layerid 의 ST O 계열
          행이 있는 J 공유 필터 행뿐). 건너뛰기 대상 표는 모든 행이 X·미진행이라 전부 비교에서 빠지므로 여기서는 쓰지 않는다.
        """
        saved_rows = self.get_detail().get(self.LAYER_ROWS_KEYS[table]) or []
        if not saved_rows:
            return not master_rows
        if not master_rows:
            return False
        saved_seqs = sorted(str(r.get('sp') or '').strip() for r in saved_rows)
        master_seqs = sorted(str(r.get('stepseq') or '').strip() for r in master_rows)
        if saved_seqs != master_seqs:
            return False
        if not all(self.matches_np_keyword(table, r.get('descript'), r.get('recipeid')) for r in master_rows):
            return False
        return all(self.is_np_row(r) for r in saved_rows)

    def is_j_skipped(self, round=None):
        """지정(또는 현재) 회차에서 J 를 표 내용으로 건너뛰었는가(키워드 전부 미진행 / 0행).

        일반 경로는 P 와 J 를 항상 같은 시점에 함께 만든다. 그래서 P step 은 있는데 J step 이 없으면
        건너뛴 회차다(`is_o_skipped` 와 같은 판정 방식 — 별도 플래그·마이그레이션 없음).
        'Overlay만 변경' 단독(`skip_j_stage`)·Only MAP·MAP 삭제·ADI CD 변경은 각자 규칙이 있어 False.
        """
        if (self.is_only_map() or self.is_adi_cd_change() or self.is_map_delete_edit()
                or self.skip_j_stage()):
            return False
        if round is None:
            round = self.approval_steps.aggregate(models.Max('round'))['round__max'] or 1
        steps = self.approval_steps.filter(round=round)
        return steps.filter(agent='P').exists() and not steps.filter(agent='J').exists()

    # claude 수정 (2026-12-28): Q 단계 신설 — Q 도입 전에 P 가 끝난 회차 판정(그 회차는 Q 없이 진행한다, 사용자 결정)
    def is_q_skipped(self, round=None):
        """지정(또는 현재) 회차가 Q 없이 진행하는 회차인가.

        Q step 은 P 단계(담당자 + 지정된 검토자 PV 전원)가 끝나는 합의와 **같은 트랜잭션**에서 만들어진다.
        그래서 P 단계가 끝났는데 Q step 이 없으면 Q 도입 전에 P 가 끝난 회차다. P 가 아직 끝나지 않은
        회차(= Q 가 앞으로 열릴 회차)와 P 자체가 없는 경로(Only MAP)는 False 다.
        """
        if round is None:
            round = self.approval_steps.aggregate(models.Max('round'))['round__max'] or 1
        steps = list(self.approval_steps.filter(
            round=round, agent__in=('P', 'PV', 'Q'),
        ).values_list('agent', 'action'))
        agents = {agent for agent, _ in steps}
        if 'P' not in agents or 'Q' in agents:
            return False
        return all(action == 'approved' for _, action in steps)

    # 중단 요청 메일 수신 범위·MAP 정보 잠금 판정에 쓰는 "구역(zone)" — CLAUDE.md "용어 정리" 표와
    # 같다. 구역은 순서대로 진행되며(2구역이 없는 경로는 건너뛴다), 같은 구역 안은 병렬이다.
    PAUSE_ZONE_1_AGENTS = ('PL', 'SA')
    # claude 수정 (2026-11-13): 2구역에 System R(RS) 추가 — R(+RV)과 병렬로 MAP 정보를 시스템이 검증한다(일반·Only MAP)
    PAUSE_ZONE_2_AGENTS = ('R', 'RV', 'RS')

    def pause_zones(self):
        """이 문서의 결재 경로에서 구역별 agent 집합을 순서대로 반환한다.

        'MAP 삭제'는 R이 2구역이 아니라 3구역(단독) 소속이다 — 2구역(P→Q·J·O 병렬)이
        모두 합의된 뒤에야 R이 열린다. 'ADI CD 변경'은 R 자체가 없어 2구역이 없다
        (P→Q·J만 병렬). 나머지(일반·Only MAP)는 R이 2구역이다.

        claude 수정 (2026-12-28): Q(+검토자 QV)는 P 와 같은 구역이다. 구역 안에서 P(+PV)가 끝난 뒤에 열린다.
        """
        if self.is_map_delete_edit():
            return [self.PAUSE_ZONE_1_AGENTS, ('P', 'PV', 'Q', 'QV', 'J', 'O'), ('R', 'RV')]
        if self.is_adi_cd_change():
            return [self.PAUSE_ZONE_1_AGENTS, ('P', 'PV', 'Q', 'QV', 'J')]
        # claude 수정 (2026-12-01): 후결자 분리 — R 후결자(RA, 고정)와 제품 후결자(PA, 추가)를 3구역에 함께 둔다
        if self.is_only_map():
            return [self.PAUSE_ZONE_1_AGENTS, self.PAUSE_ZONE_2_AGENTS, ('RA', 'PA')]
        return [
            self.PAUSE_ZONE_1_AGENTS, self.PAUSE_ZONE_2_AGENTS,
            ('P', 'PV', 'Q', 'QV', 'J', 'O', 'E', 'EV', 'RA', 'PA'),
        ]

    # claude 수정 (2026-12-10): 포피바라 결재 경로 미리보기 — 작성 중 내용으로 구역별 실제 생성될 단계를 계산한다
    def preview_route_zones(self, post_approver_count=0):
        """작성 중인(저장 전일 수도 있는) 의뢰서 내용으로 결재 경로 구역 구성을 미리 계산한다.

        `pause_zones()` 의 구역 순서를 그대로 따르고, 상신 시 단계 생성 규칙 중 **문서 내용만으로
        판정되는 것**만 반영한다 — SA(`requires_sales_agreer`), R·RS 생략(`skip_r_stage`),
        J 생략(`skip_j_stage`), E(`has_ppid_plel`), RA(고정 후결자 설정), PA(지정 후결자 수 또는
        `requires_post_approver`). 검토자 변형(RV·PV·QV·EV)은 지정할 때만 생기므로 빼고,
        마스터 DB 대조가 필요한 J/O '자동 미진행' 생략·재상신 회차 생략은 반영하지 않는다.

        post_approver_count: 작성자가 지정한 제품 후결자(PA) 수.
        반환: 구역마다 agent 코드 리스트를 담은 리스트(빈 리스트 = 그 구역이 이번 경로에 없음).
        """
        has_ra = bool((getattr(settings, 'POST_APPROVER_LOGINID', '') or '').strip())
        has_pa = post_approver_count > 0 or self.requires_post_approver()
        include = {
            'PL': True,
            'SA': self.requires_sales_agreer(),
            'R': not self.skip_r_stage(),
            'RS': not self.skip_r_stage(),
            'P': True,
            'Q': True,
            'J': not self.skip_j_stage(),
            'O': True,
            'E': self.has_ppid_plel(),
            'RA': has_ra,
            'PA': has_pa,
        }
        return [
            [agent for agent in zone if include.get(agent, False)]
            for zone in self.pause_zones()
        ]

    def pause_zone_for_agent(self, agent):
        """agent 가 속한 구역의 agent 집합을 반환한다(속한 구역이 없으면 None)."""
        for zone in self.pause_zones():
            if agent in zone:
                return zone
        return None

    def is_r_stage_completed(self, round=None):
        """지정(또는 현재) 회차의 R(+RV) 단계가 전원 approved 인지 여부.

        R 단계 자체가 없는 문서(예: ADI CD 변경)는 False를 반환한다 — MAP 정보 잠금
        판정(`doc_permissions.map_info_locked`)에 쓰이며, R이 없으면 잠글 근거가 없다.
        """
        if round is None:
            round = self.approval_steps.aggregate(models.Max('round'))['round__max'] or 1
        r_steps = self.approval_steps.filter(round=round, agent__in=('R', 'RV'))
        if not r_steps.exists():
            return False
        return not r_steps.exclude(action='approved').exists()

    # claude 수정 (2026-12-01): 후결자 분리 — 고정 후결자 판정을 loginid 비교에서 agent='RA'(R 후결자)로 바꿈
    def has_map_info_approval(self):
        """지난 회차를 포함해 어느 회차에서든 R(+RV) 전원 합의 또는 R 후결자(RA, 고정 후결자) 합의가 있었는가.

        참이면 MAP 정보와 요청 목적·라인~조리법을 더 이상 바꿀 수 없다(`doc_permissions.map_info_locked`).
        한 번 합의된 MAP 정보는 이후 반려·재상신을 거쳐도 그대로 유지돼야 하고, 바꾸려면 MAP 삭제 후
        새 요청서로 올려야 하기 때문이다. 목록 직렬화에서도 호출되므로 `approval_steps.all()`
        (prefetch 캐시)만 사용한다. 제품 후결자(PA) 합의는 잠금 근거가 아니다.
        """
        r_actions_by_round = {}
        for step in self.approval_steps.all():
            if step.agent in ('R', 'RV'):
                r_actions_by_round.setdefault(step.round, []).append(step.action)
            elif step.agent == 'RA' and step.action == 'approved':
                return True
        return any(
            all(action == 'approved' for action in actions)
            for actions in r_actions_by_round.values()
        )

    # StepMap(2단계)이 소유한 모든 DetailFormState 필드 — 프론트 `RequestPage/constants.ts` 의
    # mapInfoDefaults() 와 반드시 같은 키 목록이어야 한다(2026-09, MAP 정보 잠금 판정에 재사용).
    # claude 수정 (2026-11-10): '숫자 확인 필수'(num_check·num_check_value·num_check_images) 추가 — MAP 정보 잠금·O 재합의 생략 비교에 포함
    # claude 수정 (2026-12-29): C가문 중간 지도 편차 3개 추가 — 도입 전 의뢰서는 키가 없고 화면도 채워 보내지 않으므로 보정이 필요 없다
    MAP_INFO_FIELDS = (
        'source_line', 'source_partid', 'map_type', 'map_change',
        'map_value_x', 'map_value_y', 'map_reason', 'map_change_reason',
        'map_change_top', 'map_value_x_top', 'map_value_y_top',
        'map_change_middle', 'map_value_x_middle', 'map_value_y_middle',
        'map_change_bottom', 'map_value_x_bottom', 'map_value_y_bottom',
        'ea_change', 'ea_value', 'only_prodc', 'py_apply',
        'prodc_scope', 'prodc_top_line', 'prodc_top_process', 'prodc_top_product',
        'prodc_middle_use', 'prodc_middle_line', 'prodc_middle_process', 'prodc_middle_product',
        'prodc_bottom_line', 'prodc_bottom_process', 'prodc_bottom_product',
        'mshot_change', 'mshot_change_cc', 'mshot_image_copy', 'mshot_image_copy_top', 'mshot_image_copy_bottom',
        'num_check', 'num_check_value', 'num_check_images',
        'photo_backside', 'eds_backside',
        'inter', 'inter_xs', 'inter_ys', 'in_apply', 'inter_select',
        'tsv', 'rf', 'fullchip', 'split', 'st', 'ecc',
        'labelsideshot', 'hpkglabelheight', 'final_yn', 'final_entries',
    )

    # claude 수정 (2026-11-27): CC 적용 여부를 MAP 정보 잠금·R/O 재합의 비교에서 제외(R팀 검토 대상이 아님 — 사용자 결정)
    # MAP_INFO_FIELDS 중 R·O 가 검토하지 않는 필드. 상세 모달에서도 MAP 정보(R) 탭이 아니라 '의뢰 상세' 탭에
    # 표시된다. MAP_INFO_FIELDS 는 mapInfoDefaults() 와 같은 키 목록이어야 하므로 거기서 빼지 않고 여기서 제외한다.
    MAP_INFO_NOT_REVIEWED_FIELDS = ('mshot_change_cc',)
    # 잠금(changed_map_info_fields)·R 생략(_should_skip_r_stage)·O 생략(o_review_content_same) 비교 대상.
    MAP_INFO_REVIEWED_FIELDS = tuple(sorted(set(MAP_INFO_FIELDS) - set(MAP_INFO_NOT_REVIEWED_FIELDS)))

    # claude 수정 (2026-10-19): MAP 정보 잠금 시 함께 잠그는 의뢰 상세(Step1) 필드 신설 — 요청 목적 + 라인·조합법·제품 이름·조리법.
    # 이 값이 바뀌면 MAP 정보가 초기화·재판별되거나(라인/제품 → EXISTING 자동 매칭) 다른 제품의
    # 요청서가 되므로, R 이 합의한 MAP 정보를 지키려면 같이 잠가야 한다(2026-10).
    MAP_LOCK_STEP1_FIELDS = ('request_purpose',) + DETAIL_LINE_TO_PROCESS_ID_FIELDS

    # claude 수정 (2026-11-09): J·O 표 '요청 기준'(new_or_copy) 값과 그로 계산되는 요청 목적 — 잠금 예외 판정용
    NOC_NEW = '신규'
    NOC_BORROW = '차용'
    NOC_SPECIAL_VALUES = ('기등록', 'layer삭제', '미진행')
    PURPOSE_NEW_AND_BORROW = '신규+차용'
    PURPOSE_OTHER = '기타'
    # 잠긴 문서에서도 이 목적들 사이의 변경은 표의 요청 기준이 바뀐 결과로 보고 허용한다(2026-11-09 사용자 결정).
    NOC_PURPOSE_GROUP = (NOC_NEW, NOC_BORROW, PURPOSE_NEW_AND_BORROW)

    # claude 수정 (2026-11-09): 프론트 helpers.ts computeExpectedRequestPurpose 와 같은 판정을 서버에도 둔다
    @classmethod
    def expected_request_purpose(cls, jayer_rows, oayer_rows):
        """J·O 표의 요청 기준(new_or_copy)으로 맞는 요청 목적을 계산한다.

        프론트 `RequestPage/helpers.ts` `computeExpectedRequestPurpose` 와 같은 규칙이다(행을 거르지 않는다).
        신규+차용 → '신규+차용' / 신규만 → '신규' / 차용만 → '차용' /
        기등록·layer삭제·미진행만 → '기타' / 판정할 값이 없으면 None.
        """
        rows = [r for r in list(jayer_rows or []) + list(oayer_rows or []) if isinstance(r, dict)]
        nocs = [r.get('new_or_copy') for r in rows]
        has_new = cls.NOC_NEW in nocs
        has_borrow = cls.NOC_BORROW in nocs
        if has_new and has_borrow:
            return cls.PURPOSE_NEW_AND_BORROW
        if has_new:
            return cls.NOC_NEW
        if has_borrow:
            return cls.NOC_BORROW
        if any(n in cls.NOC_SPECIAL_VALUES for n in nocs):
            return cls.PURPOSE_OTHER
        return None

    # claude 수정 (2026-11-10): 프론트 편집 로드 백필과 같은 규칙으로 옛 문서 저장본을 보정하는 함수 신설(잠금 오판 방지) — main 병합 후 num_check 3개 추가
    # '숫자 확인 필수' 기본값 — 프론트 `RequestPage/constants.ts` NUM_CHECK_NONE 과 같아야 한다.
    NUM_CHECK_NONE = '해당 없음'
    # claude 수정 (2026-11-30): 숫자 확인 판정 상수 — MAP 잠금 문서에서 PP 판정 변화로 숫자 확인이 바뀌는 것을 허용하는 데 쓴다
    # 프론트 `RequestPage/constants.ts` NUM_CHECK_APPLIES / NUM_CHECK_PP_KEYWORD / MAP_TYPE_NEW 와 같아야 한다.
    NUM_CHECK_APPLIES = '해당 있음'
    NUM_CHECK_PP_KEYWORD = 'pppp'
    NUM_CHECK_MAP_TYPE = 'NEW'
    NUM_CHECK_FIELDS = ('num_check', 'num_check_value', 'num_check_images')
    # 프론트 NUM_CHECK_OVER / NUM_CHECK_MIN_IMAGES 와 같아야 한다('이상'이면 사진 최소 2장).
    NUM_CHECK_OVER_WORD = '이상'
    NUM_CHECK_MIN_IMAGES = 2

    @staticmethod
    def _infer_prodc_scope(detail):
        """prodc_scope 가 없는 옛 문서의 값을 리전 입력값으로 역추론한다.

        프론트 `RequestPage/constants.ts` `inferProdcScope` 와 반드시 같은 규칙이어야 한다.
        """
        has_top = bool(detail.get('prodc_top_line') or detail.get('prodc_top_process') or detail.get('prodc_top_product'))
        has_bottom = bool(
            detail.get('prodc_bottom_line') or detail.get('prodc_bottom_process') or detail.get('prodc_bottom_product')
        )
        if has_top and has_bottom:
            return 'top'
        if has_top:
            return 'only_top'
        if has_bottom:
            return 'only_bottom'
        return ''

    @classmethod
    def _with_edit_load_backfill(cls, detail):
        """편집 화면이 문서를 불러올 때 채워 넣는 잠금 대상 필드를 같은 규칙으로 채운 사본을 돌려준다.

        프론트 `RequestPage/index.tsx` 편집 로드(`setDetail({ ...parsed.detail, ... })`)와 반드시 같아야 한다.
        필드 도입 전에 저장된 옛 문서는 이 키가 없어, 그대로 비교하면 사용자가 바꾸지 않았는데도
        "MAP 정보 변경"으로 판정돼 수정·재상신이 막힌다. DB 에 저장된 값은 바꾸지 않는다(비교용 사본).
        - prodc_scope (2026-08-03 도입): 저장값 || 리전 값 역추론
        - map_change_reason (2026-08-06 도입): 저장값 ?? ''
        - num_check (2026-11-10 도입): 저장값 || '해당 없음'
        - num_check_value (2026-11-10 도입): 저장값 ?? ''
        - num_check_images (2026-11-10 도입): 저장값이 배열이면 그대로, 아니면 []
        """
        filled = dict(detail)
        filled['prodc_scope'] = detail.get('prodc_scope') or cls._infer_prodc_scope(detail)
        if detail.get('map_change_reason') is None:
            filled['map_change_reason'] = ''
        filled['num_check'] = detail.get('num_check') or cls.NUM_CHECK_NONE
        if detail.get('num_check_value') is None:
            filled['num_check_value'] = ''
        if not isinstance(detail.get('num_check_images'), list):
            filled['num_check_images'] = []
        return filled

    # claude 수정 (2026-11-30): 숫자 확인 판정 신설 — 프론트 helpers.ts isNumCheckRequired 와 같은 규칙
    @classmethod
    def expected_num_check(cls, map_type, jayer_rows, oayer_rows):
        """MAP 목적과 J/O 표 PP 로 정해지는 '숫자 확인 필수' 해당 여부.

        MAP 목적이 NEW 이고 J/O 표 어느 행(활성·비활성 무관)의 PP 에 `NUM_CHECK_PP_KEYWORD` 가
        들어 있으면(대소문자 무관) '해당 있음', 아니면 '해당 없음'.
        """
        if map_type != cls.NUM_CHECK_MAP_TYPE:
            return cls.NUM_CHECK_NONE
        for row in list(jayer_rows or []) + list(oayer_rows or []):
            pp = row.get('pp') if isinstance(row, dict) else None
            if pp and cls.NUM_CHECK_PP_KEYWORD in str(pp).lower():
                return cls.NUM_CHECK_APPLIES
        return cls.NUM_CHECK_NONE

    # claude 수정 (2026-11-30): '해당 있음' 저장본이 아직 덜 채워졌는가 — 판정 변화 뒤 값 선택 전에 임시저장된 문서용
    @classmethod
    def num_check_incomplete(cls, detail):
        """'해당 있음'인데 숫자 확인 값이 비었거나, '이상'인데 사진이 최소 장수보다 적은가."""
        value = (detail.get('num_check_value') or '').strip()
        if not value:
            return True
        images = detail.get('num_check_images') or []
        return value.split()[-1] == cls.NUM_CHECK_OVER_WORD and len(images) < cls.NUM_CHECK_MIN_IMAGES

    # claude 수정 (2026-12-01): 후결자 분리 — 고정 후결자 판정을 loginid 비교에서 agent='RA'(R 후결자)로 바꿈
    def num_check_baseline(self):
        """R(+RV) 전원 또는 R 후결자(RA, 고정 후결자)가 마지막으로 합의한 회차가 끝날 때의 숫자 확인 3개 값.

        그 회차의 반려 스냅샷(`RejectionSnapshot`)을, 없으면 중단 확정 스냅샷(`PauseRequest.content_snapshot`)을 쓴다.
        합의 회차가 없거나, 스냅샷을 찾지 못했거나(도입 전 문서·반려 이력 삭제), 그 스냅샷이 숫자 확인 도입 전
        내용이면 None — 호출부는 저장본 기준 대체 규칙을 쓴다.
        반환: {'num_check', 'num_check_value', 'num_check_images'}
        """
        r_actions_by_round = {}
        approved_rounds = set()
        for step in self.approval_steps.all():
            if step.agent in ('R', 'RV'):
                r_actions_by_round.setdefault(step.round, []).append(step.action)
            elif step.agent == 'RA' and step.action == 'approved':
                approved_rounds.add(step.round)
        approved_rounds |= {
            rnd for rnd, actions in r_actions_by_round.items() if all(a == 'approved' for a in actions)
        }
        if not approved_rounds:
            return None
        last_round = max(approved_rounds)
        data = None
        snapshot = RejectionSnapshot.objects.filter(document=self, round=last_round).order_by('-id').first()
        if snapshot:
            data = snapshot.get_detail()
        if not data:
            pause = (PauseRequest.objects.filter(document=self, round=last_round)
                     .exclude(content_snapshot='').order_by('-id').first())
            data = pause.get_content_snapshot() if pause else None
        detail = (data or {}).get('detail') or {}
        if 'num_check' not in detail:
            return None
        images = detail.get('num_check_images')
        return {
            'num_check': detail.get('num_check') or self.NUM_CHECK_NONE,
            'num_check_value': detail.get('num_check_value') or '',
            'num_check_images': images if isinstance(images, list) else [],
        }

    # claude 수정 (2026-12-26): 숫자 확인 제외 분류의 조합법은 PPPP 가 있어도 '해당 없음' 저장을 허용(R 이 '해당 있음'으로 합의한 문서는 유지)
    def _num_check_change_allowed(self, old_detail, new_detail, new_notes):
        """잠긴 문서에서 숫자 확인 3개 필드 변경을 허용하는가.

        새 해당 여부가 같은 요청의 J/O 표 PP 로 계산한 판정(`expected_num_check`)과 같아야 하고,
        - 판정 '해당 없음': 값·사진이 비어 있어야 한다(화면이 자동으로 비운다).
        - 판정 '해당 있음' + 기준값(`num_check_baseline`)이 '해당 있음'이 아님: R 합의 뒤 PPPP 가 새로 생긴 경우라
          값·사진을 자유롭게 고칠 수 있다(임시저장을 몇 번 해도 재상신 전까지).
        - 판정 '해당 있음' + 기준값도 '해당 있음': R 이 합의한 값 그대로일 때만 허용(되살리기). 그 밖은 잠금.
        - 기준값을 찾지 못함: 저장본 기준 대체 규칙 — 저장본이 '해당 있음'이 아니었거나, '해당 있음'이지만 덜 채워졌으면 허용.
        - 판정은 '해당 있음'이지만 조합법이 숫자 확인 제외 분류(.env NUM_CHECK_EXCLUDED_NANO): '해당 없음'(값·사진 비움)도
          허용한다. 단 R 이 '해당 있음'으로 합의한 문서(기준값이 '해당 있음', 기준값이 없으면 저장본이 다 채워진
          '해당 있음')는 제외하지 않고 합의 값을 유지한다 — 값이 바뀌면 R·O 를 다시 거치게 되기 때문이다.
        숫자 확인 도입 전 문서(저장본에 num_check 키 없음)는 화면이 판정하지 않으므로 허용하지 않는다.
        """
        from .design_rule_stats import num_check_excluded_processes

        if not isinstance(new_notes, dict):
            return False
        if 'num_check' not in (self.get_detail().get('detail', {}) or {}):
            return False
        expected = self.expected_num_check(
            new_detail.get('map_type'), new_notes.get('jayerRows'), new_notes.get('oayerRows'),
        )
        baseline = self.num_check_baseline()
        if expected == self.NUM_CHECK_APPLIES and new_detail.get('num_check') == self.NUM_CHECK_NONE:
            if baseline is not None:
                r_agreed_applies = baseline['num_check'] == self.NUM_CHECK_APPLIES
            else:
                r_agreed_applies = (old_detail.get('num_check') == self.NUM_CHECK_APPLIES
                                    and not self.num_check_incomplete(old_detail))
            process = (new_detail.get('process_selection') or '').strip()
            if not r_agreed_applies and process in num_check_excluded_processes():
                expected = self.NUM_CHECK_NONE
        if new_detail.get('num_check') != expected:
            return False
        if expected == self.NUM_CHECK_NONE:
            return not new_detail.get('num_check_value') and not new_detail.get('num_check_images')
        if baseline is None:
            if old_detail.get('num_check') != self.NUM_CHECK_APPLIES:
                return True
            return self.num_check_incomplete(old_detail)
        if baseline['num_check'] != self.NUM_CHECK_APPLIES:
            return True
        return ((new_detail.get('num_check_value') or '') == baseline['num_check_value']
                and list(new_detail.get('num_check_images') or []) == baseline['num_check_images'])

    # claude 수정 (2026-11-27): 잠금 대상에서 CC 적용 여부(mshot_change_cc) 제외 — MAP_INFO_REVIEWED_FIELDS 로 비교
    def changed_map_info_fields(self, new_detail, new_notes=None):
        """저장된 detail 과 비교해 값이 달라진 잠금 대상 필드 이름 목록을 반환한다.

        잠금 대상 = MAP 정보(`MAP_INFO_REVIEWED_FIELDS` — CC 적용 여부 제외, 2026-11-27) + `MAP_LOCK_STEP1_FIELDS`.
        `map_info_locked()` 가 참인 상태에서 편집 요청(PATCH)을 검증할 때 쓴다
        (`views.py` `RequestDocumentViewSet.update`).

        저장본·요청본 모두 편집 화면 로드 백필과 같은 규칙으로 보정한 뒤 비교한다(`_with_edit_load_backfill`)
        — 한쪽만 보정하면 키를 보내지 않는 요청(API 직접 호출 등)이 반대로 오판된다.

        예외: 요청 목적이 바뀌었어도 변경 전·후가 모두 `NOC_PURPOSE_GROUP` 이고, 변경 후 값이
        같은 요청(`new_notes`)의 J·O 표 요청 기준으로 계산한 값과 같으면 바뀐 것으로 보지 않는다.
        예외(2026-11-30): 같은 요청의 J·O 표 PP 로 계산한 숫자 확인 판정이 R 이 마지막으로 합의한 값과 달라졌으면
        숫자 확인 3개 필드 변경은 바뀐 것으로 보지 않는다(`_num_check_change_allowed`).
        """
        old_detail = self._with_edit_load_backfill(self.get_detail().get('detail', {}) or {})
        new_detail = self._with_edit_load_backfill(new_detail or {})
        changed = [
            f for f in self.MAP_INFO_REVIEWED_FIELDS + self.MAP_LOCK_STEP1_FIELDS
            if old_detail.get(f) != new_detail.get(f)
        ]
        if 'request_purpose' in changed and isinstance(new_notes, dict):
            old_purpose = old_detail.get('request_purpose')
            new_purpose = new_detail.get('request_purpose')
            expected = self.expected_request_purpose(new_notes.get('jayerRows'), new_notes.get('oayerRows'))
            if (old_purpose in self.NOC_PURPOSE_GROUP and new_purpose in self.NOC_PURPOSE_GROUP
                    and new_purpose == expected):
                changed.remove('request_purpose')
        if any(f in changed for f in self.NUM_CHECK_FIELDS) and self._num_check_change_allowed(
                old_detail, new_detail, new_notes):
            changed = [f for f in changed if f not in self.NUM_CHECK_FIELDS]
        return changed

    # claude 수정 (2026-11-04): 중복 상신 차단 — 반려 문서를 두고 새 요청서로 다시 상신하는 것을 막는 판정 신설.
    # 같은 요청서로 보는 기준 키. 제목·흐름도 굵은 행(flowComboKey)과 같은 3개 값이다(완전 일치, 공백 정리 없음).
    DUPLICATE_KEY_FIELDS = ('line', 'partid_selection', 'process_id')
    # 이 상태의 문서가 같은 키로 있으면 새 상신을 막는다. 반려 문서가 앞에 오도록 순서를 둔다
    # (반려 문서는 '수정 후 재상신'으로 안내해야 하므로 진행 중 문서보다 먼저 알려준다).
    DUPLICATE_BLOCK_STATUSES = ('rejected', 'under_review', 'pause')

    @classmethod
    def find_duplicate(cls, inner_detail, exclude_id=None):
        """새로 상신하려는 내용(`detail`)과 같은 요청서로 보이는 기존 문서 1건을 돌려준다(없으면 None).

        - 기준 키(`DUPLICATE_KEY_FIELDS`) 3개가 모두 같고, 상태가 `DUPLICATE_BLOCK_STATUSES` 인 문서.
          작성자와 무관하게 전체 문서를 본다(2026-11-04 사용자 결정).
        - 요청 목적이 'MAP 삭제' 인 문서는 'MAP 삭제' 문서끼리만, 그 외 목적은 'MAP 삭제' 가 아닌
          문서끼리만 비교한다 — MAP 정보가 잠긴 반려 문서를 'MAP 삭제 후 새 요청서'로 처리할 수 있게.
        - 기준 키 중 하나라도 비어 있으면 판정하지 않는다(None).
        - 키가 additional_notes JSON 안에 있어 DB 에서 직접 거를 수 없으므로, 상태와 `product_name`
          (저장 시 항상 `detail.partid_selection` 으로 채워진다)으로 먼저 좁힌 뒤 JSON 을 비교한다.
        """
        inner_detail = inner_detail or {}
        key = tuple(inner_detail.get(f) or '' for f in cls.DUPLICATE_KEY_FIELDS)
        if not all(key):
            return None
        is_map_delete = inner_detail.get('request_purpose') == cls.MAP_DELETE_EDIT_PURPOSE

        qs = cls.objects.filter(
            status__in=cls.DUPLICATE_BLOCK_STATUSES,
            product_name=inner_detail.get('partid_selection'),
        )
        if exclude_id is not None:
            qs = qs.exclude(id=exclude_id)

        candidates = []
        for doc in qs:
            other = doc.get_detail().get('detail', {}) or {}
            if tuple(other.get(f) or '' for f in cls.DUPLICATE_KEY_FIELDS) != key:
                continue
            if (other.get('request_purpose') == cls.MAP_DELETE_EDIT_PURPOSE) != is_map_delete:
                continue
            candidates.append(doc)
        if not candidates:
            return None
        candidates.sort(key=lambda d: (cls.DUPLICATE_BLOCK_STATUSES.index(d.status), -d.id))
        return candidates[0]


class LayerFilterSet(models.Model):
    """J/O-layer 공유 필터 — 항상 적용되는 규칙(2026-11-27 프로세스 전환).

    table='J' 인 필터는 TE_J/MASTER, table='O' 인 필터는 TE_O/MASTER 가 관리하고(목록 조회는 로그인 사용자 전원),
    저장된 필터는 전부 다음 두 곳에 자동 적용된다 — 매칭된 행을 st 'X' + 요청 기준 '미진행' 으로 바꾸고 관련 칸을 비운다
    ('자동 미진행' 키워드와 같은 결과, 사용자 결정 2026-11-27).
      - 의뢰서 작성: STEP3(J)/STEP4(O) '다음'·'상신' 때 화면이 적용하고, 상신 API 가 다시 검증한다
        (`RequestDocumentViewSet._validate_layer_filter_rows`).
      - 필터 추가·수정 저장 시: `target_documents` 의 결재 진행 중 문서 전체에 일괄 적용한다(임시저장·반려 제외)
        (`LayerFilterSetViewSet`). 필터 삭제·키워드 제거는 이미 X 가 된 행을 되돌리지 않는다.
    의뢰서 작성 화면의 개인 필터(localStorage)와는 별개다.
    """
    TABLE_CHOICES = [('J', 'J'), ('O', 'O')]

    # claude 수정 (2026-11-28): 공유 필터 자동 적용 전환 — 매칭·적용·일괄 대상 판정을 모델에 모은다(프론트 함수 참조를 applyNpRules 로 갱신)
    MATCH_FIELDS = ('sp', 'sd', 'pp')
    ROWS_KEYS = {'J': 'jayerRows', 'O': 'oayerRows'}
    ST_INACTIVE = 'X'
    NOC_NOT_PROCEEDING = '미진행'
    # claude 수정 (2026-11-27): 임시저장·반려 문서는 작성자 손에 있으므로 일괄 적용에서 뺀다(사용자 결정) —
    # 재상신할 때 작성 화면 '다음'·'상신' 자동 적용과 상신 서버 검증(_validate_layer_filter_rows)이 맡는다.
    # 일괄 적용 대상 = 상신됨·검토중·중단 중 이번 회차에 그 팀(J/O)이 아직 합의를 끝내지 않은 문서
    #   (J/O 단계가 아직 없는 1·2구역, 생략·제외로 단계가 없는 회차 포함. 중단·철회 확인 대기도 포함). 승인 완료 제외.
    STAGE_TARGET_STATUSES = ('submitted', 'under_review', 'pause')

    @classmethod
    def row_matches(cls, words, row):
        """행의 SP·SD·PP 중 하나라도 이 필터의 같은 칸 키워드를 포함하는가(대소문자 무시·부분 일치)."""
        words = words or {}
        for field in cls.MATCH_FIELDS:
            value = (row.get(field) or '').lower()
            for kw in (words.get(field) or []):
                if kw and kw.lower() in value:
                    return True
        return False

    @classmethod
    def is_applied_row(cls, row):
        """이미 공유 필터가 적용된 모양(st 'X' + 요청 기준 '미진행')인가."""
        return row.get('st') == cls.ST_INACTIVE and row.get('new_or_copy') == cls.NOC_NOT_PROCEEDING

    @classmethod
    def clear_matched_rows(cls, table, rows, words_list):
        """rows(행 dict 리스트)에서 필터(words 목록) 중 하나라도 매칭되는 행을 제자리에서 st 'X' + 요청 기준 '미진행' 으로 바꾼다.

        product_name·step(J 는 item_id 도)은 비운다 — '자동 미진행' 키워드(`RequestPage/index.tsx` applyNpRules)와 같다.
        이미 X + 미진행 인 행은 건너뛰고(중복 집계 없음), X 지만 요청 기준이 다른 행(기등록 등)은 미진행으로 바꾼다.
        반환값은 바뀐 행 수.
        """
        count = 0
        for row in rows:
            if cls.is_applied_row(row):
                continue
            if not any(cls.row_matches(words, row) for words in words_list):
                continue
            row['st'] = cls.ST_INACTIVE
            row['new_or_copy'] = cls.NOC_NOT_PROCEEDING
            row['product_name'] = ''
            row['step'] = ''
            if table == 'J':
                row['item_id'] = ''
            count += 1
        return count

    @classmethod
    def violating_rows(cls, table, rows):
        """저장된 공유 필터(table) 중 하나라도 매칭되는데 st 'X' + 요청 기준 '미진행' 이 아닌 행(상신 서버 검증용)."""
        words_list = list(cls.objects.filter(table=table).values_list('words', flat=True))
        if not words_list:
            return []
        return [r for r in rows if not cls.is_applied_row(r) and any(cls.row_matches(w, r) for w in words_list)]

    @classmethod
    def target_documents(cls, table):
        """일괄 적용 대상 문서 목록(위 STAGE_TARGET_STATUSES 규칙). '합의를 끝냈다' = 현재 회차의 그 팀 단계가 있고 전부 approved."""
        docs = RequestDocument.objects.filter(
            status__in=cls.STAGE_TARGET_STATUSES,
        ).prefetch_related('approval_steps').order_by('id')
        targets = []
        for doc in docs:
            steps = list(doc.approval_steps.all())
            current_round = max((s.round for s in steps), default=1)
            team_steps = [s for s in steps if s.agent == table and s.round == current_round]
            if team_steps and all(s.action == 'approved' for s in team_steps):
                continue
            targets.append(doc)
        return targets

    table = models.CharField(max_length=1, choices=TABLE_CHOICES, verbose_name='대상 표')
    label = models.CharField(max_length=100, verbose_name='필터 이름')
    # {sp: [...], sd: [...], pp: [...]} — 프론트 FilterSet.words 와 동일한 형태
    words = models.JSONField(default=dict, verbose_name='키워드')
    created_at = models.DateTimeField(auto_now_add=True, verbose_name='생성일')
    updated_at = models.DateTimeField(auto_now=True, verbose_name='수정일')

    class Meta:
        ordering = ['table', 'created_at']
        verbose_name = 'J/O-layer 공유 필터'
        verbose_name_plural = 'J/O-layer 공유 필터'

    def __str__(self):
        return f'[{self.table}] {self.label}'


class Holiday(models.Model):
    """대한민국 공휴일 캐시 (스케줄러 동기화)"""
    date_name = models.CharField(max_length=100, verbose_name='공휴일명')
    isholiday = models.CharField(max_length=1, verbose_name='공휴일 여부')
    act_date = models.DateField(unique=True, verbose_name='날짜')

    class Meta:
        verbose_name = '공휴일'
        verbose_name_plural = '공휴일 목록'
        indexes = [models.Index(fields=['act_date'], name='api_holiday_act_date_idx')]

    def __str__(self):
        return f"{self.act_date} ({self.date_name})"


class ApprovalStep(models.Model):
    """결재 단계 - 프론트엔드 ApprovalStepFrontend 타입과 1:1 매핑"""

    AGENT_CHOICES = [
        ('PL', '검토'),
        ('R', '{{agent_R}}'),      # RFG 담당자
        ('RV', '검토자'),           # RFG 검토자(담당자 다음, 선택)
        ('P', '{{agent_P}}'),
        ('PV', '검토자'),           # P 검토자(담당자가 지정, 다중 가능)
        # claude 수정 (2026-12-28): Q 단계 추가 — P 단계(담당자+검토자)가 끝난 뒤 열린다. 기한 없음(사용자 결정)
        ('Q', '{{agent_Q}}'),
        ('QV', '검토자'),           # Q 검토자(담당자가 지정, 다중 가능)
        ('J', '{{agent_J}}'),
        ('O', '{{agent_O}}'),
        ('E', '{{agent_E}}'),
        ('EV', '검토자'),           # E 검토자(담당자가 지정, 다중 가능)
        # claude 수정 (2026-12-01): 후결자 분리 — RA 는 R 후결자(고정, RFG 팀), PA 는 제품 후결자(작성자가 지정한 PL)
        ('RA', 'R 후결자'),         # R 후결자(고정 1명, settings.POST_APPROVER_LOGINID, 3구역 병렬)
        ('PA', '제품 후결자'),       # 제품 후결자(상신 시 PL 중 지정, detail.post_approvers, 3구역 병렬)
        ('SA', '영업/기술지원 합의자'),  # PL 검토와 병렬(작성자가 상신 시 지정, 다중 가능)
        # claude 수정 (2026-11-13): System R 추가 — 2구역에서 R 과 병렬로 MAP 정보를 시스템이 검증(system_r.py)
        ('RS', 'System R'),
    ]

    ACTION_CHOICES = [
        ('pending', '대기'),
        ('approved', '합의'),
        ('rejected', '반려'),
        # (2026-08 이전) EV(2차 검토자)가 1명만 합의해도 단계가 끝나던 시절(OR)엔 남은 EV를
        # 이 값으로 닫았다. 지금은 EV도 전원 합의(AND)로 바뀌어 새로 생기지 않지만, 그 시절
        # 문서의 이력(누가 지정됐고 왜 판단하지 않았는지)을 보존하기 위해 선택지는 유지한다.
        ('skip', '건너뜀'),
    ]

    document = models.ForeignKey(
        RequestDocument, on_delete=models.CASCADE,
        related_name='approval_steps', verbose_name='의뢰서'
    )
    agent = models.CharField(max_length=2, choices=AGENT_CHOICES, verbose_name='담당 에이전트')
    action = models.CharField(
        max_length=10, choices=ACTION_CHOICES, default='pending', verbose_name='결재 결과'
    )
    acted_at = models.DateTimeField(null=True, blank=True, verbose_name='처리일시')
    comment = models.TextField(blank=True, verbose_name='의견')
    is_parallel = models.BooleanField(default=False, verbose_name='병렬 처리 여부')
    assignee = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True,
        related_name='assigned_steps', verbose_name='담당자'
    )
    assignee_name = models.CharField(max_length=100, blank=True, verbose_name='담당자 이름')
    # claude 수정 (2026-11-12): 실제 합의·반려 처리자 — 담당자(assignee)는 판정 로직이 쓰므로 그대로 두고,
    # 다른 사람(MASTER·같은 팀원)이 대신 처리하면 화면·메일·이력은 이 처리자를 보여 준다.
    # 이 필드 이전 데이터와 시스템 자동 반려는 비어 있다(그때는 담당자를 표시).
    acted_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True,
        related_name='acted_steps', verbose_name='처리자'
    )
    acted_by_name = models.CharField(max_length=100, blank=True, default='', verbose_name='처리자 이름')
    # claude 수정 (2026-11-30): 재합의로 대기중이 된 J/O 도 철회 확인 대상(관여한 팀)으로 남기기 위한 표시
    # 합의한 J/O 의 내용이 바뀌어 대기중으로 되돌릴 때(재개·진행 중 Partial Shot 변경) 담당자·처리자를 비우므로,
    # '이 단계 팀은 이미 관여했다'는 사실을 여기에 남긴다. 한 번 켜지면 끄지 않는다(docs/APPROVAL.md Case J·M).
    was_involved = models.BooleanField(default=False, verbose_name='관여 이력')
    round = models.PositiveSmallIntegerField(default=1, verbose_name='상신 회차')
    created_at = models.DateTimeField(auto_now_add=True, null=True, blank=True, verbose_name='생성일시')
    # 대기중 → 검토중 으로 바뀐 시각 — 검토중 클릭(claim_step)·R 지정(assign_step)·지정 PL 변경
    # (change_route 로 새로 추가된 PL) 시점에 기록하고, 검토중 취소(unclaim_step)·J/O 재합의 되돌림 시 비운다.
    # 그 밖에 상신 시점부터 담당자가
    # 정해져 바로 검토중인 단계는 기록하지 않으며, 화면은 그 경우 created_at 을 검토중 시작 시각으로
    # 쓴다(docs/APPROVAL.md).
    review_started_at = models.DateTimeField(null=True, blank=True, verbose_name='검토중 시작일시')
    due_date = models.DateField(null=True, blank=True, verbose_name='완료 기한')

    class Meta:
        verbose_name = '결재 단계'
        verbose_name_plural = '결재 단계 목록'
        ordering = ['round', 'id']

    def __str__(self):
        return f"{self.document.title} - AGENT {self.agent}: {self.action}"


# claude 수정 (2026-10-27): 공유 그룹 멤버가 대신 상신하는 경우 회차별 실제 상신자를 남기기 위해 추가
class RoundSubmission(models.Model):
    """회차별 실제 상신자 기록.

    의뢰자(RequestDocument.requester)는 최초 작성자로 고정되지만, 공유 그룹 멤버가 상신·재상신할 수
    있으므로 "그 회차를 누가 올렸는가"는 따로 남긴다. 결재 경로 탭의 '상신자' 행이 이 값을 쓰고,
    기록이 없는 회차(이 모델 도입 전 문서·이력 바로 등록)는 의뢰자로 표시한다.

    submit(1회차) · resubmit · requester-resubmit 에서 (document, round) 당 1행을 기록한다.
    """
    document = models.ForeignKey(
        RequestDocument, on_delete=models.CASCADE,
        related_name='round_submissions', verbose_name='의뢰서'
    )
    round = models.PositiveSmallIntegerField(verbose_name='상신 회차')
    submitter = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True,
        related_name='round_submissions', verbose_name='상신자'
    )
    # 계정이 삭제돼도 당시 상신자를 표시할 수 있도록 이름·이메일을 함께 복사해 둔다.
    submitter_name = models.CharField(max_length=100, blank=True, verbose_name='상신자 이름')
    submitter_email = models.EmailField(blank=True, verbose_name='상신자 이메일')
    submitted_at = models.DateTimeField(verbose_name='상신일시')

    class Meta:
        verbose_name = '회차별 상신자'
        verbose_name_plural = '회차별 상신자 목록'
        ordering = ['round']
        unique_together = ('document', 'round')

    def __str__(self):
        return f"{self.document_id} - {self.round}회차: {self.submitter_name}"


class PauseRequest(models.Model):
    """결재 중단(PAUSE) 요청.

    작성자가 진행 중(under_review) 결재에 대해 중단을 요청하면 생성되고,
    요청 시점의 현재(pending) 결재 단계 팀이 '전원' 확인하면 문서 상태가 pause 로 전이된다.
    작성자가 수정 후 재개(resume)하면 멈춘 단계부터 결재가 이어진다.

    한 문서에 활성 요청(state=requested/confirmed)은 1건만 존재한다.
    확인 현황은 target_step_ids(요청 시점 pending 단계 id) 대비 confirmed_step_ids 로 추적한다.
    """

    STATE_CHOICES = [
        ('requested', '요청됨'),      # 확인 대기 (문서는 아직 under_review)
        ('confirmed', '중단됨'),      # 전원 확인 → 문서 pause
        ('rejected', '거부됨'),       # 대상 단계가 거부 → 결재 계속
        ('cancelled', '취소됨'),      # 결재 진행/작성자 취소로 무효화
        ('resumed', '재개됨'),        # 작성자가 재개
    ]

    document = models.ForeignKey(
        RequestDocument, on_delete=models.CASCADE,
        related_name='pause_requests', verbose_name='의뢰서'
    )
    requester = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True,
        related_name='pause_requests', verbose_name='요청자'
    )
    requester_name = models.CharField(max_length=100, blank=True, verbose_name='요청자 이름')
    reason = models.TextField(verbose_name='중단 사유')
    round = models.PositiveSmallIntegerField(default=1, verbose_name='요청 회차')
    state = models.CharField(
        max_length=10, choices=STATE_CHOICES, default='requested', verbose_name='상태'
    )
    # 요청 시점의 현재(pending) 결재 단계 id 목록 — 이 단계 팀 전원이 확인해야 PAUSE 확정
    target_step_ids = models.JSONField(default=list, verbose_name='대상 단계 id')
    # '중단 확인'을 누른 단계 id 목록
    confirmed_step_ids = models.JSONField(default=list, verbose_name='확인된 단계 id')
    created_at = models.DateTimeField(auto_now_add=True, verbose_name='요청일시')
    confirmed_at = models.DateTimeField(null=True, blank=True, verbose_name='중단 확정일시')
    # claude 수정 (2026-11-04): 재개 시 O 합의 유지 판정(Case U)의 비교 기준 — 중단 확정 시점 내용
    # 중단이 확정되는 순간의 문서 additional_notes 원문. 재개 때 지금 내용과 비교해
    # Jayer·Oayer·MAP 정보가 그대로면 이미 합의한 O 를 초기화하지 않는다. 기존 행은 빈 값이다.
    content_snapshot = models.TextField(blank=True, default='', verbose_name='중단 확정 시점 내용(JSON)')

    class Meta:
        verbose_name = '중단 요청'
        verbose_name_plural = '중단 요청 목록'
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.document.title} - 중단({self.state})"

    def is_active(self):
        """확인 대기 또는 중단 확정 상태(진행 중인 요청)."""
        return self.state in ('requested', 'confirmed')

    # claude 수정 (2026-11-04): 재개 시 O 합의 유지 판정(Case U)용 스냅샷 파싱
    def get_content_snapshot(self):
        """중단 확정 시점 내용(content_snapshot)을 dict 로 파싱한다. 비었거나 깨졌으면 None."""
        if not self.content_snapshot:
            return None
        try:
            data = json.loads(self.content_snapshot)
        except (json.JSONDecodeError, TypeError):
            return None
        return data if isinstance(data, dict) else None


class WithdrawRequest(models.Model):
    """의뢰서 철회 요청.

    진행 중(under_review/submitted) 의뢰서의 철회는 즉시 처리되지 않는다. 의뢰자가 사유와
    함께 철회를 요청하면 생성되고, 요청 시점의 현재(pending) 결재 단계가 '전원' 확인해야
    철회가 확정된다. 확정되는 순간 **의뢰서가 완전히 삭제**된다(복구 불가).

    확인 대기(requested) 동안에는 결재가 동결되며, 이 구간에서만 요청자가 취소(cancelled)할
    수 있다. 대상 단계가 거부(rejected)하면 요청이 무효화되고 결재가 그대로 이어진다.

    한 문서에 활성 요청(state=requested)은 1건만 존재한다. 확인 현황은
    target_step_ids(요청 시점 pending 단계 id) 대비 confirmed_step_ids 로 추적한다.

    ⚠️ 철회가 확정되면 문서가 삭제되므로 이 레코드도 CASCADE 로 함께 사라진다 —
    'confirmed' 상태는 저장되지 않는다. 철회 이력은 삭제 직전에 `WithdrawSnapshot` 으로
    복사해 남긴다(2026-11-22 변경 — 그 전에는 서버 로그 `[WITHDRAW_DOCUMENT]` 에만 남았다).
    """

    STATE_CHOICES = [
        ('requested', '요청됨'),      # 확인 대기 (결재 동결)
        ('rejected', '거부됨'),       # 대상 단계가 거부 → 결재 계속
        ('cancelled', '취소됨'),      # 요청자가 취소 → 결재 계속
    ]

    document = models.ForeignKey(
        RequestDocument, on_delete=models.CASCADE,
        related_name='withdraw_requests', verbose_name='의뢰서'
    )
    requester = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True,
        related_name='withdraw_requests', verbose_name='요청자'
    )
    requester_name = models.CharField(max_length=100, blank=True, verbose_name='요청자 이름')
    reason = models.TextField(verbose_name='철회 사유')
    round = models.PositiveSmallIntegerField(default=1, verbose_name='요청 회차')
    state = models.CharField(
        max_length=10, choices=STATE_CHOICES, default='requested', verbose_name='상태'
    )
    # 요청 시점의 현재(pending) 결재 단계 id 목록 — 이 단계 전원이 확인해야 철회 확정
    target_step_ids = models.JSONField(default=list, verbose_name='대상 단계 id')
    # '철회 확인'을 누른 단계 id 목록
    confirmed_step_ids = models.JSONField(default=list, verbose_name='확인된 단계 id')
    # claude 수정 (2026-11-22): 철회 이력(WithdrawSnapshot)에 '누가 어느 팀으로 확인했는지'를 남기기 위한 확인 기록
    # [{step_id, agent, round, loginid, name, at}] — confirmed_step_ids 와 같은 순서로 쌓인다.
    confirmed_by = models.JSONField(default=list, blank=True, verbose_name='확인자 기록')
    created_at = models.DateTimeField(auto_now_add=True, verbose_name='요청일시')
    resolved_at = models.DateTimeField(null=True, blank=True, verbose_name='거부·취소일시')

    class Meta:
        verbose_name = '철회 요청'
        verbose_name_plural = '철회 요청 목록'
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.document.title} - 철회({self.state})"

    def is_active(self):
        """확인 대기 상태(결재가 동결된 진행 중 요청)."""
        return self.state == 'requested'


class Line(models.Model):
    """{{request.line}} 마스터 데이터"""
    name = models.CharField(max_length=50, unique=True, verbose_name='{{request.line}} 이름')
    order = models.PositiveSmallIntegerField(default=0, verbose_name='정렬 순서')
    is_active = models.BooleanField(default=True, verbose_name='활성 여부')

    class Meta:
        verbose_name = '{{request.line}}'
        verbose_name_plural = '{{request.line}} 목록'
        ordering = ['order', 'name']

    def __str__(self):
        return self.name


class ProcessProduct(models.Model):
    """외부 DB 에서 1 시간마다 동기화되는 {{request.process_selection}}-{{request.partid_selection}} 캐시"""
    line = models.CharField(max_length=50, verbose_name='{{request.line}}')
    process = models.CharField(max_length=200, verbose_name='{{request.process_selection}}')
    product_name = models.CharField(max_length=200, verbose_name='{{request.partid_selection}}')
    last_synced = models.DateTimeField(auto_now=True, verbose_name='동기화 시각')

    class Meta:
        verbose_name = '{{request.process_selection}}-{{request.partid_selection}} 캐시'
        verbose_name_plural = '{{request.process_selection}}-{{request.partid_selection}} 캐시 목록'
        indexes = [
            models.Index(fields=['line']),
            models.Index(fields=['line', 'process']),
        ]

    def __str__(self):
        return f"{self.line} / {self.process} / {self.product_name}"


class ProductProcessId(models.Model):
    """외부 DB 에서 1 시간마다 동기화되는 {{request.partid_selection}}-{{request.process_id}} 캐시"""
    line = models.CharField(max_length=50, verbose_name='{{request.line}}')
    product_name = models.CharField(max_length=200, verbose_name='{{request.partid_selection}}')
    process_id = models.CharField(max_length=200, verbose_name='{{request.process_id}}')
    last_synced = models.DateTimeField(auto_now=True, verbose_name='동기화 시각')

    class Meta:
        verbose_name = '{{request.partid_selection}}-{{request.process_id}} 캐시'
        verbose_name_plural = '{{request.partid_selection}}-{{request.process_id}} 캐시 목록'
        indexes = [
            models.Index(fields=['line']),
            models.Index(fields=['line', 'product_name']),
        ]

    def __str__(self):
        return f"{self.line} / {self.product_name} / {self.process_id}"


class DesignRule(models.Model):
    """외부 DB 에서 매일 1회 동기화되는 공정-디자인룰 캐시"""
    process = models.CharField(max_length=200, verbose_name='공정')
    design_rule = models.CharField(max_length=200, verbose_name='디자인룰')
    last_synced = models.DateTimeField(auto_now=True, verbose_name='동기화 시각')

    class Meta:
        verbose_name = '공정-디자인룰 캐시'
        verbose_name_plural = '공정-디자인룰 캐시 목록'
        indexes = [models.Index(fields=['process'], name='api_designrule_process_idx')]

    def __str__(self):
        return f"{self.process} / {self.design_rule}"


# claude 수정 (2026-10-29): 결재현황 MAP 목적 'MM/DD 예정' 배지용 DCQ 예정일 캐시 추가
class MapSchedule(models.Model):
    """외부 DB(DCQ) 에서 매일 1회 동기화되는 라인-제품 예정일 캐시.

    결재현황 MAP 목적 칸의 'MM/DD 예정' 배지가 (라인, 제품) 기준 가장 가까운 미래 날짜를 읽는다
    (docs/MAP_COMPLETION_MAIL.md 참고). 소스 값에 시간이 섞여 있어도 날짜만 저장한다.
    """
    line = models.CharField(max_length=50, verbose_name='{{request.line}}')
    process = models.CharField(max_length=200, blank=True, verbose_name='공정')
    product = models.CharField(max_length=200, verbose_name='{{request.partid_selection}}')
    scheduled_date = models.DateField(verbose_name='예정일')
    last_synced = models.DateTimeField(auto_now=True, verbose_name='동기화 시각')

    class Meta:
        verbose_name = 'MAP 예정일 캐시'
        verbose_name_plural = 'MAP 예정일 캐시 목록'
        indexes = [models.Index(fields=['line', 'product'], name='api_mapschedule_line_prod_idx')]

    def __str__(self):
        return f"{self.line} / {self.product} / {self.scheduled_date}"


class ProcessDesignRuleOverride(models.Model):
    """{{request.process_selection}} 단위 디자인룰 수동 매핑 (MASTER 전용).

    `DesignRule` 마스터에 없거나 서로 다른 디자인룰 2개 이상에 걸려 판정이 모호한
    {{request.process_selection}} 을 MASTER 가 직접 하나의 디자인룰로 확정한다.
    한 번 등록하면 같은 {{request.process_selection}} 을 쓴 과거·미래 의뢰서에 모두 적용된다.

    ⚠️ 스케줄러(`sync_design_rule`)는 `api_designrule` 을 DELETE 후 재적재하므로,
    수동 매핑은 반드시 이 별도 테이블에 보관해야 동기화 후에도 살아남는다.
    """
    process = models.CharField(
        max_length=200, unique=True, verbose_name='{{request.process_selection}}'
    )
    design_rule = models.CharField(max_length=200, verbose_name='디자인룰')
    created_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True,
        related_name='process_design_rule_overrides', verbose_name='등록자'
    )
    created_at = models.DateTimeField(auto_now_add=True, verbose_name='등록일시')
    updated_at = models.DateTimeField(auto_now=True, verbose_name='수정일시')

    class Meta:
        verbose_name = '{{request.process_selection}}-디자인룰 수동 매핑'
        verbose_name_plural = '{{request.process_selection}}-디자인룰 수동 매핑 목록'
        ordering = ['process']

    def __str__(self):
        return f"{self.process} → {self.design_rule}"


class DocumentDesignRuleOverride(models.Model):
    """의뢰서 단위 디자인룰 수동 매핑 (MASTER 전용).

    {{request.process_selection}} 단위 매핑으로 정리되지 않는 예외 의뢰서를 하나씩 지정한다.
    판정 우선순위상 `ProcessDesignRuleOverride` 보다 **우선**한다
    (상세는 docs/HOME_STATS.md 참조).
    """
    document = models.OneToOneField(
        RequestDocument, on_delete=models.CASCADE,
        related_name='design_rule_override', verbose_name='의뢰서'
    )
    design_rule = models.CharField(max_length=200, verbose_name='디자인룰')
    created_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True,
        related_name='document_design_rule_overrides', verbose_name='등록자'
    )
    created_at = models.DateTimeField(auto_now_add=True, verbose_name='등록일시')
    updated_at = models.DateTimeField(auto_now=True, verbose_name='수정일시')

    class Meta:
        verbose_name = '의뢰서-디자인룰 수동 매핑'
        verbose_name_plural = '의뢰서-디자인룰 수동 매핑 목록'
        ordering = ['-updated_at']

    def __str__(self):
        return f"[{self.document_id}] → {self.design_rule}"


class VOC(models.Model):
    """VOC (Voice of Customer) 모델"""

    CATEGORY_CHOICES = [
        ('inquiry', '문의'),
        ('error_report', '오류 신고'),
        ('feature_request', '기능 제안'),
        ('task_request', '작업 요청'),
    ]

    STATUS_CHOICES = [
        ('checking', '확인중'),
        ('completed', '완료'),
    ]

    # claude 수정 (2026-11-20): VOC 팀 필터 — 작성자 팀(역할)으로 나눠 보는 탭 구성. 이 7개 외 역할
    # (MASTER·NONE·PL_GL)과 빈 값은 '기타'(TEAM_FILTER_ETC)로 묶는다(VOCViewSet.get_queryset).
    TEAM_FILTER_ROLES = ('PL', 'TE_R', 'TE_P', 'TE_Q', 'TE_J', 'TE_O', 'TE_E')
    TEAM_FILTER_ETC = 'etc'
    # claude 수정 (2026-11-20): 작성자 팀원 전원에게 등록·답글 메일을 보내는 팀(mailer._voc_team_emails).
    # 이 외 역할(PL·PL_GL·MASTER·NONE)이 쓴 VOC 는 팀 발송이 없다.
    TEAM_MAIL_ROLES = ('TE_R', 'TE_P', 'TE_Q', 'TE_J', 'TE_O', 'TE_E')

    title = models.CharField(max_length=200, verbose_name='제목')
    # claude 수정 (2026-11-20): 유형 선택 폐지 — 화면·API·메일에서 쓰지 않는다. 기존 값 보존을 위해 컬럼만 남긴다.
    category = models.CharField(
        max_length=20, choices=CATEGORY_CHOICES, blank=True, default='', verbose_name='유형(미사용)'
    )
    # claude 수정 (2026-11-20): 등록 시점 작성자 팀(역할). 등록 시 서버가 request.user.role 로 확정하며
    # 이후 작성자 역할이 바뀌어도 그대로 둔다(팀 필터·표시 기준).
    submitter_role = models.CharField(max_length=10, blank=True, default='', verbose_name='작성자 팀(등록 시점 역할)')
    # 제출자 식별은 의뢰서(RequestDocument.requester)와 동일한 방식을 따른다 —
    # FK 를 진실의 원천으로 두고 등록 시 서버가 request.user 로 확정하며(views.VOCViewSet),
    # 본인 판정은 id 가 아니라 loginid 로 한다(doc_permissions.is_voc_submitter).
    submitter = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True,
        related_name='vocs', verbose_name='제출자'
    )
    submitter_name = models.CharField(max_length=100, verbose_name='제출자')
    submitter_email = models.EmailField(verbose_name='이메일')
    # claude 수정 (2026-11-20): 페이지 선택 폐지 — 화면·API·메일에서 쓰지 않는다. 기존 값 보존을 위해 컬럼만 남긴다.
    page = models.CharField(max_length=20, blank=True, default='', verbose_name='관련 페이지(미사용)')
    content = models.TextField(verbose_name='내용')
    response = models.TextField(blank=True, verbose_name='답변')
    status = models.CharField(
        max_length=20, choices=STATUS_CHOICES, default='checking', verbose_name='상태'
    )
    created_at = models.DateTimeField(auto_now_add=True, verbose_name='접수일')
    responded_at = models.DateTimeField(null=True, blank=True, verbose_name='답변일')

    class Meta:
        verbose_name = 'VOC'
        verbose_name_plural = 'VOC 목록'
        ordering = ['-created_at']

    def __str__(self):
        return f"[{self.status}] {self.title}"


class VocComment(models.Model):
    """VOC 댓글"""
    voc = models.ForeignKey(VOC, on_delete=models.CASCADE, related_name='comments', verbose_name='VOC')
    author_name = models.CharField(max_length=100, verbose_name='작성자')
    author_role = models.CharField(max_length=20, verbose_name='역할')
    author_email = models.EmailField(blank=True, default='', verbose_name='작성자 이메일')
    is_submitter = models.BooleanField(default=False, verbose_name='제출자 여부')
    content = models.TextField(verbose_name='내용')
    created_at = models.DateTimeField(auto_now_add=True, verbose_name='작성일시')

    class Meta:
        verbose_name = 'VOC 댓글'
        verbose_name_plural = 'VOC 댓글 목록'
        ordering = ['created_at']

    def __str__(self):
        return f"[{self.voc_id}] {self.author_name}: {self.content[:30]}"


# claude 수정 (2026-11-23): VOC @멘션 — 본문·답글에서 태그된 팀(AGENT R/P/Q/J/O/E)·사용자를 VOC 에 누적한다.
class VocMention(models.Model):
    """VOC 본문·답글의 @멘션으로 태그된 팀 또는 사용자 1건.

    한 번 태그되면 지우지 않는다 — 태그된 팀원·사용자는 이후 답글 메일도 계속 받고(mailer),
    태그된 팀의 탭·태그된 사용자의 '내 VOC' 에도 보인다(VOCViewSet.get_queryset).
    팀 태그면 team 에 역할 코드, 사용자 태그면 user 에 계정을 둔다(둘 중 하나만).
    """
    # 태그할 수 있는 팀 — AGENT 6팀. 제품 담당자·관리자는 태그 대상이 아니다(2026-11-23 사용자 결정).
    TEAM_ROLES = ('TE_R', 'TE_P', 'TE_Q', 'TE_J', 'TE_O', 'TE_E')

    voc = models.ForeignKey(VOC, on_delete=models.CASCADE, related_name='mentions', verbose_name='VOC')
    team = models.CharField(max_length=10, blank=True, default='', verbose_name='태그된 팀(역할 코드)')
    user = models.ForeignKey(
        User, on_delete=models.CASCADE, null=True, blank=True,
        related_name='voc_mentions', verbose_name='태그된 사용자'
    )
    created_at = models.DateTimeField(auto_now_add=True, verbose_name='태그일시')

    class Meta:
        verbose_name = 'VOC 멘션'
        verbose_name_plural = 'VOC 멘션 목록'
        ordering = ['created_at']

    def __str__(self):
        return f"[{self.voc_id}] @{self.team or self.user_id}"


class AdminNotice(models.Model):
    """관리팀 공지사항"""

    TEMPLATE_CHOICES = [
        ('notice', 'Notice'),
        ('release_note', 'Release Note'),
    ]

    template = models.CharField(max_length=20, choices=TEMPLATE_CHOICES, verbose_name='템플릿')
    date = models.DateField(verbose_name='날짜')
    title = models.CharField(max_length=200, verbose_name='제목')
    content = models.TextField(blank=True, verbose_name='내용')  # Notice 타입 전용
    items = models.JSONField(default=list, verbose_name='항목')   # Release Note 전용
    is_pinned = models.BooleanField(default=False, verbose_name='상단 고정')

    created_at = models.DateTimeField(auto_now_add=True, verbose_name='작성일')
    updated_at = models.DateTimeField(auto_now=True, verbose_name='수정일')

    class Meta:
        verbose_name = '공지사항'
        verbose_name_plural = '공지사항 목록'
        ordering = ['-is_pinned', '-date', '-created_at']

    def __str__(self):
        return f"[{self.template}] {self.title} ({self.date})"

class Guide(models.Model):
    """의뢰서 작성 가이드"""

    GUIDE_TYPE_CHOICES = [
        ('feature', '기능 가이드'),
        ('info', '정보 가이드'),
    ]

    guide_type = models.CharField(max_length=10, choices=GUIDE_TYPE_CHOICES, default='info', verbose_name='가이드 유형')
    feature_key = models.CharField(max_length=100, null=True, blank=True, unique=True, verbose_name='기능 키')
    title = models.CharField(max_length=200, verbose_name='제목')
    content = models.TextField(verbose_name='내용 (HTML)')
    author_name = models.CharField(max_length=100, verbose_name='작성자 이름')
    author_role = models.CharField(max_length=20, verbose_name='작성자 역할')
    created_at = models.DateTimeField(auto_now_add=True, verbose_name='작성일')
    updated_at = models.DateTimeField(auto_now=True, verbose_name='수정일')

    class Meta:
        verbose_name = '가이드'
        verbose_name_plural = '가이드 목록'
        ordering = ['-created_at']

    def __str__(self):
        return f"[{self.guide_type}] {self.title}"


class PhotoStepS1(models.Model):
    """line1 라인 {{request.col_step}} 정보 중 eqptype='PMAINF' 전용 (스케줄러 동기화)"""
    processid = models.CharField(max_length=200, verbose_name='{{request.process_id}} ID')
    stepseq = models.CharField(max_length=200, verbose_name='{{request.col_step}}SEQ')
    descript = models.CharField(max_length=200, verbose_name='{{request.process_selection}}명')
    recipeid = models.CharField(max_length=200, verbose_name='Recipe ID')
    areaname = models.CharField(max_length=50, verbose_name='영역명')
    eqptype = models.CharField(max_length=50, verbose_name='장비 타입')
    layerid = models.CharField(max_length=200, blank=True, verbose_name='레이어 ID')
    updated = models.CharField(max_length=50, blank=True, verbose_name='업데이트')
    last_synced = models.DateTimeField(auto_now=True, verbose_name='동기화 시각')

    class Meta:
        verbose_name = 'line1 {{request.col_step}} 정보(PMAINF)'
        verbose_name_plural = 'line1 {{request.col_step}} 정보(PMAINF) 목록'
        indexes = [
            models.Index(fields=['processid'], name='api_pstep_line1_processid_idx'),
            models.Index(fields=['processid', 'eqptype'], name='api_pstep_line1_prcid_eqp_idx'),
        ]

    def __str__(self):
        return f"line1 / {self.processid} / {self.stepseq} / {self.descript} / {self.eqptype}"


class PhotoStepS3(models.Model):
    """line3 라인 {{request.col_step}} 정보 중 eqptype='PMAINF' 전용 (스케줄러 동기화)"""
    processid = models.CharField(max_length=200, verbose_name='{{request.process_id}} ID')
    stepseq = models.CharField(max_length=200, verbose_name='{{request.col_step}}SEQ')
    descript = models.CharField(max_length=200, verbose_name='{{request.process_selection}}명')
    recipeid = models.CharField(max_length=200, verbose_name='Recipe ID')
    areaname = models.CharField(max_length=50, verbose_name='영역명')
    eqptype = models.CharField(max_length=50, verbose_name='장비 타입')
    layerid = models.CharField(max_length=200, blank=True, verbose_name='레이어 ID')
    updated = models.CharField(max_length=50, blank=True, verbose_name='업데이트')
    last_synced = models.DateTimeField(auto_now=True, verbose_name='동기화 시각')

    class Meta:
        verbose_name = 'line3 {{request.col_step}} 정보(PMAINF)'
        verbose_name_plural = 'line3 {{request.col_step}} 정보(PMAINF) 목록'
        indexes = [
            models.Index(fields=['processid'], name='api_pstep_line3_processid_idx'),
            models.Index(fields=['processid', 'eqptype'], name='api_pstep_line3_prcid_eqp_idx'),
        ]

    def __str__(self):
        return f"line3 / {self.processid} / {self.stepseq} / {self.descript} / {self.eqptype}"


class PhotoStepS4(models.Model):
    """line4 라인 {{request.col_step}} 정보 중 eqptype='PMAINF' 전용 (스케줄러 동기화)"""
    processid = models.CharField(max_length=200, verbose_name='{{request.process_id}} ID')
    stepseq = models.CharField(max_length=200, verbose_name='{{request.col_step}}SEQ')
    descript = models.CharField(max_length=200, verbose_name='{{request.process_selection}}명')
    recipeid = models.CharField(max_length=200, verbose_name='Recipe ID')
    areaname = models.CharField(max_length=50, verbose_name='영역명')
    eqptype = models.CharField(max_length=50, verbose_name='장비 타입')
    layerid = models.CharField(max_length=200, blank=True, verbose_name='레이어 ID')
    updated = models.CharField(max_length=50, blank=True, verbose_name='업데이트')
    last_synced = models.DateTimeField(auto_now=True, verbose_name='동기화 시각')

    class Meta:
        verbose_name = 'line4 {{request.col_step}} 정보(PMAINF)'
        verbose_name_plural = 'line4 {{request.col_step}} 정보(PMAINF) 목록'
        indexes = [
            models.Index(fields=['processid'], name='api_pstep_line4_processid_idx'),
            models.Index(fields=['processid', 'eqptype'], name='api_pstep_line4_prcid_eqp_idx'),
        ]

    def __str__(self):
        return f"line4 / {self.processid} / {self.stepseq} / {self.descript} / {self.eqptype}"


class PhotoStepS5(models.Model):
    """line5 라인 {{request.col_step}} 정보 중 eqptype='PMAINF' 전용 (스케줄러 동기화)"""
    processid = models.CharField(max_length=200, verbose_name='{{request.process_id}} ID')
    stepseq = models.CharField(max_length=200, verbose_name='{{request.col_step}}SEQ')
    descript = models.CharField(max_length=200, verbose_name='{{request.process_selection}}명')
    recipeid = models.CharField(max_length=200, verbose_name='Recipe ID')
    areaname = models.CharField(max_length=50, verbose_name='영역명')
    eqptype = models.CharField(max_length=50, verbose_name='장비 타입')
    layerid = models.CharField(max_length=200, blank=True, verbose_name='레이어 ID')
    updated = models.CharField(max_length=50, blank=True, verbose_name='업데이트')
    last_synced = models.DateTimeField(auto_now=True, verbose_name='동기화 시각')

    class Meta:
        verbose_name = 'line5 {{request.col_step}} 정보(PMAINF)'
        verbose_name_plural = 'line5 {{request.col_step}} 정보(PMAINF) 목록'
        indexes = [
            models.Index(fields=['processid'], name='api_pstep_line5_processid_idx'),
            models.Index(fields=['processid', 'eqptype'], name='api_pstep_line5_prcid_eqp_idx'),
        ]

    def __str__(self):
        return f"line5 / {self.processid} / {self.stepseq} / {self.descript} / {self.eqptype}"


class PhotoStepS1Ov(models.Model):
    """line1 라인 {{request.col_step}} 정보 중 eqptype='POVLAY' 전용 (스케줄러 동기화)"""
    processid = models.CharField(max_length=200, verbose_name='{{request.process_id}} ID')
    stepseq = models.CharField(max_length=200, verbose_name='{{request.col_step}}SEQ')
    descript = models.CharField(max_length=200, verbose_name='{{request.process_selection}}명')
    recipeid = models.CharField(max_length=200, verbose_name='Recipe ID')
    areaname = models.CharField(max_length=50, verbose_name='영역명')
    eqptype = models.CharField(max_length=50, verbose_name='장비 타입')
    layerid = models.CharField(max_length=200, blank=True, verbose_name='레이어 ID')
    updated = models.CharField(max_length=50, blank=True, verbose_name='업데이트')
    last_synced = models.DateTimeField(auto_now=True, verbose_name='동기화 시각')

    class Meta:
        db_table = 'api_photosteps1_ov'
        verbose_name = 'line1 {{request.col_step}} 정보(POVLAY)'
        verbose_name_plural = 'line1 {{request.col_step}} 정보(POVLAY) 목록'
        indexes = [
            models.Index(fields=['processid'], name='api_pstep_line1_ov_prcid_idx'),
        ]

    def __str__(self):
        return f"line1_ov / {self.processid} / {self.stepseq} / {self.descript}"


class PhotoStepS3Ov(models.Model):
    """line3 라인 {{request.col_step}} 정보 중 eqptype='POVLAY' 전용 (스케줄러 동기화)"""
    processid = models.CharField(max_length=200, verbose_name='{{request.process_id}} ID')
    stepseq = models.CharField(max_length=200, verbose_name='{{request.col_step}}SEQ')
    descript = models.CharField(max_length=200, verbose_name='{{request.process_selection}}명')
    recipeid = models.CharField(max_length=200, verbose_name='Recipe ID')
    areaname = models.CharField(max_length=50, verbose_name='영역명')
    eqptype = models.CharField(max_length=50, verbose_name='장비 타입')
    layerid = models.CharField(max_length=200, blank=True, verbose_name='레이어 ID')
    updated = models.CharField(max_length=50, blank=True, verbose_name='업데이트')
    last_synced = models.DateTimeField(auto_now=True, verbose_name='동기화 시각')

    class Meta:
        db_table = 'api_photosteps3_ov'
        verbose_name = 'line3 {{request.col_step}} 정보(POVLAY)'
        verbose_name_plural = 'line3 {{request.col_step}} 정보(POVLAY) 목록'
        indexes = [
            models.Index(fields=['processid'], name='api_pstep_line3_ov_prcid_idx'),
        ]

    def __str__(self):
        return f"line3_ov / {self.processid} / {self.stepseq} / {self.descript}"


class PhotoStepS4Ov(models.Model):
    """line4 라인 {{request.col_step}} 정보 중 eqptype='POVLAY' 전용 (스케줄러 동기화)"""
    processid = models.CharField(max_length=200, verbose_name='{{request.process_id}} ID')
    stepseq = models.CharField(max_length=200, verbose_name='{{request.col_step}}SEQ')
    descript = models.CharField(max_length=200, verbose_name='{{request.process_selection}}명')
    recipeid = models.CharField(max_length=200, verbose_name='Recipe ID')
    areaname = models.CharField(max_length=50, verbose_name='영역명')
    eqptype = models.CharField(max_length=50, verbose_name='장비 타입')
    layerid = models.CharField(max_length=200, blank=True, verbose_name='레이어 ID')
    updated = models.CharField(max_length=50, blank=True, verbose_name='업데이트')
    last_synced = models.DateTimeField(auto_now=True, verbose_name='동기화 시각')

    class Meta:
        db_table = 'api_photosteps4_ov'
        verbose_name = 'line4 {{request.col_step}} 정보(POVLAY)'
        verbose_name_plural = 'line4 {{request.col_step}} 정보(POVLAY) 목록'
        indexes = [
            models.Index(fields=['processid'], name='api_pstep_line4_ov_prcid_idx'),
        ]

    def __str__(self):
        return f"line4_ov / {self.processid} / {self.stepseq} / {self.descript}"


class PhotoStepS5Ov(models.Model):
    """line5 라인 {{request.col_step}} 정보 중 eqptype='POVLAY' 전용 (스케줄러 동기화)"""
    processid = models.CharField(max_length=200, verbose_name='{{request.process_id}} ID')
    stepseq = models.CharField(max_length=200, verbose_name='{{request.col_step}}SEQ')
    descript = models.CharField(max_length=200, verbose_name='{{request.process_selection}}명')
    recipeid = models.CharField(max_length=200, verbose_name='Recipe ID')
    areaname = models.CharField(max_length=50, verbose_name='영역명')
    eqptype = models.CharField(max_length=50, verbose_name='장비 타입')
    layerid = models.CharField(max_length=200, blank=True, verbose_name='레이어 ID')
    updated = models.CharField(max_length=50, blank=True, verbose_name='업데이트')
    last_synced = models.DateTimeField(auto_now=True, verbose_name='동기화 시각')

    class Meta:
        db_table = 'api_photosteps5_ov'
        verbose_name = 'line5 {{request.col_step}} 정보(POVLAY)'
        verbose_name_plural = 'line5 {{request.col_step}} 정보(POVLAY) 목록'
        indexes = [
            models.Index(fields=['processid'], name='api_pstep_line5_ov_prcid_idx'),
        ]

    def __str__(self):
        return f"line5_ov / {self.processid} / {self.stepseq} / {self.descript}"


class PhotoStepS1Cd(models.Model):
    """line1 라인 {{request.col_step}} 정보 중 eqptype='XXXXXX'(임시값, 추후 실제 값으로 교체 필요) 전용
    (스케줄러 동기화)
    """
    processid = models.CharField(max_length=200, verbose_name='{{request.process_id}} ID')
    stepseq = models.CharField(max_length=200, verbose_name='{{request.col_step}}SEQ')
    descript = models.CharField(max_length=200, verbose_name='{{request.process_selection}}명')
    recipeid = models.CharField(max_length=200, verbose_name='Recipe ID')
    areaname = models.CharField(max_length=50, verbose_name='영역명')
    eqptype = models.CharField(max_length=50, verbose_name='장비 타입')
    layerid = models.CharField(max_length=200, blank=True, verbose_name='레이어 ID')
    updated = models.CharField(max_length=50, blank=True, verbose_name='업데이트')
    last_synced = models.DateTimeField(auto_now=True, verbose_name='동기화 시각')

    class Meta:
        db_table = 'api_photosteps1_cd'
        verbose_name = 'line1 {{request.col_step}} 정보(XXXXXX)'
        verbose_name_plural = 'line1 {{request.col_step}} 정보(XXXXXX) 목록'
        indexes = [
            models.Index(fields=['processid'], name='api_pstep_line1_cd_prcid_idx'),
        ]

    def __str__(self):
        return f"line1_cd / {self.processid} / {self.stepseq} / {self.descript}"


class PhotoStepS3Cd(models.Model):
    """line3 라인 {{request.col_step}} 정보 중 eqptype='XXXXXX'(임시값, 추후 실제 값으로 교체 필요) 전용
    (스케줄러 동기화)
    """
    processid = models.CharField(max_length=200, verbose_name='{{request.process_id}} ID')
    stepseq = models.CharField(max_length=200, verbose_name='{{request.col_step}}SEQ')
    descript = models.CharField(max_length=200, verbose_name='{{request.process_selection}}명')
    recipeid = models.CharField(max_length=200, verbose_name='Recipe ID')
    areaname = models.CharField(max_length=50, verbose_name='영역명')
    eqptype = models.CharField(max_length=50, verbose_name='장비 타입')
    layerid = models.CharField(max_length=200, blank=True, verbose_name='레이어 ID')
    updated = models.CharField(max_length=50, blank=True, verbose_name='업데이트')
    last_synced = models.DateTimeField(auto_now=True, verbose_name='동기화 시각')

    class Meta:
        db_table = 'api_photosteps3_cd'
        verbose_name = 'line3 {{request.col_step}} 정보(XXXXXX)'
        verbose_name_plural = 'line3 {{request.col_step}} 정보(XXXXXX) 목록'
        indexes = [
            models.Index(fields=['processid'], name='api_pstep_line3_cd_prcid_idx'),
        ]

    def __str__(self):
        return f"line3_cd / {self.processid} / {self.stepseq} / {self.descript}"


class PhotoStepS4Cd(models.Model):
    """line4 라인 {{request.col_step}} 정보 중 eqptype='XXXXXX'(임시값, 추후 실제 값으로 교체 필요) 전용
    (스케줄러 동기화)
    """
    processid = models.CharField(max_length=200, verbose_name='{{request.process_id}} ID')
    stepseq = models.CharField(max_length=200, verbose_name='{{request.col_step}}SEQ')
    descript = models.CharField(max_length=200, verbose_name='{{request.process_selection}}명')
    recipeid = models.CharField(max_length=200, verbose_name='Recipe ID')
    areaname = models.CharField(max_length=50, verbose_name='영역명')
    eqptype = models.CharField(max_length=50, verbose_name='장비 타입')
    layerid = models.CharField(max_length=200, blank=True, verbose_name='레이어 ID')
    updated = models.CharField(max_length=50, blank=True, verbose_name='업데이트')
    last_synced = models.DateTimeField(auto_now=True, verbose_name='동기화 시각')

    class Meta:
        db_table = 'api_photosteps4_cd'
        verbose_name = 'line4 {{request.col_step}} 정보(XXXXXX)'
        verbose_name_plural = 'line4 {{request.col_step}} 정보(XXXXXX) 목록'
        indexes = [
            models.Index(fields=['processid'], name='api_pstep_line4_cd_prcid_idx'),
        ]

    def __str__(self):
        return f"line4_cd / {self.processid} / {self.stepseq} / {self.descript}"


class PhotoStepS5Cd(models.Model):
    """line5 라인 {{request.col_step}} 정보 중 eqptype='XXXXXX'(임시값, 추후 실제 값으로 교체 필요) 전용
    (스케줄러 동기화)
    """
    processid = models.CharField(max_length=200, verbose_name='{{request.process_id}} ID')
    stepseq = models.CharField(max_length=200, verbose_name='{{request.col_step}}SEQ')
    descript = models.CharField(max_length=200, verbose_name='{{request.process_selection}}명')
    recipeid = models.CharField(max_length=200, verbose_name='Recipe ID')
    areaname = models.CharField(max_length=50, verbose_name='영역명')
    eqptype = models.CharField(max_length=50, verbose_name='장비 타입')
    layerid = models.CharField(max_length=200, blank=True, verbose_name='레이어 ID')
    updated = models.CharField(max_length=50, blank=True, verbose_name='업데이트')
    last_synced = models.DateTimeField(auto_now=True, verbose_name='동기화 시각')

    class Meta:
        db_table = 'api_photosteps5_cd'
        verbose_name = 'line5 {{request.col_step}} 정보(XXXXXX)'
        verbose_name_plural = 'line5 {{request.col_step}} 정보(XXXXXX) 목록'
        indexes = [
            models.Index(fields=['processid'], name='api_pstep_line5_cd_prcid_idx'),
        ]

    def __str__(self):
        return f"line5_cd / {self.processid} / {self.stepseq} / {self.descript}"


class PhotoStepChangeLog(models.Model):
    """스텝 테이블(api_photosteps1/3~5 및 _ov/_cd 하위 테이블) 동기화 시 감지된 변경 이력.

    `_write_step_if_changed()`(scheduler.py) 가 기존/신규 키 집합을 비교해 다를 때만
    이 로그를 남긴다 - 매 동기화 사이클마다 생기는 것이 아니라 "실제로 변경됐을 때"만 생성된다.
    같은 diff 호출(=같은 테이블의 같은 변경 감지 시점)에서 나온 행들은 sync_run_id 로 묶인다.
    """
    TABLE_TYPE_MF = 'MF'
    TABLE_TYPE_OV = 'OV'
    TABLE_TYPE_CD = 'CD'
    TABLE_TYPE_CHOICES = [
        (TABLE_TYPE_MF, 'PMAINF'),
        (TABLE_TYPE_OV, 'POVLAY'),
        (TABLE_TYPE_CD, 'XXXXXX'),
    ]
    CHANGE_ADDED = 'added'
    CHANGE_REMOVED = 'removed'
    CHANGE_TYPE_CHOICES = [
        (CHANGE_ADDED, '추가'),
        (CHANGE_REMOVED, '삭제'),
    ]

    sync_run_id = models.UUIDField(verbose_name='동기화 실행 ID')
    line = models.CharField(max_length=50, verbose_name='{{request.line}}')
    table_type = models.CharField(max_length=10, choices=TABLE_TYPE_CHOICES, verbose_name='테이블 구분')
    processid = models.CharField(max_length=200, verbose_name='{{request.process_id}} ID')
    change_type = models.CharField(max_length=10, choices=CHANGE_TYPE_CHOICES, verbose_name='변경 종류')
    stepseq = models.CharField(max_length=200, verbose_name='{{request.col_step}}SEQ')
    descript = models.CharField(max_length=200, verbose_name='{{request.process_selection}}명')
    recipeid = models.CharField(max_length=200, verbose_name='Recipe ID')
    areaname = models.CharField(max_length=50, verbose_name='영역명')
    eqptype = models.CharField(max_length=50, verbose_name='장비 타입')
    layerid = models.CharField(max_length=200, blank=True, verbose_name='레이어 ID')
    updated = models.CharField(max_length=50, blank=True, verbose_name='업데이트')
    # auto_now_add 대신 _record_step_changes() 가 한 배치(같은 sync_run_id) 전체에
    # 동일한 timezone.now() 값을 명시적으로 채운다 - bulk_create 시 행마다 시각이
    # 미세하게 달라질 여지를 없애 같은 배치는 항상 같은 detected_at 을 갖도록 보장한다.
    detected_at = models.DateTimeField(verbose_name='감지 시각')

    class Meta:
        verbose_name = '{{request.col_step}} 변경 이력'
        verbose_name_plural = '{{request.col_step}} 변경 이력 목록'
        ordering = ['-detected_at', 'id']
        indexes = [
            models.Index(fields=['-detected_at'], name='api_pstep_chg_detected_idx'),
            models.Index(fields=['sync_run_id', 'processid'], name='api_pstep_chg_run_pid_idx'),
        ]

    def __str__(self):
        return f"{self.line}/{self.table_type} / {self.processid} / {self.change_type}"


class MapName(models.Model):
    """외부 DB 에서 1시간마다 동기화되는 라인별 partid 캐시"""
    lineid = models.CharField(max_length=50, verbose_name='라인 ID')
    partid = models.CharField(max_length=200, verbose_name='Part ID')
    AAA1 = models.CharField(max_length=200, null=True, blank=True, verbose_name='AAA1')
    AAA2 = models.CharField(max_length=200, null=True, blank=True, verbose_name='AAA2')
    AAA3 = models.CharField(max_length=200, null=True, blank=True, verbose_name='AAA3')
    # claude 수정 (2026-11-13): AAA4 — '숫자 확인 값'과 비교하는 System R 검증 항목(system_r.check_num_check_aaa4)에 쓴다
    AAA4 = models.CharField(max_length=200, null=True, blank=True, verbose_name='AAA4')
    # claude 수정 (2026-11-13): AAA5(Map Option 번호 '1|2|3|4', 옵션 없으면 빈 값)·AAA6(CLONE 검증값, 빈 값 가능) — System R 검증 항목에 쓴다
    AAA5 = models.CharField(max_length=200, null=True, blank=True, verbose_name='AAA5')
    AAA6 = models.CharField(max_length=200, null=True, blank=True, verbose_name='AAA6')
    # claude 수정 (2026-12-08): AAA7(숫자, 아직 쓰는 곳 없음)·AAA8(숫자 1개, 적용된 Map Option 키워드 매칭) 추가 — 빈 값 가능
    AAA7 = models.CharField(max_length=200, null=True, blank=True, verbose_name='AAA7')
    AAA8 = models.CharField(max_length=200, null=True, blank=True, verbose_name='AAA8')
    last_synced = models.DateTimeField(auto_now=True, verbose_name='동기화 시각')

    class Meta:
        verbose_name = 'MAP 이름 캐시'
        verbose_name_plural = 'MAP 이름 캐시 목록'
        indexes = [
            models.Index(fields=['lineid'], name='api_mapname_lineid_idx'),
        ]

    def __str__(self):
        return f"{self.lineid} / {self.partid}"


class MapTable(models.Model):
    """외부 DB 에서 1시간마다 동기화되는 MAP 테이블 캐시"""
    # m 값이 이 값과 같으면 "CC 존재"로 판정한다(의뢰 상세 MAP 정보 탭, 2026-09 추가).
    CC_MARK = '777'

    lineid = models.CharField(max_length=50, null=True, blank=True, verbose_name='라인 ID')
    partid = models.CharField(max_length=200, null=True, blank=True, verbose_name='Part ID')
    m = models.CharField(max_length=200, null=True, blank=True, verbose_name='M')
    s = models.CharField(max_length=200, null=True, blank=True, verbose_name='S')
    last_synced = models.DateTimeField(auto_now=True, verbose_name='동기화 시각')

    class Meta:
        verbose_name = 'MAP 테이블 캐시'
        verbose_name_plural = 'MAP 테이블 캐시 목록'

    def __str__(self):
        return f"{self.lineid} / {self.partid}"


class ProductBarcode(models.Model):
    """외부 DB 에서 1시간마다 동기화되는 바코드-품목 캐시"""
    n7mto_date = models.CharField(max_length=200, null=True, blank=True, verbose_name='MTO Date')
    n7cancel_date = models.CharField(max_length=200, null=True, blank=True, verbose_name='Cancel Date')
    n7cancel_ok = models.CharField(max_length=200, null=True, blank=True, verbose_name='Cancel OK')
    n7c_layer_num = models.CharField(max_length=200, verbose_name='Layer Num')
    n7prod_code = models.CharField(max_length=200, verbose_name='Product Code')
    n7barcode = models.CharField(max_length=200, verbose_name='Barcode')
    n7material_spec = models.CharField(max_length=500, null=True, blank=True, verbose_name='Material Spec')
    last_synced = models.DateTimeField(auto_now=True, verbose_name='동기화 시각')

    class Meta:
        verbose_name = '바코드-품목 캐시'
        verbose_name_plural = '바코드-품목 캐시 목록'

    def __str__(self):
        return f"{self.n7prod_code} / {self.n7mto_date} / {self.n7c_layer_num}"


# claude 수정 (2026-10-27): 공유가 상신 이후에도 이어지고 반려 메일이 공유 그룹 멤버에게도 가도록 바뀐 점을 설명에 반영
class UserGroup(models.Model):
    """나만의 그룹 — 같은 역할 사용자 묶음 (멤버만 조회·관리 가능).

    쓰임새는 두 가지다.
    - 상신 모달의 통보처: 그룹을 골라 멤버 전원을 통보처(detail.notifiers)에 한 번에 추가
    - 의뢰서 공유: 작성자가 문서마다 그룹 1개를 지정하면(RequestDocument.shared_group)
      그 그룹 멤버만 해당 draft 를 조회할 수 있고, 상신 이후(진행 중·반려·중단)에도 의뢰자와 함께
      수정·상신·재상신·중단/재개 등 의뢰자 기능을 쓴다(doc_permissions.acts_as_requester).
      그래서 반려 메일은 공유 그룹 멤버에게도 간다(mailer.resolve_reject_recipients). 그 외 메일의
      수신자 기준은 아니다.
    """
    name       = models.CharField(max_length=100, verbose_name='그룹 이름')
    creator    = models.ForeignKey(
        'UserProfile', on_delete=models.CASCADE,
        related_name='created_groups', verbose_name='생성자'
    )
    members    = models.ManyToManyField(
        'UserProfile', related_name='member_groups',
        blank=True, verbose_name='그룹 멤버'
    )
    created_at = models.DateTimeField(auto_now_add=True, verbose_name='생성일')

    class Meta:
        unique_together = ('creator', 'name')
        verbose_name = '나만의 그룹'
        verbose_name_plural = '나만의 그룹 목록'
        ordering = ['-created_at']

    def __str__(self):
        return f"[{self.creator.loginid}] {self.name}"


# 주소록 구성원·통보처 이메일 생성 규칙(2026-08) — 로컬 User 테이블 조회 대신 loginid 로 규칙 생성.
# AddressBookSerializer(표시용)와 mailer.resolve_notifier_recipients(발송용) 양쪽이 함께 쓴다.
ADDRESS_BOOK_MAIL_DOMAIN = 'company.com'


class AddressBook(models.Model):
    """주소록 — 통보처로 자주 쓰는 사람 묶음을 이름 붙여 저장(본인 전용).

    상신 모달에서 '통보처 불러오기'로 members 를 detail.notifiers 에 채워넣는다.
    members 는 통보처(detail.notifiers)와 동일한 [{loginid, name}] 포맷의 JSON 문자열로
    저장해, 발송 로직(resolve_notifier_recipients)이 그대로 재사용되도록 한다.
    """
    owner      = models.ForeignKey(
        'UserProfile', on_delete=models.CASCADE,
        related_name='address_books', verbose_name='소유자'
    )
    name       = models.CharField(max_length=100, verbose_name='주소록 이름')
    members    = models.TextField(
        default='[]', blank=True,
        verbose_name='구성원 목록(JSON: [{loginid, name}])'
    )
    created_at = models.DateTimeField(auto_now_add=True, verbose_name='생성일')
    updated_at = models.DateTimeField(auto_now=True, verbose_name='수정일')

    class Meta:
        unique_together = ('owner', 'name')
        verbose_name = '주소록'
        verbose_name_plural = '주소록 목록'
        ordering = ['-updated_at']

    def __str__(self):
        return f"[{self.owner.loginid}] {self.name}"

    def get_members(self):
        """members JSON 을 파싱해 [{loginid, name}] 리스트로 반환. 손상 시 빈 리스트."""
        import json
        try:
            data = json.loads(self.members or '[]')
            return data if isinstance(data, list) else []
        except (ValueError, TypeError):
            return []


class MailNotification(models.Model):
    """결재 알림 메일 발송 큐 (영속 outbox)

    각 결재 전이 시점에 행을 적재(enqueue)하고, APScheduler 잡
    `process_mail_queue` 가 주기적으로 DXHUB 메일 API 로 발송한다.
    발송 실패 시 `attempts` 를 누적하며 `max_attempts` 회까지 재시도한다.
    DB 에 영속되므로 서버 재시작에도 재시도 상태가 보존된다.
    """

    EVENT_CHOICES = [
        ('stage_arrival', '단계 도착'),
        ('rejected', '반려'),
        ('approved', '승인 완료'),
        ('notify_submitted', '상신 통보(통보처)'),
        ('notify_approved', '결재 완료 통보(통보처)'),
        # 철회 (2026-08) — event_type 은 max_length=20 이므로 아래 키 길이를 넘기지 않는다.
        ('withdraw_requested', '철회 요청'),
        ('withdraw_completed', '철회 완료'),
        ('withdraw_rejected', '철회 거부'),
        ('withdraw_cancelled', '철회 요청 취소'),
        ('voc_created', 'VOC 등록'),
        ('voc_comment', 'VOC 댓글'),
        ('rtdb_sync_failed', 'RTDB 동기화 실패'),
        ('dcq_sync_failed', 'DCQ 동기화 실패'),
        # 기존에 이미 발송 중이었으나 누락됐던 라벨 보완 (2026-09)
        ('notify_p_completed', 'P 단계 완료 통보'),
        # 중단(PAUSE) 전 구간 + 삭제·후결자 제거 (2026-09 추가)
        ('pause_requested', '중단 요청'),
        ('pause_confirmed', '중단 확정'),
        ('pause_rejected', '중단 거부'),
        ('pause_resumed', '결재 재개'),
        ('document_deleted', '의뢰서 삭제'),
        ('post_approver_removed', '후결자 제외'),
        # 결재 경로 변경으로 PL/영업·기술지원 합의자가 제외됨 (2026-10 추가)
        ('route_member_removed', '결재선 제외'),
        # R/J/O 완료 → P 팀 통보 (2026-09 추가)
        ('notify_rjo_completed', 'R/J/O 완료 통보'),
        # claude 수정 (2026-11-13): System R 보류(MAP 데이터 불일치) → R 담당자·검토자 확인 요청
        ('system_r_hold', 'System R 확인 요청'),
    ]

    STATUS_CHOICES = [
        ('pending', '대기'),
        ('sent', '발송 완료'),
        ('failed', '발송 실패'),
    ]

    document = models.ForeignKey(
        RequestDocument, on_delete=models.SET_NULL, null=True, blank=True,
        related_name='mail_notifications', verbose_name='의뢰서'
    )
    event_type = models.CharField(
        max_length=32, choices=EVENT_CHOICES, verbose_name='이벤트 유형'
    )
    recipients = models.JSONField(default=list, verbose_name='수신자 이메일 목록')
    subject = models.CharField(max_length=500, verbose_name='제목')
    contents = models.TextField(verbose_name='본문(HTML)')
    status = models.CharField(
        max_length=10, choices=STATUS_CHOICES, default='pending', verbose_name='상태'
    )
    attempts = models.PositiveSmallIntegerField(default=0, verbose_name='시도 횟수')
    max_attempts = models.PositiveSmallIntegerField(default=5, verbose_name='최대 시도 횟수')
    last_error = models.TextField(blank=True, verbose_name='마지막 에러')
    created_at = models.DateTimeField(auto_now_add=True, verbose_name='적재일시')
    sent_at = models.DateTimeField(null=True, blank=True, verbose_name='발송일시')

    class Meta:
        verbose_name = '결재 알림 메일'
        verbose_name_plural = '결재 알림 메일 목록'
        ordering = ['created_at']
        indexes = [
            models.Index(fields=['status'], name='api_mailnoti_status_idx'),
        ]

    def __str__(self):
        return f"[{self.status}] {self.event_type} → {self.recipients}"


class VocHistory(models.Model):
    """VOC 처리 이력 - 프론트엔드 VocHistory 타입과 1:1 매핑"""

    ACTION_CHOICES = [
        ('checking', '확인중'),
        ('completed', '완료'),
    ]

    voc = models.ForeignKey(
        VOC, on_delete=models.CASCADE,
        related_name='histories', verbose_name='VOC'
    )
    action = models.CharField(
        max_length=20, choices=ACTION_CHOICES, default='checking', verbose_name='처리 결과'
    )
    acted_at = models.DateTimeField(auto_now_add=True, verbose_name='처리일시')
    comment = models.TextField(blank=True, verbose_name='의견')
    assignee = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True,
        related_name='assigned_voc_histories', verbose_name='담당자'
    )
    assignee_name = models.CharField(max_length=100, blank=True, verbose_name='담당자 이름')

    class Meta:
        verbose_name = 'VOC 처리 이력'
        verbose_name_plural = 'VOC 처리 이력 목록'
        ordering = ['-acted_at']
        indexes = [
            models.Index(fields=['voc'], name='api_vochist_voc_idx'),
            models.Index(fields=['action'], name='api_vochist_action_idx'),
        ]

    def __str__(self):
        return f"VOC #{self.voc.id} - {self.action} ({self.acted_at})"


class ReviewItemMaster(models.Model):
    """{{agent_J}} 검토 항목 마스터 목록 — 전역 1개, 상신 시 문서로 복사되는 원본.

    - 문서 상세에서 항목을 추가·수정·삭제하면 이 마스터에도 그대로 반영된다.
    - 삭제는 행을 지우지 않고 is_active=False 로 남긴다. 이미 복사돼 검토가 진행된
      문서 사본(DocumentReviewItem)이 어느 마스터 항목에서 왔는지를 잃지 않기 위해서다.
    - 검토자는 마스터에 두지 않는다. 상속되는 것은 **제목뿐**이며 검토자는 문서마다
      새로 지정한다.
    """

    title = models.CharField(max_length=300, verbose_name='항목 제목')
    is_active = models.BooleanField(default=True, verbose_name='활성 여부')
    created_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True,
        related_name='created_review_items', verbose_name='최초 등록자'
    )
    created_at = models.DateTimeField(auto_now_add=True, verbose_name='생성일시')
    updated_at = models.DateTimeField(auto_now=True, verbose_name='수정일시')

    class Meta:
        verbose_name = '검토 항목 마스터'
        verbose_name_plural = '검토 항목 마스터 목록'
        ordering = ['id']

    def __str__(self):
        return f"{'' if self.is_active else '[삭제] '}{self.title}"


class DocumentReviewItem(models.Model):
    """의뢰서에 복사된 검토 항목 (마스터 항목 1건의 문서별 사본).

    상신·재상신 시 마스터의 활성 항목이 여기로 복사되고, 그 뒤 결재가 진행 중인
    동안에는 마스터 변경(추가·제목 수정·삭제)이 이 사본에도 전파된다. 결재가 끝난
    문서는 전파 대상에서 빠져 그 시점 목록으로 굳는다.

    title 을 마스터와 따로 갖는 이유: 전파 대상에서 빠진 문서가 이후 마스터 제목이
    바뀌어도 자기 시점의 제목을 그대로 보존해야 하기 때문이다.
    """

    document = models.ForeignKey(
        RequestDocument, on_delete=models.CASCADE,
        related_name='review_items', verbose_name='의뢰서'
    )
    master = models.ForeignKey(
        ReviewItemMaster, on_delete=models.CASCADE,
        related_name='copies', verbose_name='마스터 항목'
    )
    title = models.CharField(max_length=300, verbose_name='항목 제목(사본)')
    created_at = models.DateTimeField(auto_now_add=True, verbose_name='생성일시')

    class Meta:
        unique_together = ('document', 'master')
        verbose_name = '의뢰서 검토 항목'
        verbose_name_plural = '의뢰서 검토 항목 목록'
        ordering = ['id']

    def __str__(self):
        return f"{self.document.title} - {self.title}"

    def is_done(self):
        """검토자가 1명 이상이고 전원이 확인했는가."""
        reviewers = list(self.reviewers.all())
        return bool(reviewers) and all(r.confirmed for r in reviewers)


class DocumentReviewItemReviewer(models.Model):
    """검토 항목별 검토자와 확인 상태.

    - {{agent_J}} 권한자가 항목마다 지정한다. 결재선(ApprovalStep)에는 나타나지 않으므로
      결재 경로·상태 배지에는 영향을 주지 않는다.
    - 확인(confirmed)한 검토자는 지정 해제할 수 없다(기록 보존).
    - 재상신 시 지정은 남기고 confirmed 만 초기화한다.
    """

    item = models.ForeignKey(
        DocumentReviewItem, on_delete=models.CASCADE,
        related_name='reviewers', verbose_name='검토 항목'
    )
    user = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True,
        related_name='review_item_assignments', verbose_name='검토자'
    )
    # 사용자 계정이 지워져도 누가 검토자였는지는 남겨야 하므로 표시값을 함께 저장한다.
    loginid = models.CharField(max_length=150, verbose_name='검토자 로그인 ID')
    name = models.CharField(max_length=100, blank=True, verbose_name='검토자 이름')
    confirmed = models.BooleanField(default=False, verbose_name='확인 여부')
    confirmed_at = models.DateTimeField(null=True, blank=True, verbose_name='확인일시')
    created_at = models.DateTimeField(auto_now_add=True, verbose_name='지정일시')

    class Meta:
        unique_together = ('item', 'loginid')
        verbose_name = '검토 항목 검토자'
        verbose_name_plural = '검토 항목 검토자 목록'
        ordering = ['id']

    def __str__(self):
        return f"{self.item.title} - {self.loginid}{' ✓' if self.confirmed else ''}"


class RejectionSnapshot(models.Model):
    """반려 시점의 의뢰서를 통째로 얼려 보관하는 이력.

    반려는 문서의 status 만 rejected 로 바꾸고, 재상신하면 같은 레코드가 under_review 로
    되돌아간다. 그래서 문서만으로는 "언제 무슨 내용으로 반려됐는지"가 남지 않는다.
    이 모델은 반려가 일어나는 순간의 폼 내용(additional_notes)과 결재 단계(approval_steps)를
    복사해 두어, 이후 재상신·승인으로 문서가 바뀌어도 그 시점을 그대로 다시 볼 수 있게 한다.

    - 회차마다 1행씩 쌓인다(3번 반려 = 3행).
    - 원본 문서가 삭제돼도 이력은 남긴다(document 는 SET_NULL, source_document_id 로 추적).
    """

    document = models.ForeignKey(
        RequestDocument, on_delete=models.SET_NULL, null=True, blank=True,
        related_name='rejection_snapshots', verbose_name='의뢰서'
    )
    # 문서가 삭제돼 document 링크가 끊긴 뒤에도 어떤 문서였는지 추적하기 위한 원본 id.
    source_document_id = models.IntegerField(verbose_name='원본 의뢰서 ID')

    # ===== 목록 표시용 복사본 (문서가 바뀌거나 삭제돼도 반려 당시 값을 유지한다) =====
    title = models.CharField(max_length=600, verbose_name='의뢰서 제목')
    product_name = models.CharField(max_length=200, verbose_name='{{request.partid_selection}}')
    requester_name = models.CharField(max_length=100, verbose_name='의뢰자 이름')
    requester_department = models.CharField(max_length=100, blank=True, verbose_name='부서')
    requester_loginid = models.CharField(max_length=150, blank=True, verbose_name='의뢰자 로그인 ID')
    submitted_at = models.DateTimeField(null=True, blank=True, verbose_name='상신일')
    # 반려 당시 문서의 지역(RequestDocument.is_overseas 복사본). 이력 조회 '반려' 탭도
    # 결재 현황과 같은 기준으로 걸러야 하는데, document 는 원본 삭제 시 null 이 되므로
    # `document__is_overseas` 로 타고 들어갈 수 없어 값을 복사해 둔다.
    is_overseas = models.BooleanField(default=False, verbose_name='해외 의뢰서 여부')

    # ===== 상세 재현용 스냅샷 =====
    # 반려 시점 상세 폼·표 전체 JSON (RequestDocument.additional_notes 원문 복사)
    additional_notes = models.TextField(blank=True, verbose_name='상세 정보(JSON)')
    # 반려 시점 결재 단계 전체 JSON 배열 (ApprovalStepSerializer 와 같은 형태)
    approval_steps = models.TextField(blank=True, verbose_name='결재 단계(JSON)')

    # ===== 반려 메타 =====
    round = models.PositiveSmallIntegerField(default=1, verbose_name='반려된 회차')
    rejected_at = models.DateTimeField(verbose_name='반려일시')
    rejected_agent = models.CharField(max_length=2, blank=True, verbose_name='반려 단계')
    rejected_by_name = models.CharField(max_length=100, blank=True, verbose_name='반려자 이름')
    rejected_by_loginid = models.CharField(max_length=150, blank=True, verbose_name='반려자 로그인 ID')
    reject_comment = models.TextField(blank=True, verbose_name='반려 사유')
    # 마스터 DB 변경 감지 자동 반려로 쌓인 이력인지 — 반려 시점의 '변경 감지' 배지를 이력에도 남긴다.
    layer_drift_detected = models.BooleanField(default=False, verbose_name='레이어 정보 변경 감지 여부')
    # 반려 시점의 변경 감지 diff(JSON: jayer/oayer/extra + checked_at) — 이력 목록의 '변경 감지' 배지를
    # 눌렀을 때 무엇이 바뀌어 반려됐는지 보여주는 데이터. layer_drift_detected 일 때만 채워진다.
    layer_drift_detail = models.TextField(blank=True, verbose_name='레이어 정보 변경 상세(JSON)')
    created_at = models.DateTimeField(auto_now_add=True, verbose_name='적재일시')

    class Meta:
        verbose_name = '반려 이력'
        verbose_name_plural = '반려 이력 목록'
        ordering = ['-rejected_at', '-id']
        indexes = [
            models.Index(fields=['-rejected_at']),
            models.Index(fields=['source_document_id']),
        ]

    def __str__(self):
        return f"[반려 {self.round}회차] {self.title}"

    def get_detail(self):
        """additional_notes JSON 파싱 (RequestDocument.get_detail 과 동일 규약)"""
        try:
            return json.loads(self.additional_notes or '{}')
        except (json.JSONDecodeError, TypeError):
            return {}


# claude 수정 (2026-11-22): 철회·삭제로 지워진 의뢰서의 이력 — 그 전에는 서버 로그에만 남아 화면에서 확인할 수 없었다
class WithdrawSnapshot(models.Model):
    """철회(삭제) 이력 — 의뢰서가 지워지기 직전의 내용과 철회 경위를 복사해 둔다.

    철회가 확정되면 의뢰서와 결재 단계·철회 요청이 CASCADE 로 함께 사라지므로, 삭제 직전에
    이 테이블로 복사한다(반려 이력 `RejectionSnapshot` 과 같은 방식). 이력 조회 '철회' 탭
    (MASTER 전용)의 데이터 원본이다.

    삭제 경로(`delete_path`)마다 1행씩 쌓인다 — 관여 팀이 없어 즉시 삭제, 관여 팀 전원 확인 후 삭제,
    MASTER 즉시 삭제, 삭제 기능(`delete/` API). 임시저장(draft) 문서는 어느 경로로 지워져도 남기지 않는다
    (2026-11-23 사용자 결정 — 상신 전이라 결재 이력이 없다).
    """

    # claude 수정 (2026-11-23): 임시저장 즉시 삭제(PATH_DRAFT) 경로 제거 — 임시저장은 이력을 남기지 않는다
    PATH_NO_TARGET = 'no_target'
    PATH_CONFIRMED = 'confirmed'
    PATH_MASTER = 'master'
    PATH_DELETE_API = 'delete_api'
    PATH_CHOICES = [
        (PATH_NO_TARGET, '확인할 관여 팀 없음 — 즉시 삭제'),
        (PATH_CONFIRMED, '관여 팀 전원 확인 후 삭제'),
        (PATH_MASTER, 'MASTER 즉시 삭제'),
        (PATH_DELETE_API, '삭제 기능으로 삭제'),
    ]

    # 원본 문서는 지워지므로 FK 를 두지 않고 id 만 남긴다.
    source_document_id = models.IntegerField(verbose_name='원본 의뢰서 ID')

    # ===== 목록 표시용 복사본 =====
    title = models.CharField(max_length=600, verbose_name='의뢰서 제목')
    product_name = models.CharField(max_length=200, blank=True, verbose_name='{{request.partid_selection}}')
    requester_name = models.CharField(max_length=100, blank=True, verbose_name='의뢰자 이름')
    requester_department = models.CharField(max_length=100, blank=True, verbose_name='부서')
    requester_loginid = models.CharField(max_length=150, blank=True, verbose_name='의뢰자 로그인 ID')
    submitted_at = models.DateTimeField(null=True, blank=True, verbose_name='상신일')
    status_at_delete = models.CharField(max_length=20, blank=True, verbose_name='삭제 당시 상태')

    # ===== 상세 재현용 스냅샷 =====
    additional_notes = models.TextField(blank=True, verbose_name='상세 정보(JSON)')
    approval_steps = models.TextField(blank=True, verbose_name='결재 단계(JSON)')
    round = models.PositiveSmallIntegerField(default=1, verbose_name='삭제 당시 회차')

    # ===== 철회 경위 =====
    delete_path = models.CharField(max_length=20, choices=PATH_CHOICES, verbose_name='삭제 경로')
    reason = models.TextField(blank=True, verbose_name='철회 사유')
    requested_by_name = models.CharField(max_length=100, blank=True, verbose_name='철회 요청자 이름')
    requested_by_loginid = models.CharField(max_length=150, blank=True, verbose_name='철회 요청자 로그인 ID')
    requested_at = models.DateTimeField(null=True, blank=True, verbose_name='철회 요청일시')
    # 철회 확인 기록 [{step_id, agent, round, loginid, name, at}] — 팀 확인을 거친 경로에만 채워진다.
    confirmations = models.JSONField(default=list, blank=True, verbose_name='확인 기록')
    deleted_by_name = models.CharField(max_length=100, blank=True, verbose_name='삭제 처리자 이름')
    deleted_by_loginid = models.CharField(max_length=150, blank=True, verbose_name='삭제 처리자 로그인 ID')
    deleted_at = models.DateTimeField(verbose_name='삭제일시')

    class Meta:
        verbose_name = '철회 이력'
        verbose_name_plural = '철회 이력 목록'
        ordering = ['-deleted_at', '-id']
        indexes = [
            models.Index(fields=['-deleted_at']),
            models.Index(fields=['source_document_id']),
        ]

    def __str__(self):
        return f"[철회 {self.get_delete_path_display()}] {self.title}"


class PersonalMarkCategory(models.Model):
    """결재 현황에서 개인이 의뢰서에 마킹할 때 쓰는 범주.

    이름·색 모두 사용자가 직접 정한다. user 외래키로 소유자가 갈리므로, 같은 이름의
    범주를 여러 사람이 만들어도 서로 다른 레코드다 — 다른 사용자와 공유되지 않는다.
    """

    # 공지 작성 에디터(RichTextEditor)의 "테마 색상"/"표준 색상" 팔레트와 같은 hex 값을 그대로 저장한다.
    COLOR_HEX_RE = r'^#[0-9A-Fa-f]{6}$'

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='mark_categories', verbose_name='소유자')
    name = models.CharField(max_length=30, verbose_name='범주 이름')
    color = models.CharField(
        max_length=7,
        validators=[RegexValidator(COLOR_HEX_RE, message='색상은 #RRGGBB 형식의 hex 값이어야 합니다.')],
        verbose_name='범주 색(테마 색상/표준 색상 팔레트 중 택1, hex)',
    )
    order = models.PositiveSmallIntegerField(default=0, verbose_name='표시 순서')
    created_at = models.DateTimeField(auto_now_add=True, verbose_name='생성일')

    class Meta:
        verbose_name = '개인 마킹 범주'
        verbose_name_plural = '개인 마킹 범주 목록'
        ordering = ['order', 'id']

    def __str__(self):
        return f"{self.user.loginid} · {self.name}"


class PersonalDocumentMark(models.Model):
    """의뢰서 한 건에 대한 개인별 범주 마킹.

    (user, document) 조합마다 별개 레코드라, 같은 문서를 여러 사람이 봐도 서로의 마킹은
    존재 자체를 알 수 없다(개인 전용, 임시저장 공유(shared_group)와는 무관한 별개 데이터).
    범주가 삭제되면 SET_NULL 로 자동으로 '표시 없음' 상태가 된다.
    """

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='document_marks', verbose_name='소유자')
    document = models.ForeignKey(
        RequestDocument, on_delete=models.CASCADE, related_name='personal_marks', verbose_name='의뢰서'
    )
    category = models.ForeignKey(
        PersonalMarkCategory, on_delete=models.SET_NULL, null=True, blank=True,
        related_name='marks', verbose_name='범주'
    )
    updated_at = models.DateTimeField(auto_now=True, verbose_name='수정일')

    class Meta:
        verbose_name = '개인 의뢰서 마킹'
        verbose_name_plural = '개인 의뢰서 마킹 목록'
        unique_together = ('user', 'document')

    def __str__(self):
        category_name = self.category.name if self.category_id else '표시 없음'
        return f"{self.user.loginid} → doc#{self.document_id} = {category_name}"


# claude 수정 (2026-11-09): 결재 현황 '나만의 필터' — 라인·목적·MAP 목적 조합을 사용자별로 서버에 저장
class PersonalFilterPreset(models.Model):
    """결재 현황 필터 바의 '나만의 필터' 한 건.

    라인·목적·MAP 목적 3종의 선택값 목록을 이름을 붙여 저장한다(요청일·분류·탭·검색어는 저장하지 않음).
    user 외래키로 소유자가 갈리며 다른 사용자와 공유되지 않는다. 화면에서 적용하면 3종을 통째로 교체한다.
    """

    NAME_MAX_LENGTH = 30
    MAX_PER_USER = 10

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='filter_presets', verbose_name='소유자')
    name = models.CharField(max_length=NAME_MAX_LENGTH, verbose_name='필터 이름')
    lines = models.JSONField(default=list, blank=True, verbose_name='라인 선택값 목록')
    purposes = models.JSONField(default=list, blank=True, verbose_name='목적 선택값 목록')
    map_purposes = models.JSONField(default=list, blank=True, verbose_name='MAP 목적 선택값 목록')
    order = models.PositiveSmallIntegerField(default=0, verbose_name='표시 순서')
    created_at = models.DateTimeField(auto_now_add=True, verbose_name='생성일')

    class Meta:
        verbose_name = '나만의 필터'
        verbose_name_plural = '나만의 필터 목록'
        ordering = ['order', 'id']
        constraints = [
            models.UniqueConstraint(fields=['user', 'name'], name='uniq_filter_preset_name_per_user'),
        ]

    def __str__(self):
        return f"{self.user.loginid} · {self.name}"


# claude 수정 (2026-11-28): localStorage 에만 있던 개인 J/O 필터·색상 필터를 PC 문제로 잃지 않도록 서버에 사용자별로 저장
class PersonalLayerFilter(models.Model):
    """J/O-layer 표의 개인별 필터 한 건 — 본인만 보고 다른 사용자와 공유되지 않는다.

    kind 로 두 기능을 함께 담는다.
    - 'filter': 의뢰서 작성 STEP3/4 개인 필터. words = {sp, sd, pp} 각각 키워드 문자열 배열.
      버튼을 눌렀을 때만 적용된다(공유 필터 LayerFilterSet 과 달리 자동 적용 없음).
    - 'color' : 결재 상세 '색상 적용'. words = {sp, sd, pp} 각각 {word, color} 배열. 데이터를 바꾸지 않는다.
    목록 순서(= id 순, 추가한 순서)가 색상 필터의 색 우선순위이므로 정렬을 바꾸지 않는다.
    이름 길이·개수 제한은 두지 않는다(사용자 결정).
    """

    KIND_FILTER = 'filter'
    KIND_COLOR = 'color'
    KIND_CHOICES = [(KIND_FILTER, '개인 필터'), (KIND_COLOR, '색상 필터')]
    TABLE_CHOICES = [('J', 'J-layer'), ('O', 'O-layer')]

    user = models.ForeignKey(
        User, on_delete=models.CASCADE, related_name='personal_layer_filters', verbose_name='소유자')
    kind = models.CharField(max_length=10, choices=KIND_CHOICES, verbose_name='종류')
    table = models.CharField(max_length=1, choices=TABLE_CHOICES, verbose_name='대상 표')
    label = models.TextField(verbose_name='필터 이름')
    words = models.JSONField(default=dict, verbose_name='키워드(sp/sd/pp)')
    created_at = models.DateTimeField(auto_now_add=True, verbose_name='생성일')

    class Meta:
        verbose_name = '개인 J/O 필터'
        verbose_name_plural = '개인 J/O 필터 목록'
        ordering = ['id']
        indexes = [models.Index(fields=['user', 'kind', 'table'], name='personal_layer_filter_idx')]

    def __str__(self):
        return f"{self.user.loginid} · {self.kind}/{self.table} · {self.label}"


# claude 수정 (2026-12-21): 합의·반려·중단·철회 사유 '내 문구' — 자주 쓰는 문장을 사용자별로 저장해 드롭다운에서 골라 넣는다
class CommentPhrase(models.Model):
    """사유 입력 창의 '내 문구' 한 건 — 본인만 보고 다른 사용자와 공유되지 않는다.

    context 별로 목록이 갈린다(합의 창에서는 합의 문구만, 반려 창에서는 반려 문구만 보인다).
    문구는 입력 칸에 글자로 붙여 넣는 도구일 뿐이며, 결재 단계에 저장되는 값(ApprovalStep.comment 등)은 바뀌지 않는다.
    """

    CONTEXT_AGREE = 'agree'
    CONTEXT_REJECT = 'reject'
    CONTEXT_PAUSE = 'pause'
    CONTEXT_WITHDRAW = 'withdraw'
    CONTEXT_CHOICES = [
        (CONTEXT_AGREE, '합의 의견'),
        (CONTEXT_REJECT, '반려 의견'),
        (CONTEXT_PAUSE, '중단 사유'),
        (CONTEXT_WITHDRAW, '철회 사유'),
    ]
    TEXT_MAX_LENGTH = 500
    MAX_PER_CONTEXT = 20

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='comment_phrases', verbose_name='소유자')
    context = models.CharField(max_length=10, choices=CONTEXT_CHOICES, verbose_name='사용 위치')
    text = models.TextField(verbose_name='문구')
    created_at = models.DateTimeField(auto_now_add=True, verbose_name='생성일')

    class Meta:
        verbose_name = '내 문구'
        verbose_name_plural = '내 문구 목록'
        ordering = ['id']
        indexes = [models.Index(fields=['user', 'context'], name='comment_phrase_user_ctx_idx')]

    def __str__(self):
        return f"{self.user.loginid} · {self.context} · {self.text[:20]}"

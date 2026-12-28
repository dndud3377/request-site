import re
from rest_framework import serializers
from django.contrib.auth import get_user_model
from django.db.models import Max, Min
from django.utils import timezone
from .models import (
    RequestDocument, ApprovalStep, VOC, VocComment, Line, AdminNotice, VocHistory, Guide, UserGroup, AddressBook,
    ProcessDesignRuleOverride, DocumentDesignRuleOverride, DocumentReviewItem, DocumentReviewItemReviewer,
    RejectionSnapshot, ADDRESS_BOOK_MAIL_DOMAIN, LayerFilterSet, PersonalMarkCategory, RoundSubmission,
    MapSchedule, PersonalFilterPreset, WithdrawSnapshot, PersonalLayerFilter, CommentPhrase,
)
from . import doc_permissions
from .pop3_mail import TARGET_STATUSES as MAP_BADGE_TARGET_STATUSES
from . import design_rule_stats
from .mailer import AUTO_REJECT_COMMENT_PREFIX
from . import applied_map_option
from . import extra_match

User = get_user_model()



# claude 수정 (2026-11-13): 최신 회차 반려 의견 조회 함수 — '숫자 불일치' 배지 삭제로 이제 변경 감지 자동 반려 판정만 쓴다
def _latest_round_rejected_comments(document):
    """반려 상태 문서의 최신 회차 반려 단계 의견 목록. 반려 상태가 아니거나 단계가 없으면 빈 목록.

    prefetch 된 approval_steps 만 읽는다.
    """
    if document.status != 'rejected':
        return []
    steps = list(document.approval_steps.all())
    if not steps:
        return []
    max_round = max(step.round for step in steps)
    return [step.comment or '' for step in steps if step.round == max_round and step.action == 'rejected']


# claude 수정 (2026-11-13): 숫자 확인 자동 반려 제외 분기 삭제 — System R 반려 머리말은 '[자동반려]' 로 시작하지 않는다
def is_layer_drift_auto_rejected(document):
    """마스터 DB 변경 감지로 자동 반려된 문서인지 — 결재 현황에서 반려 후에도 '변경 감지' 배지를 유지할지.

    문서가 반려 상태이고 감지값이 남아 있으며, 최신 회차의 반려 단계 의견이 자동 반려 머리말로
    시작하면 True. 사람이 누른 반려(감지 중이었어도)는 False 다. 재상신하면 감지값이 초기화되므로
    (`layer_drift.reset_document_drift`) 자연히 False 가 된다. System R 반려('[System R 반려]')는
    이 머리말로 시작하지 않으므로 False 다.
    """
    if not document.layer_drift_detected:
        return False
    return any(
        comment.startswith(AUTO_REJECT_COMMENT_PREFIX)
        for comment in _latest_round_rejected_comments(document)
    )


class DocPermFieldsMixin(serializers.Serializer):
    """RequestDocument 직렬화에 현재 요청자 기준 권한 플래그를 추가한다.
    프론트가 수정/철회 버튼을 정확히(그룹 멤버 포함) 노출하기 위해 사용한다."""
    can_edit = serializers.SerializerMethodField()
    can_withdraw = serializers.SerializerMethodField()
    can_request_pause = serializers.SerializerMethodField()
    can_resume = serializers.SerializerMethodField()
    can_requester_resubmit = serializers.SerializerMethodField()
    can_act_as_requester = serializers.SerializerMethodField()
    is_shared_with_me = serializers.SerializerMethodField()
    pause_request = serializers.SerializerMethodField()
    withdraw_request = serializers.SerializerMethodField()
    post_approver_fixed_loginid = serializers.SerializerMethodField()
    post_approver_fixed_name = serializers.SerializerMethodField()
    map_info_locked = serializers.SerializerMethodField()
    requires_sales_agreer = serializers.SerializerMethodField()
    requester_loginid = serializers.SerializerMethodField()
    shared_group_name = serializers.CharField(source='shared_group.name', read_only=True, default=None)

    def _perm_user(self):
        request = self.context.get('request')
        return getattr(request, 'user', None) if request else None

    def _my_group_ids(self):
        # 목록 직렬화 시 호출자가 속한 그룹 id 를 1회만 계산해 문서별 쿼리를 피한다.
        cached = getattr(self, '_cached_group_ids', None)
        if cached is None:
            user = self._perm_user()
            cached = doc_permissions.my_group_ids_for(user) if user else set()
            self._cached_group_ids = cached
        return cached

    def get_requester_loginid(self, obj):
        return obj.requester.loginid if obj.requester_id else None

    def get_can_edit(self, obj):
        user = self._perm_user()
        return bool(user and doc_permissions.can_edit(user, obj, self._my_group_ids()))

    def get_can_withdraw(self, obj):
        user = self._perm_user()
        return bool(user and doc_permissions.can_withdraw(user, obj, self._my_group_ids()))

    # claude 수정 (2026-10-27): 공유 그룹 멤버 판정에 미리 계산한 그룹 id 를 넘겨 문서마다 쿼리하지 않게 함
    def get_can_request_pause(self, obj):
        user = self._perm_user()
        return bool(user and doc_permissions.can_request_pause(user, obj, self._my_group_ids()))

    def get_can_resume(self, obj):
        user = self._perm_user()
        return bool(user and doc_permissions.can_resume(user, obj, self._my_group_ids()))

    def get_can_requester_resubmit(self, obj):
        user = self._perm_user()
        return bool(user and doc_permissions.can_requester_resubmit(user, obj, self._my_group_ids()))

    # claude 수정 (2026-10-27): 상신 이후 공유 그룹 멤버도 의뢰자 기능을 쓰도록 프론트 노출 기준 플래그 추가
    def get_can_act_as_requester(self, obj):
        """의뢰자 본인 또는 공유 그룹 멤버인가 — 결재 현황의 의뢰자 기능 버튼
        (Validation System/Partial Shot 수정, 결재 경로 변경, 중단 요청 취소, 후결자 관리) 노출 기준.
        MASTER 는 포함하지 않는다 — 버튼마다 기존 MASTER 허용 여부를 프론트가 그대로 따로 본다.
        상태별 세부 조건도 프론트·서버가 각각 따로 본다."""
        user = self._perm_user()
        return bool(user and doc_permissions.acts_as_requester(user, obj, self._my_group_ids()))

    def get_is_shared_with_me(self, obj):
        """문서의 공유 그룹이 내가 멤버인 그룹인가 — 결재 현황·홈의 '공유' 탭 판정용(의뢰자 무관)."""
        return bool(obj.shared_group_id and obj.shared_group_id in self._my_group_ids())

    # claude 수정 (2026-11-05): 요청자 기준으로 계산 — MASTER 는 MAP 정보 잠금 예외(항상 False)
    def get_map_info_locked(self, obj):
        """R(+RV) 또는 고정 후결자 합의 이력이 있는 문서면 True — 편집 화면이 MAP 정보와
        요청 목적·라인~조리법을 read-only로 막는다(`doc_permissions.map_info_locked`).

        요청자가 MASTER 면 항상 False 다(어떤 상황에서든 대처할 수 있어야 하므로).
        """
        return doc_permissions.map_info_locked(obj, self._perm_user())

    def get_requires_sales_agreer(self, obj):
        """합의자(SA) 지정이 필수인 문서인가 — 결재 경로 변경 모달이 미지정 사유 입력칸을 보여줄지 판단한다."""
        return obj.requires_sales_agreer()

    def get_post_approver_fixed_loginid(self, obj):
        """고정 후결자(.env) loginid — 프론트가 '🔒 고정' 표시·변경 잠금에 사용."""
        from django.conf import settings
        return (getattr(settings, 'POST_APPROVER_LOGINID', '') or '').strip() or None

    def get_post_approver_fixed_name(self, obj):
        """고정 후결자(.env)의 표시 이름 — RA 단계 생성 전에도 결재 경로 탭에 이름을 보여주기 위해 사용.
        RA step 생성 시(views.py)와 같은 규칙으로 username 이 비어 있으면 loginid 로 대체한다."""
        from django.conf import settings
        loginid = (getattr(settings, 'POST_APPROVER_LOGINID', '') or '').strip()
        if not loginid:
            return None
        user = User.objects.filter(loginid=loginid).first()
        if not user:
            return None
        return user.username or user.loginid

    def get_pause_request(self, obj):
        """활성(요청/확정) 중단 요청 정보. 없으면 None.

        프론트가 중단 요청 배너·확인 현황·재개 버튼을 렌더하는 데 사용한다.
        """
        pr = next(
            (p for p in obj.pause_requests.all() if p.state in ('requested', 'confirmed')),
            None,
        )
        if not pr:
            return None
        return {
            'id': pr.id,
            'state': pr.state,
            'reason': pr.reason,
            'requester_loginid': pr.requester.loginid if pr.requester_id else None,
            'requester_name': pr.requester_name,
            'round': pr.round,
            'target_step_ids': pr.target_step_ids or [],
            'confirmed_step_ids': pr.confirmed_step_ids or [],
            'created_at': pr.created_at,
        }

    def get_withdraw_request(self, obj):
        """확인 대기(requested) 중인 철회 요청 정보. 없으면 None.

        프론트가 철회 요청 배너·확인 현황·확인/거부/취소 버튼을 렌더하는 데 사용한다.
        거부·취소된 요청은 결재가 그대로 이어지므로 내려보내지 않는다.
        """
        wr = next(
            (w for w in obj.withdraw_requests.all() if w.state == 'requested'),
            None,
        )
        if not wr:
            return None
        return {
            'id': wr.id,
            'state': wr.state,
            'reason': wr.reason,
            'requester_loginid': wr.requester.loginid if wr.requester_id else None,
            'requester_name': wr.requester_name,
            'round': wr.round,
            'target_step_ids': wr.target_step_ids or [],
            'confirmed_step_ids': wr.confirmed_step_ids or [],
            'created_at': wr.created_at,
        }


class UserSerializer(serializers.ModelSerializer):
    name = serializers.CharField(source='username', allow_blank=True, required=False)
    # 라인별 메일 수신 설정(권한 관리 '이메일 설정' 컬럼). 라인 '이름' 배열로 내려준다.
    # 변경은 이 직렬화기가 아니라 전용 엔드포인트(users/{id}/mail-lines/)로만 한다.
    mail_lines = serializers.SlugRelatedField(
        many=True, read_only=True, slug_field='name',
    )

    class Meta:
        model = User
        fields = [
            'id', 'loginid', 'name', 'mail', 'role', 'deptname', 'role_assigned_at',
            'receive_all_mail', 'mail_lines', 'receive_voc_mail', 'receive_submit_mail',
        ]
        read_only_fields = [
            'role_assigned_at', 'receive_all_mail', 'mail_lines', 'receive_voc_mail',
            'receive_submit_mail',
        ]

    def create(self, validated_data):
        loginid = self.context.get('loginid')
        if not loginid:
            raise serializers.ValidationError({'loginid': 'loginid is required'})

        user, created = User.objects.get_or_create(
            loginid=loginid,
            defaults={
                'mail': '',
                'role': validated_data.get('role', 'NONE'),
                'deptname': validated_data.get('deptname', ''),
                'username': validated_data.get('username', ''),
            }
        )

        if not created:
            user.role = validated_data.get('role', user.role)
            user.deptname = validated_data.get('deptname', user.deptname)
            if validated_data.get('username'):
                user.username = validated_data.get('username')
            user.save()

        return user


class ApprovalStepSerializer(serializers.ModelSerializer):
    assignee_loginid = serializers.SerializerMethodField()
    assignee_mail = serializers.SerializerMethodField()
    # claude 수정 (2026-11-12): 실제 처리자(대신 처리한 MASTER·팀원) — 화면은 처리자가 있으면 처리자를 표시한다
    acted_by_loginid = serializers.SerializerMethodField()
    acted_by_mail = serializers.SerializerMethodField()
    zone_index = serializers.SerializerMethodField()

    # claude 수정 (2026-11-30): was_involved(재합의로 대기중이 된 J/O 의 관여 이력) 노출 — 철회 확인 대상 화면 판정용
    class Meta:
        model = ApprovalStep
        fields = ['id', 'agent', 'action', 'acted_at', 'comment', 'is_parallel', 'assignee_loginid', 'assignee_name', 'assignee_mail', 'acted_by_loginid', 'acted_by_name', 'acted_by_mail', 'was_involved', 'round', 'created_at', 'review_started_at', 'due_date', 'zone_index']

    def get_assignee_loginid(self, obj):
        return obj.assignee.loginid if obj.assignee else None

    def get_assignee_mail(self, obj):
        return obj.assignee.mail if obj.assignee else None

    def get_acted_by_loginid(self, obj):
        return obj.acted_by.loginid if obj.acted_by else None

    def get_acted_by_mail(self, obj):
        return obj.acted_by.mail if obj.acted_by else None

    def get_zone_index(self, obj):
        """이 단계가 속한 구역의 0-based 인덱스(1구역=0, 2구역=1, ...). 어디에도 속하지
        않으면 None. 철회 '이전 회차 도달 구역' 확인 UI(docs/APPROVAL.md Case J)가
        현재 구역과 그보다 깊은 구역을 구분하는 데 쓴다.

        문서 직렬화기(ZoneMapMixin)가 `_zone_map` 을 넘겨줬으면 그것만 본다 — 구역 판정은
        step 이 아니라 **문서** 속성이라 문서당 1회면 충분하다(2026-09, 결재 현황 로딩 속도 개선).
        `_zone_map` 이 없는 단독 사용(rejection_snapshots.create_from_reject,
        ExternalRequestDocumentSerializer)에서는 종전대로 문서에서 직접 계산한다.
        """
        zone_map = getattr(self, '_zone_map', None)
        if zone_map is not None:
            return zone_map.get(obj.agent)
        for i, zone in enumerate(obj.document.pause_zones()):
            if obj.agent in zone:
                return i
        return None


class ZoneMapMixin:
    """하위 `approval_steps` 직렬화기에 이 문서의 {agent: 구역 인덱스} 를 넘겨준다.

    `ApprovalStepSerializer.get_zone_index` 가 step 마다 `document.pause_zones()` 를 부르면
    요청 목적 판정 3종(MAP 삭제/ADI CD 변경/Only MAP)이 그때마다 additional_notes JSON 을
    다시 파싱해, step 수 × 3회의 재파싱이 일어난다. 구역 구성은 문서마다 하나뿐이므로
    문서당 1회만 계산해 넘긴다(2026-09, 결재 현황 로딩 속도 개선).

    직렬화기 인스턴스에만 담고 모델에는 캐시하지 않는다 — 결재 액션이 같은 요청 안에서
    additional_notes 를 수정하는 경로가 있어 모델 캐시는 stale 이 될 수 있다.
    """

    def to_representation(self, instance):
        steps_field = self.fields.get('approval_steps')
        if steps_field is not None:
            steps_field.child._zone_map = {
                agent: index
                for index, zone in enumerate(instance.pause_zones())
                for agent in zone
            }
        return super().to_representation(instance)


class DocumentReviewItemReviewerSerializer(serializers.ModelSerializer):
    """검토 항목의 검토자 1명. 결재선(ApprovalStep)과 무관하므로 결재 경로에는 쓰이지 않는다."""

    class Meta:
        model = DocumentReviewItemReviewer
        fields = ['id', 'loginid', 'name', 'confirmed', 'confirmed_at']


class DocumentReviewItemSerializer(serializers.ModelSerializer):
    reviewers = DocumentReviewItemReviewerSerializer(many=True, read_only=True)
    is_done = serializers.BooleanField(read_only=True)

    class Meta:
        model = DocumentReviewItem
        fields = ['id', 'title', 'reviewers', 'is_done', 'created_at']


# claude 수정 (2026-10-27): 결재 경로 탭에 회차별 실제 상신자를 보여주기 위해 추가
class RoundSubmissionSerializer(serializers.ModelSerializer):
    submitter_loginid = serializers.SerializerMethodField()

    class Meta:
        model = RoundSubmission
        fields = ['round', 'submitter_loginid', 'submitter_name', 'submitter_email', 'submitted_at']
        read_only_fields = fields

    def get_submitter_loginid(self, obj):
        return obj.submitter.loginid if obj.submitter_id else None


class RequestDocumentSerializer(DocPermFieldsMixin, serializers.ModelSerializer):
    approval_steps = ApprovalStepSerializer(many=True, read_only=True)
    round_submitters = RoundSubmissionSerializer(source='round_submissions', many=True, read_only=True)
    review_items = DocumentReviewItemSerializer(many=True, read_only=True)
    designated_pl_loginid = serializers.SerializerMethodField()
    notifier_mails = serializers.SerializerMethodField()
    layer_drift_auto_rejected = serializers.SerializerMethodField()
    extra_layer_snapshot = serializers.SerializerMethodField()
    num_check_baseline = serializers.SerializerMethodField()
    # claude 수정 (2026-12-09): 공정 탭 적용된 Map Option 을 지금 등록된 규칙으로 다시 매칭해 내려주고, 등록 번호 목록을 함께 준다
    applied_map_option_snapshots = serializers.SerializerMethodField()
    applied_map_option_registered = serializers.SerializerMethodField()
    # claude 수정 (2026-12-28): XXXXXX '정규' 탭 매칭 결과 — 서버가 계산해 내려주고 변경은 POST documents/{id}/extra-match/ 로만 한다
    extra_layer_match = serializers.SerializerMethodField()

    class Meta:
        model = RequestDocument
        fields = [
            'id', 'title', 'requester_name', 'requester_email', 'requester_department',
            'product_name', 'reference_materials', 'additional_notes',
            'status', 'production_date', 'created_at', 'updated_at', 'submitted_at',
            'designated_pl_loginid', 'designated_pl_name', 'approval_steps',
            'requester_loginid', 'can_edit', 'can_withdraw', 'notifier_mails',
            'can_request_pause', 'can_resume', 'can_requester_resubmit', 'pause_request', 'withdraw_request',
            'post_approver_fixed_loginid', 'post_approver_fixed_name', 'map_info_locked',
            'mail_completion_matched',
            'shared_group', 'shared_group_name', 'review_items', 'layer_drift_detected',
            'layer_drift_auto_rejected', 'is_overseas', 'sales_agreer_none_reasons',
            'requires_sales_agreer', 'can_act_as_requester', 'is_shared_with_me', 'round_submitters',
            'extra_layer_snapshot', 'num_check_baseline', 'applied_map_option_snapshots',
            'applied_map_option_registered', 'extra_layer_match',
        ]
        # shared_group 은 전체 저장(PUT/PATCH)에 값이 빠져 초기화되는 일이 없도록 read-only 로 두고,
        # 변경은 전용 액션 POST documents/{id}/set-shared-group/ 으로만 한다.
        # mail_completion_matched 는 POP3 스케줄러(pop3_mail.py)만 갱신하는 값이라 read-only.
        # layer_drift_detected 는 layer_drift.py(스케줄러/재상신 액션)만 갱신하는 값이라 read-only.
        # is_overseas(국내/해외 지역)는 작성 시 작성자 역할로 잠정 기록하고 최초 상신에서
        # 서버가 확정하는 값이라, 프론트가 보낸 값으로 덮이지 않게 read-only 로 둔다.
        # sales_agreer_none_reasons(합의자 미지정 사유의 회차별 기록)도 상신 계열 액션이 서버에서만 쓴다.
        # claude 수정 (2026-12-07): applied_map_option_snapshots(공정 탭 '적용된 Map Option' 회차별 기록)는 3구역 진입 시 서버만 쓴다(applied_map_option.py).
        read_only_fields = ['status', 'created_at', 'updated_at', 'submitted_at',
                            'designated_pl_loginid', 'designated_pl_name', 'shared_group',
                            'mail_completion_matched', 'layer_drift_detected', 'is_overseas',
                            'sales_agreer_none_reasons', 'applied_map_option_snapshots']

    def get_designated_pl_loginid(self, obj):
        return obj.designated_pl.loginid if obj.designated_pl else None

    def get_layer_drift_auto_rejected(self, obj):
        return is_layer_drift_auto_rejected(obj)

    # claude 수정 (2026-10-28): 상세 모달 XXXXXX 페이지용 — 상신 시점 스냅샷(JSON 문자열)을 행 목록으로 내려준다
    def get_extra_layer_snapshot(self, obj):
        """상신 시점 XXXXXX 스냅샷 행 목록(`layer_drift.capture_extra_layer_snapshot` 형식).

        layer_drift.py(상신 계열 액션)만 쓰는 값이라 읽기 전용이다. 캡처 전(임시저장 등)이거나
        JSON 이 깨져 있으면 빈 목록을 돌려준다. 목록 응답(RequestDocumentListSerializer)에는 싣지 않는다.
        """
        import json
        try:
            rows = json.loads(obj.extra_layer_snapshot or '[]')
        except (TypeError, ValueError):
            return []
        return rows if isinstance(rows, list) else []

    def get_extra_layer_match(self, obj):
        """XXXXXX '정규' 탭 매칭 결과(`extra_match.detail_payload`). 목록 응답에는 싣지 않는다."""
        return extra_match.detail_payload(obj, self._perm_user())

    # claude 수정 (2026-11-30): 편집 화면이 서버와 같은 기준으로 숫자 확인 칸 잠금을 판정하도록 기준값을 내려준다
    def get_num_check_baseline(self, obj):
        """R 이 마지막으로 합의한 회차의 숫자 확인 3개 값(`RequestDocument.num_check_baseline`) — 없으면 null.

        MAP 정보가 잠긴 문서에서만 의미가 있으므로 잠기지 않은 문서는 조회하지 않고 null 을 돌려준다.
        목록 응답(RequestDocumentListSerializer)에는 싣지 않는다.
        """
        if not doc_permissions.map_info_locked(obj, self._perm_user()):
            return None
        return obj.num_check_baseline()

    def get_applied_map_option_snapshots(self, obj):
        """회차별 적용된 Map Option 기록 — options 는 기록된 AAA5·AAA8 원본을 지금 규칙으로 다시 매칭한 값이다.

        키워드를 나중에 추가·삭제해도 기존 요청서의 화면·export·'모든 이력 확인'에 함께 반영된다(DB 기록은 그대로).
        규칙은 문서마다 다시 읽지 않도록 직렬화기 단위로 한 번만 해석한다.
        """
        return applied_map_option.rematch_snapshots(obj.applied_map_option_snapshots, self._applied_map_option_rules())

    def get_applied_map_option_registered(self, obj):
        """지금 APPLIED_MAP_OPTION_KEYWORDS 에 등록된 Map Option 번호 목록 — 공정 탭 안내 문구용."""
        return applied_map_option.registered_options(self._applied_map_option_rules())

    def _applied_map_option_rules(self):
        cached = getattr(self, '_cached_applied_map_option_rules', None)
        if cached is None:
            cached = applied_map_option.current_rules()
            self._cached_applied_map_option_rules = cached
        return cached

    def get_notifier_mails(self, obj):
        """통보처(detail.notifiers) loginid → mail 매핑. 결재 경로 탭에서 이름 옆 이메일 표시용."""
        import json
        try:
            data = json.loads(obj.additional_notes or '{}')
            notifiers = (data.get('detail') or {}).get('notifiers') or []
            loginids = [n.get('loginid') for n in notifiers if n.get('loginid')]
            if not loginids:
                return {}
            users = User.objects.filter(loginid__in=loginids).values('loginid', 'mail')
            return {u['loginid']: u['mail'] for u in users}
        except Exception:
            return {}

    def update(self, instance, validated_data):
        # 의뢰자 표시 정보는 최초 작성자로 고정한다.
        # 검토자(지정 PL)의 수정 후 재상신 등 업데이트 시 의뢰자가 바뀌지 않도록 차단.
        for field in ('requester_name', 'requester_email', 'requester_department'):
            validated_data.pop(field, None)
        return super().update(instance, validated_data)


class RequestDocumentListSerializer(ZoneMapMixin, DocPermFieldsMixin, serializers.ModelSerializer):
    approval_steps = ApprovalStepSerializer(many=True, read_only=True)
    designated_pl_loginid = serializers.SerializerMethodField()
    my_pending_review_items = serializers.SerializerMethodField()
    my_mark_category = serializers.SerializerMethodField()
    detail_summary = serializers.SerializerMethodField()
    layer_drift_auto_rejected = serializers.SerializerMethodField()
    map_scheduled_date = serializers.SerializerMethodField()

    class Meta:
        model = RequestDocument
        fields = [
            'id', 'title', 'requester_name', 'requester_department',
            'product_name', 'status', 'production_date', 'created_at', 'submitted_at',
            'detail_summary', 'designated_pl_loginid', 'designated_pl_name', 'approval_steps',
            'requester_loginid', 'can_edit', 'can_withdraw',
            'can_request_pause', 'can_resume', 'can_requester_resubmit', 'pause_request', 'withdraw_request',
            'post_approver_fixed_loginid', 'mail_completion_matched', 'map_scheduled_date',
            'shared_group', 'shared_group_name', 'my_pending_review_items', 'my_mark_category',
            'layer_drift_detected', 'layer_drift_auto_rejected', 'is_overseas',
            'can_act_as_requester', 'is_shared_with_me',
        ]
        read_only_fields = ['shared_group', 'mail_completion_matched', 'layer_drift_detected',
                            'is_overseas']

    # claude 수정 (2026-12-18): 결재 현황 로딩 속도 개선 — 문서마다 상세 JSON 을 4~5번 다시 파싱하던 것을 1번으로 줄인다
    def to_representation(self, instance):
        """이 문서 1건을 직렬화하는 동안만 `get_detail()` 이 처음 파싱한 결과를 재사용하게 한다.

        목록 직렬화에서 구역 판정(`pause_zones` → 요청 목적 판정 3종)·`detail_summary`·
        `map_scheduled_date` 가 각자 `get_detail()` 을 불러, 문서마다 additional_notes JSON(일반 문서
        수십 KB)을 4~5번 다시 파싱했다. 이 경로의 호출자는 모두 읽기만 하므로 같은 dict 를 돌려줘도 된다.

        ZoneMapMixin 주석대로 모델에 캐시를 남기지 않는다 — 인스턴스 속성으로 잠시 가렸다가
        직렬화가 끝나면(예외가 나도) 지워 클래스 메서드로 되돌린다. 상세 조회(RequestDocumentSerializer)와
        결재 액션은 이 경로를 거치지 않으므로 종전처럼 매번 파싱한다.
        """
        parsed_detail = instance.get_detail()
        instance.get_detail = lambda: parsed_detail
        try:
            return super().to_representation(instance)
        finally:
            del instance.get_detail

    def get_designated_pl_loginid(self, obj):
        return obj.designated_pl.loginid if obj.designated_pl else None

    def get_layer_drift_auto_rejected(self, obj):
        return is_layer_drift_auto_rejected(obj)

    # claude 수정 (2026-10-29): 'MM/DD 예정' 배지용 예정일 추가 — 완료(mail_completion_matched) 문서는 예정과 공존할 수 없어 None
    def get_map_scheduled_date(self, obj):
        """MAP 예정일(YYYY-MM-DD) — 완료 배지(`mail_completion_matched`)와 같은 대상 문서만 값이 있다.

        대상: 진행 중(pop3_mail.TARGET_STATUSES)이고 MAP 목적이 'NEW' 이며 **아직 완료되지 않은** 문서.
        `MapSchedule` 에서 문서의 (detail.line, product_name) 이 같은 행 중 오늘 이후(오늘 포함) 가장
        가까운 날짜를 준다. 없으면 None. 완료된 문서는 예정일이 있어도 None 이다 — 예정과 완료는 동시에
        존재하지 않는다(완료는 한 번 켜지면 계속 유지된다, docs/MAP_COMPLETION_MAIL.md §10.3).
        """
        if obj.mail_completion_matched:
            return None
        if obj.status not in MAP_BADGE_TARGET_STATUSES or not obj.product_name:
            return None
        detail = obj.get_detail().get('detail', {}) or {}
        if detail.get('map_type') != 'NEW':
            return None
        nearest = self._map_schedule_lookup().get((detail.get('line') or '', obj.product_name))
        return nearest.isoformat() if nearest else None

    def _map_schedule_lookup(self):
        """{(line, product): 가장 가까운 미래 예정일} — 목록 직렬화 1회당 쿼리 1번만 낸다.

        many=True 면 이 child 인스턴스 하나가 목록 전체를 직렬화하므로 인스턴스에 담아 재사용한다.
        조회 범위는 목록에 있는 문서들의 product_name 으로 좁힌다.
        """
        lookup = getattr(self, '_map_schedule_cache', None)
        if lookup is None:
            docs = self.parent.instance if isinstance(self.parent, serializers.ListSerializer) else [self.instance]
            products = {doc.product_name for doc in docs if doc.product_name}
            rows = (
                MapSchedule.objects
                .filter(product__in=products, scheduled_date__gte=timezone.localdate())
                .values('line', 'product')
                .annotate(nearest=Min('scheduled_date'))
            )
            lookup = {(row['line'], row['product']): row['nearest'] for row in rows}
            self._map_schedule_cache = lookup
        return lookup

    def get_detail_summary(self, obj):
        """목록 화면이 실제로 쓰는 detail 값만 추린 요약(2026-09, 결재 현황 로딩 속도 개선).

        목록 응답에는 additional_notes(위저드 상세 JSON 전체)를 싣지 않는다 — J/O-layer 표까지
        담긴 대용량 blob 이라 응답의 대부분을 차지하는데, 목록은 라인/목적/MAP 목적/제품 컬럼과
        필터·정렬에 쓰는 아래 값들만 본다. 상세 조회(RequestDocumentSerializer)와 외부 API
        (ExternalRequestDocumentSerializer)는 종전대로 전체 JSON 을 그대로 내려보낸다.

        프론트 `utils/approvalTable.ts` 의 getDocDetailFields 와 1:1 로 대응해야 한다 —
        other_purpose 를 배열일 때만 싣는 것도 그쪽 판정(Array.isArray)과 같은 규칙이다
        (구버전 문서는 문자열일 수 있고, 그때 목록은 예나 지금이나 빈 목록으로 본다).

        adi_cd_targets 는 ADI CD 변경 문서의 '동일 변경 적용 대상' 전체(첫 대상 + 추가 대상)다
        (2026-10) — 그 외 문서는 빈 목록이다. adi_cd_extra_count 는 하위 호환으로 그대로 둔다.
        """
        detail = obj.get_detail().get('detail', {}) or {}
        other_purpose = detail.get('other_purpose')
        extra_targets = detail.get('adi_cd_extra_targets')
        return {
            'line': detail.get('line') or '',
            'request_purpose': detail.get('request_purpose') or '',
            'other_purpose': list(other_purpose) if isinstance(other_purpose, list) else [],
            'map_type': detail.get('map_type') or '',
            'process_selection': detail.get('process_selection') or '',
            'partid_selection': detail.get('partid_selection') or '',
            'process_id': detail.get('process_id') or '',
            'adi_cd_extra_count': len(extra_targets) if isinstance(extra_targets, list) else 0,
            # '동일 변경 적용 대상' 전체(첫 대상 + 추가 대상) — 목록 셀이 조리법 기준으로 묶어 보여준다.
            'adi_cd_targets': RequestDocument.adi_cd_targets_from_detail(detail),
        }

    def get_my_mark_category(self, obj):
        """호출자 개인의 범주 마킹 id. 없으면 None.

        RequestDocumentViewSet.get_queryset 이 personal_marks 를 request.user 기준으로
        미리 걸러 `my_marks` 에 prefetch 해 둔다 — 다른 사용자의 마킹은 애초에 여기 오지 않는다.
        """
        user = self._perm_user()
        if not user or not getattr(user, 'is_authenticated', False):
            return None
        marks = getattr(obj, 'my_marks', [])
        return marks[0].category_id if marks else None

    def get_my_pending_review_items(self, obj):
        """호출자가 검토자로 지정됐지만 아직 확인하지 않은 검토 항목 수.

        결재 현황 MY 탭 노출 조건에 쓰인다(목록에 항목 전체를 실어 보내지 않기 위해
        개수만 준다). 문서 상태·J 단계 조건은 프론트가 approval_steps 로 함께 본다.
        """
        loginid = getattr(self._perm_user(), 'loginid', '')
        if not loginid:
            return 0
        return sum(
            1 for item in obj.review_items.all()
            if any(r.loginid == loginid and not r.confirmed for r in item.reviewers.all())
        )


class DynamicFieldsSerializerMixin:
    """생성 시 `fields`(문자열 이터러블)를 넘기면 그 필드만 남기고 나머지는 제거한다.

    `fields` 를 넘기지 않으면(None) 기존과 동일하게 Meta.fields 전체를 반환한다
    (하위 호환 유지 — 호출자가 옵트인할 때만 응답 필드를 축소).
    """

    def __init__(self, *args, **kwargs):
        requested_fields = kwargs.pop('fields', None)
        super().__init__(*args, **kwargs)
        if requested_fields is not None:
            allowed = set(requested_fields)
            for field_name in set(self.fields) - allowed:
                self.fields.pop(field_name)


class ExternalRequestDocumentSerializer(DynamicFieldsSerializerMixin, serializers.ModelSerializer):
    """외부 API Key 인증 전용 조회(read-only) serializer.

    additional_notes(위저드 상세 JSON) 포함 전체 필드를 노출한다. 로그인 사용자
    컨텍스트에 의존하는 권한 플래그(can_edit/can_withdraw 등, DocPermFieldsMixin)는
    외부 요청에는 의미가 없으므로 포함하지 않는다.

    `fields` 쿼리파라미터(뷰에서 전달)로 응답 필드를 호출자가 선택할 수 있다.
    """
    approval_steps = ApprovalStepSerializer(many=True, read_only=True)
    requester_loginid = serializers.SerializerMethodField()
    designated_pl_loginid = serializers.SerializerMethodField()
    # claude 수정 (2026-12-28): P팀이 확정한 XXXXXX-J-ayer 매칭 결과 추가 — P 최종 합의 전에는 confirmed=false 다
    extra_layer_match = serializers.SerializerMethodField()

    class Meta:
        model = RequestDocument
        fields = [
            'id', 'title', 'requester_name', 'requester_email', 'requester_department',
            'requester_loginid', 'product_name', 'reference_materials', 'additional_notes',
            'status', 'production_date', 'created_at', 'updated_at', 'submitted_at',
            'designated_pl_loginid', 'designated_pl_name', 'approval_steps', 'extra_layer_match',
        ]
        read_only_fields = fields

    def get_extra_layer_match(self, obj):
        return extra_match.external_payload(obj)

    def get_requester_loginid(self, obj):
        return obj.requester.loginid if obj.requester_id else None

    def get_designated_pl_loginid(self, obj):
        return obj.designated_pl.loginid if obj.designated_pl else None


class VocCommentSerializer(serializers.ModelSerializer):
    class Meta:
        model = VocComment
        fields = ['id', 'voc', 'author_name', 'author_role', 'author_email', 'is_submitter', 'content', 'created_at']
        read_only_fields = ['id', 'created_at', 'author_email']


class VOCSerializer(serializers.ModelSerializer):
    comments = VocCommentSerializer(many=True, read_only=True)
    # 프론트는 이 값으로 "내 VOC" 를 판정한다 — id 가 아니라 loginid 로 비교해야
    # 개발 모드의 목 사용자 id 와 DB id 가 어긋나도 판정이 어긋나지 않는다.
    submitter_loginid = serializers.SerializerMethodField()

    class Meta:
        model = VOC
        fields = '__all__'
        # submitter 는 등록 시 서버가 request.user 로 확정한다(VOCViewSet.perform_create).
        # claude 수정 (2026-11-20): submitter_role(작성자 팀)도 서버 확정값이라 읽기 전용
        read_only_fields = ['created_at', 'responded_at', 'status', 'submitter', 'submitter_role']

    def get_submitter_loginid(self, obj):
        return obj.submitter.loginid if obj.submitter_id else ''


class LineSerializer(serializers.ModelSerializer):
    class Meta:
        model = Line
        fields = ['id', 'name', 'order']


class LayerFilterSetSerializer(serializers.ModelSerializer):
    class Meta:
        model = LayerFilterSet
        fields = ['id', 'table', 'label', 'words', 'created_at', 'updated_at']
        read_only_fields = ['id', 'created_at', 'updated_at']

    # claude 수정 (2026-11-23): 기존 필터의 대상 표(J/O) 변경은 MASTER 만 허용 — TE_J/TE_O 가 자기 필터를 다른 팀 목록으로 옮기던 권한 우회 차단
    def validate_table(self, value):
        """대상 표는 'J'/'O' 만 받는다. 생성 후 다른 표로 바꾸는 것은 MASTER 만 가능하다.

        권한(`CanManageLayerFilter.has_object_permission`)은 수정 **전** table 로만 판정하므로,
        여기서 막지 않으면 TE_J 가 자기 J 필터의 table 을 'O' 로 바꿔 O팀 공유 목록에 넣을 수 있다.
        같은 값을 다시 보내는 수정은 변경이 아니므로 허용한다.
        """
        if value not in ('J', 'O'):
            raise serializers.ValidationError("table 은 'J' 또는 'O' 여야 합니다.")
        if self.instance is not None and value != self.instance.table:
            request = self.context.get('request')
            if getattr(getattr(request, 'user', None), 'role', '') != 'MASTER':
                raise serializers.ValidationError('필터의 대상 표(J/O)는 바꿀 수 없습니다.')
        return value

    # claude 수정 (2026-11-27): 키워드가 문자열인지 검사 — 숫자 등이 저장되면 작성 화면(STEP3 멈춤·흰 화면)과 상신(500)이 전원 막힌다
    def validate_words(self, value):
        if not isinstance(value, dict) or not all(k in ('sp', 'sd', 'pp') for k in value.keys()):
            raise serializers.ValidationError("words 는 {sp, sd, pp} 형태여야 합니다.")
        for k in ('sp', 'sd', 'pp'):
            if k in value and not isinstance(value[k], list):
                raise serializers.ValidationError(f"words.{k} 는 배열이어야 합니다.")
            if k in value and not all(isinstance(kw, str) for kw in value[k]):
                raise serializers.ValidationError(f"words.{k} 의 키워드는 문자열이어야 합니다.")
        return value


class AdminNoticeSerializer(serializers.ModelSerializer):
    class Meta:
        model = AdminNotice
        fields = ['id', 'template', 'date', 'title', 'content', 'items', 'is_pinned',
                  'created_at', 'updated_at']
        read_only_fields = ['id', 'created_at', 'updated_at']


class VocHistorySerializer(serializers.ModelSerializer):
    assignee_id = serializers.SerializerMethodField()

    class Meta:
        model = VocHistory
        fields = ['id', 'voc', 'action', 'acted_at', 'comment', 'assignee_id', 'assignee_name']

    def get_assignee_id(self, obj):
        return obj.assignee_id


class GuideSerializer(serializers.ModelSerializer):
    class Meta:
        model = Guide
        fields = ['id', 'guide_type', 'feature_key', 'title', 'content', 'author_name', 'author_role', 'created_at', 'updated_at']
        read_only_fields = ['id', 'created_at', 'updated_at', 'author_name', 'author_role']


class UserGroupMemberSerializer(serializers.ModelSerializer):
    name = serializers.CharField(source='username', read_only=True)

    class Meta:
        model = User
        fields = ['id', 'loginid', 'name', 'mail', 'deptname', 'role']
        read_only_fields = ['id', 'loginid', 'name', 'mail', 'deptname', 'role']


class UserGroupSerializer(serializers.ModelSerializer):
    creator_loginid = serializers.CharField(source='creator.loginid', read_only=True)
    members         = UserGroupMemberSerializer(many=True, read_only=True)

    class Meta:
        model  = UserGroup
        fields = ['id', 'name', 'creator_loginid', 'members', 'created_at']
        read_only_fields = ['id', 'creator_loginid', 'members', 'created_at']

    def validate_name(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError('그룹 이름을 입력해주세요.')
        request = self.context.get('request')
        if request:
            qs = UserGroup.objects.filter(creator=request.user, name=value)
            if self.instance:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError('같은 이름의 그룹이 이미 존재합니다.')
        return value


class AddressBookSerializer(serializers.ModelSerializer):
    """주소록 직렬화.

    - 읽기: 저장된 members(loginid, name)를 그대로 신뢰해 내려준다. 로컬 User 테이블과
      대조하지 않는다 — 실존 여부 판정 기준이 사이트 가입 여부가 아니라 외부 검증(추가
      시점의 resolve_employee_by_loginid, views.py AddressBookViewSet.add_members)이기
      때문이다. mail 은 조회하지 않고 loginid 로 규칙 생성한다(ADDRESS_BOOK_MAIL_DOMAIN).
    - 쓰기: members_input 은 rename/구성원 삭제 흐름에서만 쓰이며 중복 제거만 한다
      (실존 검증은 하지 않음 — 검증은 add_members 액션에서 "신규" loginid 에만 1회 수행).
    """
    members       = serializers.SerializerMethodField()
    members_input = serializers.ListField(child=serializers.DictField(), write_only=True, required=False)
    member_count  = serializers.SerializerMethodField()

    class Meta:
        model  = AddressBook
        fields = ['id', 'name', 'members', 'members_input', 'member_count', 'created_at', 'updated_at']
        read_only_fields = ['id', 'created_at', 'updated_at']

    def _enriched(self, obj):
        raw = obj.get_members()
        result, seen = [], set()
        for m in raw:
            if not isinstance(m, dict):
                continue
            lid = m.get('loginid')
            if not lid or lid in seen:
                continue
            seen.add(lid)
            result.append({
                'loginid': lid,
                'name': m.get('name') or lid,
                'mail': f'{lid}@{ADDRESS_BOOK_MAIL_DOMAIN}',
                'has_mail': True,
            })
        return result

    def get_members(self, obj):
        return self._enriched(obj)

    def get_member_count(self, obj):
        return len(self._enriched(obj))

    def validate_name(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError('주소록 이름을 입력해주세요.')
        request = self.context.get('request')
        if request:
            qs = AddressBook.objects.filter(owner=request.user, name=value)
            if self.instance:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError('같은 이름의 주소록이 이미 존재합니다.')
        return value

    def _normalize_members(self, members_input):
        """중복만 제거해 그대로 저장한다. 실존 검증은 하지 않는다(AddressBookViewSet.add_members 전용)."""
        import json
        norm, seen = [], set()
        for m in members_input:
            lid = m.get('loginid') if isinstance(m, dict) else None
            if not lid or lid in seen:
                continue
            seen.add(lid)
            norm.append({'loginid': lid, 'name': (m.get('name') or lid)})
        return json.dumps(norm, ensure_ascii=False)

    def create(self, validated_data):
        members_input = validated_data.pop('members_input', [])
        validated_data['owner'] = self.context['request'].user
        validated_data['members'] = self._normalize_members(members_input)
        return super().create(validated_data)

    def update(self, instance, validated_data):
        members_input = validated_data.pop('members_input', None)
        if members_input is not None:
            instance.members = self._normalize_members(members_input)
        return super().update(instance, validated_data)


class ProcessDesignRuleOverrideSerializer(serializers.ModelSerializer):
    """{{request.process_selection}} 단위 디자인룰 수동 매핑 (MASTER 전용)."""

    # unique 제약의 기본 UniqueValidator 를 끈다 — create() 의 upsert 가 돌기 전에
    # 400 을 내버려 '다시 지정'이 막히기 때문. 중복은 update_or_create 가 처리한다.
    process = serializers.CharField(max_length=200, validators=[])
    created_by_name = serializers.CharField(source='created_by.username', read_only=True, default='')
    design_rule_label = serializers.SerializerMethodField()

    class Meta:
        model = ProcessDesignRuleOverride
        fields = ['id', 'process', 'design_rule', 'design_rule_label',
                  'created_by_name', 'created_at', 'updated_at']
        read_only_fields = ['created_by_name', 'created_at', 'updated_at']

    def get_design_rule_label(self, obj):
        """차트와 동일한 나노 표시. 숫자가 아니면 원본 값을 그대로 보여준다."""
        return design_rule_stats._to_nano_label(obj.design_rule) or obj.design_rule

    def validate_process(self, value):
        value = (value or '').strip()
        if not value:
            raise serializers.ValidationError('조합법을 입력해주세요.')
        return value

    def validate_design_rule(self, value):
        value = (value or '').strip()
        if not value:
            raise serializers.ValidationError('디자인룰을 입력해주세요.')
        return value

    def create(self, validated_data):
        """같은 조합법이 이미 있으면 새로 만들지 않고 디자인룰만 교체한다.

        `process` 가 unique 라 재등록 시 400 이 나는데, 분류 모달에서는
        '다시 지정'이 자연스러운 조작이므로 upsert 로 처리한다.
        """
        request = self.context.get('request')
        user = getattr(request, 'user', None)
        obj, _created = ProcessDesignRuleOverride.objects.update_or_create(
            process=validated_data['process'],
            defaults={
                'design_rule': validated_data['design_rule'],
                'created_by': user if getattr(user, 'is_authenticated', False) else None,
            },
        )
        return obj


class DocumentDesignRuleOverrideSerializer(serializers.ModelSerializer):
    """의뢰서 단위 디자인룰 수동 매핑 (MASTER 전용). 조합법 매핑보다 우선한다."""

    # OneToOne 기본 UniqueValidator 를 끈다 — 위와 같은 이유로 재지정을 허용한다.
    document = serializers.PrimaryKeyRelatedField(
        queryset=RequestDocument.objects.all(), validators=[]
    )
    document_title = serializers.CharField(source='document.title', read_only=True, default='')
    created_by_name = serializers.CharField(source='created_by.username', read_only=True, default='')
    design_rule_label = serializers.SerializerMethodField()

    class Meta:
        model = DocumentDesignRuleOverride
        fields = ['id', 'document', 'document_title', 'design_rule', 'design_rule_label',
                  'created_by_name', 'created_at', 'updated_at']
        read_only_fields = ['document_title', 'created_by_name', 'created_at', 'updated_at']

    def get_design_rule_label(self, obj):
        """차트와 동일한 나노 표시. 숫자가 아니면 원본 값을 그대로 보여준다."""
        return design_rule_stats._to_nano_label(obj.design_rule) or obj.design_rule

    def validate_design_rule(self, value):
        value = (value or '').strip()
        if not value:
            raise serializers.ValidationError('디자인룰을 입력해주세요.')
        return value

    def create(self, validated_data):
        """의뢰서당 1건(OneToOne)이므로 재지정은 교체로 처리한다."""
        request = self.context.get('request')
        user = getattr(request, 'user', None)
        obj, _created = DocumentDesignRuleOverride.objects.update_or_create(
            document=validated_data['document'],
            defaults={
                'design_rule': validated_data['design_rule'],
                'created_by': user if getattr(user, 'is_authenticated', False) else None,
            },
        )
        return obj


class PersonalMarkCategorySerializer(serializers.ModelSerializer):
    """개인 마킹 범주. 소유자(user)는 요청한 사용자로 서버에서 고정한다 — 클라이언트가 못 바꾼다."""

    class Meta:
        model = PersonalMarkCategory
        fields = ['id', 'name', 'color', 'order']

    def validate_color(self, value):
        if not re.match(PersonalMarkCategory.COLOR_HEX_RE, value):
            raise serializers.ValidationError('색상은 #RRGGBB 형식의 hex 값이어야 합니다.')
        return value

    def create(self, validated_data):
        validated_data['user'] = self.context['request'].user
        return super().create(validated_data)


# claude 수정 (2026-11-09): 결재 현황 '나만의 필터' 시리얼라이저 — 이름 중복·10개 제한·3종 모두 빔을 서버에서 막는다
class PersonalFilterPresetSerializer(serializers.ModelSerializer):
    """나만의 필터. 소유자(user)·순서(order)는 서버가 정한다 — 순서는 reorder 액션으로만 바꾼다."""

    VALUE_MAX_LENGTH = 50
    LIST_FIELDS = ('lines', 'purposes', 'map_purposes')

    name = serializers.CharField(max_length=PersonalFilterPreset.NAME_MAX_LENGTH)
    lines = serializers.ListField(
        child=serializers.CharField(max_length=VALUE_MAX_LENGTH), required=False, allow_empty=True)
    purposes = serializers.ListField(
        child=serializers.CharField(max_length=VALUE_MAX_LENGTH), required=False, allow_empty=True)
    map_purposes = serializers.ListField(
        child=serializers.CharField(max_length=VALUE_MAX_LENGTH), required=False, allow_empty=True)

    class Meta:
        model = PersonalFilterPreset
        fields = ['id', 'name', 'lines', 'purposes', 'map_purposes', 'order']
        read_only_fields = ['order']

    def _owner(self):
        return self.context['request'].user

    def validate_name(self, value):
        name = value.strip()
        if not name:
            raise serializers.ValidationError('필터 이름을 입력하세요.')
        dup = PersonalFilterPreset.objects.filter(user=self._owner(), name=name)
        if self.instance is not None:
            dup = dup.exclude(pk=self.instance.pk)
        if dup.exists():
            raise serializers.ValidationError('같은 이름의 필터가 이미 있습니다.')
        return name

    def validate(self, attrs):
        for field in self.LIST_FIELDS:
            if field in attrs:
                attrs[field] = list(dict.fromkeys(attrs[field]))  # 순서 유지 중복 제거
        merged = {
            field: attrs.get(field, getattr(self.instance, field, []) if self.instance else [])
            for field in self.LIST_FIELDS
        }
        if not any(merged.values()):
            raise serializers.ValidationError('라인·목적·MAP 목적 중 하나 이상 선택해야 저장할 수 있습니다.')
        if self.instance is None:
            if PersonalFilterPreset.objects.filter(user=self._owner()).count() >= PersonalFilterPreset.MAX_PER_USER:
                raise serializers.ValidationError(
                    f'나만의 필터는 최대 {PersonalFilterPreset.MAX_PER_USER}개까지 저장할 수 있습니다.')
        return attrs

    def create(self, validated_data):
        owner = self._owner()
        last = PersonalFilterPreset.objects.filter(user=owner).aggregate(m=Max('order'))['m']
        validated_data['user'] = owner
        validated_data['order'] = 0 if last is None else last + 1
        return super().create(validated_data)


# claude 수정 (2026-12-21): 사유 입력 창 '내 문구' — 본인 것만, 위치(context)별 개수·길이·중복 제한
class CommentPhraseSerializer(serializers.ModelSerializer):
    """내 문구 한 건. 소유자는 서버가 정하고, 만든 뒤에는 바꾸지 않는다(조회·생성·삭제만)."""

    text = serializers.CharField(max_length=CommentPhrase.TEXT_MAX_LENGTH, trim_whitespace=True)

    class Meta:
        model = CommentPhrase
        fields = ['id', 'context', 'text']

    def _owner(self):
        return self.context['request'].user

    def validate(self, attrs):
        owner = self._owner()
        mine = CommentPhrase.objects.filter(user=owner, context=attrs['context'])
        if mine.filter(text=attrs['text']).exists():
            raise serializers.ValidationError({'text': '같은 문구가 이미 저장되어 있습니다.'})
        if mine.count() >= CommentPhrase.MAX_PER_CONTEXT:
            raise serializers.ValidationError(
                f'내 문구는 위치마다 최대 {CommentPhrase.MAX_PER_CONTEXT}개까지 저장할 수 있습니다.')
        return attrs

    def create(self, validated_data):
        validated_data['user'] = self._owner()
        return super().create(validated_data)


# claude 수정 (2026-11-28): 개인 J/O 필터·색상 필터를 서버에 저장 — 형식만 검사하고 이름 길이·개수 제한은 두지 않는다(사용자 결정)
class PersonalLayerFilterSerializer(serializers.ModelSerializer):
    """개인 J/O 필터 한 건. 소유자는 서버가 정하고, kind·table 은 만든 뒤 바꿀 수 없다.

    words 는 {sp, sd, pp} 세 칸으로 맞춰 저장한다(빠진 칸은 빈 배열).
    - kind 'filter': 각 칸이 키워드 문자열 배열
    - kind 'color' : 각 칸이 {word: 문자열, color: 문자열} 배열
    키워드가 문자열이 아니면 화면 매칭(toLowerCase)이 깨지므로 저장 단계에서 막는다(LayerFilterSet 과 같은 이유).
    """

    WORD_FIELDS = ('sp', 'sd', 'pp')

    class Meta:
        model = PersonalLayerFilter
        fields = ['id', 'kind', 'table', 'label', 'words', 'created_at']
        read_only_fields = ['id', 'created_at']

    def validate_label(self, value):
        label = value.strip()
        if not label:
            raise serializers.ValidationError('필터 이름을 입력하세요.')
        return label

    def validate(self, attrs):
        if self.instance is not None:
            for field in ('kind', 'table'):
                if field in attrs and attrs[field] != getattr(self.instance, field):
                    raise serializers.ValidationError({field: '만든 뒤에는 바꿀 수 없습니다.'})
        kind = attrs.get('kind', getattr(self.instance, 'kind', None))
        if 'words' in attrs:
            attrs['words'] = self._clean_words(attrs['words'], kind)
        elif self.instance is None:
            attrs['words'] = {k: [] for k in self.WORD_FIELDS}
        return attrs

    def _clean_words(self, value, kind):
        if not isinstance(value, dict) or not all(k in self.WORD_FIELDS for k in value.keys()):
            raise serializers.ValidationError({'words': 'words 는 {sp, sd, pp} 형태여야 합니다.'})
        cleaned = {}
        for k in self.WORD_FIELDS:
            items = value.get(k, [])
            if not isinstance(items, list):
                raise serializers.ValidationError({'words': f'words.{k} 는 배열이어야 합니다.'})
            if kind == PersonalLayerFilter.KIND_COLOR:
                ok = all(
                    isinstance(e, dict) and isinstance(e.get('word'), str) and isinstance(e.get('color'), str)
                    for e in items
                )
                if not ok:
                    raise serializers.ValidationError(
                        {'words': f'words.{k} 는 {{word, color}} 문자열 쌍의 배열이어야 합니다.'})
                cleaned[k] = [{'word': e['word'], 'color': e['color']} for e in items]
            else:
                if not all(isinstance(e, str) for e in items):
                    raise serializers.ValidationError({'words': f'words.{k} 의 키워드는 문자열이어야 합니다.'})
                cleaned[k] = list(items)
        return cleaned

    def create(self, validated_data):
        validated_data['user'] = self.context['request'].user
        return super().create(validated_data)


class RejectionSnapshotSerializer(serializers.ModelSerializer):
    """반려 이력 1건. 프론트 RejectionSnapshot 타입과 1:1 매핑.

    approval_steps 는 DB 에 JSON 문자열로 보관하지만, 프론트가 문서 응답과 똑같이
    다룰 수 있도록 배열로 풀어서 내려준다(문자열이 깨져 있으면 빈 배열).
    """

    approval_steps = serializers.SerializerMethodField()
    layer_drift = serializers.SerializerMethodField()

    class Meta:
        model = RejectionSnapshot
        fields = [
            'id', 'source_document_id', 'title', 'product_name',
            'requester_name', 'requester_department', 'requester_loginid',
            'submitted_at', 'additional_notes', 'approval_steps',
            'round', 'rejected_at', 'rejected_agent',
            'rejected_by_name', 'rejected_by_loginid', 'reject_comment',
            'layer_drift_detected', 'layer_drift',
        ]

    def get_layer_drift(self, obj):
        """반려 시점의 변경 감지 diff — `GET /documents/{id}/layer-drift/` 응답과 같은 모양.

        변경 감지 자동 반려 이력이 아니면 None.
        """
        import json
        if not obj.layer_drift_detected:
            return None
        try:
            detail = json.loads(obj.layer_drift_detail or '{}')
        except (json.JSONDecodeError, TypeError):
            detail = {}
        if not isinstance(detail, dict):
            detail = {}
        empty_group = {'removed': [], 'added': []}
        return {
            'detected': True,
            'checked_at': detail.get('checked_at'),
            'jayer': detail.get('jayer') or empty_group,
            'oayer': detail.get('oayer') or empty_group,
            'extra': detail.get('extra') or empty_group,
        }

    def get_approval_steps(self, obj):
        import json
        try:
            steps = json.loads(obj.approval_steps or '[]')
        except (json.JSONDecodeError, TypeError):
            return []
        return steps if isinstance(steps, list) else []


# claude 수정 (2026-11-22): 이력 조회 '철회' 탭(MASTER 전용) 데이터 — 철회·삭제된 의뢰서 이력
class WithdrawSnapshotSerializer(serializers.ModelSerializer):
    """철회 이력 1건. 프론트 WithdrawSnapshot 타입과 1:1 매핑.

    approval_steps 는 반려 이력과 같이 JSON 문자열로 보관하고 배열로 풀어서 내려준다.
    """

    approval_steps = serializers.SerializerMethodField()

    class Meta:
        model = WithdrawSnapshot
        fields = [
            'id', 'source_document_id', 'title', 'product_name',
            'requester_name', 'requester_department', 'requester_loginid',
            'submitted_at', 'status_at_delete', 'additional_notes', 'approval_steps', 'round',
            'delete_path', 'reason', 'requested_by_name', 'requested_by_loginid', 'requested_at',
            'confirmations', 'deleted_by_name', 'deleted_by_loginid', 'deleted_at',
        ]

    def get_approval_steps(self, obj):
        import json
        try:
            steps = json.loads(obj.approval_steps or '[]')
        except (json.JSONDecodeError, TypeError):
            return []
        return steps if isinstance(steps, list) else []

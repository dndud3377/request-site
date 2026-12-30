# ⚠️ MASKING 처리된 파일. 이 파일에 포함된 비즈니스 용어는 {{ko.json}} 키로 마스킹되어 있습니다. 원래 용어를 확인하려면 다음 파일을 참조하세요: frontend/src/locales/ko.json

import datetime
import html as html_lib  # claude 수정 (2026-12-10): 포피바라 가이드 본문 글자 추출
import json  # claude 수정 (2026-11-27): LayerFilterSetViewSet 일괄 적용이 모듈 수준에서 사용
from decimal import Decimal
from functools import lru_cache  # claude 수정 (2026-12-11): 포피바라 설명서를 한 번만 읽는다
from html.parser import HTMLParser
from pathlib import Path  # claude 수정 (2026-12-11): 포피바라 설명서 파일 위치

from django.utils import timezone
from django.utils.html import strip_tags  # claude 수정 (2026-12-10): 포피바라 가이드 본문 글자 추출
from django.utils.dateparse import parse_date
from django.http import FileResponse, Http404, HttpResponse, JsonResponse
from django.views.decorators.http import require_GET
from django.db import connections
from django.core.files.storage import default_storage
from django.core.files.base import ContentFile
from django.core.exceptions import ImproperlyConfigured, SuspiciousFileOperation
from django.core import signing  # claude 수정 (2026-12-11): 포피바라 X 작업 id 서명(다른 사용자 작업 조회 차단)
from django.utils._os import safe_join
from PIL import Image, UnidentifiedImageError
from rest_framework import viewsets, status, filters, mixins
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.response import Response
from rest_framework.views import APIView  # claude 수정 (2026-12-30): '정규' 매칭 전용 외부 API
from rest_framework.permissions import AllowAny, BasePermission, SAFE_METHODS
from rest_framework.exceptions import ValidationError, NotAuthenticated, PermissionDenied
from django.conf import settings
from django_filters.rest_framework import DjangoFilterBackend
from django.db import connection, transaction
from django.contrib.auth import get_user_model
User = get_user_model()
from django.db.models import F, Q, Max, Exists, OuterRef, Prefetch
from .models import (
    RequestDocument, ApprovalStep, PauseRequest, WithdrawRequest, VOC, VocComment, Line, ProcessProduct,
    ProductProcessId, AdminNotice,
    PhotoStepS1, PhotoStepS3, PhotoStepS4, PhotoStepS5,
    PhotoStepS1Ov, PhotoStepS3Ov, PhotoStepS4Ov, PhotoStepS5Ov,
    PhotoStepChangeLog,
    VocHistory, ProductBarcode, Guide, UserGroup,
    MapName, AddressBook, ProcessDesignRuleOverride, DocumentDesignRuleOverride,
    DocumentReviewItem, DocumentReviewItemReviewer, RejectionSnapshot, LayerFilterSet,
    PersonalMarkCategory, PersonalDocumentMark, RoundSubmission, PersonalFilterPreset,
    WithdrawSnapshot, VocMention, PersonalLayerFilter, CommentPhrase,
)
from .utils import LINE_TO_LINEID_MAP, resolve_employee_by_loginid, compute_map_table_cc_status
from .search_filters import AdiCdTargetSearchFilter
from . import mailer
from . import llm_client  # claude 수정 (2026-12-10): 포피바라 질문 답변
from . import x_agent_client  # claude 수정 (2026-12-11): 포피바라 질문을 VM 의 X 에이전트가 먼저 분석
from . import doc_permissions
from . import design_rule_stats
from . import review_items as review_items_sync
from . import rejection_snapshots
from . import withdraw_snapshots
from . import layer_drift
from . import applied_map_option  # claude 수정 (2026-12-07): 공정 탭 '적용된 Map Option' 기록(_advance_to_parallel)
from . import extra_match  # claude 수정 (2026-12-28): XXXXXX '정규' 매칭(approve_step·update_extra_match)
from .authentication import ExternalApiKeyAuthentication, ExternalMatchKeyAuthentication, external_api_keys
from .serializers import (
    RequestDocumentSerializer, RequestDocumentListSerializer, ExternalRequestDocumentSerializer,
    DocumentReviewItemSerializer,
    VOCSerializer, VocCommentSerializer, LineSerializer, AdminNoticeSerializer, VocHistorySerializer,
    UserSerializer, GuideSerializer, UserGroupSerializer, UserGroupMemberSerializer, AddressBookSerializer,
    ProcessDesignRuleOverrideSerializer, DocumentDesignRuleOverrideSerializer,
    RejectionSnapshotSerializer, LayerFilterSetSerializer, PersonalMarkCategorySerializer,
    PersonalFilterPresetSerializer, WithdrawSnapshotSerializer, PersonalLayerFilterSerializer,
    CommentPhraseSerializer,
)
import os
import uuid
import logging
from urllib.parse import quote
import re


def _is_dev() -> bool:
    return getattr(settings, 'AUTH_MODE', 'sso') == 'dev'


def _as_aware_datetime(date_value):
    """date → 그 날 12:00(로컬) 의 aware datetime. USE_TZ=True 라 naive 로 두면 경고가 난다.

    자정이 아니라 정오인 이유: 화면은 `utils/date.ts` 의 `toLocaleDateString` 으로
    **브라우저 로컬 시간대** 기준 변환을 하므로, 00:00 로 저장하면 시간대가 다른 브라우저에서
    하루 앞뒤로 밀려 보인다. 정오면 ±11시간까지 같은 날짜로 표시된다.
    """
    naive = datetime.datetime.combine(date_value, datetime.time(12, 0))
    return timezone.make_aware(naive) if timezone.is_naive(naive) else naive


class IsMasterOrReadOnly(BasePermission):
    """읽기: 운영=인증 필요, 개발=허용 / 쓰기: MASTER만"""

    def has_permission(self, request, view):
        if request.method in SAFE_METHODS:
            return _is_dev() or bool(request.user and request.user.is_authenticated)
        return bool(request.user and request.user.is_authenticated and request.user.role == 'MASTER')


# claude 수정 (2026-11-27): 공유 필터 자동 적용 전환 — 작성 화면이 적용하도록 목록·단건 조회는 로그인 사용자 전원 허용
class CanManageLayerFilter(BasePermission):
    """J/O-layer 공유 필터 권한.

    - 조회(목록·단건): 로그인 사용자 전원 — 의뢰서 작성 화면이 모든 공유 필터를 자동 적용해야 하므로.
      목록은 어느 표인지 `?table=J|O` 가 필수다.
    - 추가·수정·삭제·미리보기: J 필터는 TE_J/MASTER, O 필터는 TE_O/MASTER.
    _is_dev() 우회 없이 항상 인증을 확인한다.
    """
    TABLE_ROLE = {'J': 'TE_J', 'O': 'TE_O'}

    def _allowed(self, user, table):
        role = getattr(user, 'role', '')
        return role == 'MASTER' or role == self.TABLE_ROLE.get(table)

    def has_permission(self, request, view):
        if not (request.user and request.user.is_authenticated):
            return False
        if request.method == 'POST':
            return self._allowed(request.user, request.data.get('table'))
        if view.action == 'list':
            return request.query_params.get('table') in self.TABLE_ROLE
        return True  # retrieve/update/destroy 는 has_object_permission 에서 판정

    def has_object_permission(self, request, view, obj):
        if request.method in SAFE_METHODS:
            return True
        return self._allowed(request.user, obj.table)


class IsAuthenticatedInProd(BasePermission):
    """운영=인증 필요, 개발=허용"""

    def has_permission(self, request, view):
        return _is_dev() or bool(request.user and request.user.is_authenticated)


class IsAuthenticatedOrMasterDelete(BasePermission):
    """읽기·쓰기: 운영=인증 필요, 개발=허용 / 삭제: MASTER만 (개발·운영 동일)"""

    def has_permission(self, request, view):
        if request.method == 'DELETE':
            return bool(request.user and request.user.is_authenticated and request.user.role == 'MASTER')
        return _is_dev() or bool(request.user and request.user.is_authenticated)


class HasExternalApiKey(BasePermission):
    """ExternalApiKeyAuthentication 이 X-API-Key 검증에 성공했을 때만 허용.

    로그인 계정 인증이 아니므로 request.user.is_authenticated 를 보지 않고,
    request.successful_authenticator 가 ExternalApiKeyAuthentication 인지로 판단한다.
    """

    def has_permission(self, request, view):
        return isinstance(request.successful_authenticator, ExternalApiKeyAuthentication)


# claude 수정 (2026-12-30): '정규' 매칭 전용 외부 API — loginid 별 키 검증을 통과한 요청만 허용
class HasExternalMatchKey(BasePermission):
    """ExternalMatchKeyAuthentication 이 loginid·API Key 검증에 성공했을 때만 허용."""

    def has_permission(self, request, view):
        return isinstance(request.successful_authenticator, ExternalMatchKeyAuthentication)


class GuideWritePermission(BasePermission):
    """가이드 CRUD 인가.

    - 읽기(GET): IsAuthenticatedOrMasterDelete 와 동일(운영=인증 필요, 개발=허용) — 조회는 전원 제한 없음.
    - 작성/수정(POST·PUT·PATCH): 인증 필요 + 제품 담당자(PL·해외 PL_GL)는 불가
      (가이드는 PL 이 참고하는 대상이지 작성 주체가 아니며, 이 제한은 국내/해외 구분 없이 동일하다 —
      GuidePage.tsx 의 canWrite=!isPlRole(...) 와 반드시 같은 규칙이어야 한다. role != 'PL' 로만
      검사하면 PL_GL 이 통과해 프론트 가드가 API 직접 호출로 우회됐었다, 2026-09).
    - 삭제(DELETE): MASTER만(기존과 동일).
    """

    def has_permission(self, request, view):
        if request.method == 'DELETE':
            return bool(request.user and request.user.is_authenticated and request.user.role == 'MASTER')
        if request.method in ('POST', 'PUT', 'PATCH'):
            return bool(
                request.user and request.user.is_authenticated
                and request.user.role not in User.PL_ROLES
            )
        return _is_dev() or bool(request.user and request.user.is_authenticated)


class RequestDocumentViewSet(viewsets.ModelViewSet):
    # REST DELETE 미허용 — 삭제는 인가가 붙은 `POST documents/{id}/delete/` 로만 처리한다.
    # ModelViewSet 기본 destroy 는 인가 없이 어떤 상태의 문서든(결재 완료본 포함) 지울 수 있다.
    # destroy 를 오버라이드해 405 를 반환하는 방식은 Allow 헤더에 DELETE 가 남아
    # "허용한다고 광고하면서 405 를 주는" 모순이 생기므로, 메서드 목록에서 제외한다.
    # ⚠️ DestroyModelMixin 을 빼는 방식은 이 클래스에서 쓸 수 없다 — 아래 `delete` 액션의
    #    메서드명이 HTTP DELETE 와 겹쳐, 라우터 매핑이 사라지면 APIView.dispatch 가
    #    getattr(self, 'delete') 로 그 액션을 잡아 DELETE 요청이 그대로 실행된다.
    http_method_names = ['get', 'post', 'put', 'patch', 'head', 'options']
    # review_items__reviewers 프리페치: 목록 직렬화의 my_pending_review_items 가 문서마다
    # 항목·검토자를 다시 조회하지 않도록 한다.
    # approval_steps(+assignee)/pause_requests(+requester)/withdraw_requests(+requester) 도
    # 직렬화(ApprovalStepSerializer, get_pause_request, get_withdraw_request)와
    # doc_permissions(can_edit 등)이 문서마다 다시 조회하던 것을 없앤다(2026-09, 결재 현황 로딩 속도 개선).
    # shared_group: 목록 직렬화의 shared_group_name(= shared_group.name)이 공유 그룹이 지정된
    # 문서마다 UserGroup 을 다시 조회하던 것을 없앤다(2026-09, 결재 현황 로딩 속도 개선).
    queryset = RequestDocument.objects.select_related(
        'requester', 'designated_pl', 'shared_group',
    ).prefetch_related(
        'review_items__reviewers',
        # claude 수정 (2026-11-12): 처리자(acted_by)도 함께 가져와 문서마다 추가 쿼리가 생기지 않게 한다
        Prefetch('approval_steps', queryset=ApprovalStep.objects.select_related('assignee', 'acted_by')),
        Prefetch('pause_requests', queryset=PauseRequest.objects.select_related('requester')),
        Prefetch('withdraw_requests', queryset=WithdrawRequest.objects.select_related('requester')),
    ).all()
    permission_classes = [IsAuthenticatedInProd]
    pagination_class = None  # 목록 전체 반환(앱 컨벤션). 전역 PAGE_SIZE=20 적용 방지.
    # AdiCdTargetSearchFilter: 기본 검색 필드에 더해 ADI CD 변경 문서의 '동일 변경 적용 대상'
    # 전체(제품 이름·조리법)도 검색한다(2026-10, search_filters.py). 결재 현황·이력 조회가 함께 쓴다.
    filter_backends = [DjangoFilterBackend, AdiCdTargetSearchFilter, filters.OrderingFilter]
    filterset_fields = ['status', 'product_name']
    search_fields = ['title', 'product_name', 'requester_name', 'requester_department']
    ordering_fields = ['created_at', 'submitted_at']
    ordering = ['-created_at']

    def get_queryset(self):
        """임시저장(draft) 문서는 작성자 본인 + 문서에 지정된 공유 그룹의 멤버 + MASTER 에게만 노출.

        그 외 상태(상신/반려/완료)는 종전대로 전원에게 노출한다.
        공유 대상은 작성자가 문서마다 고른 **그룹 1개**(shared_group)다. 지정하지 않은
        draft 는 작성자 본인과 MASTER 외에는 보이지 않는다.

        해외 제품 담당자(UserProfile.OVERSEAS_PL_ROLE)만 **지역 필터**를 한 겹 더 받는다 —
        해외 의뢰서(is_overseas)와 본인이 올린 문서만 보이고 국내 의뢰서는 보이지 않는다.
        국내 PL·TE_*·MASTER 의 조회 범위는 종전 그대로라 격리는 **단방향**이다
        (국내 → 해외 문서 조회 가능, 해외 → 국내 불가). 결재 현황·홈·이력 세 화면이 모두
        이 목록 API 를 쓰므로 필터는 여기 한 곳에만 둔다.

        `Q(requester=user)` 예외가 필요한 이유: 국내에서 일하다 해외 역할로 바뀐 사람의
        기존 임시저장·의뢰서는 is_overseas=False 로 남아 있어, 이 예외가 없으면 **본인이
        올린 문서를 본인이 못 보게** 된다.
        """
        qs = super().get_queryset()
        user = self.request.user
        if getattr(user, 'is_authenticated', False):
            # 목록 직렬화의 my_mark_category 가 문서마다 다시 조회하지 않도록, 호출자 본인의
            # 마킹만 미리 걸러 prefetch 해 둔다 — 다른 사용자의 마킹은 애초에 여기 담기지 않는다.
            qs = qs.prefetch_related(Prefetch(
                'personal_marks',
                queryset=PersonalDocumentMark.objects.filter(user=user),
                to_attr='my_marks',
            ))
        # 비인증(개발 모드 등) 또는 MASTER 는 전체 조회
        if not getattr(user, 'is_authenticated', False) or getattr(user, 'role', None) == 'MASTER':
            return qs
        if getattr(user, 'role', None) == User.OVERSEAS_PL_ROLE:
            qs = qs.filter(Q(is_overseas=True) | Q(requester=user))
        my_group_ids = list(user.member_groups.values_list('id', flat=True))
        return qs.filter(
            ~Q(status='draft') | Q(requester=user) | Q(shared_group_id__in=my_group_ids)
        )

    def get_serializer_class(self):
        if self.action == 'list':
            return RequestDocumentListSerializer
        return RequestDocumentSerializer

    # 목록에서 뺄 상태를 지정하는 쿼리 파라미터 — 결재 현황·홈·목록 엑셀은 완료(approved) 문서를 쓰지 않는다.
    EXCLUDE_STATUS_PARAM = 'exclude_status'

    # claude 수정 (2026-12-18): 결재 현황 로딩 속도 개선 — 완료 문서를 받아 화면에서 버리던 것을 서버에서 빼고 보낸다(?exclude_status=approved)
    def filter_queryset(self, queryset):
        """목록 조회에 한해 `?exclude_status=<상태>` 로 그 상태의 문서를 뺀다.

        결재 현황·홈 '나의 의뢰 현황'·결재 현황 목록 엑셀은 완료(approved) 문서를 받아도 화면에서
        버린다. 완료 문서는 계속 쌓이고 문서마다 상세 JSON(additional_notes)을 읽어 직렬화하므로,
        안 쓰는 문서를 서버에서 미리 빼 응답 시간을 줄인다. 파라미터가 없으면 종전과 같다(이력 조회 등).

        상세 조회·결재 액션의 `get_object()` 도 이 메서드를 거치므로 `list` 액션에만 적용한다 —
        그렇지 않으면 파라미터가 붙은 상세 요청에서 완료 문서가 404 가 된다.
        """
        queryset = super().filter_queryset(queryset)
        if self.action != 'list':
            return queryset
        excluded = self.request.query_params.get(self.EXCLUDE_STATUS_PARAM)
        if not excluded:
            return queryset
        valid_statuses = {value for value, _label in RequestDocument.STATUS_CHOICES}
        if excluded not in valid_statuses:
            raise ValidationError({self.EXCLUDE_STATUS_PARAM: f'알 수 없는 상태입니다: {excluded}'})
        return queryset.exclude(status=excluded)

    @action(detail=True, methods=['post'], url_path='mark')
    def mark(self, request, pk=None):
        """이 의뢰서에 대한 내 개인 마킹(범주)을 설정하거나 해제한다.

        `category` 를 안 보내거나 null 로 보내면 마킹 행 자체를 지워 표시를 해제한다
        (남겨두지 않는다). 항상 request.user 기준으로만 반영되며, 다른 사용자의
        마킹에는 어떤 영향도 주지 않는다.
        """
        if not getattr(request.user, 'is_authenticated', False):
            raise NotAuthenticated()
        from django.shortcuts import get_object_or_404
        document = self.get_object()
        category_id = request.data.get('category')
        if category_id is None:
            PersonalDocumentMark.objects.filter(user=request.user, document=document).delete()
            return Response({'category': None})
        category = get_object_or_404(PersonalMarkCategory, id=category_id, user=request.user)
        mark, _ = PersonalDocumentMark.objects.update_or_create(
            user=request.user, document=document, defaults={'category': category}
        )
        return Response({'category': mark.category_id})

    # ===== 결재 액션 서버측 인가 (프론트 ApprovalFlow 와 동일 규칙) =====
    # 프론트의 canUserAgree / canUserAssign 은 UI 가드일 뿐이라 API 직접 호출 시
    # 우회되던 문제(APPROVAL.md §6-1)를 막기 위해 서버에서도 동일 규칙을 강제한다.

    # claude 수정 (2026-12-28): 역할 1개 → agent 여러 개로 변경 — TE_P·TE_Q 는 둘 다 P·Q 단계를 모두 처리한다(사용자 결정)
    # 역할 → 담당 agent 목록 (프론트 ROLE_TO_AGENTS 와 동일)
    _ROLE_TO_AGENTS = {
        'TE_R': ('R',), 'TE_P': ('P', 'Q'), 'TE_Q': ('P', 'Q'), 'TE_J': ('J',), 'TE_O': ('O',), 'TE_E': ('E',),
    }
    # 구역별 '팀'을 대표하는 agent(reviewer 변형 RV/PV/QV/EV는 같은 팀이라 대표에서 제외).
    # 철회 시 "이전 회차 도달 구역" 확인 대상을 이 agent 단위로 묶는다(Case J 2026-09).
    # claude 수정 (2026-12-28): Q 추가 — 같은 P팀이라도 P 검증과 Q 검증은 목적이 달라 각각 확인받는다
    _ZONE_MAIN_AGENTS = ('R', 'P', 'Q', 'J', 'O', 'E', 'RA', 'PA')

    @classmethod
    def _role_handles_agent(cls, role, agent):
        """역할이 그 단계(agent)의 담당 팀인가."""
        return agent in cls._ROLE_TO_AGENTS.get(role, ())

    def _blocked_progress_response(self, document):
        """결재를 진행할 수 없는 문서 상태면 400 Response, 진행 가능하면 None 을 반환한다.

        반려(reject_step/peer_reject)는 문서 status 만 rejected 로 바꾸고 잔여 pending step 은
        이력으로 그대로 남긴다. 그래서 상태를 확인하지 않으면 종료된 문서의 잔여 단계를 계속
        합의/반려/지정/선점할 수 있고, P·PV 합의와 _advance_after_pl 은 status 를 다시
        under_review 로 덮어써 **반려된 문서가 되살아난다**. 진행 중(under_review)인 문서만
        결재 액션을 허용해 이를 차단한다.
        """
        if document.status == 'pause':
            return Response(
                {'error': '중단된 문서입니다. 작성자가 재개해야 결재를 진행할 수 있습니다.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if document.status != 'under_review':
            return Response(
                {'error': '이미 종료되었거나 결재가 진행 중이 아닌 의뢰서입니다.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        # 철회 요청 확인 대기 중에는 결재를 동결한다 — 확인 도중 단계가 넘어가면 대상 단계
        # (target_step_ids)가 이미 끝나 버려 확인이 영영 완료되지 않는다.
        if self._active_withdraw_request(document):
            return Response(
                {'error': '철회 요청 확인 대기 중인 의뢰서입니다. 철회가 거부·취소되어야 결재를 진행할 수 있습니다.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        # 중단 요청 확인 대기 중(아직 전원 확인되지 않아 status='pause' 로 전이되기 전)에도
        # 철회와 동일한 이유로 결재를 동결한다 — 그렇지 않으면 확인을 기다리는 동안 대상 단계가
        # 검토중·합의까지 진행돼 버려 중단 요청 자체가 무의미해진다. 전원 확인이 끝나 status
        # 가 'pause' 로 바뀌면 위 첫 번째 분기가 이어서 차단한다.
        pr = self._active_pause_request(document)
        if pr and pr.state == 'requested':
            return Response(
                {'error': '중단 요청 확인 대기 중인 의뢰서입니다. 중단이 확정·거부·취소되어야 결재를 진행할 수 있습니다.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return None

    # 검토중(claim) 방식으로 전환된 단계 — 담당자 지정 대신 담당 역할 누구나 스스로 선점한다.
    # claude 수정 (2026-12-28): Q 단계 추가(P 와 같은 검토중 방식)
    _CLAIM_AGENTS = ('J', 'O', 'E', 'P', 'Q')

    # claude 수정 (2026-12-28): Q 검토자(QV) 추가, P·Q 검토자는 TE_P·TE_Q 누구나 지정 가능
    # P/Q/E 단계의 검토자 agent 코드 (담당자가 검토중 선점 후 지정, 다중 가능)
    _REVIEW_AGENT_OF = {'P': 'PV', 'Q': 'QV', 'E': 'EV'}
    # 검토자 agent → 담당자 agent
    _MAIN_AGENT_OF_REVIEWER = {'PV': 'P', 'QV': 'Q', 'EV': 'E'}
    # 검토자 agent → 지정 가능한 팀 역할
    _REVIEW_TEAM_ROLES = {'PV': User.P_TEAM_ROLES, 'QV': User.P_TEAM_ROLES, 'EV': ('TE_E',)}
    # 지정된 담당자 본인의 단계만 처리하는 agent — 같은 agent 단계가 여러 개일 수 있다
    _ASSIGNEE_ONLY_AGENTS = ('RA', 'PA', 'PV', 'QV', 'EV')

    def _can_act_on_step(self, user, step):
        """합의/반려 인가 (canUserAgree 동일).

        - MASTER: 항상 허용
        - J/O/E/P/Q(검토중): 누군가 검토중으로 선점(assignee 존재)하면 같은 팀(역할↔agent) 누구나 합의/반려
        - 그 외(PL/R/RV/PV/QV/EV/RA/PA): 해당 step 의 assignee 본인만 (지정으로 배정됨)
        """
        role = getattr(user, 'role', '')
        if role == 'MASTER':
            return True
        if step.agent in self._CLAIM_AGENTS:
            # 아직 검토중 선점 전이면 불가(먼저 검토중 필요), 선점 후엔 같은 팀 누구나
            if not step.assignee_id:
                return False
            return self._role_handles_agent(role, step.agent)
        caller_loginid = getattr(user, 'loginid', '')
        return bool(caller_loginid and step.assignee and step.assignee.loginid == caller_loginid)

    def _can_assign_step(self, user, step):
        """담당자 지정(지정하기) 인가 (canUserAssign 동일 + MASTER 허용).

        - MASTER: 항상 허용
        - PL 단계 / J·O·E·P·Q(검토중 방식): 지정하기 개념 없음 → 불가
        - R: 같은 팀(역할↔agent 일치) + 아직 미지정일 때만
        """
        role = getattr(user, 'role', '')
        if role == 'MASTER':
            return True
        if step.agent == 'PL' or step.agent in self._CLAIM_AGENTS:
            return False
        return (
            self._role_handles_agent(role, step.agent)
            and not step.assignee_id
        )

    def _can_claim_step(self, user, step):
        """검토중(claim) 인가.

        - MASTER: claim 불필요(바로 합의 가능)하나 편의상 허용
        - J/O/E/P/Q: 같은 팀(역할↔agent 일치) + pending + 아직 미배정일 때만
        - 그 외 단계(PL/R/RV/PV/QV/EV/RA/PA): 검토중 방식 아님 → 불가
        """
        if step.agent not in self._CLAIM_AGENTS:
            return False
        if step.action != 'pending' or step.assignee_id:
            return False
        role = getattr(user, 'role', '')
        if role == 'MASTER':
            return True
        return self._role_handles_agent(role, step.agent)

    def _can_unclaim_step(self, user, step):
        """검토중(claim) 취소 인가.

        - MASTER: 항상 허용
        - 선점자 본인: assignee 가 본인일 때만
        - 그 외: 불가 (다른 팀원이 남의 선점을 취소할 수 없다)
        """
        if step.agent not in self._CLAIM_AGENTS:
            return False
        if step.action != 'pending' or not step.assignee_id:
            return False
        role = getattr(user, 'role', '')
        if role == 'MASTER':
            return True
        caller_loginid = getattr(user, 'loginid', '')
        return bool(caller_loginid and step.assignee and step.assignee.loginid == caller_loginid)

    # claude 수정 (2026-11-12): 담당자 덮어쓰기(J·O·E·P) 대신 처리자(acted_by)를 기록 — 담당자 판정 로직은 그대로 둔다
    def _record_actor(self, step, user):
        """합의·반려를 실제로 누른 사람을 처리자(acted_by)로 기록한다(저장은 호출부가 한다).

        담당자(assignee)는 판정 로직(고정 후결자·지정 PL·결재 경로 변경·메일 등)이 쓰므로 바꾸지 않는다.
        MASTER 나 같은 팀원이 대신 처리해도 화면·메일·이력은 이 처리자를 보여 준다(docs/APPROVAL.md).
        예전엔 J·O·E·P 만 담당자를 처리자로 덮어썼다 — 그 시절 데이터는 처리자가 비어 담당자를 그대로 표시한다.
        """
        step.acted_by = user if getattr(user, 'pk', None) else None
        step.acted_by_name = getattr(user, 'username', '') or getattr(user, 'loginid', '')

    def _can_confirm_pause(self, user, step):
        """중단 요청 '확인' 인가.

        - MASTER: 항상 허용
        - 담당자(assignee)가 있는 단계: 그 담당자 본인만 (PL·R·지정된 PV/QV/EV/RA/PA·검토중 선점된 J/O/E/P/Q)
        - 담당자 미배정 단계: 같은 팀(역할↔agent 일치) 누구나
        """
        role = getattr(user, 'role', '')
        if role == 'MASTER':
            return True
        caller_loginid = getattr(user, 'loginid', '')
        if not caller_loginid:
            return False
        if step.assignee_id:
            return bool(step.assignee and step.assignee.loginid == caller_loginid)
        return self._role_handles_agent(role, step.agent)

    def _active_pause_request(self, document):
        """문서의 활성(요청/확정) 중단 요청. 없으면 None."""
        return PauseRequest.objects.filter(
            document=document, state__in=('requested', 'confirmed')
        ).order_by('-created_at').first()

    def _cancel_active_pause_requests(self, document):
        """진행 중(requested)인 중단 요청을 취소 처리한다.

        결재가 정상 진행(합의/반려)되어 단계가 넘어가면 기존 중단 요청은 무효가 된다.
        """
        PauseRequest.objects.filter(
            document=document, state='requested'
        ).update(state='cancelled')

    def _active_withdraw_request(self, document):
        """문서의 확인 대기(requested) 철회 요청. 없으면 None."""
        return WithdrawRequest.objects.filter(
            document=document, state='requested'
        ).order_by('-created_at').first()

    _CONFIRM_STEP_INVALID_ERROR = '확인할 단계(step_id)가 올바르지 않습니다.'
    _CONFIRM_STEP_NOT_TARGET_ERROR = '확인 대상 단계가 아닙니다.'
    _CONFIRM_STEP_ALREADY_ERROR = '이미 확인된 단계입니다.'
    _CONFIRM_FORBIDDEN_ERROR = '확인 권한이 없습니다.'

    _STEP_ID_INVALID_ERROR = '처리할 단계(step_id)가 올바르지 않습니다.'

    # claude 수정 (2026-11-11): 합의·반려에서 MASTER 가 대신할 단계를 지정하는 step_id 파라미터 파싱
    def _step_id_param(self, request):
        """요청의 선택 파라미터 `step_id` 를 정수로 읽는다. (step_id 또는 None, 오류 Response 또는 None).

        합의·반려(approve/reject-step, peer-*, sales-*)에서 쓰며, 주지 않으면 (None, None) — 기존 동작 그대로.
        """
        raw = request.data.get('step_id')
        if raw in (None, ''):
            return None, None
        try:
            return int(raw), None
        except (TypeError, ValueError):
            return None, Response({'error': self._STEP_ID_INVALID_ERROR}, status=status.HTTP_400_BAD_REQUEST)

    # claude 수정 (2026-11-11): 철회·중단 확인 단계 선택 공통화 — step_id 직접 지정 + agent 경로의 확인 완료 단계 제외
    def _pick_confirm_step(self, request, target_ids, confirmed_ids, base_qs, can_confirm):
        """철회·중단 확인에서 이번에 확인할 단계를 고른다. (step, None) 또는 (None, 오류 Response).

        - `step_id` 가 오면 그 단계를 확인한다(MASTER 가 '어느 팀 대신 확인할지' 고르는 경로).
          확인 대상이 아니거나 이미 확인됐으면 400, 확인 권한이 없으면 403.
        - `step_id` 없이 `agent` 만 오면 그 agent 의 미확인 대상 단계 중 확인할 수 있는 첫 단계.
          이미 확인한 단계를 빼지 않으면 같은 agent 단계가 여럿(다중 PL·PV·QV·EV·RA)일 때 같은
          단계만 반복 확인돼 확정되지 않는다(2026-11 버그).
        """
        confirmed = set(confirmed_ids or [])
        raw_step_id = request.data.get('step_id')
        if raw_step_id not in (None, ''):
            try:
                step_id = int(raw_step_id)
            except (TypeError, ValueError):
                return None, Response({'error': self._CONFIRM_STEP_INVALID_ERROR}, status=status.HTTP_400_BAD_REQUEST)
            if step_id not in set(target_ids or []):
                return None, Response({'error': self._CONFIRM_STEP_NOT_TARGET_ERROR}, status=status.HTTP_400_BAD_REQUEST)
            if step_id in confirmed:
                return None, Response({'error': self._CONFIRM_STEP_ALREADY_ERROR}, status=status.HTTP_400_BAD_REQUEST)
            step = base_qs.filter(id=step_id).first()
            if not step or not can_confirm(step):
                return None, Response({'error': self._CONFIRM_FORBIDDEN_ERROR}, status=status.HTTP_403_FORBIDDEN)
            return step, None

        candidates = base_qs.filter(agent=request.data.get('agent')).exclude(id__in=confirmed)
        step = next((s for s in candidates if can_confirm(s)), None)
        if not step:
            return None, Response({'error': self._CONFIRM_FORBIDDEN_ERROR}, status=status.HTTP_403_FORBIDDEN)
        return step, None

    # 의뢰자/철회/수정 권한은 serializers 와 공유하기 위해 doc_permissions 모듈에 둔다.
    def _can_withdraw(self, user, document):
        return doc_permissions.can_withdraw(user, document)

    def _can_edit(self, user, document):
        return doc_permissions.can_edit(user, document)

    def _max_round(self, document, default=1):
        """문서의 현재 최대 결재 회차를 반환한다. 단계가 없으면 default."""
        return ApprovalStep.objects.filter(document=document).aggregate(Max('round'))['round__max'] or default

    # claude 수정 (2026-10-27): 공유 그룹 멤버가 대신 상신해도 회차별 실제 상신자가 결재 경로에 보이도록 기록
    def _record_round_submission(self, document, round_no, user, submitted_at):
        """round_no 회차를 실제로 상신한 사람을 기록한다(같은 회차를 다시 기록하면 덮어쓴다).

        의뢰자(requester)는 최초 작성자로 고정되므로, 공유 그룹 멤버가 상신·재상신한 회차는
        여기서만 구분된다. 비인증 호출(개발 모드)은 상신자 없이 시각만 남긴다 — 화면은 의뢰자로 표시한다.
        """
        has_account = bool(getattr(user, 'loginid', ''))
        RoundSubmission.objects.update_or_create(
            document=document, round=round_no,
            defaults={
                'submitter': user if has_account else None,
                'submitter_name': (user.username or user.loginid) if has_account else '',
                'submitter_email': (user.mail or '') if has_account else '',
                'submitted_at': submitted_at,
            },
        )

    def _validate_bb_mapping(self, document):
        """J-ayer 행 bb 매핑 검증. 문제 있으면 error 문자열 반환, 없으면 None.

        기등록/layer삭제/미진행(new_or_copy) 행은 프론트(isNocSpecial, constants.ts)에서도
        매핑 대상·검증에서 제외하므로 여기서도 동일하게 제외해야 한다(R-19).
        비활성(st=='X') 행도 함께 저장되므로 프론트 validate() 와 동일하게
        여기서도 매핑 대상에서 제외한다.
        """
        import json
        NOC_SPECIAL = ('기등록', 'layer삭제', '미진행')
        try:
            detail = json.loads(document.additional_notes or '{}')
            jayer_rows = detail.get('jayerRows', [])
            bb_rows = detail.get('bbRows', [])
            mapped_jayer_ids = {
                bb.get('sourceJayerRowId')
                for bb in bb_rows
                if bb.get('sourceJayerRowId')
            }
            unmapped = [
                r for r in jayer_rows
                if r.get('st') != 'X'
                and r.get('process_id')
                and r.get('new_or_copy') not in NOC_SPECIAL
                and r.get('id') not in mapped_jayer_ids
            ]
            if unmapped:
                return '모든 원본 데이터에 bb 을 매핑해야 상신할 수 있습니다.'
        except (json.JSONDecodeError, TypeError):
            pass
        return None

    # claude 수정 (2026-10-20): 참조 요청서 '없음' 변경전/변경후 표가 정한 J/O st 를 서버에서도 검증한다(API 직접 호출 대비)
    def _validate_ref_doc_st(self, document):
        """참조 요청서 '없음' 변경전/변경후 표 ↔ J/O 표 검증. 문제 있으면 error 문자열, 없으면 None.

        대상: detail.merge_ref_mode == 'none' 이고 확정(merge_applied)됐으며 기타 목적에 Merge 사용 목적
        (Layer 추가/삭제·STEPSEQ 변경·Overlay만 변경, 구 값 'Overlay 변경' 포함)이 있는 문서.
        프론트 `RequestPage/helpers.ts` 의 checkManualPairsAgainstLayers·computeRefDocStTargets 와 같은 규칙이다.
          - 변경전/변경후 유효 행(한쪽이라도 값이 있는 행)이 1건 이상
          - 구분(pair.table — 프론트가 PP 접두사로 판정해 저장한 값)의 표에서 변경전 값은 없고, 변경후 값은 있어야 한다
          - 변경후 값과 4값(process_id·SP·SD·PP, 앞뒤 공백·대소문자 무시)이 같은 J/O 행은 st 'O', 나머지 J/O 행은 st 'X'
          - st 'O' 가 될 행의 요청 기준(new_or_copy)은 기등록/layer삭제/미진행일 수 없다
        4칸이 다 차지 않은 쪽은 대조하지 않는다(프론트 4칸 필수 검사가 막는다).
        """
        MERGE_PURPOSES = ('Layer 추가/삭제', 'STEPSEQ 변경') + RequestDocument.OTHER_PURPOSE_OVERLAY_VALUES
        NOC_SPECIAL = ('기등록', 'layer삭제', '미진행')
        FIELDS = ('process_id', 'sp', 'sd', 'pp')
        data = document.get_detail()
        detail = data.get('detail', {}) or {}
        if detail.get('merge_ref_mode') != 'none' or not detail.get('merge_applied'):
            return None
        if not any(p in MERGE_PURPOSES for p in (detail.get('other_purpose') or [])):
            return None

        def side_values(info):
            return [str((info or {}).get(f) or '').strip() for f in FIELDS]

        def key_of(info):
            return '||'.join(v.upper() for v in side_values(info))

        rows = {'J': data.get('jayerRows') or [], 'O': data.get('oayerRows') or []}
        table_keys = {t: {key_of(r) for r in rs} for t, rs in rows.items()}
        after_keys = {'J': set(), 'O': set()}
        valid_count = 0
        for pair in (detail.get('merge_pairs') or []):
            before, after = pair.get('before'), pair.get('after')
            if not any(side_values(before)) and not any(side_values(after)):
                continue
            valid_count += 1
            table = pair.get('table')
            if table not in table_keys:
                continue
            if all(side_values(before)) and key_of(before) in table_keys[table]:
                return '변경전 값이 이미 J-ayer/O-ayer 표에 있는 행이 있습니다. 참조 요청서를 수정하세요.'
            if all(side_values(after)):
                if key_of(after) not in table_keys[table]:
                    return '변경후 값이 J-ayer/O-ayer 표에 없는 행이 있습니다. 참조 요청서를 수정하세요.'
                after_keys[table].add(key_of(after))
        if valid_count == 0:
            return '참조 요청서(변경전/변경후)를 1건 이상 입력해야 상신할 수 있습니다.'

        for table, rs in rows.items():
            for r in rs:
                target_o = key_of(r) in after_keys[table]
                if target_o and r.get('new_or_copy') in NOC_SPECIAL:
                    return 'layer 추가 행은 기등록/layer삭제/미진행을 요청기준이 될 수 없습니다. 변경을 원하시면 참조 요청서를 수정하세요.'
                if str(r.get('st') or '').strip() != ('O' if target_o else 'X'):
                    return 'J-ayer/O-ayer 표의 ST 가 참조 요청서 내용과 다릅니다. STEP1 에서 참조 요청서를 다시 확정하세요.'
        return None

    # claude 수정 (2026-11-28): J/O-ayer '자동 미진행' 키워드 행을 서버에서도 검증한다(API 직접 호출·화면 우회 대비) — 프론트 함수 참조를 applyNpRules 로 갱신
    def _validate_np_keyword_rows(self, document, user):
        """키워드(.env `*_AUTO_NP_*_KEYWORDS`)에 걸리는 J/O 행은 ST 'X' + 요청 기준 '미진행' 이어야 한다.

        문제 있으면 error 문자열, 없으면 None. MASTER 가 상신·재상신하면 검사하지 않는다(사용자 결정
        2026-11-16 — 'MASTER 가 누를 때만 예외'). 프론트 `RequestPage/index.tsx` applyNpRules 와 같은 규칙이다.
        """
        if getattr(user, 'role', None) == 'MASTER':
            return None
        for table, label in (('J', 'J-ayer'), ('O', 'O-ayer')):
            if document.np_keyword_violations(table):
                return (f'{label} 표에 자동 미진행 키워드 행이 ST X·요청 기준 미진행이 아닌 채로 있습니다. '
                        f'해당 단계에서 다음을 눌러 자동 변경을 적용한 뒤 상신하세요.')
        return None

    # claude 수정 (2026-11-28): 공유 필터(LayerFilterSet)에 걸리는 J/O 행을 상신 시 서버에서도 검증한다 — 프론트 함수 참조를 applyNpRules 로 갱신
    def _validate_layer_filter_rows(self, document, user):
        """저장된 공유 필터 중 하나라도 매칭되는 J/O 행은 ST 'X' + 요청 기준 '미진행' 이어야 한다.

        문제 있으면 error 문자열, 없으면 None. MASTER 가 상신·재상신하면 검사하지 않는다
        ('자동 미진행' 키워드와 같은 예외). 프론트 `RequestPage/index.tsx` applyNpRules 와 같은 규칙이다.
        """
        if getattr(user, 'role', None) == 'MASTER':
            return None
        data = document.get_detail()
        for table, label in (('J', 'J-ayer'), ('O', 'O-ayer')):
            if LayerFilterSet.violating_rows(table, data.get(LayerFilterSet.ROWS_KEYS[table]) or []):
                return (f'{label} 표에 공유 필터에 해당하는 행이 ST X·요청 기준 미진행이 아닌 채로 있습니다. '
                        f'해당 단계에서 다음을 눌러 공유 필터를 적용한 뒤 상신하세요.')
        return None

    def _validate_post_approvers(self, document):
        """C가문(only_prodc=YES) 또는 '연구소 제품' 문서는 상신 시 추가 후결자
        (detail.post_approvers)를 1명 이상 지정해야 한다. 문제 있으면 error 문자열, 없으면 None.
        (고정 후결자 1명은 별도로 항상 포함되므로 여기서는 추가분만 검증한다.)"""
        detail = document.get_detail().get('detail', {}) or {}
        if document.requires_post_approver():
            valid = [p for p in (detail.get('post_approvers') or [])
                     if str((p or {}).get('loginid', '') or '').strip()]
            if not valid:
                return 'C가문 제품·연구소 제품은 후결자를 1명 이상 지정해야 합니다.'
        return None

    def _resolve_sales_agreers(self, document):
        """detail.sales_agreers → (User 리스트, error).

        영업/기술지원 합의자는 PL 권한자만 지정할 수 있고, PL 검토 단계와 **병렬**로 진행한다.
        지정이 없으면 빈 리스트를 돌려준다(그 경우 SA 단계를 만들지 않고 화면에 '해당없음'으로 남는다).
        지정 PL 과 같은 이유로 **문서와 같은 지역의 제품 담당자**만 지정할 수 있다
        (`document.pl_role()` — _resolve_designated_pls 주석 참고).
        """
        detail = document.get_detail().get('detail', {}) or {}
        loginids, seen = [], set()
        for a in (detail.get('sales_agreers') or []):
            lid = str((a or {}).get('loginid', '') or '').strip()
            if lid and lid not in seen:
                seen.add(lid)
                loginids.append(lid)
        pl_role = document.pl_role()
        users = []
        for lid in loginids:
            try:
                users.append(User.objects.get(loginid=lid, role=pl_role))
            except User.DoesNotExist:
                return None, f'유효하지 않은 영업/기술지원 합의자입니다: {lid}'
        return users, None

    def _validate_ea_value_not_default(self, document):
        """예외 구역을 '변경 있음'으로 두고 기본값(일반 300 / C가문 500)과 같은 값을 적은 의뢰서는 상신할 수 없다.

        '바꿨다'고 선택해 놓고 값은 그대로라 혼란을 주기 때문이다. 기본값을 쓰려면 '변경 없음'을 골라야 한다.
        문제 있으면 error 문자열, 없으면 None.
        """
        if document.is_ea_change_with_default_value():
            return ('예외 구역을 \'변경 있음\'으로 선택했지만 값이 기본값과 같습니다. '
                    '기본값을 사용하려면 \'변경 없음\'을 선택하거나, 기본값과 다른 값을 입력해주세요.')
        return None

    def _validate_sales_agreers(self, document, sa_users):
        """예외 구역 값을 기본값과 다르게 바꾼 의뢰서는 합의자 지정이 필수다.

        지정하지 않으려면 사유(detail.sales_agreer_none_reason)를 남겨야 한다.
        문제 있으면 error 문자열, 없으면 None.
        """
        if not document.requires_sales_agreer() or sa_users:
            return None
        detail = document.get_detail().get('detail', {}) or {}
        if str(detail.get('sales_agreer_none_reason', '') or '').strip():
            return None
        return ('예외 구역 값을 기본값과 다르게 지정한 의뢰서는 '
                '영업/기술지원 합의자를 1명 이상 지정하거나 지정하지 않는 사유를 입력해야 합니다.')

    def _create_sales_agreer_steps(self, document, sa_users, round_no):
        """SA 단계를 PL 단계와 같은 회차에 병렬로 생성한다(지정이 없으면 아무 것도 만들지 않는다)."""
        for u in sa_users:
            sa_step = ApprovalStep.objects.create(
                document=document, agent='SA', action='pending', is_parallel=True,
                round=round_no, assignee=u, assignee_name=(u.username or u.loginid),
            )
            mailer.enqueue_stage_arrival(document, 'SA', sa_step, recipient_name=sa_step.assignee_name)

    def _record_sales_agreer_none_reason(self, document, sa_users, round_no):
        """이번 회차의 합의자 미지정 사유를 `sales_agreer_none_reasons[회차]` 에 기록한다.

        기록 조건은 `requires_sales_agreer()` 이고 지정 합의자가 0명이며 사유가 있을 때뿐이다.
        그 외(기본값으로 되돌렸는데 사유만 남은 경우, 합의자를 지정한 경우, 사유가 없는 경우)에는
        그 회차 키를 지운다. 다른 회차 값은 그대로 둔다 — 결재 경로 탭이 회차별로 읽는다.
        """
        reason = ''
        if document.requires_sales_agreer() and not sa_users:
            detail = document.get_detail().get('detail', {}) or {}
            reason = str(detail.get('sales_agreer_none_reason', '') or '').strip()
        reasons = dict(document.sales_agreer_none_reasons or {})
        if reason:
            reasons[str(round_no)] = reason
        else:
            reasons.pop(str(round_no), None)
        document.sales_agreer_none_reasons = reasons
        document.save(update_fields=['sales_agreer_none_reasons'])

    # claude 수정 (2026-11-04): 중복 상신 차단 — 최초 상신(submit) 전용 안전망. 이미 상신된 문서의 결재(재상신 포함)는 건드리지 않는다.
    def _validate_not_duplicate(self, document):
        """같은 라인·제품·process_id 의 반려/검토중/중단 문서가 있으면 오류 문구를, 없으면 None 을 돌려준다.

        프론트는 상신 모달을 열기 전에 `duplicate-check` 로 먼저 막고 안내한다 — 이건 API 직접 호출
        우회를 막는 서버측 안전망이다. `settings.DUPLICATE_SUBMIT_CHECK_ENABLED` 가 False 면 검사하지 않는다.
        """
        if not getattr(settings, 'DUPLICATE_SUBMIT_CHECK_ENABLED', True):
            return None
        inner_detail = document.get_detail().get('detail', {}) or {}
        dup = RequestDocument.find_duplicate(inner_detail, exclude_id=document.id)
        if dup is None:
            return None
        return (
            f'같은 라인·제품·process_id 의 요청서가 이미 있습니다 '
            f'({dup.get_status_display()}, {dup.requester_name}): {dup.title}. '
            f'반려된 요청서는 새로 작성하지 말고 그 요청서를 수정 후 재상신하세요.'
        )

    @action(detail=False, methods=['get'], url_path='duplicate-check')
    def duplicate_check(self, request):
        """상신 전 중복 확인 — 새로 상신하려는 내용과 같은 요청서로 보이는 기존 문서를 알려준다.

        쿼리: `line`, `partid_selection`, `process_id`, `request_purpose`(선택), `exclude_id`(선택,
        상신하려는 문서 자신). 판정 규칙은 `RequestDocument.find_duplicate`.
        응답: `{"duplicate": null}` 또는 `{"duplicate": {id, title, status, requester_name, can_open}}`.
        `can_open` 은 호출자가 그 문서를 결재 현황에서 열 수 있는지(조회 스코프 `get_queryset` 기준).
        """
        if not getattr(settings, 'DUPLICATE_SUBMIT_CHECK_ENABLED', True):
            return Response({'duplicate': None})
        params = request.query_params
        inner_detail = {f: params.get(f, '') for f in RequestDocument.DUPLICATE_KEY_FIELDS}
        inner_detail['request_purpose'] = params.get('request_purpose', '')
        exclude_raw = params.get('exclude_id')
        exclude_id = int(exclude_raw) if exclude_raw and exclude_raw.isdigit() else None
        dup = RequestDocument.find_duplicate(inner_detail, exclude_id=exclude_id)
        if dup is None:
            return Response({'duplicate': None})
        return Response({'duplicate': {
            'id': dup.id,
            'title': dup.title,
            'status': dup.status,
            'requester_name': dup.requester_name,
            'can_open': self.get_queryset().filter(id=dup.id).exists(),
        }})

    # claude 수정 (2026-12-10): 포피바라 결재 경로 미리보기 API — 규칙은 모델(preview_route_zones)에 두고 여기서는 입력만 받는다
    @action(detail=False, methods=['post'], url_path='route-preview')
    def route_preview(self, request):
        """작성 중인 의뢰서 내용으로 결재 경로 구역 구성을 미리 계산한다(저장하지 않는다).

        본문: `detail`(의뢰 상세 dict), `jayerRows`(선택, `st`·`pp` 만 쓰인다),
        `post_approver_count`(선택, 지정 제품 후결자 수).
        응답: `{"zones": [[agent, ...], ...]}` — 구역 순서대로, 빈 리스트는 이번 경로에 없는 구역.
        """
        detail = request.data.get('detail')
        if not isinstance(detail, dict):
            return Response({'error': 'detail 이 필요합니다.'}, status=status.HTTP_400_BAD_REQUEST)
        jayer_rows = request.data.get('jayerRows')
        if not isinstance(jayer_rows, list):
            jayer_rows = []
        jayer_rows = [
            {'st': r.get('st', ''), 'pp': r.get('pp', '')} for r in jayer_rows if isinstance(r, dict)
        ]
        try:
            post_approver_count = max(0, int(request.data.get('post_approver_count') or 0))
        except (TypeError, ValueError):
            post_approver_count = 0
        document = RequestDocument(
            additional_notes=json.dumps({'detail': detail, 'jayerRows': jayer_rows}),
        )
        return Response({'zones': document.preview_route_zones(post_approver_count)})

    @action(detail=True, methods=['post'])
    def submit(self, request, pk=None):
        """상신: draft → under_review, PL 검토 단계 생성 (지정 PL 필수)

        인가는 수정 권한(can_edit)과 같다 — 작성자 본인, 문서 공유 그룹 멤버, MASTER.
        조회 스코프(get_queryset)만으로는 draft 를 볼 수 있는 사람이 곧 상신도 할 수 있게
        되므로 여기서 명시적으로 막는다.
        """
        document = self.get_object()
        if document.status != 'draft':
            return Response(
                {'error': '임시저장 상태의 의뢰서만 상신할 수 있습니다.'},
                status=status.HTTP_400_BAD_REQUEST
            )
        if not self._can_edit(request.user, document):
            return Response({'error': '상신 권한이 없습니다.'}, status=status.HTTP_403_FORBIDDEN)

        err = self._validate_not_duplicate(document)
        if err:
            return Response({'error': err}, status=status.HTTP_400_BAD_REQUEST)

        # 문서의 지역(국내/해외)을 여기서 **확정**한다 — 상신하는 사람이 아니라 **의뢰자**의
        # 역할로 판정한다(공유 그룹 멤버가 남의 임시저장을 대신 상신할 수 있기 때문).
        # 지정 PL 후보 검증이 이 값을 쓰므로 반드시 검증보다 먼저 확정해야 한다.
        document.is_overseas = RequestDocument.overseas_by_role(document.requester)

        pl_users, err = self._resolve_designated_pls(request, document)
        if err:
            return Response({'error': err}, status=status.HTTP_400_BAD_REQUEST)

        err = self._validate_bb_mapping(document)
        if err:
            return Response({'error': err}, status=status.HTTP_400_BAD_REQUEST)

        err = self._validate_ref_doc_st(document)
        if err:
            return Response({'error': err}, status=status.HTTP_400_BAD_REQUEST)

        err = self._validate_np_keyword_rows(document, request.user)
        if err:
            return Response({'error': err}, status=status.HTTP_400_BAD_REQUEST)

        err = self._validate_layer_filter_rows(document, request.user)
        if err:
            return Response({'error': err}, status=status.HTTP_400_BAD_REQUEST)

        err = self._validate_post_approvers(document)
        if err:
            return Response({'error': err}, status=status.HTTP_400_BAD_REQUEST)

        err = self._validate_ea_value_not_default(document)
        if err:
            return Response({'error': err}, status=status.HTTP_400_BAD_REQUEST)

        sa_users, err = self._resolve_sales_agreers(document)
        if err:
            return Response({'error': err}, status=status.HTTP_400_BAD_REQUEST)
        err = self._validate_sales_agreers(document, sa_users)
        if err:
            return Response({'error': err}, status=status.HTTP_400_BAD_REQUEST)

        with transaction.atomic():
            document.status = 'under_review'
            document.submitted_at = document.submitted_at or timezone.now()
            # 대표 PL(첫 번째)만 designated_pl FK 에 기록(표시/하위호환용)
            rep = pl_users[0]
            document.designated_pl = rep
            document.designated_pl_name = rep.username or rep.loginid
            document.save()
            layer_drift.reset_document_drift(document)

            # 지정 PL 전원에 대해 pending PL 단계를 생성(전원 합의 필요)
            ApprovalStep.objects.filter(document=document).delete()
            # claude 수정 (2026-10-27): 1회차 실제 상신자 기록(공유 그룹 멤버가 대신 상신할 수 있음)
            self._record_round_submission(document, 1, request.user, timezone.now())
            for u in pl_users:
                pl_step = ApprovalStep.objects.create(
                    document=document, agent='PL', action='pending', round=1,
                    assignee=u, assignee_name=(u.username or u.loginid),
                )
                mailer.enqueue_stage_arrival(document, 'PL', pl_step, recipient_name=pl_step.assignee_name)
            # 영업/기술지원 합의자는 PL 검토와 병렬이므로 같은 회차에 함께 만든다.
            self._create_sales_agreer_steps(document, sa_users, 1)
            self._record_sales_agreer_none_reason(document, sa_users, 1)
            mailer.enqueue_notify_submitted(document)

        return Response({
            'message': '의뢰서가 성공적으로 상신되었습니다.',
            'email_sent': False,
            'document': RequestDocumentSerializer(document).data,
        })

    # claude 수정 (2026-12-01): 후결자 분리 — 고정 후결자 반려 판정을 loginid 비교에서 agent='RA' 로, 추가 후결자는 'PA' 로
    def _should_skip_r_stage(self, document):
        """반려 후 재상신 시 2구역(R)을 생략해도 되는가.

        (2026-09) 일반 경로 전용. 가장 최근 반려(`RejectionSnapshot`)의 반려 단계에 따라
        판정이 갈린다:
        - `R` 본인이 반려했거나, `RA`(R 후결자 = 고정 후결자)가 반려한 경우는
          **항상 R을 다시 거친다**(생략 대상 아님) — R 이 아직 이 내용을 승인한
          적이 없거나(R 반려), 최종 관문인 고정후결자가 반려했으므로 전체를 다시 확인해야 한다.
        - `PL`/`SA` 반려는 애초에 R을 만들기 전이라 생략 대상이 아니다(항상 정상 생성됨).
        - `P`/`Q`/`J`/`O`/`E`, 또는 `PA`(제품 후결자) 반려는 R 이 이미 그 내용을
          승인한 뒤라 — MAP 정보(`MAP_INFO_REVIEWED_FIELDS` — CC 적용 여부 제외)·Jayer 정보(`jayerRows`)·의뢰 상세
          line~process_id 구간(`DETAIL_LINE_TO_PROCESS_ID_FIELDS`)이 반려 시점과 지금
          재상신하려는 내용 사이에 **하나도 바뀌지 않았을 때만** R을 생략한다.
        - (2026-11-20) `jayerRows` 는 내용만 비교한다(`RequestDocument.layer_rows_content_same` —
          sortOrder·loaded·행 순서 무시, 2026-11-30 부터 id·updated 도 무시). `resubmit` 과 `requester_resubmit` 이 함께 쓴다.
        """
        if document.is_only_map() or document.is_map_delete_edit() or document.is_adi_cd_change():
            return False

        rejection = RejectionSnapshot.objects.filter(document=document).order_by('-round', '-id').first()
        if not rejection:
            return False

        agent = rejection.rejected_agent
        if agent in ('R', 'RA'):
            return False
        # claude 수정 (2026-12-28): Q 반려는 P 반려와 같게 본다
        if agent not in ('P', 'Q', 'J', 'O', 'E', 'PA'):
            # PL/SA 등 R 이전 단계 반려는 생략 대상이 아니다.
            return False

        prev = rejection.get_detail()
        curr = document.get_detail()
        # claude 수정 (2026-11-20): 통째 비교 → 내용만 비교(sortOrder 재부여·행 순서만 바뀐 재상신에 R 이 다시 생기던 문제)
        if not RequestDocument.layer_rows_content_same(prev.get('jayerRows'), curr.get('jayerRows')):
            return False

        prev_detail = prev.get('detail') or {}
        curr_detail = curr.get('detail') or {}
        # claude 수정 (2026-11-27): CC 적용 여부(mshot_change_cc)는 R 검토 대상이 아니라 비교에서 제외(MAP_INFO_REVIEWED_FIELDS)
        compare_fields = RequestDocument.MAP_INFO_REVIEWED_FIELDS + RequestDocument.DETAIL_LINE_TO_PROCESS_ID_FIELDS
        return all(prev_detail.get(f) == curr_detail.get(f) for f in compare_fields)

    # claude 수정 (2026-12-17): O 는 표가 비었거나 전부 키워드 행이어도 합의를 받으므로(사용자 결정) 이제 J 판정에만 쓴다
    def _should_skip_layer_stage(self, document, table):
        """일반 경로에서 J(table='J') 단계를 표 내용으로 건너뛸지.

        (2026-12-17) O 는 이 판정을 쓰지 않는다 — O 표가 0행이거나 전부 '자동 미진행' 키워드 행이어도
        O팀이 확인할 것이 있어 O 단계를 항상 만든다(사용자 결정). 함수는 표 이름을 받는 형태를 유지한다.

        저장된 표만 믿지 않고 **지금 마스터 DB 를 다시 조회해 대조**한다(`RequestDocument.layer_rows_allow_skip`) —
        화면 버그·조회 실패로 행이 사라진 채 상신돼도 J/O 가 빠지지 않게 하기 위해서다(사용자 결정 2026-11-16).
        마스터 조회가 실패하거나 라인을 알 수 없으면 건너뛰지 않는다(단계를 만든다). 키워드가 하나도 없고
        행이 있으면 DB 를 조회하지 않고 곧바로 False.
        """
        if document.is_only_map() or document.is_map_delete_edit() or document.is_adi_cd_change():
            return False
        data = document.get_detail()
        saved_rows = data.get(RequestDocument.LAYER_ROWS_KEYS[table]) or []
        if saved_rows and not all(
            RequestDocument.is_np_row(r) and RequestDocument.matches_np_keyword(table, r.get('sd'), r.get('pp'))
            for r in saved_rows
        ):
            return False
        detail = data.get('detail', {}) or {}
        line = detail.get('line') or ''
        process = detail.get('process_id') or ''
        model_map = layer_drift.JOB_FILE_MODEL_MAP if table == 'J' else layer_drift.OVL_MODEL_MAP
        if not line or not process or line not in model_map:
            return False
        fetch = layer_drift.get_job_file_layer_rows if table == 'J' else layer_drift.get_ovl_layer_rows
        try:
            master_rows = fetch(line, process)
        except Exception:
            logging.getLogger(__name__).exception(
                '[LAYER_SKIP] 마스터 조회 실패 — %s 단계를 건너뛰지 않는다 (document=%s)', table, document.pk)
            return False
        return document.layer_rows_allow_skip(table, master_rows)

    # claude 수정 (2026-12-17): 비교 구간에 Jayer 를 다시 넣었다(o_review_content_same) — Jayer 가 바뀌면 O 를 다시 거친다(사용자 결정)
    def _should_skip_o_stage(self, document, round_no):
        """새 회차(`round_no`)에서 O 단계를 만들지 않아도 되는가(O 재합의 생략, Case U).

        O 가 있는 모든 경로(일반·'Overlay만 변경' 단독·'MAP 삭제')에 적용한다. 판정은 O 가
        생성될 시점(3구역, MAP 삭제는 2구역이 열릴 때)에 한다 — 재상신 뒤 PL 이 고친 내용도 반영된다.

        이전 회차를 최근부터 거슬러 올라가며 **O step 이 있었던 마지막 회차**를 찾는다.
        O step 이 없는 회차(그 구역까지 가지 못했거나 이미 O 가 생략된 회차)는 건너뛴다.
        - 그 회차의 O 가 합의(approved)가 아니면(O 본인 반려·대기 중 다른 단계 반려) → 생략하지 않는다.
        - 합의였으면 그 회차의 반려 스냅샷(`RejectionSnapshot`)과 지금 내용을 비교해
          Oayer·Jayer·MAP 정보·Partial Shot·TBV/TLV(`RequestDocument.o_review_content_same`, 2026-12-17 Jayer 재포함)가
          모두 같을 때만 생략한다.
        누가 반려했는지(고정 후결자 포함)는 보지 않는다 — O 본인 반려만 재합의 대상이다.
        """
        if document.is_only_map() or document.is_adi_cd_change():
            return False
        for prev_round in range(round_no - 1, 0, -1):
            o_step = ApprovalStep.objects.filter(
                document=document, agent='O', round=prev_round,
            ).order_by('-id').first()
            if not o_step:
                continue
            if o_step.action != 'approved':
                return False
            snapshot = RejectionSnapshot.objects.filter(
                document=document, round=prev_round,
            ).order_by('-id').first()
            if not snapshot:
                return False
            return RequestDocument.o_review_content_same(snapshot.get_detail(), document.get_detail())
        return False

    @action(detail=True, methods=['post'])
    def resubmit(self, request, pk=None):
        """재상신: rejected → under_review, PL 검토 단계 생성 (지정 PL 필수)

        인가는 수정 권한(can_edit)과 같다 — 반려 문서는 의뢰자/지정 PL/공유 그룹 멤버/MASTER.
        """
        document = self.get_object()
        if document.status != 'rejected':
            return Response(
                {'error': '반려된 의뢰서만 재상신할 수 있습니다.'},
                status=status.HTTP_400_BAD_REQUEST
            )
        if not self._can_edit(request.user, document):
            return Response({'error': '재상신 권한이 없습니다.'}, status=status.HTTP_403_FORBIDDEN)
        # claude 수정 (2026-11-09): 반려 문서 철회 확인 대기 중 재상신 차단(확인 도중 회차가 바뀌지 않게)
        if self._active_withdraw_request(document):
            return Response({'error': self._WITHDRAW_PENDING_EDIT_ERROR}, status=status.HTTP_400_BAD_REQUEST)

        pl_users, err = self._resolve_designated_pls(request, document)
        if err:
            return Response({'error': err}, status=status.HTTP_400_BAD_REQUEST)

        err = self._validate_bb_mapping(document)
        if err:
            return Response({'error': err}, status=status.HTTP_400_BAD_REQUEST)

        err = self._validate_ref_doc_st(document)
        if err:
            return Response({'error': err}, status=status.HTTP_400_BAD_REQUEST)

        err = self._validate_np_keyword_rows(document, request.user)
        if err:
            return Response({'error': err}, status=status.HTTP_400_BAD_REQUEST)

        err = self._validate_layer_filter_rows(document, request.user)
        if err:
            return Response({'error': err}, status=status.HTTP_400_BAD_REQUEST)

        err = self._validate_post_approvers(document)
        if err:
            return Response({'error': err}, status=status.HTTP_400_BAD_REQUEST)

        err = self._validate_ea_value_not_default(document)
        if err:
            return Response({'error': err}, status=status.HTTP_400_BAD_REQUEST)

        sa_users, err = self._resolve_sales_agreers(document)
        if err:
            return Response({'error': err}, status=status.HTTP_400_BAD_REQUEST)
        err = self._validate_sales_agreers(document, sa_users)
        if err:
            return Response({'error': err}, status=status.HTTP_400_BAD_REQUEST)

        # 2구역(R) 생략 여부는 지금(수정 반영 완료 후) 판정해 새 회차 번호로 기록해 둔다 —
        # 실제 생략은 PL 전원 합의 시점(_open_stage_after_pl)에 일어난다.
        skip_r = self._should_skip_r_stage(document)

        with transaction.atomic():
            document.status = 'under_review'
            document.submitted_at = timezone.now()
            rep = pl_users[0]
            document.designated_pl = rep
            document.designated_pl_name = rep.username or rep.loginid
            new_round = self._max_round(document, default=0) + 1
            document.r_skip_round = new_round if skip_r else None
            document.save()
            layer_drift.reset_document_drift(document)

            # 검토 항목·검토자 지정은 그대로 두고 확인 상태만 초기화한다.
            # (새 회차 J 단계가 열릴 때 fill_from_master 로 마스터 최신본과 다시 맞춘다)
            review_items_sync.reset_confirmations(document)

            # claude 수정 (2026-10-27): 새 회차 실제 상신자 기록(공유 그룹 멤버가 재상신할 수 있음)
            self._record_round_submission(document, new_round, request.user, document.submitted_at)

            # 새 회차에 지정 PL 전원의 pending 단계를 생성(이전 회차는 이력 보존)
            for u in pl_users:
                pl_step = ApprovalStep.objects.create(
                    document=document, agent='PL', action='pending', round=new_round,
                    assignee=u, assignee_name=(u.username or u.loginid),
                )
                mailer.enqueue_stage_arrival(document, 'PL', pl_step, recipient_name=pl_step.assignee_name)
            # 합의자도 새 회차에 다시 만든다(이전 회차 단계는 이력으로 남는다).
            self._create_sales_agreer_steps(document, sa_users, new_round)
            self._record_sales_agreer_none_reason(document, sa_users, new_round)
            mailer.enqueue_notify_submitted(document)

        return Response({
            'message': '재상신되었습니다.',
            'document': RequestDocumentSerializer(document).data,
        })

    @action(detail=True, methods=['get'], url_path='layer-drift')
    def layer_drift_detail(self, request, pk=None):
        """J-layer/O-layer/XXXXXX '변경 감지' 상세 diff.

        `layer_drift.recompute_all_in_progress()`(스케줄러, 10분 주기)가 캐시해 둔
        `layer_drift_detail`을 그대로 반환한다 — 클릭할 때마다 마스터 DB를 다시 조회하지 않는다.
        """
        import json
        document = self.get_object()
        empty_group = {'removed': [], 'added': []}
        try:
            detail = json.loads(document.layer_drift_detail) if document.layer_drift_detail else {}
        except (json.JSONDecodeError, TypeError):
            detail = {}
        return Response({
            'detected': document.layer_drift_detected,
            'checked_at': document.layer_drift_checked_at,
            'jayer': detail.get('jayer') or empty_group,
            'oayer': detail.get('oayer') or empty_group,
            'extra': detail.get('extra') or empty_group,
        })

    @action(detail=True, methods=['post'], url_path='requester-resubmit')
    @transaction.atomic
    def requester_resubmit(self, request, pk=None):
        """의뢰자(또는 공유 그룹 멤버) 재상신(중단요청 없이): PL 검토(+SA 합의) 단계에서만 가능.

        R 등 다음 단계가 이미 생성된 뒤에는 사용할 수 없다(그 이후엔 request_pause 를 이용해야
        한다). 문서 내용은 사전에 /request 화면에서 update 됨. 성공 시 round+1 로 새 회차를 열어
        지정 PL·SA 전원이 새 내용을 처음부터 다시 합의한다(이전 회차 합의는 이력으로 남고 무효화).
        """
        document = self.get_object()
        document = RequestDocument.objects.select_for_update().get(pk=document.pk)

        blocked = self._blocked_progress_response(document)
        if blocked:
            return blocked
        if not doc_permissions.can_requester_resubmit(request.user, document):
            return Response(
                {'error': '재상신 권한이 없거나, 이미 다음 결재 단계로 진행되어 이 방식으로는 수정할 수 없습니다.'},
                status=status.HTTP_403_FORBIDDEN,
            )

        pl_users, err = self._resolve_designated_pls(request, document)
        if err:
            return Response({'error': err}, status=status.HTTP_400_BAD_REQUEST)

        err = self._validate_bb_mapping(document)
        if err:
            return Response({'error': err}, status=status.HTTP_400_BAD_REQUEST)

        err = self._validate_ref_doc_st(document)
        if err:
            return Response({'error': err}, status=status.HTTP_400_BAD_REQUEST)

        err = self._validate_np_keyword_rows(document, request.user)
        if err:
            return Response({'error': err}, status=status.HTTP_400_BAD_REQUEST)

        err = self._validate_layer_filter_rows(document, request.user)
        if err:
            return Response({'error': err}, status=status.HTTP_400_BAD_REQUEST)

        err = self._validate_post_approvers(document)
        if err:
            return Response({'error': err}, status=status.HTTP_400_BAD_REQUEST)

        err = self._validate_ea_value_not_default(document)
        if err:
            return Response({'error': err}, status=status.HTTP_400_BAD_REQUEST)

        sa_users, err = self._resolve_sales_agreers(document)
        if err:
            return Response({'error': err}, status=status.HTTP_400_BAD_REQUEST)
        err = self._validate_sales_agreers(document, sa_users)
        if err:
            return Response({'error': err}, status=status.HTTP_400_BAD_REQUEST)

        # claude 수정 (2026-11-20): resubmit 과 같은 R 생략 판정 적용 — 예전엔 r_skip_round 를 갱신하지 않아
        # 이전 회차 값이 남은 채 새 회차와 어긋나 R 이 항상 다시 생성됐다(사용자 결정: 생략 규칙을 똑같이 따른다).
        skip_r = self._should_skip_r_stage(document)
        new_round = self._max_round(document, default=0) + 1

        rep = pl_users[0]
        document.designated_pl = rep
        document.designated_pl_name = rep.username or rep.loginid
        document.submitted_at = timezone.now()
        document.r_skip_round = new_round if skip_r else None
        document.save()
        layer_drift.reset_document_drift(document)

        # 검토 항목·검토자 지정은 그대로 두고 확인 상태만 초기화한다(resubmit과 동일).
        review_items_sync.reset_confirmations(document)

        # 새 회차에 지정 PL·SA 전원의 pending 단계를 생성 — 이전 회차 합의는 이력으로 남아 무효화된다.
        # claude 수정 (2026-10-27): 새 회차 실제 상신자 기록(공유 그룹 멤버가 재상신할 수 있음)
        self._record_round_submission(document, new_round, request.user, document.submitted_at)
        for u in pl_users:
            pl_step = ApprovalStep.objects.create(
                document=document, agent='PL', action='pending', round=new_round,
                assignee=u, assignee_name=(u.username or u.loginid),
            )
            mailer.enqueue_stage_arrival(document, 'PL', pl_step, recipient_name=pl_step.assignee_name)
        self._create_sales_agreer_steps(document, sa_users, new_round)
        self._record_sales_agreer_none_reason(document, sa_users, new_round)
        mailer.enqueue_notify_submitted(document)

        return Response({
            'message': '재상신되었습니다.',
            'document': RequestDocumentSerializer(document, context={'request': request}).data,
        })

    # '이력 바로 등록'이 남기는 완료 기록 1행의 agent 코드.
    # 결재를 시작시키는 대기 단계가 아니라, 등록 시 입력받은 결재 완료일을 담아 두는 자리다
    # (완료일을 저장할 수 있는 곳이 ApprovalStep.acted_at 뿐이다).
    DIRECT_HISTORY_AGENT = 'PL'

    @action(detail=True, methods=['post'], url_path='direct-approve')
    def direct_approve(self, request, pk=None):
        """이력 바로 등록: draft → approved (MASTER 전용, 결재 경로를 타지 않는다).

        상신일·결재 완료일을 요청자가 직접 지정한다. pending 단계를 만들지 않으므로
        결재 현황 목록에 뜨지 않고, 담당자 대기열·단계 도착 메일도 발생하지 않는다.
        메일은 상신·완료 모두 발송하지 않는다.
        """
        document = self.get_object()

        if getattr(request.user, 'role', None) != 'MASTER':
            return Response({'error': '이력 바로 등록 권한이 없습니다.'}, status=status.HTTP_403_FORBIDDEN)
        if document.status != 'draft':
            return Response(
                {'error': '임시저장 상태의 의뢰서만 이력에 바로 등록할 수 있습니다.'},
                status=status.HTTP_400_BAD_REQUEST
            )

        submitted_date = parse_date(str(request.data.get('submitted_at') or ''))
        approved_date = parse_date(str(request.data.get('approved_at') or ''))
        if not submitted_date or not approved_date:
            return Response(
                {'error': '상신일과 결재 완료일을 YYYY-MM-DD 형식으로 입력해야 합니다.'},
                status=status.HTTP_400_BAD_REQUEST
            )
        if approved_date < submitted_date:
            return Response(
                {'error': '결재 완료일은 상신일보다 빠를 수 없습니다.'},
                status=status.HTTP_400_BAD_REQUEST
            )

        # 문서 내용 검증은 상신과 동일하게 적용한다(결재선 관련 검증만 생략).
        err = self._validate_bb_mapping(document)
        if err:
            return Response({'error': err}, status=status.HTTP_400_BAD_REQUEST)

        err = self._validate_ref_doc_st(document)
        if err:
            return Response({'error': err}, status=status.HTTP_400_BAD_REQUEST)

        err = self._validate_np_keyword_rows(document, request.user)
        if err:
            return Response({'error': err}, status=status.HTTP_400_BAD_REQUEST)

        err = self._validate_layer_filter_rows(document, request.user)
        if err:
            return Response({'error': err}, status=status.HTTP_400_BAD_REQUEST)

        with transaction.atomic():
            document.status = 'approved'
            document.submitted_at = _as_aware_datetime(submitted_date)
            document.save()

            # 결재를 진행하는 것이 아니라 이미 결과가 확정된 기록 1행만 남긴다.
            ApprovalStep.objects.filter(document=document).delete()
            ApprovalStep.objects.create(
                document=document,
                agent=self.DIRECT_HISTORY_AGENT,
                action='approved',
                round=1,
                acted_at=_as_aware_datetime(approved_date),
                assignee=request.user,
                assignee_name=(request.user.username or request.user.loginid),
            )

        return Response({
            'message': '이력에 등록되었습니다.',
            'document': RequestDocumentSerializer(document).data,
        })

    # 확인 절차 없이 즉시 삭제되는 문서 상태 — 결재선이 아직 없거나(draft) 이미 종료돼
    # (approved) '확인'을 받을 진행 중 단계가 존재하지 않는다.
    _WITHDRAW_IMMEDIATE_STATUSES = ('draft', 'approved')
    # 현재 단계 전원의 확인을 받아야 철회되는 상태
    _WITHDRAW_CONFIRM_STATUSES = ('under_review', 'submitted')
    # claude 수정 (2026-11-09): 반려 문서도 철회 가능 — 관여했던 팀 전원 확인 후 삭제(2026-08 '반려 철회 불가' 폐지)
    # 반려 문서는 진행 중 단계가 없으므로, 이 문서에 관여했던 팀 전원의 확인을 받아야 철회된다.
    _WITHDRAW_REJECTED_STATUS = 'rejected'
    # claude 수정 (2026-11-22): 철회·중단 요청이 서로 겹치지 않게 막을 때의 안내
    _PAUSE_BLOCKED_BY_WITHDRAW_ERROR = '철회 요청 확인 대기 중인 의뢰서는 중단을 요청할 수 없습니다. 철회가 거부·취소된 뒤 요청해 주세요.'
    _WITHDRAW_BLOCKED_BY_PAUSE_ERROR = '중단 요청 확인 대기 중인 의뢰서는 철회할 수 없습니다. 중단 요청이 확정·거부·취소된 뒤 철회해 주세요.'
    _WITHDRAW_PENDING_EDIT_ERROR = '철회 요청 확인 대기 중인 의뢰서는 수정·재상신할 수 없습니다. 철회가 거부·취소된 뒤 진행해 주세요.'
    # claude 수정 (2026-11-30): 중단 확인 대상이 되는 단계 상태 — 진행 중 + 이미 합의(같은 구역에서 관여한 팀)
    _PAUSE_TARGET_ACTIONS = ('pending', 'approved')
    # claude 수정 (2026-11-30): 진행 중 Partial Shot 변경으로 합의한 O 가 대기중이 됐을 때(또는 O 생략 회차에 O 가 생겼을 때)의 안내
    _PARTIAL_SHOT_O_RESET_MESSAGE = '변경했습니다. O 단계가 다시 대기중으로 바뀌어 O팀의 재합의가 필요합니다.'
    # claude 수정 (2026-11-30): O 생략 회차에 새로 만드는 O 단계의 기한 — 3구역 생성 시 O 기한(6영업일)과 같다
    _O_STAGE_DUE_BUSINESS_DAYS = 6

    def _zone_index(self, document, agent):
        for i, zone in enumerate(document.pause_zones()):
            if agent in zone:
                return i
        return None

    def _extra_zone_target_steps(self, document, current_zone_idx):
        """반려 후 재상신으로 회차가 바뀐 뒤 철회할 때, 과거 회차에서 현재 구역보다 더
        깊이 도달했던 구역의 팀들을 대표하는 ApprovalStep 목록을 반환한다(2026-09).

        팀(agent)당 단계 하나만 대표로 삼는다 — 몇 회차 전 반려자였는지는 따지지 않고, "지금 그
        팀"의 확인만 받으면 되기 때문이다. 관여 판정은 `_step_was_involved` 다 — 대기중(미선점)과
        사람이 처리하지 않은 시스템 자동 처리(변경 감지 자동 반려 등, claude 수정 2026-11-30)는 관여가 아니다.

        claude 수정 (2026-11-22): 관여 판정을 '가장 최근 회차' 기준에서 '어느 회차든 한 번이라도
        관여' 기준으로 바꿨다(사용자 결정 — 진행 중 문서의 `_involved_pending_steps` 와 같은 원칙).
        예전엔 1회차 R 반려 → 2회차 R 대기중 상태에서 반려된 문서를 철회하면 R 이 빠져, 직접
        반려했던 팀이 모르는 사이 문서가 삭제될 수 있었다. 이제 팀마다 **관여했던 단계 중 가장
        최근 회차**의 단계를 대표로 삼고, 한 번도 관여하지 않은 팀만 뺀다.
        """
        latest_involved_by_agent = {}
        for step in ApprovalStep.objects.filter(document=document, agent__in=self._ZONE_MAIN_AGENTS):
            zone_idx = self._zone_index(document, step.agent)
            if zone_idx is None or zone_idx <= current_zone_idx:
                continue
            if not self._step_was_involved(step):
                continue
            prev = latest_involved_by_agent.get(step.agent)
            if prev is None or step.round > prev.round:
                latest_involved_by_agent[step.agent] = step

        return list(latest_involved_by_agent.values())

    # claude 수정 (2026-11-30): 철회·중단 확인 대상의 '관여' 판정을 한 곳으로 모은다(시스템 자동 처리 단계 제외)
    @staticmethod
    def _step_was_involved(step):
        """그 단계에 사람이 판정·관여한 흔적이 있는가 — 철회·중단 확인 대상 판정 공용.

        - 담당자(assignee)가 있다: 검토중 선점·지정·상신 시 지정(PL·SA·RA·R·검토자) 또는 그 담당자가 처리했다.
        - 처리자(acted_by)가 있다: MASTER·같은 팀원이 담당자 없이 대신 합의·반려했다.
        - `was_involved` 가 켜져 있다: 합의했던 J/O 가 내용 변경으로 대기중이 되며 담당자·처리자가 비워졌다.
        셋 다 없으면 관여가 아니다 — 아무도 잡지 않은 대기중 단계, 그리고 변경 감지 자동 반려·System R 판정처럼
        사람이 처리하지 않은 단계(2026-11-30 사용자 결정 — 판정이나 관여를 했던 곳만 철회 확인 대상).
        """
        return bool(step.assignee_id or step.acted_by_id or step.was_involved)

    # claude 수정 (2026-11-22): 진행 중 문서 철회·중단 확인 대상을 '관여한 팀'으로 좁힌다(대기중 팀 제외, 사용자 결정)
    def _involved_pending_steps(self, document, pending, max_round):
        """현재 회차 진행 중(pending) 단계 중 철회 확인을 받아야 하는 단계만 고른다.

        (2026-11-23) 중단 요청은 더 이상 이 함수를 쓰지 않는다 — 중단은 담당자가 있는 단계만 본다(`request_pause`).

        - 담당자가 있는 단계(검토중 P·Q·J·O·E, 지정된 R, PL·SA, 검토자 RV·PV·QV·EV)는 관여한 것으로 보고 포함한다.
        - 후결자(R 후결자 RA·제품 후결자 PA)는 항상 포함한다(2026-11-22 사용자 결정 — 자동 지정이어도 확인 대상).
        - 담당자 없는 대기중 단계는 한 번도 관여하지 않았으므로 뺀다. 단 같은 팀(agent)이 **이전 회차**에서
          검토중·합의·반려한 적이 있으면 관여한 팀으로 보고 포함한다(지금 그 팀 누구나 확인 — `_can_confirm_pause`).
        - (2026-11-30) 합의했다가 내용 변경으로 대기중이 된 J/O(`was_involved`)도 관여한 팀으로 포함한다.
          이전 회차 관여 판정은 `_step_was_involved` 를 쓴다(변경 감지 자동 반려 단계는 관여가 아니다).
        """
        unassigned_agents = {s.agent for s in pending if not s.assignee_id}
        prior_involved_agents = {
            s.agent for s in ApprovalStep.objects.filter(
                document=document, round__lt=max_round, agent__in=unassigned_agents,
            )
            if self._step_was_involved(s)
        } if unassigned_agents else set()

        # claude 수정 (2026-12-01): 후결자 분리 — 제품 후결자(PA)도 R 후결자(RA)처럼 항상 확인 대상
        return [
            s for s in pending
            if self._step_was_involved(s) or s.agent in ('RA', 'PA') or s.agent in prior_involved_agents
        ]

    # claude 수정 (2026-11-30): 1구역 관여 판정을 _step_was_involved 로 통일(이전: 2026-11-22 관여 팀 전부로 확대)
    def _in_progress_withdraw_target_steps(self, document, pending, max_round):
        """진행 중 문서 철회 시 확인을 받아야 하는 단계 목록 — 이 문서에 한 번이라도 관여한 팀 전부.

        - 지금 진행 중인 단계: `_involved_pending_steps`(검토중·지정·RA, 이전 회차에 관여한 대기 팀) — 그 단계의
          담당자(없으면 그 팀 누구나)가 확인한다. 검토자(RV·PV·QV·EV)도 진행 중이면 여기 포함된다.
        - 1구역(PL·SA): **최신 회차**에 지정된 PL·SA 단계 전부(이미 합의한 PL 포함, 반려 문서 철회와 같은 기준).
        - 2·3구역(R·P·Q·J·O·E·RA): 어느 회차든 한 번이라도 관여한 팀(`_extra_zone_target_steps`, 지금 구역보다 앞
          구역·같은 구역 포함). 이미 진행 중 단계로 들어간 팀(검토자는 소속 팀으로 환산)은 중복으로 넣지 않는다.
        - 아무도 잡지 않은 대기중 팀(어느 회차에서도 관여 안 함)과 System R 은 제외한다.

        이전 규칙(지금 진행 중 단계 + 더 깊은 구역만)에서는 이번 회차에 이미 합의한 팀(예: 3구역 OVL 합의, 앞 구역
        PL·R)이 빠져, 예전 회차 합의 팀은 묻고 이번 회차 합의 팀은 묻지 않는 비대칭이 있었다.
        """
        current = self._involved_pending_steps(document, pending, max_round)
        current_ids = {s.id for s in current}
        current_teams = {mailer.REVIEWER_TO_MAIN_AGENT.get(s.agent, s.agent) for s in current}

        zone_1 = [
            step for step in ApprovalStep.objects.filter(
                document=document, round=max_round, agent__in=RequestDocument.PAUSE_ZONE_1_AGENTS,
            )
            if step.id not in current_ids and self._step_was_involved(step)
        ]
        other_zones = [
            step for step in self._extra_zone_target_steps(document, 0)
            if step.agent not in current_teams
        ]
        return current + zone_1 + other_zones

    # claude 수정 (2026-11-30): 1구역 관여 판정을 _step_was_involved 로 통일(이전: 2026-11-09 반려 문서 철회 대상 신설)
    def _rejected_withdraw_target_steps(self, document, max_round):
        """반려 문서 철회 시 확인을 받아야 하는 단계 목록 — 이 문서에 관여했던 팀 전원.

        - 1구역(PL·SA): 최신 회차의 단계 전부(담당자가 지정돼 있으면 관여로 본다 — 다중 PL 중
          아직 결정하지 않은 PL 도 포함, 2026-11 결정). 담당자 없는 대기 단계만 뺀다.
        - 2·3구역(R·P·Q·J·O·E·RA): `_extra_zone_target_steps` 와 같은 규칙 — 팀마다 관여했던 단계 중
          가장 최근 회차 1건을 대표로, 어느 회차에서도 관여하지 않은 팀만 제외(2026-11-22). 반려 문서에는
          '현재 구역'이 없으므로 1구역(인덱스 0)보다 깊은 구역 전부가 대상이다.
        """
        zone_1_steps = [
            step for step in ApprovalStep.objects.filter(
                document=document, round=max_round, agent__in=RequestDocument.PAUSE_ZONE_1_AGENTS,
            )
            if self._step_was_involved(step)
        ]
        return zone_1_steps + self._extra_zone_target_steps(document, 0)

    # claude 수정 (2026-12-01): 후결자 분리 — RA 는 R 후결자(고정) 본인만, PA 는 현재 제품 후결자 누구나 확인(사용자 결정)
    def _can_confirm_extra_zone(self, user, step):
        """'이전 회차 도달 구역' 철회 확인 인가 — 그 회차의 담당자 개인이 아니라 '지금 그 팀'.

        MASTER는 항상. 팀 역할(_ROLE_TO_AGENTS)이 있는 agent(R/P/Q/J/O/E)는 같은 팀 누구나
        확인할 수 있다(이전에 그 단계를 처리했던 사람일 필요 없음). 후결자는 역할로 묶이는 팀이
        없으므로 그 대신 이 문서의 현재 후결자로 판정한다 — R 후결자(RA)는 고정 후결자 본인
        (`mailer.fixed_post_approver_users`), 제품 후결자(PA)는 이 문서의 현재 제품 후결자 전원
        (`mailer.product_post_approver_users`) 누구나 확인할 수 있다(그 회차에 배정됐던 개인으로 제한하지 않는다).
        """
        role = getattr(user, 'role', '')
        if role == 'MASTER':
            return True
        if self._role_handles_agent(role, step.agent):
            return True
        caller_loginid = getattr(user, 'loginid', '')
        if not caller_loginid:
            return False
        if step.agent == 'RA':
            return any(u.loginid == caller_loginid for u in mailer.fixed_post_approver_users())
        if step.agent == 'PA':
            return any(u.loginid == caller_loginid for u in mailer.product_post_approver_users(step.document))
        return bool(step.assignee_id and step.assignee.loginid == caller_loginid)

    # claude 수정 (2026-11-22): 삭제 직전 철회 이력(WithdrawSnapshot) 적재 추가 — 2026-08 '이력 미보존' 결정 변경(사용자 결정)
    def _delete_withdrawn_document(self, request, document, reason, delete_path,
                                   send_mail=True, withdraw_request=None):
        """철회 확정 — 완료 메일과 철회 이력을 먼저 적재한 뒤 문서를 완전히 삭제한다.

        메일 적재가 먼저여야 한다(`enqueue_withdraw_completed` 주석 참고). 철회 이력
        (`withdraw_snapshots.create_before_delete`)도 결재 단계·철회 요청이 CASCADE 로
        사라지기 전에 복사해야 한다. 서버 로그 `[WITHDRAW_DOCUMENT]` 도 종전대로 남긴다.

        `send_mail=False`: MASTER 의 제약 없는 즉시삭제 경로(2026-08) — 확인 절차 자체가
        없는 강제 삭제라 완료 통보 대상(도달한 단계 팀)이라는 개념이 성립하지 않으므로
        메일은 생략한다(이력은 남긴다).

        `delete_path`: `WithdrawSnapshot.PATH_*`. 임시저장(draft) 문서는 이력을 남기지 않으므로(2026-11-23) None 을 넘긴다.
        """
        if send_mail:
            mailer.enqueue_withdraw_completed(document, reason)
        withdraw_snapshots.create_before_delete(
            document, delete_path, acting_user=request.user, reason=reason,
            withdraw_request=withdraw_request,
        )
        logging.getLogger(__name__).warning(
            "[WITHDRAW_DOCUMENT] user=%s(role=%s) doc=%s status=%s title=%r reason=%r",
            getattr(request.user, 'loginid', '-') or '-',
            getattr(request.user, 'role', '-') or '-',
            document.pk, document.status, document.title, reason,
        )
        document.delete()

    @action(detail=True, methods=['post'])
    @transaction.atomic
    def withdraw(self, request, pk=None):
        """철회: 문서 상태에 따라 즉시 삭제하거나 '철회 요청'을 생성한다.

        철회는 더 이상 임시저장(draft)으로 되돌리는 동작이 아니다 — 철회가 확정되면
        의뢰서를 **완전히 삭제**한다(2026-08 정책 변경, 복구 불가).

        - MASTER           : 문서 상태와 무관하게 사유·확인 절차 없이 **항상 즉시 삭제**한다
          (2026-08 확장). 완료 메일은 보내지 않고 서버 로그만 남긴다.
        - draft            : 확인할 진행 중 단계가 없다 → 즉시 삭제(사유 선택)
        - approved         : 결재 완료본이라 MASTER 만 즉시 삭제(`can_delete` 와 같은 기준)
        - under_review / submitted : 철회 요청 생성 → 이 문서에 **한 번이라도 관여한 팀** 전원 확인 시 삭제
          (2026-11-22, `_in_progress_withdraw_target_steps` — 대기중 팀 제외). 관여한 팀이 하나도 없으면
          확인 없이 **즉시 삭제**한다. 사유(reason) 필수, 확인 대기 동안 결재가 동결된다.
        - rejected         : 철회 요청 생성 → 이 문서에 관여했던 팀 전원 확인 시 삭제
          (2026-11, `_rejected_withdraw_target_steps`). 사유 필수, 확인 대기 동안 수정·재상신 차단.
        - pause            : 재개한 뒤 철회해야 한다(400).
        """
        document = self.get_object()
        document = RequestDocument.objects.select_for_update().get(pk=document.pk)

        if not self._can_withdraw(request.user, document):
            return Response({'error': '권한이 없습니다.'}, status=status.HTTP_403_FORBIDDEN)

        reason = (request.data.get('reason') or '').strip()

        if getattr(request.user, 'role', '') == 'MASTER':
            # MASTER 는 상태·사유·활성 요청 여부와 무관하게 제약 없이 즉시 삭제한다.
            self._delete_withdrawn_document(
                request, document, reason, WithdrawSnapshot.PATH_MASTER, send_mail=False,
            )
            return Response({'message': '의뢰서가 철회되어 삭제되었습니다.', 'deleted': True})

        # claude 수정 (2026-11-22): 중단 요청 확인 대기 중에는 철회 불가(MASTER 는 위에서 즉시 삭제) — 두 요청이 겹치지 않게 한다
        if PauseRequest.objects.filter(document=document, state='requested').exists():
            return Response({'error': self._WITHDRAW_BLOCKED_BY_PAUSE_ERROR}, status=status.HTTP_400_BAD_REQUEST)

        if document.status in self._WITHDRAW_IMMEDIATE_STATUSES:
            # 결재 완료본은 이력이므로 임의 삭제를 막는다(delete 액션의 can_delete 와 동일 규칙).
            if document.status == 'approved':
                return Response(
                    {'error': '결재가 완료된 의뢰서는 MASTER 만 철회할 수 있습니다.'},
                    status=status.HTTP_403_FORBIDDEN,
                )
            # claude 수정 (2026-11-23): 임시저장은 철회 이력을 남기지 않는다(create_before_delete 가 draft 를 건너뜀)
            self._delete_withdrawn_document(request, document, reason, None)
            return Response({'message': '의뢰서가 철회되어 삭제되었습니다.', 'deleted': True})

        # claude 수정 (2026-11-09): 반려 문서도 철회 요청 대상(관여 팀 전원 확인) — 400 차단 제거
        is_rejected = document.status == self._WITHDRAW_REJECTED_STATUS
        if not is_rejected and document.status not in self._WITHDRAW_CONFIRM_STATUSES:
            return Response(
                {'error': '철회할 수 없는 상태입니다. 중단된 의뢰서는 재개한 뒤 철회해 주세요.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if not reason:
            return Response({'error': '철회 사유를 입력해주세요.'}, status=status.HTTP_400_BAD_REQUEST)
        if self._active_withdraw_request(document):
            return Response(
                {'error': '이미 진행 중인 철회 요청이 있습니다.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        max_round = self._max_round(document)
        if is_rejected:
            target_steps = self._rejected_withdraw_target_steps(document, max_round)
            if not target_steps:
                return Response(
                    {'error': '철회를 확인할 결재 단계가 없습니다.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            accepted_message = '철회 요청이 접수되었습니다. 관여했던 팀의 확인을 기다립니다.'
        else:
            # claude 수정 (2026-11-13): System R(RS)은 사람이 확인할 수 없는 시스템 단계라 철회 확인 대상에서 뺀다
            pending = list(ApprovalStep.objects.filter(
                document=document, action='pending', round=max_round
            ).exclude(agent='RS'))
            if not pending:
                return Response(
                    {'error': '진행 중인 결재 단계가 없습니다.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            # claude 수정 (2026-11-22): 이 문서에 한 번이라도 관여한 팀 전부가 확인 대상, 확인할 팀이 없으면 즉시 삭제(사용자 결정)
            target_steps = self._in_progress_withdraw_target_steps(document, pending, max_round)
            if not target_steps:
                self._delete_withdrawn_document(request, document, reason, WithdrawSnapshot.PATH_NO_TARGET)
                return Response({
                    'message': '확인할 관여 팀이 없어 의뢰서가 바로 철회(삭제)되었습니다.',
                    'deleted': True,
                })
            accepted_message = '철회 요청이 접수되었습니다. 현재 단계의 확인을 기다립니다.'

        wr = WithdrawRequest.objects.create(
            document=document,
            requester=request.user if getattr(request.user, 'loginid', '') else None,
            requester_name=getattr(request.user, 'username', '') or getattr(request.user, 'loginid', ''),
            reason=reason,
            round=max_round,
            target_step_ids=[s.id for s in target_steps],
            confirmed_step_ids=[],
        )
        mailer.enqueue_withdraw_requested(document, wr)

        return Response({
            'message': accepted_message,
            'deleted': False,
            'document': RequestDocumentSerializer(document, context={'request': request}).data,
        })

    @action(detail=True, methods=['post'], url_path='confirm-withdraw')
    @transaction.atomic
    def confirm_withdraw(self, request, pk=None):
        """철회 확인: 현재 단계 담당자/팀 + '이전 회차 도달 구역' 팀이 철회 요청을 확인한다.

        요청 시점의 pending 단계와 이전 회차 도달 구역 대표 단계 '전원'이 확인하면 그 순간
        의뢰서가 **완전히 삭제**된다(병렬 단계 대응). 현재 회차의 pending 단계는 중단 확인과
        같은 규칙(`_can_confirm_pause`) — 담당자가 있으면 그 담당자 본인, 미배정이면 같은 팀
        누구나, MASTER는 항상. 이전 회차 도달 구역 단계는 `_can_confirm_extra_zone` — 그
        회차의 담당자 개인이 아니라 '지금 그 팀' 누구나 확인할 수 있다(2026-09).
        """
        document = self.get_object()
        document = RequestDocument.objects.select_for_update().get(pk=document.pk)

        wr = self._active_withdraw_request(document)
        if not wr:
            return Response({'error': '진행 중인 철회 요청이 없습니다.'}, status=status.HTTP_400_BAD_REQUEST)

        max_round = self._max_round(document)

        # claude 수정 (2026-11-11): step_id 로 확인할 단계를 직접 지정(MASTER 팀 선택), agent 경로는 이미 확인한 단계 제외
        base_qs = ApprovalStep.objects.select_for_update().filter(
            document=document, id__in=wr.target_step_ids,
        )
        step, err = self._pick_confirm_step(
            request, wr.target_step_ids, wr.confirmed_step_ids, base_qs,
            lambda s: (
                self._can_confirm_pause(request.user, s)
                if (s.round == max_round and s.action == 'pending')
                else self._can_confirm_extra_zone(request.user, s)
            ),
        )
        if err:
            return err

        confirmed = list(wr.confirmed_step_ids or [])
        if step.id not in confirmed:
            confirmed.append(step.id)
            # claude 수정 (2026-11-22): 철회 이력에 남길 확인자 기록(누가 어느 팀 단계를 확인했는지)
            wr.confirmed_by = list(wr.confirmed_by or []) + [{
                'step_id': step.id,
                'agent': step.agent,
                'round': step.round,
                'loginid': getattr(request.user, 'loginid', '') or '',
                'name': getattr(request.user, 'username', '') or '',
                'at': timezone.now().isoformat(),
            }]
        wr.confirmed_step_ids = confirmed

        if set(wr.target_step_ids or []).issubset(set(confirmed)):
            # 전원 확인 → 철회 확정. 문서와 함께 이 요청(wr)도 CASCADE 로 사라진다.
            self._delete_withdrawn_document(
                request, document, wr.reason, WithdrawSnapshot.PATH_CONFIRMED, withdraw_request=wr,
            )
            return Response({'message': '철회가 확정되어 의뢰서가 삭제되었습니다.', 'deleted': True})

        wr.save()
        return Response({
            'message': '확인했습니다. 다른 단계의 확인을 기다립니다.',
            'deleted': False,
            'document': RequestDocumentSerializer(document, context={'request': request}).data,
        })

    @action(detail=True, methods=['post'], url_path='reject-withdraw')
    @transaction.atomic
    def reject_withdraw(self, request, pk=None):
        """철회 거부: 확인 대상 단계가 철회 요청을 거부한다 → 결재가 그대로 이어진다.

        인가는 확인(confirm_withdraw)과 동일하다 — 확인할 수 있는 사람이 거부도 할 수 있다.
        현재 회차 pending 단계와 이전 회차 도달 구역 단계 양쪽 모두에서 확인 권한자를 찾는다.
        단계 하나만 거부해도 요청 전체가 무효가 된다(전원 확인이 성립할 수 없으므로).
        """
        document = self.get_object()
        document = RequestDocument.objects.select_for_update().get(pk=document.pk)

        wr = self._active_withdraw_request(document)
        if not wr:
            return Response({'error': '진행 중인 철회 요청이 없습니다.'}, status=status.HTTP_400_BAD_REQUEST)

        max_round = self._max_round(document)
        candidates = ApprovalStep.objects.filter(document=document, id__in=wr.target_step_ids)
        authorized = any(
            (
                self._can_confirm_pause(request.user, s)
                if (s.round == max_round and s.action == 'pending')
                else self._can_confirm_extra_zone(request.user, s)
            )
            for s in candidates
        )
        if not authorized:
            return Response({'error': '거부 권한이 없습니다.'}, status=status.HTTP_403_FORBIDDEN)

        wr.state = 'rejected'
        wr.resolved_at = timezone.now()
        wr.save(update_fields=['state', 'resolved_at'])
        mailer.enqueue_withdraw_rejected(document, wr)

        # claude 수정 (2026-11-09): 반려 문서의 철회 거부는 결재가 이어지는 게 아니라 반려 상태로 남는다
        message = (
            '철회 요청을 거부했습니다. 의뢰서는 반려 상태로 유지됩니다.'
            if document.status == self._WITHDRAW_REJECTED_STATUS
            else '철회 요청을 거부했습니다. 결재를 계속 진행할 수 있습니다.'
        )
        return Response({
            'message': message,
            'document': RequestDocumentSerializer(document, context={'request': request}).data,
        })

    @action(detail=True, methods=['post'], url_path='cancel-withdraw')
    @transaction.atomic
    def cancel_withdraw(self, request, pk=None):
        """철회 요청 취소: 확인 완료 전(requested) 요청을 요청자 본인/MASTER 가 거둬들인다.

        철회가 확정되면 의뢰서가 삭제돼 되돌릴 수 없으므로, 잘못 눌렀을 때 되돌릴 수 있는
        구간은 **확인 대기 중뿐**이다(2026-08 정책).
        """
        document = self.get_object()
        document = RequestDocument.objects.select_for_update().get(pk=document.pk)

        wr = self._active_withdraw_request(document)
        if not wr:
            return Response({'error': '취소할 철회 요청이 없습니다.'}, status=status.HTTP_400_BAD_REQUEST)
        if not doc_permissions.can_cancel_withdraw(request.user, wr):
            return Response({'error': '권한이 없습니다.'}, status=status.HTTP_403_FORBIDDEN)

        wr.state = 'cancelled'
        wr.resolved_at = timezone.now()
        wr.save(update_fields=['state', 'resolved_at'])
        mailer.enqueue_withdraw_cancelled(document, wr)

        # 철회 확인 대기 중에는 결재가 동결돼 마스터 DB 변경 자동 반려가 보류된다. 동결이 풀린
        # 지금 바로 재판정한다(다음 스케줄러 주기를 기다리지 않는다). 실패해도 철회 취소는 유지한다.
        try:
            if layer_drift.auto_reject_if_confirmed(document):
                document.refresh_from_db()
        except Exception:
            logging.getLogger(__name__).exception(
                "[layer_drift] 문서 %s 철회 취소 후 자동 반려 판정 실패", document.pk,
            )

        return Response({
            'message': '철회 요청을 취소했습니다.',
            'document': RequestDocumentSerializer(document, context={'request': request}).data,
        })

    @action(detail=True, methods=['post'], url_path='delete')
    @transaction.atomic
    def delete(self, request, pk=None):
        """의뢰서 삭제.

        허용 대상은 `doc_permissions.can_delete` 가 판정한다 —
        결재 완료(approved)본은 MASTER 만, 그 외 상태는 철회 가능 범위와 동일하다.
        """
        document = self.get_object()
        if not doc_permissions.can_delete(request.user, document):
            return Response({'error': '삭제 권한이 없습니다.'}, status=status.HTTP_403_FORBIDDEN)

        # 삭제는 복구 불가 + ApprovalStep/PauseRequest 가 CASCADE 로 함께 사라지므로
        # 누가 무엇을 지웠는지 서버 로그에 남긴다(감사용).
        logging.getLogger(__name__).warning(
            "[DELETE_DOCUMENT] user=%s(role=%s) doc=%s status=%s title=%r",
            getattr(request.user, 'loginid', '-') or '-',
            getattr(request.user, 'role', '-') or '-',
            document.pk, document.status, document.title,
        )
        mailer.enqueue_document_deleted(document)
        # claude 수정 (2026-11-22): 삭제 기능으로 지운 문서도 철회 이력에 남긴다(사용자 결정 — 모든 삭제 경로)
        withdraw_snapshots.create_before_delete(
            document, WithdrawSnapshot.PATH_DELETE_API, acting_user=request.user,
        )
        document.delete()
        return Response({'message': '삭제되었습니다.'})

    @action(detail=True, methods=['post'], url_path='approve-step')
    @transaction.atomic
    def approve_step(self, request, pk=None):
        """에이전트 단계 합의 (mock.ts mockApproveStep 로직과 동일)"""
        document = self.get_object()
        agent = request.data.get('agent')
        comment = request.data.get('comment', '')

        # claude 수정 (2026-11-13): System R(RS) 추가 — 담당자가 없어 _can_act_on_step 상 MASTER 만 수동 합의할 수 있다
        if agent not in ('R', 'RV', 'RS', 'P', 'PV', 'Q', 'QV', 'J', 'O', 'E', 'EV', 'RA', 'PA'):
            return Response({'error': '유효하지 않은 에이전트입니다.'}, status=status.HTTP_400_BAD_REQUEST)

        # 동시 합의 lost-update 방지: 문서 행을 잠가 같은 문서의 상태전이를 직렬화한다.
        # (J/O/E/RA 병렬 단계를 두 결재자가 거의 동시에 마지막으로 합의할 때, 둘 다 '미완료'로
        #  읽어 approved 전이가 누락되던 문제를 막는다.)
        document = RequestDocument.objects.select_for_update().get(pk=document.pk)

        blocked = self._blocked_progress_response(document)
        if blocked:
            return blocked

        max_round = self._max_round(document)

        # 잠근 뒤 최신 커밋본을 읽기 위해 locking read 사용
        # 후결자(RA·PA)/PV/QV/EV(검토자) 다중 담당자: 호출자의 assignee 단계만 조회.
        # J/O/E/P/Q(검토중)는 회차당 단일 단계이므로 assignee 필터 없이 조회 → 같은 팀 누구나 합의(인가는 _can_act_on_step).
        # claude 수정 (2026-11-11): step_id 로 처리할 단계를 지정(MASTER 가 대신할 팀 선택). 없으면 기존과 동일
        step_id, err = self._step_id_param(request)
        if err:
            return err
        qs = ApprovalStep.objects.select_for_update().filter(
            document=document, agent=agent, action='pending', round=max_round
        )
        if agent in self._ASSIGNEE_ONLY_AGENTS and getattr(request.user, 'role', '') != 'MASTER':
            qs = qs.filter(assignee__loginid=getattr(request.user, 'loginid', ''))
        if step_id is not None:
            qs = qs.filter(id=step_id)
        step = qs.first()
        if not step:
            return Response({'error': f'AGENT {agent}의 대기 중인 단계가 없습니다.'}, status=status.HTTP_400_BAD_REQUEST)

        if not self._can_act_on_step(request.user, step):
            return Response({'error': '권한이 없습니다.'}, status=status.HTTP_403_FORBIDDEN)

        # RV(검토자)는 담당자(R) 합의 후에만 처리 가능(순차 진행)
        if agent == 'RV':
            r_step = ApprovalStep.objects.filter(document=document, agent='R', round=max_round).first()
            if not r_step or r_step.action != 'approved':
                return Response({'error': '담당자 합의가 먼저 필요합니다.'}, status=status.HTTP_400_BAD_REQUEST)

        # claude 수정 (2026-12-28): Q 검토자(QV) 추가
        # PV/QV/EV(검토자)는 담당자(P/Q/E) 합의 후에만 처리 가능(순차 진행)
        main_agent = self._MAIN_AGENT_OF_REVIEWER.get(agent)
        if main_agent:
            main_step = ApprovalStep.objects.filter(document=document, agent=main_agent, round=max_round).first()
            if not main_step or main_step.action != 'approved':
                return Response({'error': '담당자 합의가 먼저 필요합니다.'}, status=status.HTTP_400_BAD_REQUEST)

        # claude 수정 (2026-10-27): 후결자 필수 — Only MAP 은 후결자(RA)가 유일한 종단 경로라, 0명이면
        # R 합의 즉시 approved 로 후결 단계가 조용히 사라졌다(B-04). 쓰기 전에 막는다.
        # claude 수정 (2026-11-13): 2구역 마지막 합의자가 System R(RS)일 수도 있어 RS 도 같은 가드를 탄다
        if (agent in ('R', 'RV', 'RS') and document.is_only_map()
                and not self._get_post_approver_users(document)):
            logging.getLogger(__name__).error(
                '[B-04] Only MAP 후결자 0명 — 합의 차단 (document=%s, POST_APPROVER_LOGINID=%r)',
                document.pk, getattr(settings, 'POST_APPROVER_LOGINID', ''),
            )
            return Response(
                {'error': '후결자가 없어 합의할 수 없습니다. 고정 후결자 설정을 확인해 주세요.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # E(MASK) 담당자 합의에는 2차 검토자(EV) 지정이 필수다 — MASK 검증은 2인 확인 절차라서
        # 담당자 혼자 합의로 단계를 넘길 수 없다. (P 단계의 PV 는 지금까지대로 선택 사항이다.)
        #
        # 여기(어떤 쓰기보다 먼저)에서 걸러야 한다 — @transaction.atomic 은 예외에만 롤백하므로
        # 검토자 생성 이후에 400 을 반환하면 그 쓰기가 커밋된 채 응답만 실패한다.
        #
        # 이 규칙은 앞으로의 합의에만 적용된다. 이미 검토자 없이 E 합의를 마친 기존 문서는
        # _stage_reviewers_complete() 의 하위호환 분기로 그대로 승인될 수 있어야 한다
        # (E 단계가 이미 approved 라 검토자를 지정할 경로가 없어, 소급 적용하면 영구 정지된다).
        if agent == 'E':
            requested_reviewers = [
                str(lid or '').strip() for lid in (request.data.get('reviewer_loginids') or [])
            ]
            # 되감기가 있던 배포에서 E 가 pending 으로 되감긴 뒤 EV step 이 살아남은
            # 레거시 문서를 흡수한다. 되감기를 없앤 뒤로는 같은 회차에서 E 가 다시 합의되는
            # 경로가 없어, 이 분기는 그 레거시 문서에만 걸린다.
            has_existing_reviewer = ApprovalStep.objects.filter(
                document=document, agent='EV', round=max_round
            ).exists()
            if not any(requested_reviewers) and not has_existing_reviewer:
                return Response(
                    {'error': '2차 검토자를 1명 이상 지정해야 합니다.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        # P/Q/E 담당자 합의 시 함께 지정된 검토자(PV/QV/EV) 생성 — 별도 지정 API 없이
        # 이 합의 요청 한 번으로 담당자 합의 + 검토자 지정이 함께 처리된다.
        # 검증은 담당자 단계를 승인 저장하기 전에 마쳐(문제가 있으면 아무 것도 만들지 않음),
        # 실제 생성(+검토자 메일 발송)은 담당자 승인 저장 이후에 한다 — 그래야 검토자에게 가는
        # 메일의 결재 경로 카드가 담당자 상태를 '검토중'이 아닌 '합의'로 정확히 읽는다.
        reviewer_users = []
        if agent in self._REVIEW_AGENT_OF:
            review_loginids = request.data.get('reviewer_loginids')
            if review_loginids:
                caller_loginid = getattr(request.user, 'loginid', '')
                reviewer_users, err = self._validate_reviewers(document, step, review_loginids, caller_loginid, max_round)
                if err:
                    return Response({'error': err}, status=status.HTTP_400_BAD_REQUEST)

        # claude 수정 (2026-12-28): P 단계를 끝내는 합의만 XXXXXX '정규' 매칭 확인이 남아 있으면 막는다(사용자 결정, MASTER 포함).
        # 검토자를 지정한 담당자, 아직 다른 검토자가 남은 검토자의 합의는 막지 않는다. 어떤 쓰기보다 먼저 확인한다.
        finishes_p_stage = self._finishes_p_stage(document, step, reviewer_users)
        if finishes_p_stage:
            layers = extra_match.unresolved_layers(document)
            if layers:
                return Response({
                    'error': f'XXXXXX 매칭을 확인하지 않은 Layer가 있어 최종 합의할 수 없습니다: {", ".join(layers)}',
                }, status=status.HTTP_400_BAD_REQUEST)

        step.action = 'approved'
        step.acted_at = timezone.now()
        # E/EV 의 comment 는 'Validation System 값 변경'(_note_validation_system_change) 이력이
        # 쌓이는 유일한 저장소다 — ApprovalStep 에 이력 전용 필드가 없다. 덮어쓰면
        # 설계 결정(이력 보존)이 최종 합의 시점에 통째로 무효화되므로 덧붙인다.
        if step.agent in ('E', 'EV') and step.comment:
            if comment:
                stamp = timezone.now().strftime('%Y-%m-%d %H:%M')
                step.comment = f'{step.comment}\n[합의 {stamp}] {comment}'
        else:
            step.comment = comment
        self._record_actor(step, request.user)
        if not step.assignee_name:
            step.assignee_name = request.data.get('approver_name', '')
        step.save()

        if reviewer_users:
            self._create_reviewers(document, step, reviewer_users, max_round)

        if finishes_p_stage:
            extra_match.confirm(document, max_round)

        # 결재가 진행되어 단계가 넘어가면 진행 중이던 중단 요청은 무효 처리
        self._cancel_active_pause_requests(document)

        new_status = document.status
        current_round = step.round

        # (2026-08) EV 는 P/PV 와 동일하게 지정된 검토자 전원 합의(AND)로 바뀌어, 1명 합의로
        # 나머지를 자동 'skip' 처리하던 동작을 없앴다. 남은 검토자는 pending 상태로 남아
        # 각자 직접 합의해야 한다. 'skip' 값 자체는 그 이전(OR 시절) 문서의 이력으로만 남는다.

        # claude 수정 (2026-12-28): P 단계(담당자+검토자)가 끝나면 Q 단계를 연다 — 아래 최종 판정·통보 메일보다 먼저 만들어야
        # 'Q 도입 전 회차'(is_q_skipped)로 잘못 읽히지 않는다. 도착 메일은 P 완료 통보 뒤에 보낸다.
        q_step = self._create_q_stage(document, current_round) if finishes_p_stage else None

        # 'MAP 삭제' 은 2구역(P→Q·J·O)이 모두 병렬로 합의된 뒤에야 3구역(R)이 열리고, R 합의로
        # 최종 승인된다. R/RV 합의는 곧바로 최종 판정으로, 그 외(P/PV/Q/QV/J/O) 합의는 2구역 완료
        # 여부만 확인해 R 단계 생성으로 이어진다.
        if document.is_map_delete_edit():
            if agent in ('R', 'RV'):
                if agent == 'R':
                    # 담당자 합의 → 검토자(RV)가 있으면 그 차례를 알린다(단계는 아직 미완료).
                    rv_step = ApprovalStep.objects.filter(
                        document=document, agent='RV', action='pending', round=current_round
                    ).first()
                    if rv_step:
                        mailer.enqueue_stage_arrival(document, 'RV', rv_step, recipient_name=rv_step.assignee_name)
                new_status = 'approved' if self._is_r_zone_complete(document, current_round) else 'under_review'
            else:
                # P/PV/Q/QV/J/O — 2구역 단계. R은 아직 존재하지 않으므로 승인 판정은 대상이 아니다.
                # claude 수정 (2026-12-28): 검토자(PV)가 P 단계를 끝낼 때도 P 완료 통보를 보낸다 — 담당자 합의 때만 보내 누락됐다
                if agent in ('P', 'PV'):
                    # J 는 이미 병렬로 존재하므로 생성하지 않고, 완료 통보만 일반 경로와 동일하게 보낸다.
                    self._notify_after_p_review(document, current_round)
                if q_step:
                    mailer.enqueue_stage_arrival(document, 'Q', q_step)
                if self._map_delete_edit_zone2_complete(document, current_round):
                    self._create_map_delete_edit_r_stage(document, current_round)
                new_status = 'under_review'

        # claude 수정 (2026-11-13): 2구역은 R(→RV) ∥ System R(RS) — 둘 다 합의해야 병렬 단계로 전환한다
        elif agent == 'R':
            # 담당자 합의 → 검토자(RV)가 있으면 대기(검토자 차례 — 지금 메일 발송), 없으면 2구역 완료 시 병렬 단계로 전환
            rv_step = ApprovalStep.objects.filter(
                document=document, agent='RV', action='pending', round=current_round
            ).first()
            if rv_step:
                mailer.enqueue_stage_arrival(document, 'RV', rv_step, recipient_name=rv_step.assignee_name)
                new_status = 'under_review'
            else:
                new_status = self._advance_if_r_zone_complete(document, step, current_round)

        elif agent in ('RV', 'RS'):
            # 검토자·System R 합의 → 2구역(R·RV·RS)이 모두 끝났으면 병렬 단계로 전환
            new_status = self._advance_if_r_zone_complete(document, step, current_round)

        elif agent in ('P', 'PV', 'Q', 'QV', 'J', 'O', 'E', 'EV', 'RA', 'PA'):
            # (2026-08) J 가 P 뒤 순차 단계에서 병렬 단계로 분리되면서 P 도 마지막 합의자가 될 수
            # 있게 됐다. 그래서 P/PV 합의도 이 최종 판정 분기를 타야 한다 — 예전처럼 P 를 판정에서
            # 제외하면 P 가 마지막일 때 아무도 판정을 돌리지 않아 문서가 under_review 에 영구 정지한다.
            if agent in ('P', 'PV'):
                # P 담당자 + 지정된 검토자(PV) 전원 합의가 끝나면 완료 통보만 보낸다.
                # (J 는 R 합의 시점에 이미 병렬로 생성돼 있어 여기서 만들지 않는다)
                self._notify_after_p_review(document, current_round)
                if q_step:
                    mailer.enqueue_stage_arrival(document, 'Q', q_step)

            # P + Q + J + O + [E, 검토자(EV) 포함] + 후결자(R 후결자 RA·제품 후결자 PA) 모두 합의 시 최종 승인.
            # (Only MAP 은 P/Q/O/E/J 없이 후결자만 종단 경로)
            j_steps = list(ApprovalStep.objects.select_for_update().filter(document=document, agent='J', round=current_round))
            o_step = ApprovalStep.objects.select_for_update().filter(document=document, agent='O', round=current_round).order_by('-id').first()
            e_exists = ApprovalStep.objects.select_for_update().filter(document=document, agent='E', round=current_round).exists()
            # claude 수정 (2026-12-01): 후결자 분리 — R 후결자(RA)와 제품 후결자(PA)를 함께 후결 경로로 판정한다
            ra_steps = list(ApprovalStep.objects.select_for_update().filter(
                document=document, agent__in=('RA', 'PA'), round=current_round,
            ))

            # 후결자: 존재하는 RA·PA 전원 합의 (없으면 해당 경로 없음으로 간주 → True)
            ra_ok = (len(ra_steps) == 0) or all(s.action == 'approved' for s in ra_steps)

            if document.is_only_map():
                # Only MAP: 후결자(RA·PA)만 종단 경로 — 전원 합의 시 최종 승인
                all_approved = len(ra_steps) > 0 and ra_ok
            elif document.is_adi_cd_change():
                # ADI CD 변경: R·O 없이 P·Q·J 만 종단 경로 — 모두 합의 시 최종 승인.
                # (E·RA 는 애초에 생성되지 않으므로 e_exists/ra_steps 는 항상 비어 있어 무시해도 된다)
                all_approved = self._adi_cd_all_approved(document, current_round)
            else:
                # J 를 뺀 경로('Overlay 변경' 단독)는 J step 이 아예 없다. 아래 기본 판정은
                # len(j_steps) > 0 을 요구하므로, 이 분기가 없으면 나머지 단계가 모두 합의돼도
                # 판정이 영원히 False 가 되어 문서가 under_review 에 영구 정지한다.
                # claude 수정 (2026-11-16): 표 내용으로 J 를 건너뛴 회차(is_j_skipped)도 J step 없이 완료로 본다
                j_approved = (
                    True if document.skip_j_stage() or document.is_j_skipped(current_round)
                    else (len(j_steps) > 0 and all(s.action == 'approved' for s in j_steps))
                )
                # claude 수정 (2026-11-04): O 재합의 생략(Case U) 회차는 O step 이 없어도 완료로 본다
                # (O step 이 없는데 생략이 아니면 기존처럼 미완료 — 경로 오류를 승인으로 덮지 않는다)
                o_approved = (
                    o_step.action == 'approved' if o_step
                    else document.is_o_skipped(current_round)
                )
                # P: 담당자 합의 + 지정된 검토자(PV) 전원 합의까지 끝나야 완료.
                # J 분리 전에는 "J 가 존재한다 = P 가 끝났다" 였기에 판정에서 생략했지만,
                # 이제 J 는 P 와 무관하게 R 합의 시점부터 존재하므로 명시적으로 확인해야 한다.
                p_ok = self._stage_reviewers_complete(document, 'P', current_round)
                # claude 수정 (2026-12-28): Q(+QV)도 끝나야 최종 승인(Q 도입 전에 P 가 끝난 회차는 Q 없이 완료)
                q_ok = self._q_stage_complete(document, current_round)
                # E: 담당자 합의 + 지정된 검토자(EV) 전원 합의까지 끝나야 완료
                e_ok = (not e_exists) or self._stage_reviewers_complete(document, 'E', current_round)
                all_approved = p_ok and q_ok and j_approved and o_approved and e_ok and ra_ok

                # (2026-09) 2구역 R(+RV) + 3구역 J·O 가 모두 합의를 마치면 P 팀에게
                # 참고용 완료 통보를 보낸다(결재 권한과 무관, all_approved 판정과는 별개).
                # J·O 는 R 합의 시점에 이미 병렬로 생성돼 있어 R 이 이 셋 중 가장 먼저
                # 끝나므로, J 또는 O 가 마지막으로 합의되는 시점에만 확인하면 정확히 1회
                # 발송된다. j_approved/o_approved 는 이미 round=current_round 로 스코프돼
                # 있어, 반려 후 재상신으로 새 회차가 열려도 이전 회차의 J/O 합의 이력이
                # 새 회차 판정에 섞이지 않는다.
                # claude 수정 (2026-12-07): 'Overlay만 변경' 단독 + EXISTING(skip_r_stage)은 R 이 없는 회차라 O 완료만으로 통보한다(사용자 결정)
                r_done = self._is_r_zone_complete(document, current_round) or (
                    document.skip_r_stage() and not ApprovalStep.objects.filter(
                        document=document, round=current_round, agent__in=('R', 'RV', 'RS'),
                    ).exists()
                )
                if agent in ('J', 'O') and j_approved and o_approved and r_done:
                    mailer.enqueue_notify_rjo_completed(document)
            if all_approved:
                new_status = 'approved'

        document.status = new_status
        document.save()

        if new_status == 'approved':
            mailer.enqueue_approved(document)
            mailer.enqueue_notify_approved(document)

        return Response({
            'message': '처리되었습니다.',
            'status': new_status,
        })

    @action(detail=True, methods=['post'], url_path='reject-step')
    @transaction.atomic
    def reject_step(self, request, pk=None):
        """에이전트 단계 반려"""
        document = self.get_object()
        agent = request.data.get('agent')
        comment = request.data.get('comment', '')

        # claude 수정 (2026-11-13): System R(RS) 추가 — 담당자가 없어 _can_act_on_step 상 MASTER 만 수동 반려할 수 있다
        if agent not in ('R', 'RV', 'RS', 'P', 'PV', 'Q', 'QV', 'J', 'O', 'E', 'EV', 'RA', 'PA'):
            return Response({'error': '유효하지 않은 에이전트입니다.'}, status=status.HTTP_400_BAD_REQUEST)

        # 문서 행을 잠가 합의(approve_step)와 반려가 동시에 같은 문서를 전이시키는 경쟁을 직렬화한다.
        document = RequestDocument.objects.select_for_update().get(pk=document.pk)

        blocked = self._blocked_progress_response(document)
        if blocked:
            return blocked

        max_round = self._max_round(document)

        # 후결자(RA·PA)/PV/QV/EV(검토자) 다중 담당자: 호출자의 assignee 단계만 조회.
        # J/O/E/P/Q(검토중)는 회차당 단일 단계이므로 assignee 필터 없이 조회 → 같은 팀 누구나 반려(인가는 _can_act_on_step).
        # claude 수정 (2026-11-11): step_id 로 처리할 단계를 지정(MASTER 가 대신할 팀 선택). 없으면 기존과 동일
        step_id, err = self._step_id_param(request)
        if err:
            return err
        qs = ApprovalStep.objects.select_for_update().filter(
            document=document, agent=agent, action='pending', round=max_round
        )
        if agent in self._ASSIGNEE_ONLY_AGENTS and getattr(request.user, 'role', '') != 'MASTER':
            qs = qs.filter(assignee__loginid=getattr(request.user, 'loginid', ''))
        if step_id is not None:
            qs = qs.filter(id=step_id)
        step = qs.first()
        if not step:
            return Response({'error': f'AGENT {agent}의 대기 중인 단계가 없습니다.'}, status=status.HTTP_400_BAD_REQUEST)

        if not self._can_act_on_step(request.user, step):
            return Response({'error': '권한이 없습니다.'}, status=status.HTTP_403_FORBIDDEN)

        self._record_actor(step, request.user)
        step.action = 'rejected'
        step.acted_at = timezone.now()
        step.comment = comment
        step.save()

        # 반려로 회차가 종료되면 진행 중이던 중단 요청은 무효 처리
        self._cancel_active_pause_requests(document)

        document.status = 'rejected'
        document.save()

        # 반려 시점을 이력 조회 '반려' 탭에 남긴다(재상신해도 사라지지 않는 별도 적재).
        rejection_snapshots.create_from_reject(document, step, request.user)

        mailer.enqueue_rejected(document)

        return Response({'message': '반려되었습니다.', 'status': 'rejected'})

    @action(detail=True, methods=['post'], url_path='assign-step')
    @transaction.atomic
    def assign_step(self, request, pk=None):
        """에이전트 단계 담당자 지정.

        R(RFG) 단계는 담당자(assignee_loginid, 필수)와 함께 검토자(reviewer_loginid, 선택)를
        함께 지정할 수 있다. 검토자를 지정하면 RV(검토자) 단계를 생성해 '담당자 → 검토자'
        순서로 진행한다('검토자 없음' 이면 RV 미생성 → 담당자 합의 즉시 다음 단계).
        """
        document = self.get_object()
        agent = request.data.get('agent')
        assignee_loginid = request.data.get('assignee_loginid')
        assignee_name = request.data.get('assignee_name', '')
        reviewer_loginid = str(request.data.get('reviewer_loginid', '') or '').strip()

        # agent 화이트리스트: 'PL' 등으로 지정 PL 단계를 덮어써 change_route 권한검증을
        # 우회하는 것을 차단한다(PL 지정 변경은 change_route 전용).
        if agent not in ('R', 'P', 'Q', 'J', 'O', 'E'):
            return Response({'error': '유효하지 않은 에이전트입니다.'}, status=status.HTTP_400_BAD_REQUEST)

        blocked = self._blocked_progress_response(document)
        if blocked:
            return blocked

        max_round = self._max_round(document)

        # 단일 담당자 지정 (실질 R 전용 — J/O/E/P/Q 는 검토중(claim) 방식이라
        # agent 화이트리스트에 P·Q 가 남아 있어도 _can_assign_step 이 항상 403 을 준다)
        step = ApprovalStep.objects.filter(
            document=document, agent=agent, action='pending', round=max_round
        ).first()
        if not step:
            return Response({'error': '해당 단계를 찾을 수 없습니다.'}, status=status.HTTP_400_BAD_REQUEST)

        if not self._can_assign_step(request.user, step):
            return Response({'error': '권한이 없습니다.'}, status=status.HTTP_403_FORBIDDEN)

        if assignee_loginid:
            try:
                assignee_user = User.objects.get(loginid=assignee_loginid)
                step.assignee = assignee_user
            except User.DoesNotExist:
                return Response({'error': '사용자를 찾을 수 없습니다.'}, status=status.HTTP_400_BAD_REQUEST)

        step.assignee_name = assignee_name
        step.review_started_at = timezone.now()
        step.save()

        # R 담당자 지정 메일은 제목에 이름을 붙인다("[이름님] ..."). 그 외(P)는 기존과 동일.
        mailer.enqueue_stage_arrival(document, agent, step, recipient_name=(step.assignee_name if agent == 'R' else None))

        # R(RFG 담당자) 지정 시 검토자(RV) 도 함께 지정 — '담당자 → 검토자' 순서로 진행
        if agent == 'R':
            ApprovalStep.objects.filter(
                document=document, agent='RV', action='pending', round=max_round
            ).delete()
            if reviewer_loginid:
                if reviewer_loginid == (assignee_loginid or ''):
                    return Response({'error': '담당자와 검토자는 서로 달라야 합니다.'}, status=status.HTTP_400_BAD_REQUEST)
                try:
                    reviewer_user = User.objects.get(loginid=reviewer_loginid, role='TE_R')
                except User.DoesNotExist:
                    return Response({'error': '유효하지 않은 검토자입니다(RFG 팀이어야 합니다).'}, status=status.HTTP_400_BAD_REQUEST)
                ApprovalStep.objects.create(
                    document=document, agent='RV', action='pending', round=max_round,
                    assignee=reviewer_user, assignee_name=(reviewer_user.username or reviewer_user.loginid),
                )

        return Response({'message': '담당자가 지정되었습니다.'})

    def _validate_reviewers(self, document, step, review_loginids, caller_loginid, round_no):
        """P/Q/E 담당자 합의 시 함께 지정할 검토자(PV/QV/EV) loginid 목록을 검증한다(DB 쓰기 없음).

        담당자 단계를 승인 저장하기 전에 호출해, 문제가 있으면 아무 것도 만들거나 바꾸지 않고
        error 문자열만 반환한다. 실제 생성은 `_create_reviewers`(담당자 승인 저장 후 호출)가 한다.
        """
        review_agent = self._REVIEW_AGENT_OF.get(step.agent)
        if not review_agent or not review_loginids:
            return [], None
        team_roles = self._REVIEW_TEAM_ROLES[review_agent]

        cleaned = []
        for lid in review_loginids:
            lid = str(lid or '').strip()
            if lid and lid not in cleaned:
                cleaned.append(lid)
        if not cleaned:
            return [], None

        existing_loginids = set(
            ApprovalStep.objects.filter(
                document=document, agent=review_agent, round=round_no
            ).exclude(assignee__isnull=True).values_list('assignee__loginid', flat=True)
        )

        to_create = []
        for lid in cleaned:
            if lid in existing_loginids:
                continue
            if lid == caller_loginid:
                return [], '담당자 본인은 검토자로 지정할 수 없습니다.'
            try:
                reviewer_user = User.objects.get(loginid=lid, role__in=team_roles)
            except User.DoesNotExist:
                return [], f'유효하지 않은 검토자입니다: {lid}'
            to_create.append(reviewer_user)
            existing_loginids.add(lid)

        return to_create, None

    def _create_reviewers(self, document, step, reviewer_users, round_no):
        """검증된 검토자(PV/QV/EV) pending step을 생성하고 개인화 메일을 발송한다.

        R 담당자 지정(assign_step)에서 검토자를 함께 고르는 것과 동일하게,
        P/Q/E는 담당자 본인이 합의(approve-step) 시점에 검토자를 함께 지정한다
        (별도 지정 API 없이 한 번의 합의 클릭으로 담당자 합의 + 검토자 지정이 함께 처리됨).
        ⚠️ 반드시 담당자(P/Q/E) 단계가 '합의'로 저장된 *이후*에 호출해야 한다 — 그래야 검토자에게
        가는 메일의 결재 경로 카드(`mailer._route_rows`)가 담당자 상태를 '검토중'이 아닌
        '합의'로 정확히 읽는다.
        """
        review_agent = self._REVIEW_AGENT_OF[step.agent]
        for reviewer_user in reviewer_users:
            rv_step = ApprovalStep.objects.create(
                document=document, agent=review_agent, action='pending', round=round_no,
                assignee=reviewer_user, assignee_name=(reviewer_user.username or reviewer_user.loginid),
            )
            mailer.enqueue_stage_arrival(document, review_agent, rv_step, recipient_name=rv_step.assignee_name)

    def _can_manage_ev_reviewers(self, user):
        """MASK 검토자(EV) 추가/제거 인가 — TE_E 팀원 전원 또는 MASTER.

        담당자 1인이 아니라 같은 팀 누구나 잘못 지정된 검토자를 바로잡을 수 있게 한다
        (검토중 방식 합의 인가와 동일한 팀 단위 기준).
        """
        role = getattr(user, 'role', '')
        return role == 'MASTER' or role == 'TE_E'

    @action(detail=True, methods=['post'], url_path='add-ev-reviewer')
    @transaction.atomic
    def add_ev_reviewer(self, request, pk=None):
        """MASK(E) 검토자(EV) 추가 — TE_E 팀원 누구나 또는 MASTER가 결재 진행 중 언제든 추가한다.

        검토자를 잘못 지정했을 때(오탈자·인원 착오 등) 바로잡기 위한 기능이다. 후결자 관리
        (add-post-approver)와 같은 자리(문서 상세보기 하단)·같은 형태로 노출된다. 검증 규칙은
        담당자 합의 시 함께 지정하는 기존 경로(_validate_reviewers)와 동일하다.
        """
        document = self.get_object()
        document = RequestDocument.objects.select_for_update().get(pk=document.pk)
        if document.status != 'under_review':
            return Response({'error': '진행 중인 의뢰서만 검토자를 추가할 수 있습니다.'}, status=status.HTTP_400_BAD_REQUEST)
        # claude 수정 (2026-11-22): 철회·중단 요청 확인 대기 중에는 검토자 추가도 막는다(결재 동결과 동일) — 확인 대상 단계가 사라져 철회가 확정되지 않던 문제
        blocked = self._blocked_progress_response(document)
        if blocked:
            return blocked
        if not self._can_manage_ev_reviewers(request.user):
            return Response({'error': '권한이 없습니다.'}, status=status.HTTP_403_FORBIDDEN)

        max_round = self._max_round(document)
        e_step = ApprovalStep.objects.filter(document=document, agent='E', round=max_round).first()
        if not e_step or e_step.action != 'approved':
            return Response({'error': 'MASK 담당자 합의 이후에만 검토자를 추가할 수 있습니다.'}, status=status.HTTP_400_BAD_REQUEST)

        new_loginid = str(request.data.get('loginid', '') or '').strip()
        if not new_loginid:
            return Response({'error': '추가할 검토자의 loginid를 입력해주세요.'}, status=status.HTTP_400_BAD_REQUEST)

        if e_step.assignee and new_loginid == e_step.assignee.loginid:
            return Response({'error': '담당자 본인은 검토자로 지정할 수 없습니다.'}, status=status.HTTP_400_BAD_REQUEST)

        existing_loginids = set(
            ApprovalStep.objects.filter(document=document, agent='EV', round=max_round)
            .exclude(assignee__isnull=True).values_list('assignee__loginid', flat=True)
        )
        if new_loginid in existing_loginids:
            return Response({'error': '이미 지정된 검토자입니다.'}, status=status.HTTP_400_BAD_REQUEST)

        try:
            reviewer_user = User.objects.get(loginid=new_loginid, role='TE_E')
        except User.DoesNotExist:
            return Response({'error': f'유효하지 않은 검토자입니다: {new_loginid}'}, status=status.HTTP_400_BAD_REQUEST)

        ev_step = ApprovalStep.objects.create(
            document=document, agent='EV', action='pending', round=max_round,
            assignee=reviewer_user, assignee_name=(reviewer_user.username or reviewer_user.loginid),
        )
        mailer.enqueue_stage_arrival(document, 'EV', ev_step, recipient_name=ev_step.assignee_name)

        return Response({
            'message': '검토자를 지정했습니다.',
            'document': RequestDocumentSerializer(document, context={'request': request}).data,
        })

    @action(detail=True, methods=['post'], url_path='remove-ev-reviewer')
    @transaction.atomic
    def remove_ev_reviewer(self, request, pk=None):
        """MASK(E) 검토자(EV) 제거 — 아직 합의하지 않은(pending) 검토자만 뺄 수 있다.

        이미 합의를 마친 EV는 이력 보존을 위해 제거 대상에서 제외한다(JOB팀 검토 항목의
        '확인한 검토자는 해제 불가' 가드와 동일). MASK는 2026-08부터 검토자 지정이 문서
        유형과 무관하게 항상 필수이므로, 후결자(RA) 제거와 달리 조건 없이 마지막 1명은
        항상 남겨야 한다 — 그렇지 않으면 0명이 되어 영영 합의할 수 없는 상태가 된다.
        """
        document = self.get_object()
        document = RequestDocument.objects.select_for_update().get(pk=document.pk)
        if document.status != 'under_review':
            return Response({'error': '진행 중인 의뢰서만 검토자를 제거할 수 있습니다.'}, status=status.HTTP_400_BAD_REQUEST)
        # claude 수정 (2026-11-22): 철회·중단 요청 확인 대기 중에는 검토자 제거도 막는다(결재 동결과 동일) — 확인 대상 단계가 사라져 철회가 확정되지 않던 문제
        blocked = self._blocked_progress_response(document)
        if blocked:
            return blocked
        if not self._can_manage_ev_reviewers(request.user):
            return Response({'error': '권한이 없습니다.'}, status=status.HTTP_403_FORBIDDEN)

        target_loginid = str(request.data.get('loginid', '') or '').strip()
        if not target_loginid:
            return Response({'error': '제거할 검토자의 loginid를 입력해주세요.'}, status=status.HTTP_400_BAD_REQUEST)

        max_round = self._max_round(document)
        ev_step = ApprovalStep.objects.filter(
            document=document, agent='EV', action='pending', round=max_round,
            assignee__loginid=target_loginid,
        ).first()
        if not ev_step:
            return Response({'error': '제거 가능한(미합의) 검토자를 찾을 수 없습니다.'}, status=status.HTTP_400_BAD_REQUEST)

        remaining = ApprovalStep.objects.filter(
            document=document, agent='EV', round=max_round
        ).exclude(pk=ev_step.pk).count()
        if remaining == 0:
            return Response(
                {'error': 'MASK 검토자는 최소 1명을 유지해야 합니다. 변경을 원하시면 1명 추가 후 삭제하시기 바랍니다.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        ev_step.delete()

        return Response({
            'message': '검토자 지정을 해제했습니다.',
            'document': RequestDocumentSerializer(document, context={'request': request}).data,
        })

    @action(detail=True, methods=['post'], url_path='claim-step')
    @transaction.atomic
    def claim_step(self, request, pk=None):
        """검토중(claim) — J/O/E/P/Q 단계를 담당 역할 사용자가 스스로 선점한다.

        먼저 누른 1명이 해당 단계의 assignee 로 고정되며(취소·재클릭 불가),
        이후 그 사용자만 합의/반려할 수 있다. 동시 선점 경합은 문서 행을 잠가 직렬화한다.
        P/Q/E 는 선점 후 담당자 본인이 approve-step/ 합의 요청에 reviewer_loginids 를 함께 보내
        검토자(PV/QV/EV, 다중)를 합의와 동시에 지정할 수 있다(`_create_reviewers`).
        """
        document = self.get_object()
        agent = request.data.get('agent')

        if agent not in self._CLAIM_AGENTS:
            return Response({'error': '유효하지 않은 에이전트입니다.'}, status=status.HTTP_400_BAD_REQUEST)

        # 동시 선점 경합 방지: 문서 행을 잠가 같은 단계의 중복 배정을 막는다.
        document = RequestDocument.objects.select_for_update().get(pk=document.pk)

        blocked = self._blocked_progress_response(document)
        if blocked:
            return blocked

        max_round = self._max_round(document)

        step = ApprovalStep.objects.select_for_update().filter(
            document=document, agent=agent, action='pending', round=max_round
        ).first()
        if not step:
            return Response({'error': '해당 단계를 찾을 수 없습니다.'}, status=status.HTTP_400_BAD_REQUEST)

        if step.assignee_id:
            return Response({'error': '이미 다른 담당자가 검토 중입니다.'}, status=status.HTTP_409_CONFLICT)

        if not self._can_claim_step(request.user, step):
            return Response({'error': '권한이 없습니다.'}, status=status.HTTP_403_FORBIDDEN)

        step.assignee = request.user
        step.assignee_name = getattr(request.user, 'username', '') or getattr(request.user, 'loginid', '')
        step.review_started_at = timezone.now()
        step.save()

        return Response({'message': '검토를 시작했습니다.'})

    @action(detail=True, methods=['post'], url_path='unclaim-step')
    @transaction.atomic
    def unclaim_step(self, request, pk=None):
        """검토중(claim) 취소 — 선점자 본인(또는 MASTER)이 선점을 풀어 단계를 대기중으로 되돌린다.

        assignee 만 비운다. J 단계에서 선점 중 지정된 검토 항목의 검토자 지정은 그대로 남긴다
        (재선점 시 이어서 편집).
        """
        document = self.get_object()
        agent = request.data.get('agent')

        if agent not in self._CLAIM_AGENTS:
            return Response({'error': '유효하지 않은 에이전트입니다.'}, status=status.HTTP_400_BAD_REQUEST)

        document = RequestDocument.objects.select_for_update().get(pk=document.pk)

        blocked = self._blocked_progress_response(document)
        if blocked:
            return blocked

        max_round = self._max_round(document)

        step = ApprovalStep.objects.select_for_update().filter(
            document=document, agent=agent, action='pending', round=max_round
        ).first()
        if not step:
            return Response({'error': '해당 단계를 찾을 수 없습니다.'}, status=status.HTTP_400_BAD_REQUEST)

        if not step.assignee_id:
            return Response({'error': '검토중인 담당자가 없습니다.'}, status=status.HTTP_400_BAD_REQUEST)

        if not self._can_unclaim_step(request.user, step):
            return Response({'error': '권한이 없습니다.'}, status=status.HTTP_403_FORBIDDEN)

        step.assignee = None
        step.assignee_name = ''
        step.review_started_at = None
        step.save()

        return Response({'message': '검토중을 취소했습니다.'})

    @action(detail=True, methods=['post'], url_path='request-pause')
    @transaction.atomic
    def request_pause(self, request, pk=None):
        """중단 요청: 작성자가 진행 중(under_review) 결재의 중단을 요청한다(사유 필수).

        **이번 회차·이번 구역에서 관여한 단계**(진행 중인 검토중·지정 단계 + 이미 합의한 단계, 2026-11-30)를
        target 으로 기록하고(이전 회차 관여 여부는 보지 않는다 — 철회와 다름), 그 단계 전원이 '중단 확인'하면
        문서가 pause 로 전이된다. 상태 뱃지는 확인 완료 전까지 그대로 유지된다.
        확인할 단계가 하나도 없으면 확인 없이 **즉시 pause** 로 확정한다(응답 `paused: true`).
        """
        document = self.get_object()
        document = RequestDocument.objects.select_for_update().get(pk=document.pk)

        reason = (request.data.get('reason') or '').strip()
        if not reason:
            return Response({'error': '중단 사유를 입력해주세요.'}, status=status.HTTP_400_BAD_REQUEST)

        # claude 수정 (2026-11-22): 철회 요청 확인 대기 중에는 중단 요청 불가 — 두 요청이 겹치면 PAUSE 문서가 철회로 삭제됐다
        if self._active_withdraw_request(document):
            return Response({'error': self._PAUSE_BLOCKED_BY_WITHDRAW_ERROR}, status=status.HTTP_400_BAD_REQUEST)

        if not doc_permissions.can_request_pause(request.user, document):
            return Response({'error': '중단 요청 권한이 없거나, 이미 진행 중인 중단 요청이 있습니다.'}, status=status.HTTP_403_FORBIDDEN)

        max_round = self._max_round(document)
        # claude 수정 (2026-11-13): System R(RS)은 사람이 확인할 수 없는 시스템 단계라 중단 확인 대상에서 뺀다
        pending = list(ApprovalStep.objects.filter(
            document=document, action='pending', round=max_round
        ).exclude(agent='RS'))
        if not pending:
            return Response({'error': '진행 중인 결재 단계가 없습니다.'}, status=status.HTTP_400_BAD_REQUEST)

        # claude 수정 (2026-11-30): 중단 확인 대상 = 이번 회차·이번 구역에서 관여한 단계(진행 중 + 이미 합의) — 사용자 결정
        # 중단은 잠시 멈추고 고치는 것이라 이전 회차 관여 팀은 묻지 않는다(철회와 다름, 2026-11-23 유지). 같은 구역에서
        # 이미 합의한 팀(예: 3구역 O 합의, J 검토중)도 확인한다. 후결자(RA)는 늘 담당자가 있어 포함된다.
        # System R 은 사람이 확인할 수 없어 뺀다. 확인할 단계가 없으면 즉시 중단(PAUSE) 확정.
        targets = self._pause_target_steps(document, pending, max_round)
        if not targets:
            PauseRequest.objects.create(
                document=document,
                requester=request.user if getattr(request.user, 'loginid', '') else None,
                requester_name=getattr(request.user, 'username', '') or getattr(request.user, 'loginid', ''),
                reason=reason,
                round=max_round,
                state='confirmed',
                target_step_ids=[],
                confirmed_step_ids=[],
                confirmed_at=timezone.now(),
                # 재개 시 O 합의 유지 판정(Case U)용 — confirm_pause 의 확정 처리와 같다
                content_snapshot=document.additional_notes or '',
            )
            document.status = 'pause'
            document.save()
            mailer.enqueue_pause_confirmed(document)
            return Response({
                'message': '확인할 관여 팀이 없어 바로 중단(PAUSE)되었습니다.',
                'status': document.status,
                'paused': True,
                'document': RequestDocumentSerializer(document, context={'request': request}).data,
            })

        pr = PauseRequest.objects.create(
            document=document,
            requester=request.user if getattr(request.user, 'loginid', '') else None,
            requester_name=getattr(request.user, 'username', '') or getattr(request.user, 'loginid', ''),
            reason=reason,
            round=max_round,
            target_step_ids=[s.id for s in targets],
            confirmed_step_ids=[],
        )
        mailer.enqueue_pause_requested(document, pr)

        return Response({
            'message': '중단 요청이 접수되었습니다. 현재 단계 팀의 확인을 기다립니다.',
            'document': RequestDocumentSerializer(document, context={'request': request}).data,
        })

    # claude 수정 (2026-11-30): 중단 확인 대상 산출 신설 — 이번 회차·이번 구역의 관여 단계(합의한 단계 포함)
    def _pause_target_steps(self, document, pending, max_round):
        """중단 확인 대상 단계 — 지금 진행 중인 단계가 속한 구역(`RequestDocument.pause_zone_for_agent`)의
        이번 회차 단계 중 관여한(`_step_was_involved`) 진행 중·합의 단계. System R 은 제외한다."""
        zone_agents = set()
        for step in pending:
            zone = document.pause_zone_for_agent(step.agent)
            zone_agents.update(zone if zone else (step.agent,))
        return [
            step for step in ApprovalStep.objects.filter(
                document=document, round=max_round, agent__in=zone_agents,
                action__in=self._PAUSE_TARGET_ACTIONS,
            ).exclude(agent='RS').order_by('id')
            if self._step_was_involved(step)
        ]

    @action(detail=True, methods=['post'], url_path='confirm-pause')
    @transaction.atomic
    def confirm_pause(self, request, pk=None):
        """중단 확인: 현재 단계 담당자/팀이 중단 요청을 확인한다.

        요청 시점의 pending 단계 '전원'이 확인하면 문서가 pause 로 전이된다(병렬 단계 대응).
        """
        document = self.get_object()
        document = RequestDocument.objects.select_for_update().get(pk=document.pk)

        pr = self._active_pause_request(document)
        if not pr or pr.state != 'requested':
            return Response({'error': '진행 중인 중단 요청이 없습니다.'}, status=status.HTTP_400_BAD_REQUEST)

        max_round = self._max_round(document)

        # claude 수정 (2026-11-30): 이미 합의한 단계도 중단 확인 대상이라 action 조건을 뺀다(이전: 2026-11-11 step_id 지정)
        # 호출자가 확인할 수 있는, target 에 포함된 현재 회차 단계를 찾는다.
        base_qs = ApprovalStep.objects.select_for_update().filter(
            document=document, round=max_round, id__in=pr.target_step_ids,
        )
        step, err = self._pick_confirm_step(
            request, pr.target_step_ids, pr.confirmed_step_ids, base_qs,
            lambda s: self._can_confirm_pause(request.user, s),
        )
        if err:
            return err

        confirmed = list(pr.confirmed_step_ids or [])
        if step.id not in confirmed:
            confirmed.append(step.id)
        pr.confirmed_step_ids = confirmed

        # target 전원 확인 완료 시 pause 전이
        all_confirmed = set(pr.target_step_ids or []).issubset(set(confirmed))
        if all_confirmed:
            pr.state = 'confirmed'
            pr.confirmed_at = timezone.now()
            # claude 수정 (2026-11-04): 재개 시 O 합의 유지 판정(Case U)용 — 중단 확정 시점 내용 저장
            pr.content_snapshot = document.additional_notes or ''
            pr.save()
            document.status = 'pause'
            document.save()
            mailer.enqueue_pause_confirmed(document)
            msg = '중단이 확정되었습니다.'
        else:
            pr.save()
            msg = '확인했습니다. 다른 단계의 확인을 기다립니다.'

        return Response({
            'message': msg,
            'status': document.status,
            'document': RequestDocumentSerializer(document, context={'request': request}).data,
        })

    @action(detail=True, methods=['post'], url_path='reject-pause')
    @transaction.atomic
    def reject_pause(self, request, pk=None):
        """중단 거부: 확인 대상 단계가 중단 요청을 거부한다 → 결재가 그대로 이어진다.

        인가는 확인(confirm_pause)과 동일하다 — 확인할 수 있는 사람이 거부도 할 수 있다.
        단계 하나만 거부해도 요청 전체가 무효가 된다(전원 확인이 성립할 수 없으므로,
        reject_withdraw 와 동일한 규칙).
        """
        document = self.get_object()
        document = RequestDocument.objects.select_for_update().get(pk=document.pk)

        pr = self._active_pause_request(document)
        if not pr or pr.state != 'requested':
            return Response({'error': '진행 중인 중단 요청이 없습니다.'}, status=status.HTTP_400_BAD_REQUEST)

        max_round = self._max_round(document)
        # claude 수정 (2026-11-30): 이미 합의한 단계도 중단 확인 대상이라 action 조건을 뺀다
        candidates = ApprovalStep.objects.filter(
            document=document, round=max_round, id__in=pr.target_step_ids,
        )
        if not any(self._can_confirm_pause(request.user, s) for s in candidates):
            return Response({'error': '거부 권한이 없습니다.'}, status=status.HTTP_403_FORBIDDEN)

        pr.state = 'rejected'
        pr.save(update_fields=['state'])
        mailer.enqueue_pause_rejected(document, pr)

        return Response({
            'message': '중단 요청을 거부했습니다. 결재를 계속 진행할 수 있습니다.',
            'document': RequestDocumentSerializer(document, context={'request': request}).data,
        })

    # claude 수정 (2026-11-30): 합의한 J/O 의 내용이 바뀌면 그 팀만 대기중으로 되돌리는 규칙 신설(사용자 결정)
    _JO_PAGE_CONTENT_SAME = {
        'J': RequestDocument.j_page_content_same,
        'O': RequestDocument.o_page_content_same,
    }

    @staticmethod
    def _reset_step_to_waiting(step):
        """합의한 단계를 대기중(담당자 없음)으로 되돌린다 — 같은 팀 누구나 다시 검토중을 잡아 합의한다.

        담당자·처리자를 비우므로 '이미 관여한 팀'이라는 사실은 `was_involved` 로 남긴다(철회 확인 대상 유지).
        의견(comment)은 이력으로 남긴다.
        """
        step.action = 'pending'
        step.acted_at = None
        step.assignee = None
        step.assignee_name = ''
        step.acted_by = None
        step.acted_by_name = ''
        step.review_started_at = None
        step.was_involved = True
        step.save(update_fields=[
            'action', 'acted_at', 'assignee', 'assignee_name', 'acted_by', 'acted_by_name',
            'review_started_at', 'was_involved',
        ])

    def _reset_jo_if_content_changed(self, document, prev_data, round_no, agents=('J', 'O')):
        """이번 회차에 합의한 J·O 중 자기 화면 내용이 `prev_data` 와 달라진 단계를 대기중으로 되돌린다.

        `prev_data` 가 None 이면(비교 기준 없음) 바뀐 것으로 본다. 되돌린 단계 목록을 돌려준다.
        검토중(합의 전)인 J·O 는 바뀐 내용을 보고 판단하므로 그대로 둔다.
        """
        current = document.get_detail()
        reset = []
        for agent in agents:
            step = ApprovalStep.objects.filter(
                document=document, agent=agent, round=round_no, action='approved',
            ).order_by('-id').first()
            if not step:
                continue
            if prev_data is not None and self._JO_PAGE_CONTENT_SAME[agent](prev_data, current):
                continue
            self._reset_step_to_waiting(step)
            reset.append(step)
        return reset

    # claude 수정 (2026-11-30): System R 이 판정에 쓰는 값 — MAP 정보(Step 2 전체) + 요청 목적·라인~조리법
    _SYSTEM_R_INPUT_FIELDS = RequestDocument.MAP_INFO_FIELDS + RequestDocument.MAP_LOCK_STEP1_FIELDS

    def _reset_system_r_if_map_changed(self, document, prev_data, round_no):
        """이번 회차 System R(RS)이 합의했는데 판정 입력값(MAP 정보·요청 목적·라인~조리법)이 `prev_data` 와
        달라졌으면 RS 를 대기로 되돌려 스케줄러가 다시 판정하게 한다. 되돌렸으면 그 단계, 아니면 None.

        `prev_data` 가 None 이면(비교 기준 없음) 바뀐 것으로 본다. R 이 합의한 뒤엔 MAP 정보가 잠겨
        (`map_info_locked`) 바뀔 수 없으므로 실제로는 R 합의 전에 중단된 문서에서만 일어난다(2026-11-30 사용자 결정).
        """
        step = ApprovalStep.objects.filter(
            document=document, agent='RS', round=round_no, action='approved',
        ).order_by('-id').first()
        if not step:
            return None
        if prev_data is not None:
            prev_detail = prev_data.get('detail') or {}
            curr_detail = document.get_detail().get('detail') or {}
            if all(
                RequestDocument._empty_to_none(prev_detail.get(f)) == RequestDocument._empty_to_none(curr_detail.get(f))
                for f in self._SYSTEM_R_INPUT_FIELDS
            ):
                return None
        step.action = 'pending'
        step.acted_at = None
        step.comment = ''
        step.acted_by = None
        step.acted_by_name = ''
        step.save(update_fields=['action', 'acted_at', 'comment', 'acted_by', 'acted_by_name'])
        return step

    # claude 수정 (2026-12-17): 바뀐 O 표가 0행·전부 키워드 행이어도 O 를 만든다(O 의 Case V 폐지, 사용자 결정)
    def _create_o_if_skipped_and_changed(self, document, prev_data, round_no, notify=True):
        """이번 회차가 O 생략 회차(P 는 있는데 O 가 없음)이고 O-ayer 화면 내용(Oayer 표·Partial Shot·TBV/TLV)이
        `prev_data` 와 달라졌으면 O 단계를 대기중으로 만든다. 만들었으면 그 단계, 아니면 None.

        - `prev_data` 가 None 이면 바뀐 것으로 본다(진행 중 Partial Shot 변경 버튼은 값이 실제로 달라졌을 때만 부른다).
        - 'MAP 삭제'는 O-ayer 화면을 쓰지 않으므로 대상이 아니다. 바뀐 O 표가 0행이거나 전부 '자동 미진행'
          키워드 행이어도 만든다(2026-12-17 O 의 Case V 폐지).
        - `notify`: O팀 도착 메일. 재개는 재개 알림(구역 전체)에 이 단계가 함께 들어가므로 False 로 부른다.
        """
        if document.is_map_delete_edit() or not document.is_o_skipped(round_no):
            return None
        if prev_data is not None and RequestDocument.o_page_content_same(prev_data, document.get_detail()):
            return None
        from .utils import calculate_business_due_date
        import datetime
        o_step = ApprovalStep.objects.create(
            document=document, agent='O', action='pending', is_parallel=True, round=round_no,
            due_date=calculate_business_due_date(datetime.date.today(), self._O_STAGE_DUE_BUSINESS_DAYS),
        )
        if notify:
            mailer.enqueue_stage_arrival(document, 'O', o_step)
        return o_step

    @action(detail=True, methods=['post'])
    @transaction.atomic
    def resume(self, request, pk=None):
        """재개: 작성자가 중단(pause) 문서를 재개한다 → under_review.

        claude 수정 (2026-11-30): 중단은 현재 상태를 그대로 둔 채 잠시 멈추는 것이다(사용자 결정) — 재개 시
        구역 전체를 다시 합의받도록 초기화하던 2026-09 동작과 재개 시 O 합의 유지 판정(Case U)을 없앴다.
        검토중·지정 담당자, 검토자(RV/PV/QV/EV), 합의 상태 모두 중단 전 그대로 이어진다(회차도 그대로).
        예외는 **중단 중에 내용이 바뀐 경우**뿐이다 — 합의한 J·O 는 자기 화면 내용이 바뀌면 대기중으로
        (`_reset_jo_if_content_changed`), 합의한 System R 은 MAP 정보·라인~조리법이 바뀌면 대기로 되돌려 다시
        판정하고(`_reset_system_r_if_map_changed`), O 생략 회차는 O-ayer 화면 내용이 바뀌면 O 단계를 만든다
        (`_create_o_if_skipped_and_changed`). MAP 정보는 R 합의 뒤 잠겨 바뀌지 않으므로 R 은 해당 없다.
        문서 내용 수정은 사전에 /request 화면에서 update 된다.
        """
        document = self.get_object()
        # select_for_update 는 트랜잭션 안에서만 사용 가능하므로 메서드 전체를 atomic 으로 감싼다.
        document = RequestDocument.objects.select_for_update().get(pk=document.pk)

        if not doc_permissions.can_resume(request.user, document):
            return Response({'error': '재개 권한이 없습니다.'}, status=status.HTTP_403_FORBIDDEN)
        if document.status != 'pause':
            return Response({'error': '중단된 문서만 재개할 수 있습니다.'}, status=status.HTTP_400_BAD_REQUEST)

        pr = PauseRequest.objects.filter(
            document=document, state='confirmed'
        ).order_by('-created_at').first()
        # 중단 확정 시점 내용(content_snapshot)과 지금 내용을 비교해 합의한 J·O 중 내용이 바뀐 팀만 대기중으로.
        # 스냅샷이 없는(2026-11-04 기능 도입 전) 중단 건은 비교할 수 없으므로 바뀐 것으로 본다.
        snapshot_data = pr.get_content_snapshot() if (pr and pr.content_snapshot) else None
        resume_round = self._max_round(document)
        self._reset_jo_if_content_changed(document, snapshot_data, resume_round)
        # claude 수정 (2026-11-30): System R 재판정·O 생략 회차의 O 생성도 같은 스냅샷 비교로 처리한다
        self._reset_system_r_if_map_changed(document, snapshot_data, resume_round)
        self._create_o_if_skipped_and_changed(document, snapshot_data, resume_round, notify=False)

        # 멈춘 기간(중단 확정~재개)만큼 현재 pending 단계의 마감 기한을 미뤄, 중단 동안
        # 남은 기한이 깎이지 않게 한다(감사 #1). 달력일 기준으로 밀어 남은 여유를 보존한다.
        import datetime
        if pr and pr.confirmed_at:
            paused_days = (timezone.now().date() - pr.confirmed_at.date()).days
            if paused_days > 0:
                max_round = self._max_round(document)
                for step in ApprovalStep.objects.filter(
                    document=document, action='pending', round=max_round
                ).exclude(due_date__isnull=True):
                    step.due_date = step.due_date + datetime.timedelta(days=paused_days)
                    step.save(update_fields=['due_date'])

        document.status = 'under_review'
        document.save()
        PauseRequest.objects.filter(
            document=document, state='confirmed'
        ).update(state='resumed')

        resumed_step_ids = list(ApprovalStep.objects.filter(
            document=document, action='pending', round=self._max_round(document)
        ).values_list('id', flat=True))
        mailer.enqueue_pause_resumed(document, resumed_step_ids)

        return Response({
            'message': '결재를 재개했습니다. 멈춘 단계부터 이어집니다.',
            'status': 'under_review',
            'document': RequestDocumentSerializer(document, context={'request': request}).data,
        })

    # claude 수정 (2026-10-27): 작성자 본인에 더해 공유 그룹 멤버도 취소 가능(acts_as_requester)
    @action(detail=True, methods=['post'], url_path='cancel-pause')
    @transaction.atomic
    def cancel_pause(self, request, pk=None):
        """중단 요청 취소: 확인 완료 전(requested) 요청을 작성자·공유 그룹 멤버/MASTER 가 철회한다."""
        document = self.get_object()
        document = RequestDocument.objects.select_for_update().get(pk=document.pk)

        role = getattr(request.user, 'role', '')
        if role != 'MASTER' and not doc_permissions.acts_as_requester(request.user, document):
            return Response({'error': '권한이 없습니다.'}, status=status.HTTP_403_FORBIDDEN)

        updated = PauseRequest.objects.filter(
            document=document, state='requested'
        ).update(state='cancelled')
        if not updated:
            return Response({'error': '취소할 중단 요청이 없습니다.'}, status=status.HTTP_400_BAD_REQUEST)

        return Response({
            'message': '중단 요청을 취소했습니다.',
            'document': RequestDocumentSerializer(document, context={'request': request}).data,
        })

    @action(detail=True, methods=['post'], url_path='validation-system')
    @transaction.atomic
    def update_validation_system(self, request, pk=None):
        """진행 중 문서의 Validation System 대상/비대상을 상신자 본인(또는 공유 그룹 멤버)이 변경한다.

        판정 주체는 상신자 하나다 — MASK(E) 팀은 확인 후 '합의'만 하고 값을 바꾸지 않는다.
        수정 창은 상신 직후부터 **E 단계가 완료되기 전까지** 열려 있다 — 게이트는
        `_stage_reviewers_complete(document, 'E', round)` 이므로 담당자(E) 합의 + 지정된
        EV 전원 합의(AND)가 끝나는 시점에 닫힌다. (2026-08 이전 EV 가 OR 이던 시절에는
        'EV 1명이 합의하면 닫힘' 이었다.)

        되감지 않는다 — 값 변경 사실은 E step comment 에 note 로만 남는다
        (_note_validation_system_change). 그래서 E 담당자 본인의 재확인은 강제되지 않는다.
        이 트레이드오프는 되감기가 만들던 잠금·이력 소실보다 낫다고 판단해 의도적으로 택했다.
        """
        document = self.get_object()
        document = RequestDocument.objects.select_for_update().get(pk=document.pk)

        value = request.data.get('value')
        if value not in self.VALIDATION_SYSTEM_VALUES:
            return Response(
                {'error': '유효하지 않은 Validation System 값입니다.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # claude 수정 (2026-10-27): 의뢰자 본인에 더해 공유 그룹 멤버도 수정 가능(acts_as_requester)
        role = getattr(request.user, 'role', '')
        if role != 'MASTER' and not doc_permissions.acts_as_requester(request.user, document):
            return Response({'error': '권한이 없습니다.'}, status=status.HTTP_403_FORBIDDEN)

        if document.status not in ('under_review', 'pause'):
            return Response(
                {'error': '진행 중인 의뢰서만 변경할 수 있습니다.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        max_round = self._max_round(document)
        if self._stage_reviewers_complete(document, 'E', max_round):
            return Response(
                {'error': 'MASK 검토가 끝난 의뢰서는 변경할 수 없습니다.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        previous = self._get_validation_system(document)
        if previous not in self.VALIDATION_SYSTEM_VALUES:
            # 키가 없거나 값이 깨진 레거시 문서 — 상신자가 화면에서 보고 있는 값과
            # 같은 기준으로 비교해야 '보이는 값을 눌렀는데 되감겼다'가 발생하지 않는다.
            previous = self.VALIDATION_SYSTEM_LEGACY_DEFAULT
        if previous == value:
            return Response({'message': '변경 사항이 없습니다.'})

        actor = getattr(request.user, 'username', '') or getattr(request.user, 'loginid', '')
        if not self._set_validation_system(document, value, changed_by=actor):
            return Response(
                {'error': '의뢰서 데이터가 손상되어 값을 저장할 수 없습니다.'},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )
        self._note_validation_system_change(document, max_round, previous, value, actor)

        return Response({'message': '변경했습니다.'})

    # claude 수정 (2026-12-28): XXXXXX '정규' 탭 매칭 저장 API 신설
    @action(detail=True, methods=['post'], url_path='extra-match')
    @transaction.atomic
    def update_extra_match(self, request, pk=None):
        """P팀이 고른 J-ayer ↔ XXXXXX 매칭을 저장한다.

        본문 `picks`: `{J 행 key: XXXXXX 행 key | ''}` — 바꾼 행만 보낸다('' = 대상 없음). 같은 Layer 여부와
        중복 선택은 서버가 다시 확인한다. 권한은 `extra_match.can_edit`(P 최종 합의 전 TE_P·TE_Q 누구나, 그 뒤 MASTER 만).
        """
        document = self.get_object()
        document = RequestDocument.objects.select_for_update().get(pk=document.pk)

        if document.status != 'approved':
            blocked = self._blocked_progress_response(document)
            if blocked:
                return blocked
        if not extra_match.can_edit(request.user, document):
            return Response({'error': '권한이 없습니다.'}, status=status.HTTP_403_FORBIDDEN)

        picks = request.data.get('picks')
        if not isinstance(picks, dict) or not picks or not all(isinstance(v, str) for v in picks.values()):
            return Response({'error': '저장할 매칭이 올바르지 않습니다.'}, status=status.HTTP_400_BAD_REQUEST)

        # claude 수정 (2026-12-30): P 합의 뒤(MASTER) 바꾼 것이면 바꾼 사람·때를 남긴다(상세 모달 표시용)
        before = extra_match.current_matches(document)
        error = extra_match.save_picks(document, picks)
        if error:
            return Response({'error': error}, status=status.HTTP_400_BAD_REQUEST)
        extra_match.record_change(document, before, request.user)

        # 기능 배포 전에 P 단계가 끝난 문서는 확정 기록이 없다 — MASTER 가 남은 확인을 마치면 그때 확정한다.
        round_no = self._max_round(document)
        if not extra_match.active_confirmation(document) and self._stage_reviewers_complete(document, 'P', round_no):
            extra_match.confirm(document, round_no)

        return Response({
            'message': '저장했습니다.',
            'extra_layer_match': extra_match.detail_payload(document, request.user),
        })

    @action(detail=True, methods=['post'], url_path='partial-shot')
    @transaction.atomic
    def update_partial_shot(self, request, pk=None):
        """진행 중 문서의 Partial Shot 계측 필요 여부를 상신자 본인(또는 공유 그룹 멤버)이 변경한다.

        claude 수정 (2026-11-30): O 합의 이력 잠금(2026-11-05)을 없앴다(사용자 결정 — J/O 내용은 고칠 수 있다).
        대신 이번 회차 O 가 합의한 상태에서 값이 바뀌면 O 를 대기중으로 되돌리고, O 생략 회차(O 단계 없음)면
        O 단계를 새로 만들어 O팀에 도착 메일을 보낸다(MASTER 가 바꿔도 같다). 중단(pause) 중에 바뀐 값은 재개 시 내용 비교로 처리한다(`resume`).
        값 변경 자체는 종전처럼 메일을 보내지 않는다(2026-09 정책).
        """
        document = self.get_object()
        document = RequestDocument.objects.select_for_update().get(pk=document.pk)

        value = request.data.get('value')
        if value not in self.PARTIAL_SHOT_VALUES:
            return Response(
                {'error': '유효하지 않은 Partial Shot 값입니다.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # claude 수정 (2026-10-27): 의뢰자 본인에 더해 공유 그룹 멤버도 수정 가능(acts_as_requester)
        role = getattr(request.user, 'role', '')
        if role != 'MASTER' and not doc_permissions.acts_as_requester(request.user, document):
            return Response({'error': '권한이 없습니다.'}, status=status.HTTP_403_FORBIDDEN)

        if document.status not in ('under_review', 'pause'):
            return Response(
                {'error': '진행 중인 의뢰서만 변경할 수 있습니다.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        previous = self._get_partial_shot(document)
        if previous == value:
            return Response({'message': '변경 사항이 없습니다.'})

        actor = getattr(request.user, 'username', '') or getattr(request.user, 'loginid', '')
        if not self._set_partial_shot(document, value, changed_by=actor):
            return Response(
                {'error': '의뢰서 데이터가 손상되어 값을 저장할 수 없습니다.'},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

        # 진행 중이면 합의한 O 를 바로 대기중으로 되돌린다(비교 기준 없이 '바뀜' — 값이 실제로 달라진 경우만 여기 온다).
        if document.status == 'under_review':
            round_no = self._max_round(document)
            reset = self._reset_jo_if_content_changed(document, None, round_no, agents=('O',))
            for step in reset:
                mailer.enqueue_stage_arrival(document, 'O', step)
            # claude 수정 (2026-11-30): O 생략 회차(O 단계 없음)면 O 단계를 새로 만들어 O 가 보게 한다
            created = self._create_o_if_skipped_and_changed(document, None, round_no)
            if reset or created:
                return Response({'message': self._PARTIAL_SHOT_O_RESET_MESSAGE, 'o_reset': True})

        return Response({'message': '변경했습니다.'})

    def _get_pending_pl_step(self, document):
        """현재 회차의 pending PL 단계 반환(첫 번째). 없으면 None."""
        max_round = self._max_round(document)
        return ApprovalStep.objects.filter(
            document=document, agent='PL', action='pending', round=max_round
        ).first()

    # claude 수정 (2026-11-11): step_id 를 주면 그 단계로 한정(MASTER 가 대신할 PL 선택)
    def _get_caller_pl_step(self, document, user, step_id=None):
        """호출자가 처리할 현재 회차 pending PL 단계.

        다중 PL 검토를 지원한다(전원 합의). MASTER 는 첫 pending PL 단계,
        그 외에는 본인이 담당(assignee)인 pending PL 단계를 반환한다. 없으면 None.
        `step_id` 를 주면 같은 조건에 그 단계 id 를 더해 찾는다(일반 사용자는 본인 단계만 찾힌다).
        """
        max_round = self._max_round(document)
        qs = ApprovalStep.objects.filter(
            document=document, agent='PL', action='pending', round=max_round
        )
        if step_id is not None:
            qs = qs.filter(id=step_id)
        role = getattr(user, 'role', '')
        if role == 'MASTER':
            return qs.first()
        caller_loginid = getattr(user, 'loginid', '')
        if not caller_loginid:
            return None
        return qs.filter(assignee__loginid=caller_loginid).first()

    # claude 수정 (2026-11-11): step_id 를 주면 그 단계로 한정(MASTER 가 대신할 SA 선택)
    def _get_caller_sales_agreer_step(self, document, user, step_id=None):
        """호출자가 처리할 현재 회차 pending SA(영업/기술지원 합의자) 단계.

        PL 단계와 동일한 규칙 — MASTER 는 첫 pending 단계, 그 외에는 본인이 담당인 단계.
        `step_id` 를 주면 같은 조건에 그 단계 id 를 더해 찾는다.
        """
        max_round = self._max_round(document)
        qs = ApprovalStep.objects.filter(
            document=document, agent='SA', action='pending', round=max_round
        )
        if step_id is not None:
            qs = qs.filter(id=step_id)
        if getattr(user, 'role', '') == 'MASTER':
            return qs.first()
        caller_loginid = getattr(user, 'loginid', '')
        if not caller_loginid:
            return None
        return qs.filter(assignee__loginid=caller_loginid).first()

    def _all_pl_approved(self, document, round_no):
        """해당 회차의 PL 단계 전원이 approved 인지(다중 PL 전원 합의 판정)."""
        pl_steps = list(ApprovalStep.objects.filter(
            document=document, agent='PL', round=round_no
        ))
        return len(pl_steps) > 0 and all(s.action == 'approved' for s in pl_steps)

    def _all_sales_agreers_approved(self, document, round_no):
        """해당 회차의 SA(영업/기술지원 합의자) 전원이 approved 인지.

        지정하지 않은 의뢰서는 SA 단계 자체가 없고, 그때는 통과로 본다
        ('해당없음' — 합의를 기다릴 대상이 없다).
        """
        sa_steps = list(ApprovalStep.objects.filter(
            document=document, agent='SA', round=round_no
        ))
        return all(s.action == 'approved' for s in sa_steps)

    # claude 수정 (2026-12-01): docstring 의 'MAP 삭제' 경로 설명을 현재 구역 구성(P·J·O → R)에 맞춤
    def _pl_stage_complete(self, document, round_no):
        """PL 검토 단계가 끝났는가 — 지정 PL 전원 **AND** 영업/기술지원 합의자 전원 합의.

        둘은 병렬이라 어느 쪽이 먼저 끝나도 상관없고, 마지막 한 명이 합의한 시점에
        다음 구역(일반·Only MAP 은 R ∥ RS, 'MAP 삭제' 는 P·J·O 병렬, 'ADI CD 변경' 은 P·J 병렬)이 열린다.
        """
        return (self._all_pl_approved(document, round_no)
                and self._all_sales_agreers_approved(document, round_no))

    def _get_post_approver_users(self, document):
        """후결자(RA) User 목록 = 고정 1명(settings.POST_APPROVER_LOGINID)
        + C가문(only_prodc=YES) 추가 후결자(detail.post_approvers). loginid 중복 제거.

        반려 메일 수신자 산출(`mailer._remaining_stage_emails`)도 같은 규칙을 써야 하므로
        구현은 `mailer.post_approver_users` 에 두고 여기서는 위임한다."""
        return mailer.post_approver_users(document)

    def _stage_reviewers_complete(self, document, agent, round_no):
        """P/Q/E 단계가 담당자 + 지정된 검토자(PV/QV/EV) 합의로 끝났는지 여부.

        P/PV·Q/QV·E/EV 모두 **AND** — 지정된 검토자 전원이 합의해야 완료다(2026-08 변경 전에는
        EV만 OR 로 1명 합의 시 완료 처리하고 나머지를 자동 'skip' 했으나, 지정한 검토자
        전원의 확인이 필요하다는 요구사항에 맞춰 P/PV와 동일한 규칙으로 통일했다).

        검토자가 하나도 지정되지 않았으면 담당자 합의만으로 완료(하위호환).
        ⚠️ 이 가드를 빼면 안 된다 — 검토자 없이 E 합의를 마친 레거시 문서에는
        검토자를 지정할 경로가 없어, all() 이 False 를 돌려주면 영구 잠긴다.
        """
        main_step = ApprovalStep.objects.filter(document=document, agent=agent, round=round_no).first()
        if not main_step or main_step.action != 'approved':
            return False
        review_agent = self._REVIEW_AGENT_OF.get(agent)
        reviewer_steps = list(ApprovalStep.objects.filter(
            document=document, agent=review_agent, round=round_no
        ))
        if not reviewer_steps:
            return True
        return all(s.action == 'approved' for s in reviewer_steps)

    # claude 수정 (2026-12-28): XXXXXX '정규' 매칭 차단·확정 시점 판정용
    def _finishes_p_stage(self, document, step, new_reviewers):
        """이 합의로 P 단계(담당자 + 지정된 검토자 전원)가 끝나는가 — 합의를 저장하기 전에 부른다."""
        if step.agent not in ('P', 'PV') or new_reviewers:
            return False
        return not ApprovalStep.objects.filter(
            document=document, agent='PV', round=step.round,
        ).exclude(pk=step.pk).exclude(action='approved').exists()

    # claude 수정 (2026-12-28): Q 단계 신설 — P 단계(P→PV)가 끝나면 이어서 Q(→QV)를 진행한다
    def _create_q_stage(self, document, round_no):
        """P 단계가 끝난 합의에서 Q 단계를 만든다. 이미 있으면 None(메일 발송은 호출부).

        Q 는 완료 기한이 없다(사용자 결정) — due_date 를 비워 두므로 최종 완료예정일 계산에도 들어가지 않는다.
        """
        if ApprovalStep.objects.filter(document=document, agent='Q', round=round_no).exists():
            return None
        return ApprovalStep.objects.create(
            document=document, agent='Q', action='pending', is_parallel=True, round=round_no,
        )

    def _q_stage_complete(self, document, round_no):
        """Q 단계(담당자 + 지정된 검토자 QV 전원)가 끝났는가.

        Q 도입 전에 P 단계가 끝난 회차(`RequestDocument.is_q_skipped`)는 Q 가 없으므로 끝난 것으로 본다.
        """
        return document.is_q_skipped(round_no) or self._stage_reviewers_complete(document, 'Q', round_no)

    def _is_r_zone_complete(self, document, round_no):
        """2구역(R 단계)이 해당 회차에서 완료됐는지 여부 — R 담당자 합의 + RV(지정됐으면) 합의.

        R 은 `_REVIEW_AGENT_OF`에 없어(RV는 R과 별도 agent) `_stage_reviewers_complete`를
        그대로 쓸 수 없다 — 그 함수는 review_agent 가 없으면 검토자 확인 없이 바로 True를
        돌려주므로, RV 가 지정된 경우까지 정확히 판정하려면 이 전용 헬퍼가 필요하다.
        """
        r_step = ApprovalStep.objects.filter(document=document, agent='R', round=round_no).first()
        if not r_step or r_step.action != 'approved':
            return False
        rv_step = ApprovalStep.objects.filter(document=document, agent='RV', round=round_no).first()
        if rv_step and rv_step.action != 'approved':
            return False
        # claude 수정 (2026-11-13): System R(RS)이 있는 회차는 RS 합의까지 끝나야 2구역 완료다.
        # RS 가 없는 회차(MAP 삭제·System R 도입 전에 R 이 생성된 문서)는 지금까지처럼 R(+RV)만 본다.
        rs_step = ApprovalStep.objects.filter(document=document, agent='RS', round=round_no).first()
        return (not rs_step) or rs_step.action == 'approved'

    # claude 수정 (2026-11-13): 2구역(R·RV·RS) 완료 시에만 병렬 단계로 전환 — approve_step 과 System R 판정(system_r.py)이 함께 쓴다
    def _advance_if_r_zone_complete(self, document, step, round_no):
        """일반·Only MAP 경로에서 2구역이 모두 합의됐으면 병렬 단계(3구역)를 열고 새 status 를 반환한다.

        아직 R(+RV) 또는 System R(RS) 중 남은 쪽이 있으면 'under_review' 를 반환한다(단계 생성 없음).
        `step` 은 방금 합의된 2구역 단계 — 3구역 기한 기준일(acted_at)로 쓴다.
        """
        if not self._is_r_zone_complete(document, round_no):
            return 'under_review'
        return self._advance_to_parallel(document, step, round_no)

    def _notify_after_p_review(self, document, round_no):
        """P 단계가 담당자+검토자(PV) 전원 합의로 완료된 시점에 완료 통보를 보낸다.

        아직 검토자 합의가 남아 있으면 아무 것도 하지 않는다(통보는 완료 시점에 1회만).

        (2026-08) 예전에는 이 시점에 J 단계를 생성했다. J 가 R 합의 시점의 병렬 단계로
        분리되면서 생성 책임은 `_advance_to_parallel` 로 옮겼고, 여기에는 통보만 남았다.
        """
        if not self._stage_reviewers_complete(document, 'P', round_no):
            return
        mailer.enqueue_notify_p_completed(document)

    def _create_map_delete_edit_parallel(self, document, round_no):
        """'MAP 삭제': PL 합의 직후 2구역(P·J·O)을 병렬로 생성한다(Q 는 P 가 끝날 때 `_create_q_stage`).

        기존 일반 경로와 다른 점 — 기존 코드는 건드리지 않고 이 분기만 새로 탄다.
        - R 은 이 시점에 만들지 않는다 — 2구역(P→Q·J·O) 전원 합의 후에만 3구역으로 열린다
          (`_create_map_delete_edit_r_stage` 참고).
        - J 가 P 완료를 기다리지 않고 처음부터 존재한다.
        - E(MASK)와 후결자(RA)는 만들지 않는다 — 고정 후결자도 붙지 않는 유일한 경로다.
        검토자(PV)는 기존과 동일하게 담당자가 지정하며, 단계 완료 판정도 그대로 쓴다.
        """
        from .utils import calculate_business_due_date
        import datetime
        if ApprovalStep.objects.filter(
            document=document, agent__in=('P', 'J', 'O'), round=round_no
        ).exists():
            return  # 동시 합의 중복 생성 방지
        due = calculate_business_due_date(datetime.date.today(), 6)
        # claude 수정 (2026-11-04): O 재합의 생략(Case U) 회차는 O step·도착 메일을 만들지 않는다
        agents = ('P', 'J') if self._should_skip_o_stage(document, round_no) else ('P', 'J', 'O')
        for agent in agents:
            created = ApprovalStep.objects.create(
                document=document, agent=agent, action='pending',
                is_parallel=True, round=round_no, due_date=due,
            )
            mailer.enqueue_stage_arrival(document, agent, created)
        # 이 경로는 J 가 처음부터 존재한다 — 일반 경로와 같은 시점에 검토 항목을 채운다.
        review_items_sync.fill_from_master(document)
        # (2026-08) TE_J 참고 통보(notify_p_arrival)는 폐지했다 — 이 경로는 J 가 처음부터
        # 병렬이라 TE_J 가 위 stage_arrival(J) 결재 요청 메일을 이미 받는다(일반 경로와 동일).

    def _map_delete_edit_zone2_complete(self, document, round_no):
        """'MAP 삭제' 2구역(P→Q·J·O) 전원 합의 여부 — 3구역(R) 생성 조건.

        P·Q는 담당자 + 지정된 검토자(PV·QV) 전원 합의, J·O는 검토자 없이 담당자 1인 합의로
        완료된다(_stage_reviewers_complete 와 동일 규칙).
        O 재합의가 생략된 회차(Case U)는 O step 이 없으므로 O 를 완료로 본다.
        """
        # claude 수정 (2026-11-04): O 재합의 생략 회차는 O 없이도 2구역 완료로 판정
        o_skipped = document.is_o_skipped(round_no)
        for agent in ('P', 'J', 'O'):
            main = ApprovalStep.objects.select_for_update().filter(
                document=document, agent=agent, round=round_no,
            ).first()
            if agent == 'O' and not main and o_skipped:
                continue
            if not main or main.action != 'approved':
                return False
            if agent == 'P' and not self._stage_reviewers_complete(document, 'P', round_no):
                return False
        # claude 수정 (2026-12-28): P 다음의 Q 까지 끝나야 2구역 완료
        return self._q_stage_complete(document, round_no)

    def _create_map_delete_edit_r_stage(self, document, round_no):
        """'MAP 삭제' 3구역: 2구역(P→Q·J·O) 전원 합의 후 R을 마지막 단계로 연다.

        R은 더 이상 2구역 병렬 구성원이 아니라, 2구역 완료 후에만 열리는 단독 관문이다.
        검토자(RV)는 기존과 동일하게 R 담당자가 지정하며, 최종 승인 판정은
        `_is_r_zone_complete`(R 담당자 + RV 전원 합의)를 그대로 쓴다.
        """
        from .utils import calculate_business_due_date
        import datetime
        if ApprovalStep.objects.filter(document=document, agent='R', round=round_no).exists():
            return  # 동시 합의 중복 생성 방지
        due = calculate_business_due_date(datetime.date.today(), 6)
        r_step = ApprovalStep.objects.create(
            document=document, agent='R', action='pending', round=round_no, due_date=due,
        )
        mailer.enqueue_stage_arrival(document, 'R', r_step)

    def _create_adi_cd_parallel(self, document, round_no):
        """'ADI CD 변경': PL 합의 직후 R·O 없이 P·J 만 병렬로 생성한다.

        MAP 정보·O-layer 를 아예 작성하지 않으므로 R(MAP 담당자)·O 가 검토할 대상이 없다.
        E(MASK)·후결자(RA)도 만들지 않는다(Jayer 가 비어 있어 판정 키워드가 없고,
        other_purpose 가 비어 있어 후결자 조건도 성립하지 않는다 — has_ppid_plel/
        requires_post_approver 가 자연히 False 를 반환하므로 별도 예외 처리는 필요 없다).
        """
        from .utils import calculate_business_due_date
        import datetime
        if ApprovalStep.objects.filter(
            document=document, agent__in=('P', 'J'), round=round_no
        ).exists():
            return  # 동시 합의 중복 생성 방지
        due = calculate_business_due_date(datetime.date.today(), 6)
        for agent in ('P', 'J'):
            created = ApprovalStep.objects.create(
                document=document, agent=agent, action='pending',
                is_parallel=True, round=round_no, due_date=due,
            )
            mailer.enqueue_stage_arrival(document, agent, created)
        # 이 경로는 J 가 처음부터 존재한다 — 일반 경로와 같은 시점에 검토 항목을 채운다.
        review_items_sync.fill_from_master(document)

    def _adi_cd_all_approved(self, document, round_no):
        """'ADI CD 변경' 최종 승인 판정 — P·Q·J 단계가 모두 완료됐는가.

        P 는 담당자 + 지정된 검토자(PV) 전원 합의로 완료된다(검토자가 없으면 담당자
        합의만으로 완료 — _stage_reviewers_complete 와 동일 규칙). J 는 담당자 합의만 본다
        (일반 경로에서도 J 에는 검토자 개념이 없다).
        """
        for agent in ('P', 'J'):
            main = ApprovalStep.objects.select_for_update().filter(
                document=document, agent=agent, round=round_no,
            ).first()
            if not main or main.action != 'approved':
                return False
            if agent == 'P' and not self._stage_reviewers_complete(document, agent, round_no):
                return False
        # claude 수정 (2026-12-28): P 다음의 Q 까지 끝나야 최종 승인
        return self._q_stage_complete(document, round_no)

    def _advance_to_parallel(self, document, step, round_no):
        """R단계(담당자[→검토자]) 완료 후 병렬 단계 생성 → 반환할 새 status.

        - Only MAP: P/J/O/E 없이 후결자(R 후결자 RA·제품 후결자 PA)만 생성(후결자 전원 합의 시 최종 승인).
          후결자가 하나도 없으면 approve_step 이 미리 400 으로 막는다(B-04) — 여기까지 오면 예외로 롤백한다.
        - 일반: P(4영업일)·J(6영업일 병렬)·O(6영업일 병렬)·[E(plel 시 6영업일 병렬)]
          + 후결자(RA·PA, 6영업일 병렬) 생성.

        (2026-08) J 는 예전에 P 완료 후 생성되는 순차 단계였다. 이제 P 와 무관한 병렬 단계로
        분리돼 여기서 함께 생성되며, 기한도 P(4영업일)가 아니라 O/E 와 같은 6영업일이다.
        """
        from .utils import calculate_business_due_date
        import datetime
        base_date = step.acted_at.date() if step.acted_at else datetime.date.today()
        ra_due = calculate_business_due_date(base_date, 6)
        post_users = self._get_post_approver_users(document)
        # claude 수정 (2026-12-07): 3구역이 열리는 이 시점의 MapName.AAA5 를 공정 탭 '적용된 Map Option' 으로 회차별 1회 기록한다
        applied_map_option.capture_snapshot(document, round_no)

        # claude 수정 (2026-10-27): 후결자 0명 Only MAP 을 즉시 승인하던 분기를 예외로 바꿈(B-04, 후결자 필수)
        if document.is_only_map():
            if not post_users:
                raise ImproperlyConfigured(f'Only MAP 문서 {document.pk} 에 후결자가 없습니다(POST_APPROVER_LOGINID 확인).')
        else:
            p_due = calculate_business_due_date(base_date, 4)
            o_due = calculate_business_due_date(base_date, 6)
            # claude 수정 (2026-12-17): O 표가 0행·전부 키워드 행이어도 O 를 만든다 — O 는 재합의 생략(Case U)만 본다(사용자 결정)
            skip_o = self._should_skip_o_stage(document, round_no)
            p_step = ApprovalStep.objects.create(
                document=document, agent='P', action='pending', round=round_no, due_date=p_due,
            )
            mailer.enqueue_stage_arrival(document, 'P', p_step)
            # claude 수정 (2026-11-04): O 재합의 생략(Case U) 회차는 O step·도착 메일을 만들지 않는다
            if not skip_o:
                o_step = ApprovalStep.objects.create(
                    document=document, agent='O', action='pending', is_parallel=True, round=round_no, due_date=o_due,
                )
                mailer.enqueue_stage_arrival(document, 'O', o_step)
            # 기타 목적이 'Overlay 변경' 하나뿐이면 J 단계 자체를 만들지 않는다(경로에서 제외).
            # claude 수정 (2026-11-16): J 표가 전부 '자동 미진행' 키워드 행이거나 0행(마스터도 0건)이어도 만들지 않는다
            if not document.skip_j_stage() and not self._should_skip_layer_stage(document, 'J'):
                j_step = ApprovalStep.objects.create(
                    document=document, agent='J', action='pending', is_parallel=True, round=round_no, due_date=o_due,
                )
                mailer.enqueue_stage_arrival(document, 'J', j_step)
                # 검토 항목은 J 단계가 열리는 이 시점에 마스터 최신본으로 채운다(review_items.py §1).
                # J 가 없는 문서는 다룰 단계가 없으므로 채우지 않는다.
                review_items_sync.fill_from_master(document)
            # E(MASK)는 판정 키워드(plel)가 있는 의뢰서에만 생성한다 — 키워드가 아예 없으면
            # Validation System 판정이 '해당없음'이라 MASK 가 검증할 대상 자체가 없다.
            if document.has_ppid_plel():
                e_step = ApprovalStep.objects.create(
                    document=document, agent='E', action='pending', is_parallel=True, round=round_no, due_date=o_due,
                )
                mailer.enqueue_stage_arrival(document, 'E', e_step)

        # claude 수정 (2026-12-01): 후결자 분리 — 고정 후결자는 RA(R 후결자), 작성자가 지정한 후결자는 PA(제품 후결자)로 만든다
        # 후결자 병렬 생성 — 각자에게 개별 메일 발송
        # (R 후결자는 "[후결 요청]", 제품 후결자는 다른 단계와 동일한 형식 — mailer 에서 자동 분기).
        for u in post_users:
            pa_agent = mailer.post_approver_agent(u)
            pa_step = ApprovalStep.objects.create(
                document=document, agent=pa_agent, action='pending', is_parallel=True,
                round=round_no, due_date=ra_due,
                assignee=u, assignee_name=(u.username or u.loginid),
            )
            mailer.enqueue_stage_arrival(document, pa_agent, pa_step, recipient_name=pa_step.assignee_name)
        return 'under_review'

    def _resolve_designated_pls(self, request, document):
        """요청에서 지정 PL 목록을 파싱·검증해 (User 리스트, error) 를 반환한다.

        다중 지정(`designated_pl_loginids` 배열)을 우선하고, 없으면 단일
        (`designated_pl_loginid`) 을 1개 배열로 호환 처리한다. 각 대상은
        **문서와 같은 지역의 제품 담당자 역할**(`document.pl_role()` — 국내 의뢰서는 'PL',
        해외 의뢰서는 'PL_GL')이어야 하고 본인은 지정할 수 없다.
        error 가 None 이 아니면 실패.

        지역을 섞지 않는 이유: 해외 의뢰서의 지정 PL 이 국내 담당자면 그 사람은 문서를
        볼 수 있어도(단방향 격리) 반대로 국내 의뢰서의 지정 PL 이 해외 담당자면 **자기가
        결재해야 하는 문서를 조회조차 못 하는** 상태가 된다.
        """
        loginids = request.data.get('designated_pl_loginids')
        if not isinstance(loginids, list):
            single = str(request.data.get('designated_pl_loginid', '') or '').strip()
            loginids = [single] if single else []
        # 공백 제거 + 중복 제거(순서 보존)
        cleaned = []
        for lid in loginids:
            lid = str(lid or '').strip()
            if lid and lid not in cleaned:
                cleaned.append(lid)
        if not cleaned:
            return None, '동료 PL을 지정해주세요.'
        caller_loginid = getattr(request.user, 'loginid', '')
        pl_role = document.pl_role()
        pl_users = []
        for lid in cleaned:
            try:
                u = User.objects.get(loginid=lid, role=pl_role)
            except User.DoesNotExist:
                return None, f'유효하지 않은 PL 사용자입니다: {lid}'
            if caller_loginid and lid == caller_loginid:
                return None, '본인을 지정할 수 없습니다.'
            pl_users.append(u)
        return pl_users, None

    # claude 수정 (2026-12-01): docstring·주석의 'MAP 삭제' 경로 설명을 현재 구역 구성(P·J·O → R)에 맞춤
    def _open_stage_after_pl(self, document, round_no, step=None):
        """PL 검토 단계 완료 후 다음 단계를 연다 — 일반 경로는 R ∥ RS, 'MAP 삭제' 는 P·J·O 병렬
        (전원 합의 후 R 이 3구역으로 열린다), 'ADI CD 변경' 은 R·O 없이 P·J 만 병렬.

        `step`은 방금 마지막으로 합의된 PL/SA step — 2구역(R)을 생략하는 회차(아래
        `r_skip_round` 참고)에서 3구역 병렬 단계의 기한 기준일(= PL 전원 합의 시각)로 쓴다.
        """
        # 'MAP 삭제' 은 2구역(P·J·O)을 병렬로 만든다 — R 은 (P 다음의 Q 까지) 모두 합의한 뒤 3구역으로 따로 열린다.
        if document.is_map_delete_edit():
            self._create_map_delete_edit_parallel(document, round_no)
            return
        # 'ADI CD 변경' 은 MAP 정보·O-layer 를 작성하지 않으므로 R·O 없이 P·J 만 연다.
        if document.is_adi_cd_change():
            self._create_adi_cd_parallel(document, round_no)
            return
        # (2026-09) resubmit() 이 조건 성립 시 표시해 둔 회차라면 R을 만들지 않고
        # 곧바로 3구역을 연다 — _should_skip_r_stage 참고. 1회용 플래그라 바로 소진한다.
        # claude 수정 (2026-10-19): 'Overlay만 변경' 단독(skip_r_stage)도 R 없이 곧바로 3구역을 연다
        skip_r_round = document.r_skip_round == round_no
        if skip_r_round:
            document.r_skip_round = None
            document.save(update_fields=['r_skip_round'])
        if skip_r_round or document.skip_r_stage():
            self._advance_to_parallel(document, step, round_no)
            return
        # R 생성(중복 방지: 이미 있으면 재생성하지 않음)
        if not ApprovalStep.objects.filter(document=document, agent='R', round=round_no).exists():
            r_step = ApprovalStep.objects.create(
                document=document, agent='R', action='pending', round=round_no,
            )
            mailer.enqueue_stage_arrival(document, 'R', r_step)
        # claude 수정 (2026-11-13): R 과 병렬로 System R(RS) 생성 — 담당자 없음·도착 메일 없음.
        # MAP 이름 동기화마다 system_r.judge_pending() 이 MAP 정보를 검증해 합의/반려한다.
        if not ApprovalStep.objects.filter(document=document, agent='RS', round=round_no).exists():
            ApprovalStep.objects.create(
                document=document, agent='RS', action='pending', is_parallel=True, round=round_no,
            )

    def _advance_after_pl(self, document, step, comment, user=None):
        """PL 검토 단계(PL·SA) 합의 처리 공용: 본인 단계 approved 후 단계 완료 시 다음 단계 생성.

        다중 PL 전원 합의와 병렬 합의자(SA)를 함께 지원한다. 문서 행 락으로 동시 합의 시
        R 중복/누락을 방지한다. 단계가 완료되면 다음 단계 생성 후 True,
        아직 대기자가 있으면 False 를 반환한다.
        """
        with transaction.atomic():
            RequestDocument.objects.select_for_update().get(pk=document.pk)
            step.action = 'approved'
            step.acted_at = timezone.now()
            step.comment = comment
            # claude 수정 (2026-11-12): 실제 처리자 기록(PL·SA 합의, 수정 후 상신)
            if user is not None:
                self._record_actor(step, user)
            step.save()

            if self._pl_stage_complete(document, step.round):
                self._open_stage_after_pl(document, step.round, step)
                return True

            # 아직 미합의 PL·합의자가 남았으면 문서 상태는 그대로 둔다. (호출부가 under_review 인
            # 문서만 넘겨주므로 여기서 status 를 덮어쓸 필요가 없다. 예전엔 무조건
            # under_review 를 저장해, 다른 PL 이 반려해 rejected 가 된 문서를 되살렸다.)
            return False

    @action(detail=True, methods=['post'], url_path='peer-approve')
    def peer_approve(self, request, pk=None):
        """지정 PL 합의: 본인 PL 단계 approved → 전원 합의 시 R 단계 생성(다중 PL)"""
        document = self.get_object()
        blocked = self._blocked_progress_response(document)
        if blocked:
            return blocked
        # claude 수정 (2026-11-11): step_id 로 대신 처리할 단계 지정(MASTER 팀 선택)
        step_id, err = self._step_id_param(request)
        if err:
            return err
        step = self._get_caller_pl_step(document, request.user, step_id)
        if not step:
            return Response({'error': '대기 중인 본인 PL 검토 단계가 없습니다.'}, status=status.HTTP_400_BAD_REQUEST)

        comment = request.data.get('comment', '')
        all_done = self._advance_after_pl(document, step, comment, request.user)
        msg = ('전원 합의되어 R 단계로 진행합니다.' if all_done
               else '합의되었습니다. 다른 지정 PL의 합의를 기다립니다.')
        return Response({'message': msg, 'status': 'under_review'})

    @action(detail=True, methods=['post'], url_path='peer-reject')
    def peer_reject(self, request, pk=None):
        """지정 PL 반려: 본인 PL 단계 rejected → 문서 즉시 반려(다중 PL 중 1명이라도 반려 시)"""
        document = self.get_object()
        blocked = self._blocked_progress_response(document)
        if blocked:
            return blocked
        # claude 수정 (2026-11-11): step_id 로 대신 처리할 단계 지정(MASTER 팀 선택)
        step_id, err = self._step_id_param(request)
        if err:
            return err
        step = self._get_caller_pl_step(document, request.user, step_id)
        if not step:
            return Response({'error': '대기 중인 본인 PL 검토 단계가 없습니다.'}, status=status.HTTP_400_BAD_REQUEST)

        comment = request.data.get('comment', '')
        with transaction.atomic():
            step.action = 'rejected'
            step.acted_at = timezone.now()
            step.comment = comment
            # claude 수정 (2026-11-12): 실제 처리자 기록
            self._record_actor(step, request.user)
            step.save()

            document.status = 'rejected'
            document.save()
            # 지정 PL 반려도 동일하게 이력 조회 '반려' 탭에 적재한다.
            rejection_snapshots.create_from_reject(document, step, request.user)
            mailer.enqueue_rejected(document)

        return Response({'message': '반려되었습니다.', 'status': 'rejected'})

    @action(detail=True, methods=['post'], url_path='sales-agree')
    def sales_agree(self, request, pk=None):
        """영업/기술지원 합의자 합의: 본인 SA 단계 approved → PL 과 함께 전원 합의 시 다음 단계 생성"""
        document = self.get_object()
        blocked = self._blocked_progress_response(document)
        if blocked:
            return blocked
        # claude 수정 (2026-11-11): step_id 로 대신 처리할 단계 지정(MASTER 팀 선택)
        step_id, err = self._step_id_param(request)
        if err:
            return err
        step = self._get_caller_sales_agreer_step(document, request.user, step_id)
        if not step:
            return Response({'error': '대기 중인 본인 합의 단계가 없습니다.'}, status=status.HTTP_400_BAD_REQUEST)

        comment = request.data.get('comment', '')
        all_done = self._advance_after_pl(document, step, comment, request.user)
        msg = ('전원 합의되어 다음 단계로 진행합니다.' if all_done
               else '합의되었습니다. 남은 지정 PL·합의자의 합의를 기다립니다.')
        return Response({'message': msg, 'status': 'under_review'})

    @action(detail=True, methods=['post'], url_path='sales-reject')
    def sales_reject(self, request, pk=None):
        """영업/기술지원 합의자 반려: 본인 SA 단계 rejected → 문서 즉시 반려(PL 반려와 동일)"""
        document = self.get_object()
        blocked = self._blocked_progress_response(document)
        if blocked:
            return blocked
        # claude 수정 (2026-11-11): step_id 로 대신 처리할 단계 지정(MASTER 팀 선택)
        step_id, err = self._step_id_param(request)
        if err:
            return err
        step = self._get_caller_sales_agreer_step(document, request.user, step_id)
        if not step:
            return Response({'error': '대기 중인 본인 합의 단계가 없습니다.'}, status=status.HTTP_400_BAD_REQUEST)

        comment = request.data.get('comment', '')
        with transaction.atomic():
            step.action = 'rejected'
            step.acted_at = timezone.now()
            step.comment = comment
            # claude 수정 (2026-11-12): 실제 처리자 기록
            self._record_actor(step, request.user)
            step.save()

            document.status = 'rejected'
            document.save()
            rejection_snapshots.create_from_reject(document, step, request.user)
            mailer.enqueue_rejected(document)

        return Response({'message': '반려되었습니다.', 'status': 'rejected'})

    @action(detail=True, methods=['post'], url_path='peer-submit')
    def peer_submit(self, request, pk=None):
        """지정 PL 수정 후 상신: 문서는 이미 update됨. 본인 PL 단계 approved(태그) → 전원 합의 시 R 생성"""
        document = self.get_object()
        blocked = self._blocked_progress_response(document)
        if blocked:
            return blocked
        step = self._get_caller_pl_step(document, request.user)
        if not step:
            return Response({'error': '대기 중인 본인 PL 검토 단계가 없습니다.'}, status=status.HTTP_400_BAD_REQUEST)

        comment = request.data.get('comment', '')
        tagged = f'[수정 후 상신] {comment}'.strip()
        all_done = self._advance_after_pl(document, step, tagged, request.user)
        # _advance_after_pl 성공 후에만 배지를 초기화한다 — 내부 atomic 블록에서 예외가 나면
        # 여기까지 오지 않으므로 "배지만 초기화되고 결재는 실패"하는 상태가 생기지 않는다.
        layer_drift.reset_document_drift(document)
        msg = ('수정 후 상신되었습니다. 전원 합의되어 R 단계로 진행합니다.' if all_done
               else '수정 후 상신되었습니다. 다른 지정 PL의 합의를 기다립니다.')
        return Response({'message': msg, 'status': 'under_review'})

    # ---- 결재 경로 변경(change-route) — 요청 본문 키 / 지정 항목 이름 ----
    ROUTE_KEY_PL = 'designated_pl_loginids'
    ROUTE_KEY_SA = 'sales_agreer_loginids'
    ROUTE_KEY_SA_NONE_REASON = 'sales_agreer_none_reason'
    ROUTE_KEY_RA = 'post_approver_loginids'
    ROUTE_KEY_NOTIFIERS = 'notifiers'
    ROUTE_LABEL_PL = '검토자(PL)'
    ROUTE_LABEL_SA = '영업/기술지원 합의자'
    # claude 수정 (2026-12-01): 후결자 분리 — 결재 경로 변경의 후결자 항목은 제품 후결자(PA)다
    ROUTE_LABEL_RA = '제품 후결자'

    @staticmethod
    def _clean_loginid_list(raw):
        """요청의 loginid 배열을 공백·중복 제거(순서 보존)해 돌려준다. 배열이 아니면 None."""
        if not isinstance(raw, list):
            return None
        cleaned = []
        for lid in raw:
            lid = str(lid or '').strip()
            if lid and lid not in cleaned:
                cleaned.append(lid)
        return cleaned

    @staticmethod
    def _plan_member_change(steps, desired, label):
        """한 지정 항목(PL/SA/RA)의 step 목록과 원하는 최종 loginid 목록을 비교해 변경 계획을 만든다.

        반환: (추가할 loginid 리스트, 제거할 step 리스트, error). 이미 합의(pending 이 아닌 상태)를
        마친 사람은 이력 보존을 위해 제외할 수 없어, 최종 목록에 없으면 error 다.
        """
        existing = {s.assignee.loginid: s for s in steps if s.assignee_id}
        for lid, s in existing.items():
            if s.action != 'pending' and lid not in desired:
                name = s.assignee_name or lid
                return None, None, f'이미 합의를 마친 {label}은(는) 제외할 수 없습니다: {name}'
        to_remove = [s for lid, s in existing.items() if s.action == 'pending' and lid not in desired]
        to_add = [lid for lid in desired if lid not in existing]
        return to_add, to_remove, None

    def _plan_route_stage_pl_sa(self, request, document, round_no):
        """PL·SA 변경 계획. (계획 dict, error) 를 반환한다. 변경 요청 키가 없으면 해당 항목은 계획에서 빠진다."""
        plan = {}
        pl_role = document.pl_role()
        caller_loginid = getattr(request.user, 'loginid', '')
        requester_loginid = document.requester.loginid if document.requester_id else ''
        for key, agent, label in ((self.ROUTE_KEY_PL, 'PL', self.ROUTE_LABEL_PL),
                                  (self.ROUTE_KEY_SA, 'SA', self.ROUTE_LABEL_SA)):
            if key not in request.data:
                continue
            desired = self._clean_loginid_list(request.data.get(key))
            if desired is None:
                return None, f'{label} 목록 형식이 올바르지 않습니다.'
            if agent == 'PL' and not desired:
                return None, f'{label}는 최소 1명을 지정해야 합니다.'
            steps = list(ApprovalStep.objects.filter(
                document=document, agent=agent, round=round_no
            ).select_related('assignee'))
            to_add, to_remove, err = self._plan_member_change(steps, desired, label)
            if err:
                return None, err
            # 새로 넣는 사람만 자격을 검증한다 — 지정 PL·SA 와 같은 규칙(문서와 같은 지역의 제품 담당자).
            users = {}
            for lid in to_add:
                try:
                    users[lid] = User.objects.get(loginid=lid, role=pl_role)
                except User.DoesNotExist:
                    return None, f'유효하지 않은 {label}입니다: {lid}'
                if agent == 'PL' and lid in (caller_loginid, requester_loginid):
                    return None, '본인을 지정할 수 없습니다.'
            names = {s.assignee.loginid: s.assignee_name for s in steps if s.assignee_id}
            names.update({lid: (u.username or lid) for lid, u in users.items()})
            plan[agent] = {
                'desired': desired, 'steps': steps, 'add': [users[lid] for lid in to_add],
                'remove': to_remove, 'names': names, 'label': label,
            }
        return plan, None

    # claude 수정 (2026-12-01): 후결자 분리 — 변경 대상은 제품 후결자(PA) 단계, 후결 단계 존재·총원은 RA+PA 로 판정
    def _plan_route_post_approvers(self, request, document, round_no):
        """제품 후결자(PA) 변경 계획. (계획 dict 또는 None, error). 후결자 단계(RA·PA)가 아직 없으면
        (R 합의 전) detail.post_approvers 만 바꾸는 'detail_only' 계획이다."""
        if self.ROUTE_KEY_RA not in request.data:
            return None, None
        if document.is_map_delete_edit() or document.is_adi_cd_change():
            return None, '이 문서 유형은 후결자 단계가 없어 변경할 수 없습니다.'
        desired = self._clean_loginid_list(request.data.get(self.ROUTE_KEY_RA))
        if desired is None:
            return None, f'{self.ROUTE_LABEL_RA} 목록 형식이 올바르지 않습니다.'
        fixed_lid = (getattr(settings, 'POST_APPROVER_LOGINID', '') or '').strip()
        if fixed_lid in desired:
            return None, 'R 후결자(고정)와 중복 지정할 수 없습니다.'
        if document.requires_post_approver() and not desired:
            return None, 'C가문 제품·연구소 제품은 제품 후결자를 최소 1명 지정해야 합니다.'

        all_ra = list(ApprovalStep.objects.filter(
            document=document, agent__in=('RA', 'PA'), round=round_no
        ).select_related('assignee'))
        steps = [s for s in all_ra if s.agent == 'PA']
        detail = document.get_detail().get('detail', {}) or {}
        detail_names = {str((p or {}).get('loginid', '') or '').strip(): (p or {}).get('name', '')
                        for p in (detail.get('post_approvers') or [])}
        if not all_ra:
            current = [lid for lid in detail_names if lid]
            users = {}
            for lid in desired:
                try:
                    users[lid] = User.objects.get(loginid=lid)
                except User.DoesNotExist:
                    return None, f'유효하지 않은 사용자입니다: {lid}'
            return {
                'detail_only': True, 'desired': desired, 'changed': current != desired,
                'names': {lid: (u.username or lid) for lid, u in users.items()},
            }, None

        to_add, to_remove, err = self._plan_member_change(steps, desired, self.ROUTE_LABEL_RA)
        if err:
            return None, err
        users = {}
        for lid in to_add:
            try:
                users[lid] = User.objects.get(loginid=lid)
            except User.DoesNotExist:
                return None, f'유효하지 않은 사용자입니다: {lid}'
        # Only MAP 은 후결자(고정 포함)가 유일한 종단 경로라 총원이 0이 되면 영영 승인될 수 없다.
        if document.is_only_map() and len(all_ra) - len(to_remove) + len(to_add) == 0:
            return None, 'Only MAP 의뢰서는 최종 승인 경로인 후결자를 최소 1명 유지해야 합니다.'
        ra_due = None
        if to_add:
            ra_due = self._post_approver_due_date(document, round_no)
            if ra_due is None:
                return None, 'R 합의 이후에만 후결자를 추가할 수 있습니다.'
        names = {s.assignee.loginid: s.assignee_name for s in steps if s.assignee_id}
        names.update({lid: (u.username or lid) for lid, u in users.items()})
        return {
            'detail_only': False, 'desired': desired, 'add': [users[lid] for lid in to_add],
            'remove': to_remove, 'names': names, 'due_date': ra_due,
            'changed': bool(to_add or to_remove) or [lid for lid in detail_names if lid] != desired,
        }, None

    # claude 수정 (2026-12-01): 후결자 분리 — 같은 회차 후결자 기한은 RA·PA 어느 쪽이든 맞춘다
    def _post_approver_due_date(self, document, round_no):
        """새 제품 후결자의 기한: 같은 회차의 기존 후결자(RA·PA) 기한에 맞추고, 없으면 R 합의일 기준 6영업일. 못 구하면 None."""
        sibling_ra = ApprovalStep.objects.filter(
            document=document, agent__in=('RA', 'PA'), round=round_no
        ).exclude(due_date__isnull=True).order_by('-id').first()
        if sibling_ra:
            return sibling_ra.due_date
        r_step = ApprovalStep.objects.filter(
            document=document, agent='R', round=round_no, action='approved'
        ).first()
        if not r_step or not r_step.acted_at:
            return None
        from .utils import calculate_business_due_date
        return calculate_business_due_date(r_step.acted_at.date(), 6)

    @action(detail=True, methods=['post'], url_path='change-route')
    @transaction.atomic
    def change_route(self, request, pk=None):
        """결재 경로 변경: 상신 때 지정한 사람(PL·영업/기술지원 합의자·후결자·통보처)을 진행 중에 수정한다.

        권한은 작성자 본인·공유 그룹 멤버(doc_permissions.acts_as_requester) 또는 MASTER. 요청 본문에 **실린 항목만**
        처리한다(`designated_pl_loginids` / `sales_agreer_loginids` / `post_approver_loginids` 는
        최종 loginid 배열, `notifiers` 는 `[{loginid, name}]`). 새 회차는 열지 않고 같은 회차 안에서
        **대기 중(pending)인 사람만** 추가·제거한다 — 이미 합의한 사람은 목록에서 빠지면 400.
        - PL·SA: PL 검토 단계(전원 합의 전)에서만 변경 가능. 변경 후 대기 중인 PL·SA 가 한 명도
          없으면(= 다음 단계를 열 트리거가 없어짐) 400. 추가된 사람에게 단계 도착 메일, 제외된
          사람에게 제외 안내 메일. 합의자가 필수인 문서(`requires_sales_agreer`)에서 SA 를 모두
          빼려면 `sales_agreer_none_reason`(미지정 사유)을 함께 보내야 하며(없으면 저장된 사유를
          쓴다), SA 변경 시 `detail.sales_agreer_none_reason`·`sales_agreer_none_reasons[회차]` 를
          상신 때와 같은 규칙으로 갱신한다.
        - 후결자: R 합의 전이면 detail.post_approvers 만 갱신(메일 없음), 이후면 RA 단계를 추가·제거
          (add/remove-post-approver 와 같은 최소 인원 가드·메일).
        - 통보처: detail.notifiers 만 갱신(메일 없음).
        검증은 전부 끝낸 뒤에만 DB 를 바꾼다(검증 실패 Response 는 롤백을 일으키지 않기 때문).
        """
        import json
        document = self.get_object()
        document = RequestDocument.objects.select_for_update().get(pk=document.pk)

        # claude 수정 (2026-10-27): 작성자 본인에 더해 공유 그룹 멤버도 변경 가능(acts_as_requester)
        if getattr(request.user, 'role', '') != 'MASTER' and not doc_permissions.acts_as_requester(request.user, document):
            return Response({'error': '권한이 없습니다.'}, status=status.HTTP_403_FORBIDDEN)
        blocked = self._blocked_progress_response(document)
        if blocked:
            return blocked

        round_no = self._max_round(document)
        plan, err = self._plan_route_stage_pl_sa(request, document, round_no)
        if err:
            return Response({'error': err}, status=status.HTTP_400_BAD_REQUEST)
        pa_plan, err = self._plan_route_post_approvers(request, document, round_no)
        if err:
            return Response({'error': err}, status=status.HTTP_400_BAD_REQUEST)

        # PL·SA: 변경이 있을 때만 단계 상태·진행 가능 여부를 본다.
        pl_sa_changed = any(p['add'] or p['remove'] for p in plan.values())
        if pl_sa_changed:
            if self._pl_stage_complete(document, round_no):
                return Response({'error': 'PL 검토 단계가 끝나 검토자·합의자는 변경할 수 없습니다.'},
                                status=status.HTTP_400_BAD_REQUEST)
            pending_after = 0
            for agent in ('PL', 'SA'):
                if agent in plan:
                    p = plan[agent]
                    kept = [s for s in p['steps'] if s.action == 'pending' and s not in p['remove']]
                    pending_after += len(kept) + len(p['add'])
                else:
                    pending_after += ApprovalStep.objects.filter(
                        document=document, agent=agent, round=round_no, action='pending'
                    ).count()
            if pending_after == 0:
                return Response({'error': '변경 후 대기 중인 검토자·합의자가 한 명도 없어 다음 단계로 진행할 수 없습니다. '
                                          '변경을 원하시면 1명 추가 후 삭제하시기 바랍니다.'},
                                status=status.HTTP_400_BAD_REQUEST)
        # 합의자 미지정 사유: 요청에 실린 값이 있으면 그 값, 없으면 저장된 detail 값을 쓴다.
        sa_none_reason = ''
        if 'SA' in plan:
            detail = document.get_detail().get('detail', {}) or {}
            if self.ROUTE_KEY_SA_NONE_REASON in request.data:
                sa_none_reason = str(request.data.get(self.ROUTE_KEY_SA_NONE_REASON) or '').strip()
            else:
                sa_none_reason = str(detail.get('sales_agreer_none_reason', '') or '').strip()
            if document.requires_sales_agreer() and not plan['SA']['desired'] and not sa_none_reason:
                return Response({'error': '예외 구역 값을 기본값과 다르게 지정한 의뢰서는 영업/기술지원 합의자를 '
                                          '1명 이상 지정하거나 지정하지 않는 사유를 입력해야 합니다.'},
                                status=status.HTTP_400_BAD_REQUEST)

        # 통보처
        notifiers = None
        if self.ROUTE_KEY_NOTIFIERS in request.data:
            raw = request.data.get(self.ROUTE_KEY_NOTIFIERS)
            if not isinstance(raw, list):
                return Response({'error': '통보처 목록 형식이 올바르지 않습니다.'}, status=status.HTTP_400_BAD_REQUEST)
            notifiers, seen = [], set()
            for n in raw:
                lid = str((n or {}).get('loginid', '') or '').strip() if isinstance(n, dict) else ''
                if lid and lid not in seen:
                    seen.add(lid)
                    notifiers.append({'loginid': lid, 'name': str(n.get('name', '') or '').strip() or lid})

        data = None
        try:
            data = json.loads(document.additional_notes or '{}')
        except (json.JSONDecodeError, TypeError):
            data = None
        old_detail = ((data or {}).get('detail') or {}) if isinstance(data, dict) else {}
        old_notifier_ids = [str((n or {}).get('loginid', '') or '').strip() for n in (old_detail.get('notifiers') or [])]
        notifiers_changed = notifiers is not None and [n['loginid'] for n in notifiers] != old_notifier_ids
        sa_changed = 'SA' in plan and bool(plan['SA']['add'] or plan['SA']['remove'])
        pa_changed = bool(pa_plan and pa_plan['changed'])

        if not (pl_sa_changed or pa_changed or notifiers_changed):
            return Response({'error': '변경된 내용이 없습니다.'}, status=status.HTTP_400_BAD_REQUEST)
        if (sa_changed or pa_changed or notifiers_changed) and not isinstance(data, dict):
            return Response({'error': '의뢰서 데이터를 읽을 수 없어 변경할 수 없습니다.'},
                            status=status.HTTP_400_BAD_REQUEST)

        # ---- 적용: 여기부터는 검증이 모두 끝났다 ----
        for agent, p in plan.items():
            for s in p['remove']:
                removed_mail = s.assignee.mail if s.assignee else ''
                removed_name = s.assignee_name
                s.delete()
                mailer.enqueue_route_member_removed(document, agent, removed_mail, removed_name)
            for u in p['add']:
                # 새로 추가된 PL 은 이 시점부터 검토를 시작하는 것이므로 시각을 기록한다
                # (예전 지정자 변경이 하던 동작 유지). SA 는 상신 시 생성과 같이 기록하지 않는다.
                step = ApprovalStep.objects.create(
                    document=document, agent=agent, action='pending', round=round_no,
                    is_parallel=(agent == 'SA'), assignee=u, assignee_name=(u.username or u.loginid),
                    review_started_at=timezone.now() if agent == 'PL' else None,
                )
                mailer.enqueue_stage_arrival(document, agent, step, recipient_name=step.assignee_name)

        if pa_plan and not pa_plan['detail_only']:
            for s in pa_plan['remove']:
                removed_mail = s.assignee.mail if s.assignee else ''
                removed_name = s.assignee_name
                s.delete()
                mailer.enqueue_post_approver_removed(document, removed_mail, removed_name)
            # claude 수정 (2026-12-01): 후결자 분리 — 결재 경로 변경으로 추가되는 후결자는 제품 후결자(PA)
            for u in pa_plan['add']:
                pa_step = ApprovalStep.objects.create(
                    document=document, agent='PA', action='pending', is_parallel=True,
                    round=round_no, due_date=pa_plan['due_date'], assignee=u, assignee_name=(u.username or u.loginid),
                )
                mailer.enqueue_stage_arrival(document, 'PA', pa_step, recipient_name=pa_step.assignee_name)

        update_fields = []
        if 'PL' in plan and (plan['PL']['add'] or plan['PL']['remove']):
            rep_step = ApprovalStep.objects.filter(
                document=document, agent='PL', round=round_no
            ).select_related('assignee').order_by('id').first()
            if rep_step and rep_step.assignee_id:
                document.designated_pl = rep_step.assignee
                document.designated_pl_name = rep_step.assignee_name
                update_fields += ['designated_pl', 'designated_pl_name']

        if sa_changed or pa_changed or notifiers_changed:
            detail = data.get('detail', {}) or {}
            if sa_changed:
                detail['sales_agreers'] = [
                    {'loginid': lid, 'name': plan['SA']['names'].get(lid, lid)} for lid in plan['SA']['desired']
                ]
                # 상신 때와 같은 규칙 — 합의자가 필수인데 0명일 때만 사유를 남기고, 그 외에는 비운다.
                detail['sales_agreer_none_reason'] = (
                    sa_none_reason if document.requires_sales_agreer() and not plan['SA']['desired'] else ''
                )
            if pa_changed:
                detail['post_approvers'] = [
                    {'loginid': lid, 'name': pa_plan['names'].get(lid, lid)} for lid in pa_plan['desired']
                ]
            if notifiers_changed:
                detail['notifiers'] = notifiers
            data['detail'] = detail
            document.additional_notes = json.dumps(data, ensure_ascii=False)
            update_fields.append('additional_notes')
        if update_fields:
            document.save(update_fields=update_fields)
        if sa_changed:
            # 회차별 기록은 detail 을 저장한 뒤, 실제로 남은 이번 회차 SA 단계 기준으로 맞춘다.
            self._record_sales_agreer_none_reason(
                document,
                list(ApprovalStep.objects.filter(document=document, agent='SA', round=round_no)),
                round_no,
            )

        return Response({
            'message': '결재 경로가 변경되었습니다.',
            'document': RequestDocumentSerializer(document, context={'request': request}).data,
        })

    # Validation System 대상/비대상 값 (프론트 constants.ts 의 VS_TARGET/VS_NONTARGET 과 동일)
    VALIDATION_SYSTEM_VALUES = ('YES', 'NO')
    # 저장값이 없는 레거시 문서를 상세보기가 '대상'으로 표시한다
    # (PagedDetailView.tsx 의 vsCurrent 폴백). 변경 여부 판정을 화면과 같은 기준으로
    # 맞추기 위한 값이므로, 프론트 폴백을 바꾸면 이 값도 함께 바꿔야 한다.
    VALIDATION_SYSTEM_LEGACY_DEFAULT = 'YES'

    def _get_validation_system(self, document):
        """detail.validation_system 현재값. 키가 없거나 파싱 실패면 None."""
        import json
        try:
            data = json.loads(document.additional_notes or '{}')
            return (data.get('detail') or {}).get('validation_system')
        except (json.JSONDecodeError, TypeError):
            return None

    def _set_validation_system(self, document, value, changed_by=None):
        """detail.validation_system 을 덮어쓴다. 저장했으면 True, 못 했으면 False.

        changed_by 가 주어지면 마지막 변경 주체/시각도 함께 남긴다 — 판정 주체가
        상신자 하나이므로, 그 유일한 공급원의 변경을 추적할 지점이 필요하다.
        validation_system_submitted(상신 시점 상신자 값)는 건드리지 않는다.
        파싱 실패를 조용히 삼키면 호출부가 '저장됐다'고 착각해 E 단계를 되감으므로
        (저장은 안 됐는데 MASK 재검토만 발생), 성공 여부를 반드시 돌려준다.
        """
        import json
        try:
            data = json.loads(document.additional_notes or '{}')
            detail = data.get('detail', {}) or {}
        except (json.JSONDecodeError, TypeError):
            return False
        detail['validation_system'] = value
        if changed_by is not None:
            detail['validation_system_changed_by'] = changed_by
            detail['validation_system_changed_at'] = timezone.now().isoformat()
        data['detail'] = detail
        document.additional_notes = json.dumps(data, ensure_ascii=False)
        document.save(update_fields=['additional_notes'])
        return True

    # Partial Shot 계측 필요 값 (프론트 Step3.tsx 의 'O'/'X' 토글과 동일)
    PARTIAL_SHOT_VALUES = ('O', 'X')

    def _get_partial_shot(self, document):
        """detail.partial_shot 현재값. 키가 없거나 파싱 실패면 None."""
        import json
        try:
            data = json.loads(document.additional_notes or '{}')
            return (data.get('detail') or {}).get('partial_shot')
        except (json.JSONDecodeError, TypeError):
            return None

    def _set_partial_shot(self, document, value, changed_by=None):
        """detail.partial_shot 을 덮어쓴다. 저장했으면 True, 못 했으면 False.

        `_set_validation_system`과 동일한 이유로 성공 여부를 반드시 돌려준다 —
        파싱 실패를 조용히 삼키면 호출부가 저장된 줄 착각한다.
        """
        import json
        try:
            data = json.loads(document.additional_notes or '{}')
            detail = data.get('detail', {}) or {}
        except (json.JSONDecodeError, TypeError):
            return False
        detail['partial_shot'] = value
        if changed_by is not None:
            detail['partial_shot_changed_by'] = changed_by
            detail['partial_shot_changed_at'] = timezone.now().isoformat()
        data['detail'] = detail
        document.additional_notes = json.dumps(data, ensure_ascii=False)
        document.save(update_fields=['additional_notes'])
        return True

    def _note_validation_system_change(self, document, round_no, previous, value, actor):
        """E 담당자가 이미 합의한 뒤 값이 바뀌면 그 사실을 E step comment 에 남긴다.

        되감지 않는다(2026-08-06 결정). EV 는 지정된 검토자 전원이 합의해야 단계가 끝나므로(AND),
        아직 합의하지 않은 검토자가 있다면 그 사람들이 바뀐 값을 보고 판단하게 된다.
        E 담당자 본인이 재확인하지 않는 리스크는 사용자가 명시적으로 수용했고, 그래서
        '언제 무엇이 어떻게 바뀌었는지' 를 남기는 이 note 가 유일한 감사 추적이다.

        ApprovalStep 에 이력 전용 필드가 없어 comment 가 저장소다.
        action 과 acted_at 은 건드리지 않는다. note 를 남겼으면 True.
        """
        e_step = ApprovalStep.objects.select_for_update().filter(
            document=document, agent='E', round=round_no
        ).first()
        if not e_step or e_step.action != 'approved':
            return False

        stamp = timezone.now().strftime('%Y-%m-%d %H:%M')
        note = (
            f'[값 변경 {stamp}] 상신자가 Validation System 을 '
            f'{previous or "-"} → {value} 로 변경 (변경: {actor})'
        )
        e_step.comment = f'{e_step.comment}\n{note}'.strip() if e_step.comment else note
        e_step.save(update_fields=['comment'])
        return True

    def _sync_post_approvers_detail(self, document, add=None, remove_loginid=None):
        """detail.post_approvers JSON을 add(dict, {loginid,name}) 추가 또는 remove_loginid 제거로 동기화한다.

        재상신 시 프리필/일관성 유지 목적. JSON 파싱 실패 시(손상 데이터) 조용히 건너뛴다
        (다른 곳의 관대한 파싱 처리와 동일한 정책).
        """
        import json
        try:
            data = json.loads(document.additional_notes or '{}')
            detail = data.get('detail', {}) or {}
            pas = detail.get('post_approvers') or []
            if remove_loginid:
                pas = [p for p in pas if str((p or {}).get('loginid', '') or '').strip() != remove_loginid]
            if add:
                pas.append(add)
            detail['post_approvers'] = pas
            data['detail'] = detail
            document.additional_notes = json.dumps(data, ensure_ascii=False)
            document.save(update_fields=['additional_notes'])
        except (json.JSONDecodeError, TypeError):
            pass

    # claude 수정 (2026-10-27): 작성자 본인에 더해 공유 그룹 멤버도 후결자 관리 가능(acts_as_requester)
    def _can_manage_post_approver(self, user, document):
        role = getattr(user, 'role', '')
        if role == 'MASTER':
            return True
        return doc_permissions.acts_as_requester(user, document)

    # claude 수정 (2026-12-01): 후결자 분리 — 추가하는 후결자는 제품 후결자(PA) 단계로 만든다
    @action(detail=True, methods=['post'], url_path='add-post-approver')
    @transaction.atomic
    def add_post_approver(self, request, pk=None):
        """제품 후결자(PA) 추가 — 작성자 또는 MASTER가 결재 진행 중 언제든 제품 후결자를 추가한다.

        ⚠️ 역할 검증은 하지 않는다(2026-07 정책). R 후결자(RA, 고정)는 추가 대상이 아니다.
        """
        from django.conf import settings
        document = self.get_object()
        document = RequestDocument.objects.select_for_update().get(pk=document.pk)
        if document.status != 'under_review':
            return Response({'error': '진행 중인 의뢰서만 후결자를 추가할 수 있습니다.'}, status=status.HTTP_400_BAD_REQUEST)
        # claude 수정 (2026-11-22): 철회·중단 요청 확인 대기 중에는 후결자 추가도 막는다(결재 동결과 동일) — 확인 대상 단계가 사라져 철회가 확정되지 않던 문제
        blocked = self._blocked_progress_response(document)
        if blocked:
            return blocked
        if not self._can_manage_post_approver(request.user, document):
            return Response({'error': '권한이 없습니다.'}, status=status.HTTP_403_FORBIDDEN)

        new_loginid = str(request.data.get('loginid', '') or '').strip()
        if not new_loginid:
            return Response({'error': '추가할 후결자의 loginid를 입력해주세요.'}, status=status.HTTP_400_BAD_REQUEST)

        fixed_lid = (getattr(settings, 'POST_APPROVER_LOGINID', '') or '').strip()
        if new_loginid == fixed_lid:
            return Response({'error': 'R 후결자(고정)와 중복 지정할 수 없습니다.'}, status=status.HTTP_400_BAD_REQUEST)

        try:
            new_user = User.objects.get(loginid=new_loginid)
        except User.DoesNotExist:
            return Response({'error': '유효하지 않은 사용자입니다.'}, status=status.HTTP_400_BAD_REQUEST)

        max_round = self._max_round(document)
        if ApprovalStep.objects.filter(document=document, agent='PA', round=max_round,
                                       assignee__loginid=new_loginid).exists():
            return Response({'error': '이미 제품 후결자로 지정된 사용자입니다.'}, status=status.HTTP_400_BAD_REQUEST)

        # 기한 산정: 같은 회차에 이미 후결자(RA·PA)가 있으면 그 기한을 맞추고, 없으면 R 합의일 기준 6영업일로 새로 계산
        sibling_ra = ApprovalStep.objects.filter(
            document=document, agent__in=('RA', 'PA'), round=max_round
        ).exclude(due_date__isnull=True).order_by('-id').first()
        if sibling_ra:
            ra_due = sibling_ra.due_date
        else:
            r_step = ApprovalStep.objects.filter(document=document, agent='R', round=max_round, action='approved').first()
            if not r_step or not r_step.acted_at:
                return Response({'error': 'R 합의 이후에만 후결자를 추가할 수 있습니다.'}, status=status.HTTP_400_BAD_REQUEST)
            from .utils import calculate_business_due_date
            ra_due = calculate_business_due_date(r_step.acted_at.date(), 6)

        assignee_name = new_user.username or new_user.loginid
        pa_step = ApprovalStep.objects.create(
            document=document, agent='PA', action='pending', is_parallel=True,
            round=max_round, due_date=ra_due, assignee=new_user, assignee_name=assignee_name,
        )
        mailer.enqueue_stage_arrival(document, 'PA', pa_step, recipient_name=pa_step.assignee_name)
        self._sync_post_approvers_detail(document, add={'loginid': new_loginid, 'name': assignee_name})

        return Response({'message': '후결자가 추가되었습니다.',
                         'document': RequestDocumentSerializer(document, context={'request': request}).data})

    # claude 수정 (2026-12-01): 후결자 분리 — 제거 대상은 제품 후결자(PA), Only MAP 총원은 RA+PA 로 센다
    @action(detail=True, methods=['post'], url_path='remove-post-approver')
    @transaction.atomic
    def remove_post_approver(self, request, pk=None):
        """제품 후결자(PA) 제거 — 아직 합의하지 않은(pending) 제품 후결자만 뺄 수 있다.

        R 후결자(RA, 고정 — settings.POST_APPROVER_LOGINID)는 제거 불가. Only MAP(후결자가 유일한
        종단 경로) 또는 requires_post_approver() 대상(C가문·연구소 제품, 상신 시 최소 1명이
        필수였음)인 문서는 마지막 남은 후결자를 제거할 수 없다 — 그 외 일반 문서는 0명까지 뺄 수 있다.
        """
        from django.conf import settings
        document = self.get_object()
        document = RequestDocument.objects.select_for_update().get(pk=document.pk)
        if document.status != 'under_review':
            return Response({'error': '진행 중인 의뢰서만 후결자를 제거할 수 있습니다.'}, status=status.HTTP_400_BAD_REQUEST)
        # claude 수정 (2026-11-22): 철회·중단 요청 확인 대기 중에는 후결자 제거도 막는다(결재 동결과 동일) — 확인 대상 단계가 사라져 철회가 확정되지 않던 문제
        blocked = self._blocked_progress_response(document)
        if blocked:
            return blocked
        if not self._can_manage_post_approver(request.user, document):
            return Response({'error': '권한이 없습니다.'}, status=status.HTTP_403_FORBIDDEN)

        target_loginid = str(request.data.get('loginid', '') or '').strip()
        if not target_loginid:
            return Response({'error': '제거할 후결자의 loginid를 입력해주세요.'}, status=status.HTTP_400_BAD_REQUEST)

        fixed_lid = (getattr(settings, 'POST_APPROVER_LOGINID', '') or '').strip()
        if target_loginid == fixed_lid:
            return Response({'error': 'R 후결자(고정)는 제거할 수 없습니다.'}, status=status.HTTP_400_BAD_REQUEST)

        max_round = self._max_round(document)
        ra_step = ApprovalStep.objects.filter(
            document=document, agent='PA', action='pending', round=max_round,
            assignee__loginid=target_loginid,
        ).first()
        if not ra_step:
            return Response({'error': '제거 가능한(미합의) 제품 후결자를 찾을 수 없습니다.'}, status=status.HTTP_400_BAD_REQUEST)

        # Only MAP: 후결자(R 후결자 포함)가 유일한 종단 경로라 총원이 0이 되면 영영 승인될 수 없다.
        if document.is_only_map():
            remaining_total = ApprovalStep.objects.filter(
                document=document, agent__in=('RA', 'PA'), round=max_round
            ).exclude(pk=ra_step.pk).count()
            if remaining_total == 0:
                return Response({'error': 'Only MAP 의뢰서는 최종 승인 경로인 후결자를 최소 1명 유지해야 합니다.'}, status=status.HTTP_400_BAD_REQUEST)
        # requires_post_approver(): 상신 시 "제품 후결자 1명 이상" 이 필수였던 대상(C가문·연구소
        # 제품)과 일관되게, 제품 후결자(PA)가 0명이 되는 제거는 막는다
        # (R 후결자는 이 최소치에 포함되지 않음). 이전엔 only_prodc 만 직접 비교해 연구소
        # 제품 문서는 이 가드를 빠져나갔다(상신 검증은 통과시켜 놓고 진행 중엔 무력화됨).
        if document.requires_post_approver():
            remaining_additional = ApprovalStep.objects.filter(
                document=document, agent='PA', round=max_round
            ).exclude(pk=ra_step.pk).count()
            if remaining_additional == 0:
                return Response({'error': 'C가문 제품·연구소 제품은 제품 후결자를 최소 1명 유지해야 합니다. 변경을 원하시면 1명 추가 후 삭제하시기 바랍니다.'}, status=status.HTTP_400_BAD_REQUEST)

        removed_mail = ra_step.assignee.mail if ra_step.assignee else ''
        removed_name = ra_step.assignee_name

        ra_step.delete()
        self._sync_post_approvers_detail(document, remove_loginid=target_loginid)
        mailer.enqueue_post_approver_removed(document, removed_mail, removed_name)

        return Response({'message': '후결자가 제거되었습니다.',
                         'document': RequestDocumentSerializer(document, context={'request': request}).data})

    # claude 수정 (2026-12-01): 수정·재상신 때 자기 번호를 잃던 문제(T_2 → T_4) — current_title 이 같은 기본 제목의 번호면 유지
    def _unique_title(self, base_title, exclude_id=None, current_title=None):
        """중복 제목 처리: 같은 제목이 있으면 _2, _3, ... suffix 를 붙여 반환.

        title 컬럼 max_length 를 절대 넘지 않도록 방어적으로 자른다(suffix 포함).
        긴 라인/조합법/제품 이름으로 자동 생성 제목이 한도를 초과해 저장이 실패하던
        문제를 막는다(감사 §4-1).

        current_title(수정 시 지금 제목): 기본 제목 그대로이거나 `기본 제목_N` 이고 다른 문서가 쓰지 않으면
        그대로 돌려준다 — 화면은 번호 없는 기본 제목을 보내므로, 이 검사가 없으면 저장할 때마다 다른 문서
        번호의 최댓값 + 1 로 다시 매겨져 제목이 바뀌었다.
        """
        title_max = RequestDocument._meta.get_field('title').max_length
        base_title = base_title[:title_max]

        qs = RequestDocument.objects.all()
        if exclude_id is not None:
            qs = qs.exclude(id=exclude_id)

        pattern = re.compile(r'^' + re.escape(base_title) + r'_(\d+)$')
        if (current_title and (current_title == base_title or pattern.match(current_title))
                and not qs.filter(title=current_title).exists()):
            return current_title

        if not qs.filter(title=base_title).exists():
            return base_title

        existing_numbers = []
        for title in qs.filter(title__startswith=base_title + '_').values_list('title', flat=True):
            m = pattern.match(title)
            if m:
                existing_numbers.append(int(m.group(1)))

        next_num = max(existing_numbers) + 1 if existing_numbers else 2
        suffix = f"_{next_num}"
        # suffix 를 붙여도 컬럼 한도를 넘지 않도록 base 를 잘라낸다
        trimmed_base = base_title[:title_max - len(suffix)]
        return f"{trimmed_base}{suffix}"

    def perform_create(self, serializer):
        base_title = serializer.validated_data.get('title', '')
        user = self.request.user
        requester = user if getattr(user, 'is_authenticated', False) else None
        # 지역은 작성 시 작성자 역할로 **잠정** 기록하고 최초 상신(submit)에서 확정한다.
        # 임시저장 단계에서도 값이 있어야 해외 담당자가 자기 draft 를 목록에서 볼 수 있다.
        serializer.save(
            title=self._unique_title(base_title),
            requester=requester,
            is_overseas=RequestDocument.overseas_by_role(requester),
        )

    # 공유 그룹을 지정·변경할 수 없는 문서 상태 — 결재가 끝난 문서는 함께 고칠 일이 없다.
    _SHARED_GROUP_LOCKED_STATUSES = ('approved',)

    # claude 수정 (2026-10-27): 임시저장뿐 아니라 상신 이후(진행 중·반려·중단)에도 지정·변경 가능, 결재 완료 문서는 차단
    @action(detail=True, methods=['post'], url_path='set-shared-group')
    def set_shared_group(self, request, pk=None):
        """공유 그룹 지정/해제 — body `{"group_id": <id> | null}`.

        - 대상: 결재 완료(approved)를 제외한 모든 상태(임시저장·진행 중·반려·중단). 상신 후에도
          공유가 이어지며, 공유 그룹 멤버는 상신 이후에도 의뢰자 기능을 함께 쓴다
          (doc_permissions.acts_as_requester).
        - 인가: 의뢰자 본인 또는 MASTER 만. 공유 그룹 멤버는 문서를 수정·상신할 수는 있어도
          공유 범위 자체는 바꿀 수 없다(2026-08 정책).
        - 지정할 수 있는 그룹은 **호출자가 멤버인 그룹**뿐이다. 남의 그룹에 내 문서를
          밀어 넣지 못하게 막는다.
        - PUT/PATCH 전체 저장에 값이 딸려와 초기화되지 않도록 serializer 에서는 read-only 이며,
          공유 대상 변경은 이 액션으로만 한다.
        """
        document = self.get_object()
        user = request.user
        if getattr(user, 'role', '') != 'MASTER' and not doc_permissions.is_requester(user, document):
            return Response({'error': '공유 그룹을 지정할 권한이 없습니다.'}, status=status.HTTP_403_FORBIDDEN)
        if document.status in self._SHARED_GROUP_LOCKED_STATUSES:
            return Response({'error': '결재가 완료된 의뢰서는 공유 그룹을 변경할 수 없습니다.'},
                            status=status.HTTP_400_BAD_REQUEST)

        group_id = request.data.get('group_id', None)
        if group_id in (None, ''):
            document.shared_group = None
            document.save(update_fields=['shared_group'])
            return Response({'message': '공유 그룹 지정을 해제했습니다.',
                             'document': RequestDocumentSerializer(document, context={'request': request}).data})

        group = UserGroup.objects.filter(pk=group_id, members=user).first()
        if group is None:
            return Response({'error': '내가 속한 그룹만 공유 대상으로 지정할 수 있습니다.'},
                            status=status.HTTP_400_BAD_REQUEST)

        document.shared_group = group
        document.save(update_fields=['shared_group'])
        return Response({'message': f"‘{group.name}’ 그룹에 공유했습니다.",
                         'document': RequestDocumentSerializer(document, context={'request': request}).data})

    # ===== J 단계 검토 항목 (동기화 규칙은 review_items.py 단일 소스) =====

    def _review_items_response(self, document, request, message=''):
        """변경 후 문서의 검토 항목 최신 목록을 돌려준다(프론트가 그대로 갈아끼운다)."""
        items = DocumentReviewItem.objects.filter(document=document).prefetch_related('reviewers')
        payload = {'review_items': DocumentReviewItemSerializer(items, many=True).data}
        if message:
            payload['message'] = message
        return Response(payload)

    def _get_review_item(self, document, request):
        """body 의 item_id 로 이 문서의 검토 항목을 찾는다. (item, error_response) 반환."""
        item = DocumentReviewItem.objects.filter(
            document=document, pk=request.data.get('item_id'),
        ).first()
        if item is None:
            return None, Response({'error': '검토 항목을 찾을 수 없습니다.'},
                                  status=status.HTTP_400_BAD_REQUEST)
        return item, None

    def _guard_review_item_edit(self, request, document):
        """편집 인가 — J 권한자 + 검토중 선점 + 합의 전 + 진행 중 문서. 통과면 None."""
        if not review_items_sync.can_edit_items(request.user, document):
            return Response(
                {'error': '검토 항목을 편집할 수 없는 상태이거나 권한이 없습니다.'},
                status=status.HTTP_403_FORBIDDEN,
            )
        return None

    @action(detail=True, methods=['post'], url_path='review-item-add')
    @transaction.atomic
    def review_item_add(self, request, pk=None):
        """검토 항목 추가 — body `{"title": "..."}`.

        마스터에 등록되고, 결재 진행 중이면서 현재 회차 J 단계가 pending 인 다른 문서에도
        같은 항목이 추가된다(review_items.py §2).
        """
        document = self.get_object()
        blocked = self._guard_review_item_edit(request, document)
        if blocked:
            return blocked

        title = (request.data.get('title') or '').strip()
        if not title:
            return Response({'error': '항목 제목을 입력해 주세요.'}, status=status.HTTP_400_BAD_REQUEST)
        if len(title) > 300:
            return Response({'error': '항목 제목은 300자를 넘을 수 없습니다.'},
                            status=status.HTTP_400_BAD_REQUEST)

        review_items_sync.add_item(document, title, user=request.user)
        return self._review_items_response(document, request, '검토 항목을 추가했습니다.')

    @action(detail=True, methods=['post'], url_path='review-item-rename')
    @transaction.atomic
    def review_item_rename(self, request, pk=None):
        """검토 항목 제목 수정 — body `{"item_id": n, "title": "..."}`. 마스터·타 문서에 전파."""
        document = self.get_object()
        blocked = self._guard_review_item_edit(request, document)
        if blocked:
            return blocked

        item, err = self._get_review_item(document, request)
        if err:
            return err

        title = (request.data.get('title') or '').strip()
        if not title:
            return Response({'error': '항목 제목을 입력해 주세요.'}, status=status.HTTP_400_BAD_REQUEST)
        if len(title) > 300:
            return Response({'error': '항목 제목은 300자를 넘을 수 없습니다.'},
                            status=status.HTTP_400_BAD_REQUEST)

        review_items_sync.rename_item(item, title)
        return self._review_items_response(document, request, '항목 제목을 수정했습니다.')

    @action(detail=True, methods=['post'], url_path='review-item-delete')
    @transaction.atomic
    def review_item_delete(self, request, pk=None):
        """검토 항목 삭제 — body `{"item_id": n}`.

        마스터가 비활성화되고 전파 대상 문서의 사본도 지워진다. 단 다른 문서에서 이미
        확인한 검토자가 있는 사본은 기록 보존을 위해 남는다(review_items.py §3).
        """
        document = self.get_object()
        blocked = self._guard_review_item_edit(request, document)
        if blocked:
            return blocked

        item, err = self._get_review_item(document, request)
        if err:
            return err

        review_items_sync.delete_item(item)
        return self._review_items_response(document, request, '검토 항목을 삭제했습니다.')

    @action(detail=True, methods=['post'], url_path='review-item-reviewer-add')
    @transaction.atomic
    def review_item_reviewer_add(self, request, pk=None):
        """항목 검토자 지정 — body `{"item_id": n, "loginid": "..."}`.

        이 문서에만 적용된다(검토자는 마스터로 전파되지 않는다 — review_items.py 머리말).
        """
        document = self.get_object()
        blocked = self._guard_review_item_edit(request, document)
        if blocked:
            return blocked

        item, err = self._get_review_item(document, request)
        if err:
            return err

        loginid = (request.data.get('loginid') or '').strip()
        target = User.objects.filter(loginid=loginid).first()
        if target is None:
            return Response({'error': '사용자를 찾을 수 없습니다.'}, status=status.HTTP_400_BAD_REQUEST)
        if target.role not in review_items_sync.EDIT_ROLES:
            return Response({'error': '검토 항목의 검토자로 지정할 수 없는 역할입니다.'},
                            status=status.HTTP_400_BAD_REQUEST)

        DocumentReviewItemReviewer.objects.get_or_create(
            item=item, loginid=target.loginid,
            defaults={'user': target, 'name': target.username or target.loginid},
        )
        return self._review_items_response(document, request, '검토자를 지정했습니다.')

    @action(detail=True, methods=['post'], url_path='review-item-reviewer-remove')
    @transaction.atomic
    def review_item_reviewer_remove(self, request, pk=None):
        """항목 검토자 지정 해제 — body `{"item_id": n, "loginid": "..."}`.

        이미 확인(confirmed)한 검토자는 해제할 수 없다(검토 기록 보존).
        """
        document = self.get_object()
        blocked = self._guard_review_item_edit(request, document)
        if blocked:
            return blocked

        item, err = self._get_review_item(document, request)
        if err:
            return err

        reviewer = DocumentReviewItemReviewer.objects.filter(
            item=item, loginid=(request.data.get('loginid') or '').strip(),
        ).first()
        if reviewer is None:
            return Response({'error': '지정된 검토자가 아닙니다.'}, status=status.HTTP_400_BAD_REQUEST)
        if reviewer.confirmed:
            return Response({'error': '이미 확인한 검토자는 지정을 해제할 수 없습니다.'},
                            status=status.HTTP_400_BAD_REQUEST)

        reviewer.delete()
        return self._review_items_response(document, request, '검토자 지정을 해제했습니다.')

    @action(detail=True, methods=['post'], url_path='review-item-confirm')
    @transaction.atomic
    def review_item_confirm(self, request, pk=None):
        """검토자 본인의 확인 / 확인 취소 — body `{"item_id": n, "confirmed": true|false}`.

        항목이 모두 확인돼도 J 단계가 자동 합의되지는 않는다(합의는 담당자가 따로 누른다).
        """
        document = self.get_object()
        if not review_items_sync.can_confirm_items(document):
            return Response({'error': '지금은 확인할 수 없는 상태입니다.'},
                            status=status.HTTP_403_FORBIDDEN)

        item, err = self._get_review_item(document, request)
        if err:
            return err

        reviewer = DocumentReviewItemReviewer.objects.filter(
            item=item, loginid=getattr(request.user, 'loginid', ''),
        ).first()
        if reviewer is None:
            return Response({'error': '이 항목의 검토자가 아닙니다.'}, status=status.HTTP_403_FORBIDDEN)

        review_items_sync.confirm(reviewer, bool(request.data.get('confirmed', True)))
        return self._review_items_response(document, request)

    # claude 수정 (2026-10-19): 잠금 범위(요청 목적·라인~조리법 포함)·조건(지난 회차 합의 이력) 확대에 맞춰 설명·거부 문구 갱신
    def update(self, request, *args, **kwargs):
        """수정(PUT/PATCH) 인가: 상태별 권한이 없으면 403.

        지난 회차를 포함해 R(+RV) 또는 고정 후결자 합의 이력이 있는 문서는 MAP 정보와
        요청 목적·라인~조리법이 잠긴다(`doc_permissions.map_info_locked`) — 합의된 MAP 정보를
        반려·중단 후 편집에서 바꾸지 못하게 한다(`docs/APPROVAL.md` Case M 참고). 프론트가 이미
        read-only 로 막아도 직접 API 호출로 우회할 수 있으므로 백엔드에서도 거부한다.
        """
        document = self.get_object()
        if not self._can_edit(request.user, document):
            return Response({'error': '권한이 없습니다.'}, status=status.HTTP_403_FORBIDDEN)
        # claude 수정 (2026-11-09): 철회 확인 대기 중에는 수정 저장 차단(반려 문서 철회 — 확인 중 내용이 바뀌지 않게)
        if self._active_withdraw_request(document):
            return Response({'error': self._WITHDRAW_PENDING_EDIT_ERROR}, status=status.HTTP_400_BAD_REQUEST)
        # claude 수정 (2026-11-09): MASTER 예외(2026-11-05) 유지 + 요청 기준에 따른 신규/차용/신규+차용 변경 허용을 위해 표(new_notes)도 넘긴다
        if doc_permissions.map_info_locked(document, request.user):
            raw_notes = request.data.get('additional_notes')
            if raw_notes is not None:
                import json
                try:
                    new_notes = json.loads(raw_notes)
                    new_detail = new_notes.get('detail', {})
                except (TypeError, ValueError, AttributeError):
                    new_notes = None
                    new_detail = None
                if new_detail is not None and document.changed_map_info_fields(new_detail, new_notes):
                    return Response(
                        {'error': 'MAP 정보 검토(RFG)가 완료된 뒤에는 MAP 정보와 요청 목적·라인·조합법·제품 이름·조리법을 수정할 수 없습니다.'},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
        return super().update(request, *args, **kwargs)

    def perform_update(self, serializer):
        base_title = serializer.validated_data.get('title', serializer.instance.title)
        # claude 수정 (2026-12-30): P 합의 뒤 J-ayer 수정(MASTER 결재 유지 수정·중단 중 수정)으로 정규 매칭이 바뀌면 기록한다
        matches = extra_match.current_matches(serializer.instance)
        # claude 수정 (2026-12-01): 지금 제목을 넘겨 같은 기본 제목이면 기존 번호를 유지한다
        serializer.save(title=self._unique_title(
            base_title, exclude_id=serializer.instance.id, current_title=serializer.instance.title))
        extra_match.record_change(serializer.instance, matches, self.request.user)

    @action(detail=False, methods=['get'])
    def stats(self, request):
        """상태별 통계"""
        total = RequestDocument.objects.count()
        by_status = {}
        for key, _ in RequestDocument.STATUS_CHOICES:
            by_status[key] = RequestDocument.objects.filter(status=key).count()

        return Response({'total': total, 'by_status': by_status})

    @action(detail=False, methods=['get'], url_path='annual-design-rule-stats')
    def annual_design_rule_stats(self, request):
        """홈 화면 연간 디자인룰별 의뢰 통계 (집계 규칙은 design_rule_stats 모듈 참조).

        쿼리파라미터
        - `year`   : 기준 연도. 생략 시 승인 건이 있는 가장 최근 연도.
        - `compare`: 비교 연도. 생략하면 비교 필드가 모두 null 로 내려간다.
        - `top`    : 상위 N개(1~30) 또는 `all`. 기본 10.
        """
        years = design_rule_stats.available_years()
        if not years:
            # 승인 건이 아예 없으면 빈 상태 — 프론트가 empty 안내를 띄운다.
            return Response({'data': {
                'year': None, 'compare_year': None, 'top': None,
                'available_years': [], 'purposes': list(design_rule_stats.REQUEST_PURPOSES),
                'buckets': [], 'total': 0, 'compare_total': None,
            }})

        year = self._parse_year(request.query_params.get('year'), default=years[-1])
        compare_year = self._parse_year(request.query_params.get('compare'), default=None)
        if compare_year == year:
            compare_year = None

        top_n = self._parse_top(request.query_params.get('top'))

        data = design_rule_stats.annual_stats(year, compare_year=compare_year, top_n=top_n)
        return Response({'data': data})

    @staticmethod
    def _parse_year(raw, default):
        """연도 파라미터 파싱. 숫자가 아니거나 범위를 벗어나면 기본값."""
        if raw in (None, ''):
            return default
        try:
            year = int(raw)
        except (TypeError, ValueError):
            return default
        # 상식적인 범위 밖 값은 무시한다(경계 datetime 생성 시 OverflowError 방지).
        return year if 1900 <= year <= 2999 else default

    @staticmethod
    def _parse_top(raw):
        """상위 N 파싱. `all` 이면 None(전체), 그 외는 1~MAX_TOP_N 로 클램프."""
        if raw in (None, ''):
            return design_rule_stats.DEFAULT_TOP_N
        if str(raw).lower() == 'all':
            return None
        try:
            top = int(raw)
        except (TypeError, ValueError):
            return design_rule_stats.DEFAULT_TOP_N
        return max(1, min(top, design_rule_stats.MAX_TOP_N))


class ProcessDesignRuleOverrideViewSet(viewsets.ModelViewSet):
    """{{request.process_selection}} 단위 디자인룰 수동 매핑 — 읽기는 로그인, 쓰기는 MASTER.

    `unclassified` 액션이 분류 모달에 필요한 대상 목록을 한 번에 내려준다.
    """
    queryset = ProcessDesignRuleOverride.objects.select_related('created_by').all()
    serializer_class = ProcessDesignRuleOverrideSerializer
    permission_classes = [IsMasterOrReadOnly]
    pagination_class = None

    @action(detail=False, methods=['get'])
    def unclassified(self, request):
        """미분류 대상(조합법·의뢰서)과 디자인룰 후보 목록.

        쿼리파라미터 `year` 가 있으면 해당 연도 승인 건만 대상으로 한다.
        """
        year = RequestDocumentViewSet._parse_year(request.query_params.get('year'), default=None)
        return Response({'data': design_rule_stats.unclassified_targets(year=year)})


class DocumentDesignRuleOverrideViewSet(viewsets.ModelViewSet):
    """의뢰서 단위 디자인룰 수동 매핑 — 읽기는 로그인, 쓰기는 MASTER."""
    queryset = DocumentDesignRuleOverride.objects.select_related('created_by', 'document').all()
    serializer_class = DocumentDesignRuleOverrideSerializer
    permission_classes = [IsMasterOrReadOnly]
    pagination_class = None


class PersonalMarkCategoryViewSet(viewsets.ModelViewSet):
    """개인 마킹 범주 CRUD. 항상 요청한 사용자 것만 조회·수정·삭제한다 — 다른 사용자와 공유되지 않는다."""
    serializer_class = PersonalMarkCategorySerializer
    permission_classes = [IsAuthenticatedInProd]
    pagination_class = None
    http_method_names = ['get', 'post', 'patch', 'delete', 'head', 'options']

    def get_queryset(self):
        user = self.request.user
        if not getattr(user, 'is_authenticated', False):
            return PersonalMarkCategory.objects.none()
        return PersonalMarkCategory.objects.filter(user=user)

    def perform_create(self, serializer):
        # 개발 모드는 IsAuthenticatedInProd 가 비인증 요청도 통과시키므로, 여기서 막지 않으면
        # serializer.create() 가 AnonymousUser 를 category.user(FK)에 대입하려다 에러가 난다.
        if not getattr(self.request.user, 'is_authenticated', False):
            raise NotAuthenticated()
        serializer.save()


# claude 수정 (2026-11-09): 결재 현황 '나만의 필터' CRUD + 순서 변경 — 분류(PersonalMarkCategoryViewSet)와 같은 본인 전용 방식
class PersonalFilterPresetViewSet(viewsets.ModelViewSet):
    """나만의 필터 CRUD. 항상 요청한 사용자 것만 조회·수정·삭제한다 — 다른 사용자와 공유되지 않는다."""
    serializer_class = PersonalFilterPresetSerializer
    permission_classes = [IsAuthenticatedInProd]
    pagination_class = None
    http_method_names = ['get', 'post', 'patch', 'delete', 'head', 'options']

    def get_queryset(self):
        user = self.request.user
        if not getattr(user, 'is_authenticated', False):
            return PersonalFilterPreset.objects.none()
        return PersonalFilterPreset.objects.filter(user=user)

    def perform_create(self, serializer):
        # 개발 모드는 IsAuthenticatedInProd 가 비인증 요청도 통과시키므로 여기서 막는다(분류와 동일).
        if not getattr(self.request.user, 'is_authenticated', False):
            raise NotAuthenticated()
        serializer.save()

    @action(detail=False, methods=['post'])
    def reorder(self, request):
        """순서 변경. body {ids: [...]} 는 내 필터 id 전체를 원하는 순서로 정확히 한 번씩 담아야 한다."""
        if not getattr(request.user, 'is_authenticated', False):
            raise NotAuthenticated()
        ids = request.data.get('ids')
        if not isinstance(ids, list) or not all(isinstance(i, int) and not isinstance(i, bool) for i in ids):
            raise ValidationError({'ids': '필터 id 목록(정수 배열)이 필요합니다.'})
        presets = {p.id: p for p in self.get_queryset()}
        if len(ids) != len(set(ids)) or set(ids) != set(presets):
            raise ValidationError({'ids': '내 필터 id 전체를 한 번씩 담아야 합니다.'})
        with transaction.atomic():
            for order, preset_id in enumerate(ids):
                preset = presets[preset_id]
                if preset.order != order:
                    preset.order = order
                    preset.save(update_fields=['order'])
        return Response(self.get_serializer(self.get_queryset(), many=True).data)


# claude 수정 (2026-12-21): 사유 입력 창 '내 문구' 조회·저장·삭제 — 나만의 필터와 같은 본인 전용 방식
class CommentPhraseViewSet(mixins.ListModelMixin, mixins.CreateModelMixin, mixins.DestroyModelMixin,
                           viewsets.GenericViewSet):
    """내 문구. 항상 요청한 사용자 것만 다루며(남의 것은 404), 목록은 ?context= 로 좁힌다. 수정은 없다."""
    serializer_class = CommentPhraseSerializer
    permission_classes = [IsAuthenticatedInProd]
    pagination_class = None

    def get_queryset(self):
        user = self.request.user
        if not getattr(user, 'is_authenticated', False):
            return CommentPhrase.objects.none()
        qs = CommentPhrase.objects.filter(user=user)
        if self.action == 'list':
            context = self.request.query_params.get('context')
            if context:
                if context not in dict(CommentPhrase.CONTEXT_CHOICES):
                    raise ValidationError({'context': '알 수 없는 위치입니다.'})
                qs = qs.filter(context=context)
        return qs

    def perform_create(self, serializer):
        # 개발 모드는 IsAuthenticatedInProd 가 비인증 요청도 통과시키므로 여기서 막는다(나만의 필터와 동일).
        if not getattr(self.request.user, 'is_authenticated', False):
            raise NotAuthenticated()
        serializer.save()


# claude 수정 (2026-11-28): 개인 J/O 필터·색상 필터 서버 저장(종전 localStorage) — 본인 것만 다룬다
class PersonalLayerFilterViewSet(viewsets.ModelViewSet):
    """개인 J/O 필터·색상 필터 CRUD. 항상 요청한 사용자 것만 조회·수정·삭제한다(남의 것은 404).

    목록은 ?kind=filter|color&table=J|O 로 좁힌다. 'clear' 는 한 종류·한 표의 목록 전체 삭제,
    'import' 는 브라우저 localStorage 에 남아 있던 목록을 순서 그대로 한 번에 등록한다(자동 이전용).
    """
    serializer_class = PersonalLayerFilterSerializer
    permission_classes = [IsAuthenticatedInProd]
    pagination_class = None
    http_method_names = ['get', 'post', 'patch', 'delete', 'head', 'options']

    def get_queryset(self):
        user = self.request.user
        if not getattr(user, 'is_authenticated', False):
            return PersonalLayerFilter.objects.none()
        qs = PersonalLayerFilter.objects.filter(user=user)
        if self.action == 'list':
            kind, table = self._kind_table(self.request.query_params, required=False)
            if kind:
                qs = qs.filter(kind=kind)
            if table:
                qs = qs.filter(table=table)
        return qs

    @staticmethod
    def _kind_table(data, required=True):
        """kind·table 값을 꺼내 검사한다. required 면 둘 다 있어야 한다."""
        kind = data.get('kind') or None
        table = data.get('table') or None
        kinds = {k for k, _ in PersonalLayerFilter.KIND_CHOICES}
        tables = {t for t, _ in PersonalLayerFilter.TABLE_CHOICES}
        if (required or kind is not None) and kind not in kinds:
            raise ValidationError({'kind': 'kind 는 filter 또는 color 여야 합니다.'})
        if (required or table is not None) and table not in tables:
            raise ValidationError({'table': 'table 은 J 또는 O 여야 합니다.'})
        return kind, table

    def _require_login(self):
        # 개발 모드는 IsAuthenticatedInProd 가 비인증 요청도 통과시키므로 쓰기는 여기서 막는다(나만의 필터와 동일).
        if not getattr(self.request.user, 'is_authenticated', False):
            raise NotAuthenticated()

    def perform_create(self, serializer):
        self._require_login()
        serializer.save()

    @action(detail=False, methods=['post'])
    def clear(self, request):
        """body {kind, table} — 내 그 종류·그 표 필터를 모두 지운다. 다른 종류·표·사용자 것은 남는다."""
        self._require_login()
        kind, table = self._kind_table(request.data)
        deleted, _ = PersonalLayerFilter.objects.filter(user=request.user, kind=kind, table=table).delete()
        return Response({'deleted': deleted})

    @action(detail=False, methods=['post'], url_path='import')
    def import_items(self, request):
        """body {kind, table, items: [{label, words}, ...]} — 순서대로 한 트랜잭션에 등록하고 그 표의 내 목록을 돌려준다.

        이미 서버에 있는 필터는 그대로 두고 뒤에 덧붙인다(여러 PC 의 목록을 잃지 않기 위함 — 중복은 사용자가 지운다).
        하나라도 형식이 틀리면 아무것도 저장하지 않는다.
        """
        self._require_login()
        kind, table = self._kind_table(request.data)
        items = request.data.get('items')
        if not isinstance(items, list):
            raise ValidationError({'items': 'items 는 배열이어야 합니다.'})
        serializers_ = []
        for idx, item in enumerate(items):
            if not isinstance(item, dict):
                raise ValidationError({'items': f'items[{idx}] 형식이 올바르지 않습니다.'})
            ser = self.get_serializer(data={
                'kind': kind, 'table': table, 'label': item.get('label', ''), 'words': item.get('words', {}),
            })
            if not ser.is_valid():
                raise ValidationError({'items': {idx: ser.errors}})
            serializers_.append(ser)
        with transaction.atomic():
            for ser in serializers_:
                ser.save()
        qs = PersonalLayerFilter.objects.filter(user=request.user, kind=kind, table=table)
        return Response(self.get_serializer(qs, many=True).data, status=status.HTTP_201_CREATED)


class RejectionSnapshotViewSet(mixins.DestroyModelMixin, viewsets.ReadOnlyModelViewSet):
    """반려 이력 조회 — 이력 조회 화면의 '반려' 탭 데이터.

    적재는 반려 API(`reject-step`/`peer-reject`)에서만 일어나므로 생성·수정 라우트는 두지 않는다.
    조회는 이력 조회에 들어올 수 있는 사람 전원, 삭제는 MASTER 만 가능하다
    (`IsAuthenticatedOrMasterDelete`). 원본 문서가 지워져도 이력은 남는다.
    """

    queryset = RejectionSnapshot.objects.all()
    serializer_class = RejectionSnapshotSerializer
    permission_classes = [IsAuthenticatedOrMasterDelete]
    pagination_class = None  # 목록 전체 반환(앱 컨벤션). 전역 PAGE_SIZE=20 적용 방지.
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ['title', 'product_name', 'requester_name', 'requester_department']
    ordering_fields = ['rejected_at', 'submitted_at']
    ordering = ['-rejected_at']

    def get_queryset(self):
        """해외 제품 담당자에게는 해외 의뢰서의 반려 이력과 본인이 올린 문서의 이력만 보인다.

        의뢰서 목록(RequestDocumentViewSet.get_queryset)과 같은 기준이어야 이력 조회의
        '반려' 탭에만 국내 문서가 남는 일이 없다. 원본 문서가 지워지면 document 가 null 이
        되므로 FK 를 타지 않고 스냅샷에 복사해 둔 `is_overseas`·`requester_loginid` 로 판정한다.
        """
        qs = super().get_queryset()
        user = self.request.user
        if getattr(user, 'role', None) != User.OVERSEAS_PL_ROLE:
            return qs
        return qs.filter(Q(is_overseas=True) | Q(requester_loginid=user.loginid))


# claude 수정 (2026-11-22): 철회 이력 조회(MASTER 전용) — 이력 조회 '철회' 탭
class IsMasterUser(BasePermission):
    """MASTER 만 허용."""

    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated and request.user.role == 'MASTER')


class WithdrawSnapshotViewSet(viewsets.ReadOnlyModelViewSet):
    """철회 이력 조회 — 이력 조회 화면의 '철회' 탭 데이터(MASTER 전용).

    적재는 철회·삭제 API(`withdraw`/`confirm-withdraw`/`delete`)에서만 일어나므로 생성·수정·삭제
    라우트는 두지 않는다. 삭제된 의뢰서 내용이 그대로 남아 있어 MASTER 외에는 403 이다(사용자 결정).
    """

    queryset = WithdrawSnapshot.objects.all()
    serializer_class = WithdrawSnapshotSerializer
    permission_classes = [IsMasterUser]
    pagination_class = None  # 목록 전체 반환(앱 컨벤션). 전역 PAGE_SIZE=20 적용 방지.
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ['title', 'product_name', 'requester_name', 'requester_department', 'reason']
    ordering_fields = ['deleted_at', 'submitted_at']
    ordering = ['-deleted_at']


class ExternalRequestDocumentViewSet(viewsets.ReadOnlyModelViewSet):
    """외부 시스템용 고정 API Key 읽기 전용 조회.

    /api/external/v1/documents/ — 로그인 계정과 무관하게 X-API-Key 헤더 하나로 접근한다.
    내부 결재 액션(submit/approve-step/delete 등)이 있는 RequestDocumentViewSet 과는
    완전히 분리된 클래스라 실수로도 쓰기 액션이 노출되지 않는다. draft 포함 전체 상태를 반환한다
    (내부용 get_queryset() 의 draft 접근 제한과 달리 API Key 소지자는 전체를 조회할 수 있음 — 의도된 동작).

    옵트인 쿼리파라미터(둘 다 미지정 시 기존과 동일하게 동작):
    - `p_approved=true` : 결재 회차(round) 상관없이 P단계가 한 번이라도 합의(approved)된
      적 있는 문서만 반환.
    - `fields=a,b,c` : 응답에 담을 필드를 호출자가 직접 선택(허용되지 않는 필드명은 400).
    """
    queryset = RequestDocument.objects.select_related('requester', 'designated_pl').all()
    serializer_class = ExternalRequestDocumentSerializer
    authentication_classes = [ExternalApiKeyAuthentication]
    permission_classes = [HasExternalApiKey]
    pagination_class = None
    filter_backends = [DjangoFilterBackend, filters.SearchFilter, filters.OrderingFilter]
    filterset_fields = ['status', 'product_name']
    search_fields = ['title', 'product_name', 'requester_name', 'requester_department']
    ordering_fields = ['created_at', 'submitted_at']
    ordering = ['-created_at']

    def initial(self, request, *args, **kwargs):
        # 인증/권한 확인(super().initial) 통과 후에만 파라미터 형식을 검증한다.
        super().initial(request, *args, **kwargs)
        self._validate_query_params(request)

    def _validate_query_params(self, request):
        p_approved_param = request.query_params.get('p_approved')
        if p_approved_param is not None and p_approved_param.lower() not in ('true', 'false'):
            raise ValidationError({'p_approved': "'true' 또는 'false' 만 허용됩니다."})

        fields_param = request.query_params.get('fields')
        if fields_param:
            requested = {f.strip() for f in fields_param.split(',') if f.strip()}
            allowed = set(ExternalRequestDocumentSerializer.Meta.fields)
            invalid = requested - allowed
            if invalid:
                raise ValidationError({
                    'fields': f"허용되지 않는 필드입니다: {sorted(invalid)}. 허용 필드: {sorted(allowed)}",
                })

    def get_queryset(self):
        qs = super().get_queryset()
        p_approved_param = self.request.query_params.get('p_approved')
        if p_approved_param is not None and p_approved_param.lower() == 'true':
            p_step_approved = ApprovalStep.objects.filter(
                document=OuterRef('pk'), agent='P', action='approved',
            )
            qs = qs.filter(Exists(p_step_approved))
        return qs

    def get_serializer(self, *args, **kwargs):
        fields_param = self.request.query_params.get('fields')
        if fields_param:
            kwargs['fields'] = [f.strip() for f in fields_param.split(',') if f.strip()]
        return super().get_serializer(*args, **kwargs)

    def list(self, request, *args, **kwargs):
        queryset = self.filter_queryset(self.get_queryset())

        # 서버 로그 전용 — 호출자에게 보내는 HTTP 응답에는 포함하지 않는다.
        print(
            f"[ExternalAPI] product_name={request.query_params.get('product_name', '(전체)')!r} "
            f"p_approved={request.query_params.get('p_approved', '(미적용)')!r} "
            f"fields={request.query_params.get('fields', '(전체 필드)')!r} "
            f"-> {queryset.count()}건 매칭"
        )

        page = self.paginate_queryset(queryset)
        if page is not None:
            serializer = self.get_serializer(page, many=True)
            return self.get_paginated_response(serializer.data)
        serializer = self.get_serializer(queryset, many=True)
        return Response(serializer.data)


# claude 수정 (2026-12-30): '정규' 매칭만 외부로 보내는 API 추가 — 키를 받은 loginid 만, 의뢰 상세·이메일 없이 조회한다
class ExternalExtraMatchListView(APIView):
    """GET /api/external/v1/extra-matches/ — 결재 현황에 있는 의뢰서의 '정규' 탭 정보 전체(읽기 전용).

    임시저장과 결재 완료 문서는 보내지 않는다(사용자 결정). 응답 형식은 docs/EXTERNAL_API.md §6.
    """
    authentication_classes = [ExternalMatchKeyAuthentication]
    permission_classes = [HasExternalMatchKey]

    EXCLUDED_STATUSES = ('draft', 'approved')

    def get(self, request):
        documents = RequestDocument.objects.exclude(status__in=self.EXCLUDED_STATUSES).order_by('-created_at')
        data = [extra_match.external_tab_payload(d) for d in documents]
        logging.getLogger(__name__).info('[ExternalAPI] extra-matches loginid=%s -> %d건', request.auth, len(data))
        return Response(data)


# claude 수정 (2026-11-23): VOC @멘션 — 본문·답글 HTML 의 멘션 표식을 서버가 직접 읽어 태그 대상을 확정한다.
# 표식은 프론트 Tiptap Mention 확장이 만드는 <span data-type="mention" data-id="team:TE_R | user:<loginid>">.
VOC_MENTION_TEAM_PREFIX = 'team:'
VOC_MENTION_USER_PREFIX = 'user:'


class _VocMentionParser(HTMLParser):
    """HTML 에서 멘션 노드(span[data-type=mention])의 data-id 만 모은다."""

    def __init__(self):
        super().__init__()
        self.ids = []

    def handle_starttag(self, tag, attrs):
        attr_map = dict(attrs)
        if tag == 'span' and attr_map.get('data-type') == 'mention' and attr_map.get('data-id'):
            self.ids.append(attr_map['data-id'])


def _extract_voc_mentions(html):
    """본문·답글 HTML 에서 태그된 팀 코드와 사용자를 뽑는다.

    프론트가 따로 보낸 목록이 아니라 저장되는 HTML 자체를 근거로 한다. 태그할 수 있는 팀
    (VocMention.TEAM_ROLES)과 권한이 부여된 실제 계정(role != NONE)만 받고 나머지는 버린다.
    반환: (팀 코드 리스트 — TEAM_ROLES 순서, User 리스트 — loginid 순)
    """
    parser = _VocMentionParser()
    parser.feed(html or '')
    team_codes, loginids = set(), set()
    for mention_id in parser.ids:
        if mention_id.startswith(VOC_MENTION_TEAM_PREFIX):
            team_codes.add(mention_id[len(VOC_MENTION_TEAM_PREFIX):])
        elif mention_id.startswith(VOC_MENTION_USER_PREFIX):
            loginids.add(mention_id[len(VOC_MENTION_USER_PREFIX):])
    teams = [role for role in VocMention.TEAM_ROLES if role in team_codes]
    users = []
    if loginids:
        users = list(User.objects.filter(loginid__in=loginids).exclude(role='NONE').order_by('loginid'))
    return teams, users


def _save_voc_mentions(voc, teams, users):
    """태그된 팀·사용자를 VOC 에 누적한다. 이미 태그된 대상은 다시 만들지 않고, 지우지도 않는다."""
    for team in teams:
        VocMention.objects.get_or_create(voc=voc, team=team, user=None)
    for user in users:
        VocMention.objects.get_or_create(voc=voc, team='', user=user)


class VOCViewSet(viewsets.ModelViewSet):
    queryset = VOC.objects.all()
    serializer_class = VOCSerializer
    permission_classes = [IsAuthenticatedOrMasterDelete]
    pagination_class = None  # 목록 전체 반환(앱 컨벤션). 전역 PAGE_SIZE=20 적용 방지.
    filter_backends = [DjangoFilterBackend, filters.SearchFilter]
    # claude 수정 (2026-11-20): 유형(category) 필터 폐지 — 팀 필터(?team=)로 대체
    filterset_fields = ['status']
    search_fields = ['title', 'submitter_name', 'content']
    ordering = ['-created_at']

    # claude 수정 (2026-11-23): '내 VOC' 에 나를 태그한 VOC, 팀 탭에 그 팀을 태그한 VOC 도 포함(@멘션)
    def get_queryset(self):
        """`?mine=true` 면 로그인 사용자가 등록했거나 @멘션으로 태그된 VOC 만 반환한다.

        `?team=` 은 등록 시점 작성자 팀(submitter_role)으로 거른다. `VOC.TEAM_FILTER_ROLES` 중 하나면
        그 팀이 쓴 VOC 와 그 팀이 @멘션으로 태그된 VOC, `etc` 면 작성자 팀이 그 외 전부(MASTER·NONE·PL_GL·빈 값).
        알 수 없는 값은 빈 목록.

        프론트가 사용자 id 를 쿼리로 보내던 방식을 대체한다 — 개발 모드의 목 사용자
        id 는 DB 의 실제 user.id 와 어긋날 수 있어 '내 VOC' 가 오동작했다.
        """
        queryset = super().get_queryset()
        if self.request.query_params.get('mine') == 'true':
            user = self.request.user
            loginid = getattr(user, 'loginid', '')
            if not loginid:
                return queryset.none()
            queryset = queryset.filter(
                Q(submitter__loginid=loginid) | Q(mentions__user__loginid=loginid)
            ).distinct()
        team = self.request.query_params.get('team')
        if team:
            if team in VOC.TEAM_FILTER_ROLES:
                queryset = queryset.filter(Q(submitter_role=team) | Q(mentions__team=team)).distinct()
            elif team == VOC.TEAM_FILTER_ETC:
                queryset = queryset.exclude(submitter_role__in=VOC.TEAM_FILTER_ROLES)
            else:
                queryset = queryset.none()
        return queryset

    # claude 수정 (2026-11-23): 등록 본문의 @멘션(팀·사용자)을 VOC 에 누적하고 등록 메일 수신자·제목에 반영
    def perform_create(self, serializer):
        """제출자 FK·작성자 팀은 프론트가 보낸 값이 아니라 인증된 사용자로 서버가 확정한다.

        본문의 @멘션은 VocMention 으로 누적하고, 태그된 팀은 등록 메일 제목 앞에 붙인다.
        """
        user = self.request.user
        submitter = user if getattr(user, 'is_authenticated', False) else None
        submitter_role = (getattr(submitter, 'role', '') or '') if submitter else ''
        voc = serializer.save(submitter=submitter, submitter_role=submitter_role)
        mention_teams, mention_users = _extract_voc_mentions(voc.content)
        _save_voc_mentions(voc, mention_teams, mention_users)
        mailer.enqueue_voc_created(voc, mention_teams=mention_teams)

    # claude 수정 (2026-11-20): PUT/PATCH /api/voc/{id}/ 를 MASTER 전용으로 제한 — 권한 클래스가 DELETE 만 막아
    # 로그인 사용자 누구나 남의 VOC 제목·내용을 고칠 수 있었다. 공용 IsAuthenticatedOrMasterDelete 는 다른
    # ViewSet 도 쓰므로 여기서만 막는다. partial_update 도 이 메서드를 거친다.
    def update(self, request, *args, **kwargs):
        """VOC 수정(PUT/PATCH) — MASTER 만 허용한다. 상태 변경은 update-status 액션을 쓴다."""
        if getattr(request.user, 'role', '') != 'MASTER':
            return Response(
                {'error': '관리자만 VOC 를 수정할 수 있습니다.'},
                status=status.HTTP_403_FORBIDDEN,
            )
        return super().update(request, *args, **kwargs)

    @action(detail=True, methods=['patch'], url_path='update-status')
    def update_status(self, request, pk=None):
        """VOC 상태 변경 — completed 로만 바꿀 수 있다(작성자 본인 또는 MASTER).

        VOC 는 결재가 아니므로 반려 개념이 없다. 잘못 올린 글도 답변 완료로 마무리한다.
        """
        voc = self.get_object()
        new_status = request.data.get('status')

        if new_status != 'completed':
            return Response(
                {'error': '유효하지 않은 상태입니다.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        is_master = getattr(request.user, 'role', '') == 'MASTER'
        if not is_master and not doc_permissions.is_voc_submitter(request.user, voc):
            return Response(
                {'error': '작성자 본인 또는 관리자만 완료 처리할 수 있습니다.'},
                status=status.HTTP_403_FORBIDDEN,
            )

        voc.status = new_status
        voc.responded_at = timezone.now()
        voc.save(update_fields=['status', 'responded_at'])
        return Response(VOCSerializer(voc).data)

    # claude 수정 (2026-11-23): 답글의 @멘션(팀·사용자)을 VOC 에 누적하고 답글 메일 수신자·제목에 반영
    @action(detail=True, methods=['post'])
    def comment(self, request, pk=None):
        """답글 등록. 답글의 @멘션은 VocMention 으로 누적되어 이번·이후 답글 메일을 받는다."""
        voc = self.get_object()
        commenter_email = getattr(request.user, 'mail', '') or ''
        commenter_name = getattr(request.user, 'username', '') or ''
        data = {**request.data, 'voc': voc.id}
        serializer = VocCommentSerializer(data=data)
        serializer.is_valid(raise_exception=True)
        comment = serializer.save(author_email=commenter_email)
        mention_teams, mention_users = _extract_voc_mentions(comment.content)
        _save_voc_mentions(voc, mention_teams, mention_users)
        mailer.enqueue_voc_comment(
            voc, commenter_email, commenter_name=commenter_name, mention_teams=mention_teams,
        )
        return Response(VOCSerializer(voc).data)


class LineViewSet(viewsets.ReadOnlyModelViewSet):
    """{{request.line}} 마스터 데이터 (읽기 전용)"""
    queryset = Line.objects.filter(is_active=True)
    serializer_class = LineSerializer
    permission_classes = [IsAuthenticatedInProd]
    pagination_class = None

# claude 수정 (2026-11-30): 공유 필터 미리보기가 바뀌는 행마다 돌려주는 바뀌기 전 값의 칸(행 번호 no 는 따로 붙인다)
PREVIEW_ROW_FIELDS = ('sp', 'sd', 'pp', 'st', 'new_or_copy')


# claude 수정 (2026-11-27): 공유 필터 자동 적용 전환 — 미리보기 추가, 추가·수정 저장 시 진행 중 문서 일괄 적용
class LayerFilterSetViewSet(viewsets.ModelViewSet):
    """J/O-layer 공유 필터 CRUD + 미리보기. 목록 조회는 ?table=J|O 쿼리 파라미터 필수.

    추가(POST)·수정(PATCH/PUT)을 저장하면 같은 트랜잭션에서 그 표의 공유 필터 **전체**를 `LayerFilterSet.target_documents` 의
    문서 전체에 적용하고(2026-11-28), 응답에 `applied: {document_count, row_count}` 를 싣는다. 삭제는 이미 바뀐 행을 되돌리지 않는다.
    화면은 저장 전에 `preview/` 로 바뀔 문서·행 수를 먼저 보여 준다(사용자 결정 2026-11-27).
    """
    queryset = LayerFilterSet.objects.all()
    serializer_class = LayerFilterSetSerializer
    permission_classes = [CanManageLayerFilter]
    pagination_class = None
    filter_backends = []

    def get_queryset(self):
        qs = super().get_queryset()
        table = self.request.query_params.get('table')
        return qs.filter(table=table) if table else qs

    # claude 수정 (2026-11-28): 필터 하나가 아니라 그 표의 공유 필터 전체(words 목록)를 한 번에 적용하도록 변경
    @staticmethod
    # claude 수정 (2026-11-30): 미리보기에 바뀌는 행의 바뀌기 전 값(행 번호·SP·SD·PP·ST·요청 기준)을 싣기 위해 details 옵션 추가
    def _collect_changes(table, words_list, lock=False, details=False):
        """words_list(필터 키워드 목록)를 대상 문서에 한 번에 적용했을 때 바뀌는 문서별
        (문서, 바뀐 data, 바뀐 행 수, 바뀐 행 상세) 목록.

        lock=True 면 대상 문서를 select_for_update 로 다시 읽어 잠근 뒤 계산한다(실제 적용용).
        details=True 면 바뀐 행마다 바뀌기 **전** 값 `{no, sp, sd, pp, st, new_or_copy}`(no 는 표의 1부터 행 번호)를
        네 번째 값에 담는다(미리보기용). False 면 빈 리스트.
        """
        rows_key = LayerFilterSet.ROWS_KEYS[table]
        changes = []
        for doc in LayerFilterSet.target_documents(table):
            if lock:
                doc = RequestDocument.objects.select_for_update().get(pk=doc.pk)
            try:
                data = json.loads(doc.additional_notes or '{}')
            except (json.JSONDecodeError, TypeError):
                continue  # 손상된 문서는 건너뛴다(다른 문서 적용을 막지 않는다)
            rows = data.get(rows_key) or []
            before = [dict(r) for r in rows] if details else []
            count = LayerFilterSet.clear_matched_rows(table, rows, words_list)
            if count:
                data[rows_key] = rows
                changed_rows = [
                    {
                        'no': idx + 1,
                        **{field: prev.get(field) or '' for field in PREVIEW_ROW_FIELDS},
                    }
                    for idx, (prev, row) in enumerate(zip(before, rows))
                    if not LayerFilterSet.is_applied_row(prev) and LayerFilterSet.is_applied_row(row)
                ]
                changes.append((doc, data, count, changed_rows))
        return changes

    def _apply_to_documents(self, table):
        """그 표(table)의 저장된 공유 필터 **전체**를 대상 문서에 한 번에 적용하고 {document_count, row_count} 를 돌려준다.

        필터 하나만 적용하면 그보다 먼저 만든 필터가 아직 적용되지 않은 문서(배포 전부터 진행 중·MASTER 상신 등)가
        남는다 — 공유 필터는 항상 전부 적용되는 규칙이므로 저장할 때마다 전체를 다시 확인한다(사용자 결정 2026-11-28).
        """
        words_list = list(LayerFilterSet.objects.filter(table=table).values_list('words', flat=True))
        changes = self._collect_changes(table, words_list, lock=True)
        for doc, data, _count, _rows in changes:
            # claude 수정 (2026-12-30): J 공유 필터로 P 합의 뒤 매칭이 빠져도 바꾼 사람·때를 남긴다
            matches = extra_match.current_matches(doc)
            doc.additional_notes = json.dumps(data, ensure_ascii=False)
            doc.save(update_fields=['additional_notes'])
            extra_match.record_change(doc, matches, self.request.user)
        return {'document_count': len(changes), 'row_count': sum(c for _d, _data, c, _r in changes)}

    @transaction.atomic
    def create(self, request, *args, **kwargs):
        response = super().create(request, *args, **kwargs)
        response.data['applied'] = self._apply_to_documents(response.data['table'])
        return response

    @transaction.atomic
    def update(self, request, *args, **kwargs):
        response = super().update(request, *args, **kwargs)
        response.data['applied'] = self._apply_to_documents(response.data['table'])
        return response

    @action(detail=False, methods=['post'], url_path='preview')
    def preview(self, request):
        """`{table, words, id?}` 필터를 지금 저장하면 바뀔 진행 중 문서·행 수(저장·변경 없음).

        저장 시와 같이 **그 표의 공유 필터 전체 + 지금 입력한 키워드**로 계산한다. 수정 미리보기는 `id`(수정 중인 필터)를
        보내면 그 필터의 옛 키워드 대신 새 키워드를 쓴다. 이미 X+미진행인 행은 세지 않는다.
        응답: `{document_count, row_count, documents: [{id, title, status, row_count, rows}]}` —
        `rows` 는 바뀌는 행의 바뀌기 전 값 `[{no, sp, sd, pp, st, new_or_copy}]`(2026-11-30).
        """
        table = request.data.get('table')
        serializer = self.get_serializer(data={'table': table, 'label': 'preview', 'words': request.data.get('words')})
        serializer.is_valid(raise_exception=True)
        others = LayerFilterSet.objects.filter(table=table)
        editing_id = request.data.get('id')
        if editing_id not in (None, ''):
            try:
                others = others.exclude(pk=int(editing_id))
            except (TypeError, ValueError):
                return Response({'error': 'id 는 숫자여야 합니다.'}, status=status.HTTP_400_BAD_REQUEST)
        words_list = list(others.values_list('words', flat=True)) + [serializer.validated_data['words']]
        # claude 수정 (2026-11-30): 문서별로 바뀌는 행의 바뀌기 전 값(rows)을 함께 돌려준다 — 저장 전 직접 확인용(사용자 요청)
        changes = self._collect_changes(table, words_list, details=True)
        return Response({
            'document_count': len(changes),
            'row_count': sum(c for _d, _data, c, _r in changes),
            'documents': [
                {'id': doc.id, 'title': doc.title, 'status': doc.status, 'row_count': count, 'rows': changed_rows}
                for doc, _data, count, changed_rows in changes
            ],
        })


class AdminNoticeViewSet(viewsets.ModelViewSet):
    """공지사항 (읽기: 모두, 쓰기: MASTER 전용)"""
    queryset = AdminNotice.objects.order_by('-is_pinned', '-date', '-created_at')
    serializer_class = AdminNoticeSerializer
    permission_classes = [IsMasterOrReadOnly]
    pagination_class = None
    filter_backends = []

    @action(detail=False, methods=['get'])
    def latest(self, request):
        """가장 최근에 수정된 공지 1개 반환 (Navbar 배지 판별용)"""
        notice = AdminNotice.objects.order_by('-updated_at').first()
        if not notice:
            return Response(None)
        return Response(AdminNoticeSerializer(notice).data)


HEALTH_CHECK_ALLOWED_ADDRS = ('127.0.0.1', '::1')


# claude 수정 (2026-10-23): 외부 공개 차단 — 컨테이너 안 Docker healthcheck(루프백)만 허용, DB 오류 원문 응답 제거
@require_GET
def health_check(request):
    """헬스체크 엔드포인트 - DB 연결 상태 확인

    호출자는 backend 컨테이너 안의 Docker healthcheck 뿐이라 루프백 접속만 받는다.
    nginx 를 거친 요청(REMOTE_ADDR=nginx 컨테이너, X-Forwarded-For 있음)과 공개 포트로 직접 들어온 외부 요청은 403.
    """
    if (request.META.get('REMOTE_ADDR') not in HEALTH_CHECK_ALLOWED_ADDRS
            or 'HTTP_X_FORWARDED_FOR' in request.META):
        return JsonResponse({'detail': str(PermissionDenied.default_detail)}, status=403)
    try:
        conn = connections['default']
        conn.cursor()
        return JsonResponse({'status': 'healthy', 'db': 'connected'})
    except Exception:
        logging.getLogger(__name__).exception('[HealthCheck] DB 연결 실패')
        return JsonResponse({'status': 'unhealthy', 'db': 'disconnected'}, status=503)


# claude 수정 (2026-10-23): 무인증 조회 차단(R-08) — 운영은 로그인 필요, 개발은 다른 API 와 같이 허용
@api_view(['GET'])
@permission_classes([IsAuthenticatedInProd])
def form_options_process(request):
    """{{request.line}} → {{request.process_selection}} 목록"""
    from .models import ProcessProduct as CP
    line = request.GET.get('line', '')
    if not line:
        return JsonResponse({'options': []})
    options = list(
        CP.objects
        .filter(line=line)
        .values_list('process', flat=True)
        .distinct()
        .order_by('process')
    )
    return JsonResponse({'options': options})


# claude 수정 (2026-10-23): 무인증 조회 차단(R-08) — 운영은 로그인 필요, 개발은 다른 API 와 같이 허용
@api_view(['GET'])
@permission_classes([IsAuthenticatedInProd])
def form_options_products(request):
    """{{request.line}} + {{request.process_selection}} → {{request.partid_selection}} 목록
    (process 는 선택 사항, process_id 도 선택 사항 — {{request.process_id}} 를 먼저 골랐을 때 그에 맞는 제품이름만 좁힌다)
    """
    line = request.GET.get('line', '')
    process = request.GET.get('process', None)  # None 으로 설정하여 파라미터 유무 확인
    process_id = request.GET.get('process_id', None)
    if not line:
        return JsonResponse({'options': []})

    # process 파라미터가 있으면 필터링, 없으면 {{request.line}} 에 해당하는 모든 제품 반환
    queryset = ProcessProduct.objects.filter(line=line)
    if process is not None and process != '':
        queryset = queryset.filter(process=process)
    if process_id is not None and process_id != '':
        # ProductProcessId 에는 process(조합법) 컬럼이 없어 product_name 으로만 연결된다.
        matching_products = ProductProcessId.objects.filter(
            line=line, process_id=process_id
        ).values_list('product_name', flat=True)
        queryset = queryset.filter(product_name__in=matching_products)

    options = list(
        queryset
        .values_list('product_name', flat=True)
        .distinct()
        .order_by('product_name')
    )
    return JsonResponse({'options': options})

# claude 수정 (2026-10-23): 무인증 조회 차단(R-08) — 운영은 로그인 필요, 개발은 다른 API 와 같이 허용
@api_view(['GET'])
@permission_classes([IsAuthenticatedInProd])
def form_options_process_id(request):
    """{{request.line}} + {{request.partid_selection}} → {{request.process_id}} 목록
    (product 없이 process(조합법)만 와도 동작 — {{request.line}}+{{request.process_selection}} 범위 전체 조리법 목록)
    """
    line = request.GET.get('line', '')
    product = request.GET.get('product', '')
    process = request.GET.get('process', '')
    if not line:
        return JsonResponse({'options': []})

    if product:
        queryset = ProductProcessId.objects.filter(line=line, product_name=product)
    elif process:
        # ProductProcessId 에는 process(조합법) 컬럼이 없어 ProcessProduct 를 거쳐 product_name 으로 연결한다.
        matching_products = ProcessProduct.objects.filter(
            line=line, process=process
        ).values_list('product_name', flat=True)
        queryset = ProductProcessId.objects.filter(line=line, product_name__in=matching_products)
    else:
        return JsonResponse({'options': []})

    options = list(
        queryset
        .values_list('process_id', flat=True)
        .distinct()
        .order_by('process_id')
    )
    return JsonResponse({'options': options})


# claude 수정 (2026-10-23): 무인증 조회 차단(R-08) — 운영은 로그인 필요, 개발은 다른 API 와 같이 허용. 조회 실패 시 예외 원문(접속 정보 등)은 응답에 싣지 않고 로그로만 남긴다
@api_view(['GET'])
@permission_classes([IsAuthenticatedInProd])
def form_options_job_file_layer(request):
    """{{request.line}} + {{request.process_id}} → JOB FILE layer 정보 (eqptype='PMAINF')

    2026-09부터 `PhotoStepS{N}` 테이블 자체가 PMAINF 전용으로 적재되지만, 아래 eqptype 필터는
    그대로 둔다 - 적재 조건이 바뀌어도 조회 의미가 코드에 남아 있도록 하기 위함이다.
    """
    import logging
    logger = logging.getLogger(__name__)
    
    line = request.GET.get('line', '')
    process = request.GET.get('process', '')

    if not line or not process:
        return JsonResponse({'options': []})

    if line not in layer_drift.JOB_FILE_MODEL_MAP:
        logger.warning(f"[JOB_FILE_LAYER] 알 수 없는 {{request.line}}: {line}")
        return JsonResponse({'options': []})

    try:
        options = layer_drift.get_job_file_layer_rows(line, process)
        logger.info(f"[JOB_FILE_LAYER] {len(options)}건 조회 성공: {line}, {process}")
        return JsonResponse({'options': options})

    except Exception as e:
        # claude 수정 (2026-11-16): 조회 실패를 0건(200 빈 목록)과 구분해 502 로 응답한다 — 화면이 '데이터 없음'으로 보고
        # 표를 비운 채 상신하면 J/O 결재가 빠질 수 있었다. 예외 원문(접속 정보 등)은 응답에 싣지 않는다.
        logger.error(f"[JOB_FILE_LAYER] 조회 실패: {e}")
        return JsonResponse({'options': [], 'error': 'layer 정보 조회에 실패했습니다.'}, status=502)


# claude 수정 (2026-10-23): 무인증 조회 차단(R-08) — 운영은 로그인 필요, 개발은 다른 API 와 같이 허용. 조회 실패 시 예외 원문(접속 정보 등)은 응답에 싣지 않고 로그로만 남긴다
@api_view(['GET'])
@permission_classes([IsAuthenticatedInProd])
def form_options_ovl_layer(request):
    """{{request.line}} + {{request.process_id}} → OVL layer 정보 (eqptype='POVLAY')"""
    import logging
    logger = logging.getLogger(__name__)

    line = request.GET.get('line', '')
    process = request.GET.get('process', '')

    if not line or not process:
        return JsonResponse({'options': []})

    if line not in layer_drift.OVL_MODEL_MAP:
        logger.warning(f"[OVL_LAYER] 알 수 없는 {{request.line}}: {line}")
        return JsonResponse({'options': []})

    try:
        options = layer_drift.get_ovl_layer_rows(line, process)
        logger.info(f"[OVL_LAYER] {len(options)}건 조회 성공: {line}, {process}")
        return JsonResponse({'options': options})

    except Exception as e:
        # claude 수정 (2026-11-16): 조회 실패를 0건(200 빈 목록)과 구분해 502 로 응답한다 — 화면이 '데이터 없음'으로 보고
        # 표를 비운 채 상신하면 J/O 결재가 빠질 수 있었다. 예외 원문(접속 정보 등)은 응답에 싣지 않는다.
        logger.error(f"[OVL_LAYER] 조회 실패: {e}")
        return JsonResponse({'options': [], 'error': 'layer 정보 조회에 실패했습니다.'}, status=502)


# claude 수정 (2026-10-23): 무인증 조회 차단(R-08) — 운영은 로그인 필요, 개발은 다른 API 와 같이 허용. 조회 실패 시 예외 원문(접속 정보 등)은 응답에 싣지 않고 로그로만 남긴다
@api_view(['GET'])
@permission_classes([IsAuthenticatedInProd])
def form_options_extra_layer(request):
    """{{request.line}} + {{request.process_id}} → XXXXXX layer 정보 (eqptype 임시값).

    Job-file/OVL layer 조회 API와 대칭적으로 신설 — 현재 요청서 작성 화면에서 호출하는 곳은
    없고, layer_drift.capture_extra_layer_snapshot()이 상신 시점 스냅샷 캡처에 내부적으로 쓰는
    layer_drift.get_extra_layer_rows()와 동일한 조회를 API로도 노출해둔다(통일성 목적).
    """
    import logging
    logger = logging.getLogger(__name__)

    line = request.GET.get('line', '')
    process = request.GET.get('process', '')

    if not line or not process:
        return JsonResponse({'options': []})

    if line not in layer_drift.EXTRA_MODEL_MAP:
        logger.warning(f"[EXTRA_LAYER] 알 수 없는 {{request.line}}: {line}")
        return JsonResponse({'options': []})

    try:
        options = layer_drift.get_extra_layer_rows(line, process)
        logger.info(f"[EXTRA_LAYER] {len(options)}건 조회 성공: {line}, {process}")
        return JsonResponse({'options': options})

    except Exception as e:
        logger.error(f"[EXTRA_LAYER] 조회 실패: {e}")
        return JsonResponse({'options': []})


# claude 수정 (2026-10-23): 업로드 저장 확장자를 원본 파일명이 아니라 실제 내용으로 정한다 (B-02 — .svg/.html 위장 업로드 차단)
# Pillow 가 판별한 포맷 → 저장 확장자. 여기 없는 포맷(SVG 등)은 업로드를 거부한다.
UPLOAD_IMAGE_FORMAT_EXT = {'PNG': 'png', 'JPEG': 'jpg', 'GIF': 'gif', 'WEBP': 'webp'}
UPLOAD_IMAGE_ALLOWED_LABEL = 'png/jpg/gif/webp'
# 동영상 컨테이너 시그니처: MP4 는 4~8 바이트가 'ftyp', WebM 은 EBML 헤더 + DocType 'webm'.
# QuickTime(.mov) 은 ftyp major brand 가 'qt  ' 라 허용하지 않는다(MP4 와 구분).
VIDEO_SIGNATURE_READ_BYTES = 64
MP4_FTYP_MARKER = b'ftyp'
QUICKTIME_MAJOR_BRAND = b'qt  '
WEBM_EBML_MAGIC = b'\x1a\x45\xdf\xa3'
WEBM_DOCTYPE = b'webm'
UPLOAD_VIDEO_ALLOWED_LABEL = 'mp4/webm'
# claude 수정 (2026-10-23): 저장 실패 응답에 예외 원문(서버 파일 경로 등)을 싣지 않는다 — 원문은 logger 로만 (B-76)
UPLOAD_FAILED_MESSAGE = '업로드 실패'


def _detect_image_ext(upload):
    """업로드 이미지의 실제 포맷을 Pillow 로 판별해 저장 확장자를 돌려준다. 허용 외 포맷·손상 파일은 None."""
    try:
        with Image.open(upload) as img:
            image_format = img.format
            img.verify()
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError, Image.DecompressionBombError):
        return None
    finally:
        upload.seek(0)
    return UPLOAD_IMAGE_FORMAT_EXT.get(image_format)


def _detect_video_ext(upload):
    """업로드 동영상의 앞부분 바이트(컨테이너 시그니처)로 저장 확장자를 돌려준다. 허용 외 형식은 None."""
    head = upload.read(VIDEO_SIGNATURE_READ_BYTES)
    upload.seek(0)
    if head[4:8] == MP4_FTYP_MARKER and head[8:12] != QUICKTIME_MAJOR_BRAND:
        return 'mp4'
    if head.startswith(WEBM_EBML_MAGIC) and WEBM_DOCTYPE in head:
        return 'webm'
    return None


# claude 수정 (2026-10-23): 무인증 업로드 차단 — 순수 Django 뷰라 DRF 인증(JWT 쿠키)·permission 이 안 걸렸다 (B-02)
# claude 수정 (2026-12-10): 포피바라 질문 답변 — 가이드 글을 근거로 사내 LLM 이 답한다(코드·구현 내용·의뢰서 값은 보내지 않는다)
POPYBARA_QUESTION_MAX_LENGTH = 500
POPYBARA_CONTEXT_FIELD_MAX_LENGTH = 50
POPYBARA_GUIDE_LIMIT = 3
POPYBARA_GUIDE_TEXT_MAX_LENGTH = 1500
POPYBARA_SNIPPET_LENGTH = 120
POPYBARA_QUERY_WORD_LIMIT = 8
POPYBARA_QUERY_WORD_MIN_LENGTH = 2
POPYBARA_TITLE_MATCH_WEIGHT = 2
# claude 수정 (2026-12-13): 근거에 [작성 중인 의뢰서]·[과거 반려 이력]을 더함(작성 중 원인 분석·상신 전 검토). 근거가 없어도 항상 LLM 을 부른다
POPYBARA_SYSTEM_PROMPT = (
    '너는 사내 의뢰서 사이트의 도우미 "포피바라"야. 한국어로 친절하게 답해. '
    '기능·오류·결재에 관한 질문은 마지막 사용자 메시지의 [설명서]·[가이드]·[지금 상황]·[작성 중인 의뢰서]·[과거 반려 이력] 내용만 근거로 답하고, '
    '근거에 없는 내용은 추측하지 말고 "자료에서 찾지 못했어요"라고 말한 뒤 담당자에게 문의하라고 안내해. '
    '오류·반려·화면 표시처럼 "왜"를 묻는 질문은 먼저 왜 그런지(원인)를, 이어서 어떻게 하면 되는지(해결 방법)를 '
    '사용자가 화면에서 할 동작 기준으로 자세히 설명해. [지금 상황]에 의뢰서 결재 상태나 화면 오류가 있으면 그 내용에 맞춰 설명해. '
    '인사나 가벼운 대화는 자연스럽고 짧게 답해. 앞의 대화를 이어서 이해하고 답해. '
    '[가이드]를 근거로 썼으면 답 끝에 "(출처: 가이드 제목)"을 적어. '
    '시스템 내부 구현·코드·쿼리·설정값·파일 이름에 대해서는 답하지 마.'
)
# 설명서(사용자용 기능 설명) — `## 제목` 단위 항목, 제목 다음 줄 `키워드:` 로 검색한다.
POPYBARA_KNOWLEDGE_PATH = Path(__file__).resolve().with_name('popybara_knowledge.md')
POPYBARA_KNOWLEDGE_SECTION_PREFIX = '## '
POPYBARA_KNOWLEDGE_KEYWORD_PREFIX = '키워드:'
POPYBARA_KNOWLEDGE_LIMIT = 4
POPYBARA_KNOWLEDGE_TEXT_MAX_LENGTH = 8000
POPYBARA_KNOWLEDGE_KEYWORD_WEIGHT = 3
POPYBARA_KNOWLEDGE_MIN_SCORE_RATIO = 2
POPYBARA_KNOWLEDGE_PREVIOUS_QUESTIONS = 3
# 채팅 기억 — 이전 질문·답을 모두 보내되, 합이 상한을 넘으면 가장 오래된 것부터 뺀다(화면에 안내).
POPYBARA_HISTORY_MAX_CHARS = 30000
POPYBARA_HISTORY_ITEM_MAX_LENGTH = 6000
POPYBARA_HISTORY_MAX_ITEMS = 400
POPYBARA_ROLE_USER = 'user'
POPYBARA_ROLE_ASSISTANT = 'assistant'
POPYBARA_HISTORY_ROLES = (POPYBARA_ROLE_USER, POPYBARA_ROLE_ASSISTANT)
# 지금 상황 — 화면 검증 오류 문구, 열람 중인 의뢰서의 결재 상태(이름·라인·제품·작성자 제외, 반려 단계 의견만).
POPYBARA_ERROR_MESSAGES_LIMIT = 20
POPYBARA_ERROR_MESSAGE_MAX_LENGTH = 300
POPYBARA_STEP_COMMENT_MAX_LENGTH = 500
POPYBARA_DOC_STATUS_LABELS = {
    'draft': '임시저장', 'submitted': '상신됨', 'under_review': '검토중',
    'pause': 'PAUSE(중단)', 'approved': '결재완료', 'rejected': '반려됨',
}
POPYBARA_AGENT_LABELS = {
    'PL': 'PL 검토(PL)', 'SA': '영업/기술지원 합의자(SA)', 'R': 'RFG(R)', 'RV': 'RFG 검토자(RV)',
    'RS': 'System R(RS)', 'P': 'PHPSI(P)', 'PV': 'PHPSI 검토자(PV)', 'Q': 'QQQ(Q)', 'QV': 'QQQ 검토자(QV)',
    'J': 'JOB(J)', 'O': 'OVL(O)',
    'E': 'MASK(E)', 'EV': 'MASK 검토자(EV)', 'RA': 'R 후결자(RA)', 'PA': '제품 후결자(PA)',
}
# claude 수정 (2026-12-28): Q 단계 추가 — P 가 끝나야 만들어지므로 그 전에는 '해당없음'이 아니라 차례 전으로 알려 준다
POPYBARA_Q_NOT_OPEN = f'{POPYBARA_AGENT_LABELS["Q"]} {POPYBARA_AGENT_LABELS["P"]} 합의가 끝나면 열림'
# 같은 구역에서 함께 만들어지는 본 단계(검토자 RV·PV·QV·EV 는 지정할 때만 생겨 '해당없음' 판정에서 뺀다).
POPYBARA_REVIEWER_AGENTS = ('RV', 'PV', 'QV', 'EV')
POPYBARA_STEP_UNASSIGNED = '대기중'
POPYBARA_STEP_IN_REVIEW = '검토중'
POPYBARA_STEP_ACTION_LABELS = {'approved': '합의', 'rejected': '반려', 'skip': '건너뜀'}

# claude 수정 (2026-12-13): X 에이전트 경로 — X 에는 [금지 지시 + (의뢰서 화면이면) 작성 중 의뢰서·검토 지시·과거 반려 이력 + 질문]을 보낸다(작성자 등 사람 정보 미전송).
# 작업 id(X 세션 id)는 사용자 id 와 함께 서명해 화면에 넘기고, 조회·중단 때 다른 사용자의 작업이면 404 로 막는다.
POPYBARA_AGENT_INSTRUCTION = (
    '너는 사내 의뢰서 사이트의 도우미 "포피바라"야. 아래 질문에 사이트 사용자가 화면에서 하는 동작 기준으로 '
    '한국어로 짧고 친절하게 답해. 파일을 수정하거나 명령을 실행하지 마. '
    '소스 코드, 파일 경로·파일 이름, 함수·클래스·변수·필드 이름, 쿼리, 설정값, 내부 구현은 절대 언급하거나 인용하지 마. '
    '모르는 내용은 추측하지 말고 담당자에게 문의하라고 안내해.'
)
# claude 수정 (2026-12-15): X 에도 [지금 상황](열람 의뢰서 결재 상태·화면 오류 문구)을 보낸다 — 결재 현황을 근거로 답하게(채팅 기록은 보내지 않음, 사용자 결정)
POPYBARA_AGENT_SITUATION_INSTRUCTION = (
    '[지금 상황]은 사용자가 보고 있는 화면의 오류 문구와, 결재 현황에서 열어 둔 의뢰서의 결재 상태다. '
    '질문이 이와 관련되면 그 내용에 맞춰 원인 → 해결 방법 순서로 설명해.'
)
# claude 수정 (2026-12-15): X 도구 기록 감사 로그에 남기는 경로·패턴 최대 길이(줄바꿈 등은 repr 로 이스케이프)
POPYBARA_AUDIT_LOG_VALUE_MAX_LENGTH = 200
# claude 수정 (2026-12-13): 작성 중 의뢰서 원인 분석·상신 전 검토 — 화면이 만든 입력값 글([#번호] 칸 이름: 값)과
# 과거 사람 반려 이력을 X·LLM 에 함께 보낸다(사용자 결정: 입력값 전체, 작성자 등 사람 정보 제외). 답은 값을 옮기지 않고 [#번호]·칸 이름으로 말한다.
POPYBARA_FORM_TEXT_MAX_LENGTH = 20000
POPYBARA_FORM_INSTRUCTION = (
    '[작성 중인 의뢰서]는 사용자가 지금 작성 중인 의뢰서 입력값이다. 각 줄 앞의 [#번호]는 그 칸(또는 표의 행)을 가리킨다. '
    '막히는 이유를 물으면 입력값·화면 오류·설명서를 근거로 원인 → 고치는 법 순서로 설명해. '
    '특정 칸이나 행을 말할 때는 반드시 그 [#번호]를 함께 적고(예: [#12]) 단계·행 번호·칸 이름으로 말해. '
    '입력값 자체는 답에 그대로 옮겨 적지 마.'
)
POPYBARA_REVIEW_INSTRUCTION = (
    '지금은 상신 전 검토 요청이다. [과거 반려 이력]의 반려 사유와 그때 의뢰서 내용을 보고, '
    '[작성 중인 의뢰서]에서 같은 이유로 반려될 수 있는 부분을 찾아라. '
    '찾은 항목마다 한 줄씩 "[#번호] 단계·칸 이름 — 반려될 수 있는 이유 — 고치는 법" 형식으로 적어. '
    '근거가 약한 추측은 하지 말고, 찾지 못했으면 "반려될 만한 부분을 찾지 못했어요"라고 말해. 상신 여부는 사용자가 정한다.'
)
# 과거 반려 이력 — 사람이 낸 반려만(System R·변경 감지 자동반려·사유 없는 반려 제외), 최근 순, 반려자·작성자 이름·제목 제외.
POPYBARA_REVIEW_REJECTION_LIMIT = 30
POPYBARA_REVIEW_REJECTION_DOC_MAX_LENGTH = 2000
POPYBARA_REVIEW_REJECTION_TOTAL_MAX_LENGTH = 30000
POPYBARA_REVIEW_COMMENT_MAX_LENGTH = 500
POPYBARA_REVIEW_KNOWLEDGE_QUERY = '반려 재상신 자동반려 검증 오류'
POPYBARA_SYSTEM_R_AGENT = 'RS'
# 과거 반려 당시 의뢰서를 글로 바꿀 때 쓰는 칸 이름표 — 화면(i18n)이 보내 준다. 그룹별 {키: 화면 이름}.
POPYBARA_FIELD_LABEL_DETAIL = 'detail'
POPYBARA_FIELD_LABEL_TABLES = {'jayer': ('jayerRows', 'J-ayer'), 'oayer': ('oayerRows', 'O-ayer'), 'bb': ('bbRows', '뼈찜')}
POPYBARA_FIELD_LABEL_MAX_ITEMS = 300
POPYBARA_FIELD_LABEL_MAX_LENGTH = 60
POPYBARA_FIELD_VALUE_MAX_LENGTH = 300
# 이름표에 들어와도 보내지 않는 사람 정보 칸(후결자·합의자 목록·미지정 사유).
POPYBARA_PERSON_DETAIL_KEYS = frozenset({'post_approvers', 'sales_agreers', 'sales_agreer_none_reason'})
POPYBARA_JOB_SALT = 'popybara-agent-job'
POPYBARA_JOB_MAX_AGE_SECONDS = 60 * 60
POPYBARA_STATUS_RUNNING = 'running'
POPYBARA_STATUS_DONE = 'done'
POPYBARA_STATUS_FALLBACK = 'fallback'
POPYBARA_SOURCE_AGENT = 'agent'
POPYBARA_SOURCE_LLM = 'llm'
# claude 수정 (2026-12-13): AI 분석(X)만 쓰기로 한 질문을 X 가 받지 못했을 때의 응답 mode — LLM 으로 넘기지 않는다
POPYBARA_MODE_AGENT_FAILED = 'agent_failed'
POPYBARA_TRUTHY = ('true', '1')
# X 답변에 코드·구현 내용이 드러나면 그 답을 버리고 LLM 으로 넘긴다(패턴 기반 — X 쪽 에이전트 설정이 1차 방어선).
POPYBARA_CODE_LEAK_PATTERNS = [re.compile(p) for p in (
    r'```',                                                                      # 코드 블록
    r'(?i)\b(backend|frontend|src|api|scripts|config|migrations|components|pages|locales|settings)/',  # 소스 경로
    r'(?i)[\w-]\.(py|pyc|tsx?|jsx?|sql|json|ya?ml|css|scss|html|sh|ini|cfg|toml)\b',  # 소스 파일 확장자
    r'(?i)(^|\s)\.env\b',                                                        # 설정 파일
    r'\b(def|class|function|import|const|let|var|return|async|await)\s+[A-Za-z_]\w*',  # 코드 키워드
    r'\b[A-Za-z_]\w*\.[A-Za-z_]\w*\s*\(',                                        # 메서드 호출 obj.method(
    r'\b[a-z][a-z0-9]*_[a-z0-9_]+\b',                                            # snake_case 식별자(함수·필드 이름)
    r'\b[a-z]+[A-Z]\w*\s*\(',                                                    # camelCase 함수 호출
    # claude 수정 (2026-12-13): 키·인증서 파일 확장자와 파스칼케이스 클래스 이름도 막는다(취약점 분석 — 이전엔 그대로 통과)
    r'(?i)[\w-]\.(key|pem|crt|cer|p12|pfx|jks)\b',                               # 키·인증서 파일 확장자
    r'(?<![A-Za-z0-9_])[A-Z][a-z0-9]+(?:[A-Z][a-z0-9]+)+(?![A-Za-z0-9_])',       # 파스칼케이스 클래스 이름(RequestDocumentViewSet)
)]
# claude 수정 (2026-12-13): X 답변 비밀 유출 검사 — 실제 비밀값 대조·비밀 형식·SQL(보조 안전망, X_PROJECT_DIR 분리가 근본 대책)
# 대조할 비밀값: settings 이름 / 코드가 os.environ 에서 바로 읽는 환경변수 이름. DB 비밀번호는 DATABASES, 외부 API 키는 external_api_keys() 에서 따로 읽는다.
POPYBARA_SECRET_SETTING_NAMES = (
    'SECRET_KEY', 'EMAIL_HOST_PASSWORD', 'EXTERNAL_DB_PASSWORD', 'LLM_API_KEY', 'X_API_KEY', 'DXHUB_API_KEY',
    'OIDC_RP_CLIENT_SECRET', 'SERVICE_JWT_SECRET_KEY',
)
POPYBARA_SECRET_ENV_NAMES = ('MYSQL_ROOT_PASSWORD', 'DCQ_PASSWORD', 'RTDB_PASSWORD', 'BDQ_PASSWORD')
# 영문·숫자만 남긴 길이가 이보다 짧은 비밀값은 일반 글자와 우연히 겹칠 수 있어 대조하지 않는다.
POPYBARA_SECRET_MIN_LENGTH = 8
POPYBARA_SECRET_KIND_VALUE = 'value'
POPYBARA_SECRET_KIND_FORMAT = 'format'
POPYBARA_SECRET_KIND_SQL = 'sql'
POPYBARA_SECRET_FORMAT_PATTERNS = [re.compile(p) for p in (
    r'-----BEGIN',                                                               # PEM 개인키·인증서 머리글
    r'(?<![A-Za-z0-9_])[A-Z][A-Z0-9]*_[A-Z0-9_]*[A-Z0-9](?![A-Za-z0-9_])',       # 대문자 환경변수 이름(LLM_API_KEY)
    r'(?<![A-Za-z0-9_])\.env(?![A-Za-z0-9_])',                                   # 괄호·따옴표 안을 포함한 .env
    r'(?<![A-Za-z0-9_+\-])(?=[A-Za-z0-9_+\-]*\d)(?=[A-Za-z0-9_+\-]*[A-Za-z])[A-Za-z0-9_+\-]{24,}',  # 영문·숫자 섞인 24자 이상 토큰('/' 제외 — URL 오탐 방지)
    r'(?<![A-Za-z0-9])(?:[A-Za-z0-9]\s+){7,}[A-Za-z0-9](?![A-Za-z0-9])',         # 한 글자씩 띄운 영문·숫자 8개 이상
)]
POPYBARA_SQL_PATTERNS = [re.compile(p) for p in (
    r'(?is)(?<![A-Za-z])select(?![A-Za-z]).{1,200}?(?<![A-Za-z])from(?![A-Za-z])',
    r'(?i)(?<![A-Za-z])insert\s+into(?![A-Za-z])',
    r'(?is)(?<![A-Za-z])update\s+\S+\s+set(?![A-Za-z])',
    r'(?i)(?<![A-Za-z])delete\s+from(?![A-Za-z])',
)]


def _popybara_words(question):
    """질문을 검색 단어로 나눈다(2글자 이상, 앞에서부터 최대 POPYBARA_QUERY_WORD_LIMIT 개, 중복 제거)."""
    words = []
    for w in re.findall(r'[0-9A-Za-z가-힣_+/-]+', question):
        w = w.strip().lower()
        if len(w) >= POPYBARA_QUERY_WORD_MIN_LENGTH and w not in words:
            words.append(w)
    return words[:POPYBARA_QUERY_WORD_LIMIT]


def _popybara_guide_text(html_content):
    """가이드 본문 HTML 을 글자만 남겨 공백을 정리하고 길이를 자른다."""
    text = html_lib.unescape(strip_tags(html_content or ''))
    text = re.sub(r'\s+', ' ', text).strip()
    return text[:POPYBARA_GUIDE_TEXT_MAX_LENGTH]


def _popybara_snippet(html_content):
    """가이드 목록에 보여 줄 본문 앞부분(LLM 답변이 없을 때 화면이 그대로 보여 준다)."""
    text = _popybara_guide_text(html_content)
    return text if len(text) <= POPYBARA_SNIPPET_LENGTH else text[:POPYBARA_SNIPPET_LENGTH] + '…'


def _popybara_find_guides(question):
    """질문 단어가 제목(가중치 2)·내용(1)에 많이 들어간 가이드 순으로 최대 POPYBARA_GUIDE_LIMIT 건."""
    words = _popybara_words(question)
    if not words:
        return []
    cond = Q()
    for w in words:
        cond |= Q(title__icontains=w) | Q(content__icontains=w)
    scored = []
    for g in Guide.objects.filter(cond):
        title = g.title.lower()
        body = _popybara_guide_text(g.content).lower()
        score = sum(POPYBARA_TITLE_MATCH_WEIGHT * (w in title) + (w in body) for w in words)
        scored.append((score, g.updated_at, g))
    scored.sort(key=lambda x: (x[0], x[1]), reverse=True)
    return [g for _, _, g in scored[:POPYBARA_GUIDE_LIMIT]]


def _popybara_leaks_code(answer):
    """X 답변에 코드·파일 경로·함수·필드 이름 같은 구현 내용이 보이는가."""
    return any(p.search(answer) for p in POPYBARA_CODE_LEAK_PATTERNS)


def _popybara_compact(text):
    """영문·숫자만 남기고 소문자로 바꾼다(띄어 쓰기·구분자로 비밀값을 쪼개 우회하는 것을 막는다)."""
    return re.sub(r'[^0-9a-z]', '', (text or '').lower())


def _popybara_secret_values():
    """대조할 비밀값 목록(영문·숫자만 남긴 소문자, POPYBARA_SECRET_MIN_LENGTH 미만·빈 값 제외)."""
    raw = [getattr(settings, name, '') for name in POPYBARA_SECRET_SETTING_NAMES]
    raw.append(settings.DATABASES.get('default', {}).get('PASSWORD', ''))
    # claude 수정 (2026-12-30): EXTERNAL_API_KEY 에 키가 여러 개 들어가므로 문장 전체가 아니라 키마다 대조한다
    full_key, match_keys = external_api_keys()
    raw.extend([full_key, *match_keys.values()])
    raw.extend(os.environ.get(name, '') for name in POPYBARA_SECRET_ENV_NAMES)
    values = {_popybara_compact(str(v or '')) for v in raw}
    return [v for v in values if len(v) >= POPYBARA_SECRET_MIN_LENGTH]


# claude 수정 (2026-12-13): X 답변 비밀 유출 검사 — 실제 비밀값 대조 → 비밀 형식 → SQL 순으로 보고 걸린 종류를 돌려준다
def _popybara_leaks_secret(answer):
    """X 답변에 비밀값·비밀 형식·SQL 이 보이면 그 종류('value'·'format'·'sql'), 없으면 None."""
    compact = _popybara_compact(answer)
    if any(v in compact for v in _popybara_secret_values()):
        return POPYBARA_SECRET_KIND_VALUE
    if any(p.search(answer) for p in POPYBARA_SECRET_FORMAT_PATTERNS):
        return POPYBARA_SECRET_KIND_FORMAT
    if any(p.search(answer) for p in POPYBARA_SQL_PATTERNS):
        return POPYBARA_SECRET_KIND_SQL
    return None


def _popybara_load_job(request, job):
    """서명된 작업 id 를 풀어 X 세션 id 를 돌려준다. 위조·만료·다른 사용자의 작업이면 None."""
    try:
        data = signing.loads(job, salt=POPYBARA_JOB_SALT, max_age=POPYBARA_JOB_MAX_AGE_SECONDS)
    except signing.BadSignature:
        return None
    if not isinstance(data, dict) or data.get('u') != request.user.pk or not isinstance(data.get('s'), str):
        return None
    return data['s']


# claude 수정 (2026-12-11): 포피바라 5단계 — 설명서 검색·지금 상황(화면 오류·열람 의뢰서 결재 상태)·채팅 기억
@lru_cache(maxsize=1)
def _popybara_knowledge_sections():
    """설명서 파일을 `## 제목` 단위로 나눠 (제목, 키워드 목록, 본문) 튜플 목록으로 돌려준다(서버 시작 후 한 번 읽는다).

    첫 `## ` 이전(머리말)은 버린다. 파일이 없거나 읽지 못하면 빈 목록이다(LLM 은 가이드·상황만으로 답한다).
    """
    try:
        lines = POPYBARA_KNOWLEDGE_PATH.read_text(encoding='utf-8').splitlines()
    except OSError:
        logging.getLogger(__name__).warning('[POPYBARA] 설명서 파일을 읽지 못했습니다.')
        return ()
    sections = []
    title, keywords, body = None, [], []
    for line in lines + [POPYBARA_KNOWLEDGE_SECTION_PREFIX]:
        if line.startswith(POPYBARA_KNOWLEDGE_SECTION_PREFIX):
            if title:
                sections.append((title, tuple(keywords), '\n'.join(body).strip()))
            title, keywords, body = line[len(POPYBARA_KNOWLEDGE_SECTION_PREFIX):].strip(), [], []
        elif title is not None and not body and not keywords and line.startswith(POPYBARA_KNOWLEDGE_KEYWORD_PREFIX):
            keywords = [k.strip().lower() for k in line[len(POPYBARA_KNOWLEDGE_KEYWORD_PREFIX):].split(',') if k.strip()]
        elif title is not None:
            body.append(line)
    return tuple(sections)


def _popybara_knowledge_score(text, words, section):
    """설명서 항목 점수 — 키워드가 질문(공백 무시)에 들어 있으면 3점, 질문 단어가 제목에 있으면 2점·본문에 있으면 1점."""
    title, keywords, body = section
    compact = re.sub(r'\s+', '', text)
    score = sum(POPYBARA_KNOWLEDGE_KEYWORD_WEIGHT for k in keywords if re.sub(r'\s+', '', k) in compact)
    title_l, body_l = title.lower(), body.lower()
    score += sum(POPYBARA_TITLE_MATCH_WEIGHT * (w in title_l) + (w in body_l) for w in words)
    return score


def _popybara_find_knowledge(query_texts):
    """질문(+화면 오류 문구)과 맞는 설명서 항목을 점수 순으로 고른다. 하나도 없으면 다음 검색어(이전 질문)로 다시 찾는다.

    query_texts: 앞에서부터 차례로 시도할 검색어 목록. 고른 항목 본문 합이 POPYBARA_KNOWLEDGE_TEXT_MAX_LENGTH 를 넘지 않게 한다.
    """
    sections = _popybara_knowledge_sections()
    for text in query_texts:
        text = (text or '').lower()
        if not text.strip():
            continue
        words = _popybara_words(text)
        scored = [(_popybara_knowledge_score(text, words, s), i, s) for i, s in enumerate(sections)]
        scored = [x for x in scored if x[0] > 0]
        if not scored:
            continue
        scored.sort(key=lambda x: (-x[0], x[1]))
        # 1등 점수의 절반에 못 미치는 항목은 관련이 약해(본문에 단어 하나 걸린 정도) 보내지 않는다.
        min_score = scored[0][0] / POPYBARA_KNOWLEDGE_MIN_SCORE_RATIO
        picked, used = [], 0
        for score, _, section in scored[:POPYBARA_KNOWLEDGE_LIMIT]:
            if score < min_score:
                break
            size = len(section[0]) + len(section[2])
            if picked and used + size > POPYBARA_KNOWLEDGE_TEXT_MAX_LENGTH:
                break
            picked.append(section)
            used += size
        return picked
    return []


def _popybara_clean_history(raw):
    """화면이 보낸 채팅 기록을 [{role, content}] 로 정리하고, 글자 수 합이 상한을 넘으면 오래된 것부터 뺀다.

    반환: (기록, 앞부분을 뺐는지). 형식이 틀린 항목은 버린다. 맨 앞이 답(assistant)이면 그 답도 뺀다(질문 없이 시작하지 않게).
    """
    if not isinstance(raw, list):
        return [], False
    items = []
    for item in raw[-POPYBARA_HISTORY_MAX_ITEMS:]:
        if not isinstance(item, dict) or item.get('role') not in POPYBARA_HISTORY_ROLES:
            continue
        content = str(item.get('content', '') or '').strip()[:POPYBARA_HISTORY_ITEM_MAX_LENGTH]
        if content:
            items.append({'role': item['role'], 'content': content})
    trimmed = len(raw) > POPYBARA_HISTORY_MAX_ITEMS
    total = sum(len(i['content']) for i in items)
    while items and total > POPYBARA_HISTORY_MAX_CHARS:
        total -= len(items.pop(0)['content'])
        trimmed = True
    while trimmed and items and items[0]['role'] != POPYBARA_ROLE_USER:
        items.pop(0)
    return items, trimmed


def _popybara_error_messages(raw):
    """화면 검증 오류 문구 목록을 정리한다(최대 POPYBARA_ERROR_MESSAGES_LIMIT 건, 건당 길이 제한)."""
    if not isinstance(raw, list):
        return []
    messages = []
    for m in raw:
        text = str(m or '').strip()[:POPYBARA_ERROR_MESSAGE_MAX_LENGTH]
        if text:
            messages.append(text)
        if len(messages) >= POPYBARA_ERROR_MESSAGES_LIMIT:
            break
    return messages


def _popybara_step_state(step):
    """결재 단계 상태 이름 — 대기 단계는 맡은 사람이 있으면 검토중, 없으면 대기중."""
    if step.action == 'pending':
        return POPYBARA_STEP_IN_REVIEW if step.assignee_id else POPYBARA_STEP_UNASSIGNED
    return POPYBARA_STEP_ACTION_LABELS.get(step.action, step.action)


def _popybara_document_summary(request, document_id):
    """열람 중인 의뢰서의 결재 상태 요약 글. 볼 수 없는(권한 밖·없는) 의뢰서면 ''.

    보내는 것(사용자 결정 2026-12-11): 상태·요청 목적·회차·구역별 단계 상태·반려 단계 의견·변경 감지·중단/철회 요청 여부.
    보내지 않는 것: 결재자·처리자 이름, 반려가 아닌 단계의 의견, 라인·제품·작성자 등 의뢰서 내용.
    조회 범위는 결재 현황 목록과 같은 규칙(RequestDocumentViewSet.get_queryset)을 쓴다.
    """
    try:
        doc_id = int(document_id)
    except (TypeError, ValueError):
        return ''
    viewset = RequestDocumentViewSet(request=request, format_kwarg=None, action='retrieve')
    document = viewset.get_queryset().filter(pk=doc_id).first()
    if document is None:
        return ''
    detail = document.get_detail().get('detail', {}) or {}
    steps = list(document.approval_steps.all())
    current_round = max((s.round for s in steps), default=0)
    current = sorted((s for s in steps if s.round == current_round), key=lambda s: s.id)
    lines = [
        f'문서 상태: {POPYBARA_DOC_STATUS_LABELS.get(document.status, document.status)}',
        f'요청 목적: {detail.get("request_purpose") or "미선택"}',
        f'회차: {current_round or "상신 전"}',
    ]
    if document.layer_drift_detected:
        lines.append("'변경 감지' 배지: 있음(마스터 DB 레이어 정보 변경이 감지됨)")
    if any(p.state == 'requested' for p in document.pause_requests.all()):
        lines.append('중단 요청: 확인 대기 중')
    if any(w.state == 'requested' for w in document.withdraw_requests.all()):
        lines.append('철회 요청: 확인 대기 중(결재 동결)')
    for no, zone in enumerate(document.pause_zones(), start=1):
        zone_steps = [s for s in current if s.agent in zone]
        if not zone_steps:
            lines.append(f'{no}구역: 이 회차에 아직 단계가 없음(앞 구역 진행 중이거나 이 경로에 없는 구역)')
            continue
        parts = []
        for s in zone_steps:
            text = f'{POPYBARA_AGENT_LABELS.get(s.agent, s.agent)} {_popybara_step_state(s)}'
            if s.action == 'rejected' and s.comment:
                text += f' — 반려 의견: {s.comment.strip()[:POPYBARA_STEP_COMMENT_MAX_LENGTH]}'
            parts.append(text)
        present = {s.agent for s in zone_steps}
        missing = [a for a in zone if a not in present and a not in POPYBARA_REVIEWER_AGENTS]
        if 'Q' in missing and 'P' in present and not document.is_q_skipped(current_round):
            missing.remove('Q')
            parts.append(POPYBARA_Q_NOT_OPEN)
        if missing:
            parts.append('해당없음: ' + ', '.join(POPYBARA_AGENT_LABELS.get(a, a) for a in missing))
        lines.append(f'{no}구역: ' + ' / '.join(parts))
    return '\n'.join(lines)


# claude 수정 (2026-12-13): 작성 중 의뢰서 원인 분석·상신 전 검토 — 입력값 글 정리, 칸 이름표, 과거 사람 반려 이력, 지시 블록
def _popybara_form_text(raw):
    """화면이 만든 작성 중 의뢰서 글([#번호] 칸 이름: 값 줄들)을 정리한다. 문자열이 아니면 ''. 상한을 넘으면 자른다."""
    if not isinstance(raw, str):
        return ''
    return raw.strip()[:POPYBARA_FORM_TEXT_MAX_LENGTH]


def _popybara_field_labels(raw):
    """화면이 보낸 칸 이름표를 {그룹: {키: 이름}} 으로 정리한다. 모르는 그룹·문자열 아닌 값은 버리고, 그룹마다 개수·길이를 제한한다."""
    groups = (POPYBARA_FIELD_LABEL_DETAIL, *POPYBARA_FIELD_LABEL_TABLES)
    labels = {g: {} for g in groups}
    if not isinstance(raw, dict):
        return labels
    for group in groups:
        items = raw.get(group)
        if not isinstance(items, dict):
            continue
        for key, label in list(items.items())[:POPYBARA_FIELD_LABEL_MAX_ITEMS]:
            if isinstance(key, str) and isinstance(label, str) and label.strip():
                labels[group][key] = label.strip()[:POPYBARA_FIELD_LABEL_MAX_LENGTH]
    return labels


def _popybara_value_text(value):
    """입력값 하나를 글로 바꾼다. 빈 값은 ''. 목록은 쉼표로 잇고, 그 밖의 구조는 JSON 글로 바꿔 길이를 자른다."""
    if value is None or value == '' or value == [] or value == {}:
        return ''
    if isinstance(value, bool):
        text = 'YES' if value else 'NO'
    elif isinstance(value, (str, int, float)):
        text = str(value)
    elif isinstance(value, list) and all(isinstance(v, (str, int, float)) for v in value):
        text = ', '.join(str(v) for v in value)
    else:
        text = json.dumps(value, ensure_ascii=False, default=str)
    text = re.sub(r'\s+', ' ', text).strip()
    return text[:POPYBARA_FIELD_VALUE_MAX_LENGTH]


def _popybara_notes_text(notes, labels, max_length):
    """저장된 의뢰서 내용(additional_notes 의 detail·J/O/뼈찜 표)을 '칸 이름: 값' 줄 글로 바꾼다.

    이름표에 있는 칸만 쓴다(이름표에 없는 내부 키는 보내지 않는다). 사람 정보 칸은 이름표에 있어도 뺀다.
    """
    if not isinstance(notes, dict):
        return ''
    lines = []
    detail = notes.get('detail')
    if isinstance(detail, dict):
        for key, label in labels[POPYBARA_FIELD_LABEL_DETAIL].items():
            if key in POPYBARA_PERSON_DETAIL_KEYS:
                continue
            text = _popybara_value_text(detail.get(key))
            if text:
                lines.append(f'{label}: {text}')
    for group, (rows_key, table_name) in POPYBARA_FIELD_LABEL_TABLES.items():
        columns = labels[group]
        rows = notes.get(rows_key)
        if not columns or not isinstance(rows, list):
            continue
        for no, row in enumerate(rows, start=1):
            if not isinstance(row, dict):
                continue
            parts = []
            for key, label in columns.items():
                text = _popybara_value_text(row.get(key))
                if text:
                    parts.append(f'{label}={text}')
            if parts:
                lines.append(f'{table_name} {no}행: ' + ', '.join(parts))
    return '\n'.join(lines)[:max_length]


def _popybara_past_rejections(request, labels):
    """상신 전 검토에 참고할 과거 반려 이력 글. 없으면 ''.

    사람이 낸 반려만 고른다 — System R(RS) 반려, 마스터 DB 변경 감지 자동반려('[자동반려]'·변경 감지 표시), 사유가 빈 반려는 뺀다.
    제품·요청 목적과 상관없이 최근 순 POPYBARA_REVIEW_REJECTION_LIMIT 건(사용자 결정). 조회 범위는 이력 조회 '반려' 탭과 같다.
    보내는 것: 반려 단계·요청 목적·반려 사유·당시 의뢰서 내용(건당 길이 제한). 반려자·작성자 이름·제목은 보내지 않는다.
    """
    viewset = RejectionSnapshotViewSet(request=request, format_kwarg=None, action='list')
    snapshots = (
        viewset.get_queryset()
        .exclude(rejected_agent=POPYBARA_SYSTEM_R_AGENT)
        .exclude(layer_drift_detected=True)
        .exclude(reject_comment__startswith=mailer.AUTO_REJECT_COMMENT_PREFIX)
        .exclude(reject_comment__startswith=mailer.SYSTEM_R_REJECT_COMMENT_PREFIX)
        .exclude(reject_comment='')
        .order_by('-rejected_at', '-id')[:POPYBARA_REVIEW_REJECTION_LIMIT]
    )
    blocks, used = [], 0
    for no, snap in enumerate(snapshots, start=1):
        notes = snap.get_detail()
        detail = notes.get('detail') if isinstance(notes.get('detail'), dict) else {}
        doc_text = _popybara_notes_text(notes, labels, POPYBARA_REVIEW_REJECTION_DOC_MAX_LENGTH)
        block = (
            f'반려 {no} — 반려 단계: {POPYBARA_AGENT_LABELS.get(snap.rejected_agent, snap.rejected_agent)}'
            f' / 요청 목적: {detail.get("request_purpose") or "미선택"}\n'
            f'반려 사유: {snap.reject_comment.strip()[:POPYBARA_REVIEW_COMMENT_MAX_LENGTH]}\n'
            f'당시 의뢰서:\n{doc_text or "(내용 없음)"}'
        )
        if blocks and used + len(block) > POPYBARA_REVIEW_REJECTION_TOTAL_MAX_LENGTH:
            break
        blocks.append(block)
        used += len(block)
    return '\n\n'.join(blocks)


def _popybara_form_blocks(form_text, review, rejections):
    """작성 중 의뢰서·검토 지시 블록 목록(X 질문·LLM 마지막 메시지에 같은 모양으로 붙인다). 입력값 글이 없으면 빈 목록."""
    if not form_text:
        return []
    blocks = [POPYBARA_FORM_INSTRUCTION, f'[작성 중인 의뢰서]\n{form_text}']
    if review:
        blocks.append(POPYBARA_REVIEW_INSTRUCTION)
        blocks.append('[과거 반려 이력]\n' + (rejections or '참고할 과거 반려 이력이 없다.'))
    return blocks


# claude 수정 (2026-12-15): 화면 오류·열람 의뢰서 결재 상태 줄을 X·LLM 이 같은 문구로 쓰도록 분리
def _popybara_status_lines(error_messages, document_summary):
    """[지금 상황] 중 화면 오류 문구·열람 의뢰서 결재 상태 줄(없으면 빈 목록)."""
    lines = []
    if error_messages:
        lines.append("가장 최근 '다음'·상신 때 화면에 나온 오류(그 뒤 이미 고쳤을 수 있음):")
        lines.extend(f'- {m}' for m in error_messages)
    if document_summary:
        lines.append('결재 현황에서 열어 둔 의뢰서의 결재 상태:')
        lines.append(document_summary)
    return lines


def _popybara_agent_text(question, status_lines, form_blocks):
    """X 에 보낼 글 — 금지 지시, (있으면) 지금 상황, 작성 중 의뢰서 블록, 질문."""
    blocks = [POPYBARA_AGENT_INSTRUCTION]
    if status_lines:
        blocks.append(POPYBARA_AGENT_SITUATION_INSTRUCTION)
        blocks.append('[지금 상황]\n' + '\n'.join(status_lines))
    blocks.extend(form_blocks)
    blocks.append(f'질문: {question}')
    return '\n\n'.join(blocks)


def _popybara_log_value(value):
    """감사 로그에 남길 값 — 길이를 자르고 repr 로 줄바꿈·제어문자를 이스케이프한다."""
    return repr(value[:POPYBARA_AUDIT_LOG_VALUE_MAX_LENGTH])


def _popybara_llm_messages(question, history, knowledge, guides, situation_lines, form_blocks=()):
    """LLM 에 보낼 메시지 — 시스템 지시, 채팅 기록, 그리고 근거 자료·지금 상황·작성 중 의뢰서·질문을 담은 마지막 사용자 메시지."""
    blocks = []
    if knowledge:
        blocks.append('\n\n'.join(f'[설명서] {title}\n{body}' for title, _, body in knowledge))
    if guides:
        blocks.append('\n\n'.join(f'[가이드] 제목: {g.title}\n{_popybara_guide_text(g.content)}' for g in guides))
    if not blocks:
        blocks.append('[설명서] 이 질문과 맞는 자료를 찾지 못했다.')
    blocks.append('[지금 상황]\n' + '\n'.join(situation_lines))
    blocks.extend(form_blocks)
    blocks.append(f'질문: {question}')
    return (
        [{'role': 'system', 'content': POPYBARA_SYSTEM_PROMPT}]
        + history
        + [{'role': POPYBARA_ROLE_USER, 'content': '\n\n'.join(blocks)}]
    )


# claude 수정 (2026-12-11): 포피바라 채팅창의 X/LLM 선택 — 서버에 X 가 설정돼 있는지 화면에 알려 X 선택지를 켜고 끈다
@api_view(['GET'])
def popybara_config(request):
    """포피바라 화면 설정 — `{agent_available}`: X 에이전트(X_BASE_URL·X_PROJECT_DIR)가 설정돼 있는가.

    X 주소·경로 같은 설정값 자체는 내보내지 않는다.
    """
    return Response({'agent_available': x_agent_client.is_configured()})


@api_view(['POST'])
def popybara_ask(request):
    """포피바라 질문 답변 — X 에이전트가 설정돼 있으면 X 에 접수하고, 아니면 설명서·가이드·지금 상황을 근거로 LLM 이 답한다.

    본문: `question`(필수, 최대 500자), `step_label`·`request_purpose`(선택, 화면 이름만 — 최대 50자),
    `skip_agent`(선택 — true 면 X 를 건너뛰고 LLM 으로 답한다: 채팅창에서 LLM 을 골랐을 때),
    `agent_only`(선택 — true 면 X 접수에 실패했을 때 LLM 으로 넘기지 않고 `{mode: 'agent_failed'}` 를 준다.
    화면은 늘 이 값을 보내고, 실패 안내의 [LLM으로 분석] 버튼을 누르면 `skip_agent` 로 다시 묻는다.
    X 가 서버에 설정돼 있지 않으면 `agent_only` 여도 묻지 않고 바로 LLM 으로 답한다 — 2026-12-13 사용자 결정),
    `history`(선택, 이번 채팅의 이전 질문·답 `[{role: 'user'|'assistant', content}]`),
    `error_messages`(선택, 의뢰서 화면의 최근 검증 오류 문구), `document_id`(선택, 결재 현황에서 열어 둔 의뢰서 id),
    `form_text`(선택, 의뢰서 화면이 만든 작성 중 의뢰서 글 — `[#번호] 단계 칸 이름: 값` 줄, 최대 2만 자),
    `review`(선택 — true 면 상신 전 검토: 과거 사람 반려 이력을 함께 보내 반려될 수 있는 부분을 짚게 한다. `form_text` 가 있을 때만),
    `field_labels`(선택, 검토 때 과거 반려 당시 의뢰서를 글로 바꿀 칸 이름표 `{detail|jayer|oayer|bb: {키: 화면 이름}}`).
    X 접수 성공: `{mode: 'agent', job}` — 화면은 `GET /popybara/ask/<job>/` 로 결과를 기다린다.
    X 에는 금지 지시 + (지금 상황: 화면 오류 문구·열람 의뢰서 결재 상태 — 2026-12-15) + (작성 중 의뢰서·검토 지시·과거 반려 이력)
    + 질문을 보낸다(2026-12-13 — 이전엔 금지 지시와 질문만). 채팅 기록은 X 에 보내지 않는다.
    접수 실패(30초 무응답·연결 거부·HTTP 오류)면 바로 LLM 으로 답한다 — 단 `agent_only` 면 LLM 을 부르지 않고 `{mode: 'agent_failed'}`.
    LLM 에 보내는 것(사용자 결정 2026-12-10·12-11): 질문, 사용자용 설명서 항목, 가이드 글, 화면·단계 이름, 요청 목적 이름,
    채팅 기록(합 3만 자 초과분은 오래된 것부터 뺌), 화면 오류 문구, 열람 의뢰서 결재 상태 요약(이름·라인·제품·작성자 제외),
    작성 중 의뢰서 입력값(사람 정보 제외 — 2026-12-13), 검토면 과거 사람 반려 이력.
    코드·스케줄러 쿼리 등 구현 내용은 보내지 않는다.
    LLM 응답: `{mode: 'llm', source, answer, llm_used, history_trimmed, guides: [{id, title, feature_key, snippet}]}` —
    근거 자료가 없어도 LLM 을 부른다(2026-12-11). LLM 미설정·실패면 answer 는 null 이고 화면은 가이드 목록(있으면)만 보여 준다.
    인증은 개발 모드에서도 필요하다(LLM 비용).
    """
    question = str(request.data.get('question', '') or '').strip()
    if not question:
        return Response({'error': '질문을 입력해 주세요.'}, status=status.HTTP_400_BAD_REQUEST)
    if len(question) > POPYBARA_QUESTION_MAX_LENGTH:
        return Response({'error': f'질문은 {POPYBARA_QUESTION_MAX_LENGTH}자 이내로 입력해 주세요.'},
                        status=status.HTTP_400_BAD_REQUEST)
    step_label = str(request.data.get('step_label', '') or '').strip()[:POPYBARA_CONTEXT_FIELD_MAX_LENGTH]
    purpose = str(request.data.get('request_purpose', '') or '').strip()[:POPYBARA_CONTEXT_FIELD_MAX_LENGTH]
    skip_agent = str(request.data.get('skip_agent', '')).strip().lower() in POPYBARA_TRUTHY
    agent_only = not skip_agent and str(request.data.get('agent_only', '')).strip().lower() in POPYBARA_TRUTHY
    # claude 수정 (2026-12-13): 작성 중 의뢰서 글·상신 전 검토(과거 사람 반려 이력)를 X·LLM 에 같은 블록으로 붙인다
    form_text = _popybara_form_text(request.data.get('form_text'))
    review = bool(form_text) and str(request.data.get('review', '')).strip().lower() in POPYBARA_TRUTHY
    rejections = (
        _popybara_past_rejections(request, _popybara_field_labels(request.data.get('field_labels'))) if review else ''
    )
    form_blocks = _popybara_form_blocks(form_text, review, rejections)
    error_messages = _popybara_error_messages(request.data.get('error_messages'))
    status_lines = _popybara_status_lines(
        error_messages, _popybara_document_summary(request, request.data.get('document_id')))

    # claude 수정 (2026-12-13): X 가 설정돼 있지 않으면 agent_only 여도 바로 LLM(사용자 결정). X 접수 실패만 agent_failed 로 알린다
    if not skip_agent and x_agent_client.is_configured():
        try:
            session_id = x_agent_client.start(_popybara_agent_text(question, status_lines, form_blocks))
            job = signing.dumps({'s': session_id, 'u': request.user.pk}, salt=POPYBARA_JOB_SALT)
            return Response({'mode': POPYBARA_SOURCE_AGENT, 'job': job})
        except x_agent_client.XAgentError:
            if agent_only:
                return Response({'mode': POPYBARA_MODE_AGENT_FAILED})

    # claude 수정 (2026-12-11): 포피바라 5단계 — 설명서·지금 상황·채팅 기록을 근거로 붙이고, 근거가 없어도 LLM 을 부른다
    history, history_trimmed = _popybara_clean_history(request.data.get('history'))
    guides = _popybara_find_guides(question)
    payload = {
        'mode': POPYBARA_SOURCE_LLM,
        'source': POPYBARA_SOURCE_LLM,
        'answer': None,
        'llm_used': False,
        'history_trimmed': history_trimmed,
        'guides': [
            {'id': g.id, 'title': g.title, 'feature_key': g.feature_key,
             'snippet': _popybara_snippet(g.content)}
            for g in guides
        ],
    }
    if not llm_client.is_configured():
        return Response(payload)

    previous_questions = [h['content'] for h in reversed(history) if h['role'] == POPYBARA_ROLE_USER]
    # 검토는 질문 문구('검토해 줘')만으로는 맞는 설명서가 없어 반려·검증 관련 항목을 함께 찾는다.
    review_query = [POPYBARA_REVIEW_KNOWLEDGE_QUERY] if review else []
    knowledge = _popybara_find_knowledge(
        [' '.join([question] + review_query + error_messages)]
        + previous_questions[:POPYBARA_KNOWLEDGE_PREVIOUS_QUESTIONS]
    )
    situation = [f'지금 화면·단계: {step_label or "알 수 없음"} / 작성 중인 요청 목적: {purpose or "미선택"}']
    situation.extend(status_lines)
    try:
        payload['answer'] = llm_client.chat(
            _popybara_llm_messages(question, history, knowledge, guides, situation, form_blocks)
        )
        payload['llm_used'] = True
    except llm_client.LLMError:
        pass
    return Response(payload)


# claude 수정 (2026-12-11): 포피바라 X 작업 결과 조회 — 진행 중이면 running, 끝났으면 답, 실패·빈 답·구현 노출이면 fallback
@api_view(['GET'])
def popybara_ask_status(request, job):
    """X 에 접수한 질문의 결과를 돌려준다.

    응답 `status`: `running`(분석 중) / `done`(`answer`, `source: 'agent'`) / `fallback`(실패·중단·빈 답·조회 오류·
    답변에 비밀값·비밀 형식·SQL·코드·구현 내용이 보임, X 가 금지 경로를 read 하거나 허용 밖 도구를 실행 완료함(2026-12-15)
    — 화면은 AI 분석 실패를 알리고 [LLM으로 분석] 버튼을 보인다, 2026-12-13). 끝난 세션은 X 에서 지운다.
    서명이 틀리거나 만료됐거나 다른 사용자의 작업이면 404.
    """
    session_id = _popybara_load_job(request, job)
    if session_id is None:
        return Response({'error': '작업을 찾을 수 없습니다.'}, status=status.HTTP_404_NOT_FOUND)
    fallback = Response({'status': POPYBARA_STATUS_FALLBACK})
    try:
        outcome = x_agent_client.get_outcome(session_id)
    except x_agent_client.XAgentError:
        x_agent_client.discard(session_id, interrupt=True)
        return fallback
    if outcome is None:
        return Response({'status': POPYBARA_STATUS_RUNNING})
    if outcome != x_agent_client.OUTCOME_SUCCEEDED:
        x_agent_client.discard(session_id)
        return fallback
    # claude 수정 (2026-12-15): 도구 기록 감사 — 금지 경로 read·허용 밖 도구가 실행 완료됐으면 답을 버리고, 시도만 했으면 기록만 한다
    try:
        messages = x_agent_client.get_messages(session_id)
    except x_agent_client.XAgentError:
        messages = []
    x_agent_client.discard(session_id)
    violations = x_agent_client.audit_tools(messages)
    for v in violations:
        logging.getLogger(__name__).warning(
            '[POPYBARA] X 금지 접근 %s user=%s kind=%s tool=%s path=%s pattern=%s',
            '차단' if v['blocked'] else '시도', request.user.pk, v['kind'], _popybara_log_value(v['tool']),
            _popybara_log_value(v['path']), _popybara_log_value(v['pattern']))
    if any(v['blocked'] for v in violations):
        return fallback
    answer = x_agent_client.answer_text(messages)
    if not answer:
        return fallback
    # claude 수정 (2026-12-13): 비밀 유출이 보이면 경고 로그(사용자 id·종류만 — 답변·질문·비밀값은 남기지 않음) 후 fallback(화면은 AI 분석 실패 안내)
    secret_kind = _popybara_leaks_secret(answer)
    if secret_kind:
        logging.getLogger(__name__).warning(
            '[POPYBARA] X 답변 비밀 유출 차단 user=%s kind=%s', request.user.pk, secret_kind)
        return fallback
    if _popybara_leaks_code(answer):
        return fallback
    return Response({'status': POPYBARA_STATUS_DONE, 'answer': answer, 'source': POPYBARA_SOURCE_AGENT})


# claude 수정 (2026-12-11): 포피바라 X 작업 중단 — 사용자가 기다리기를 그만두거나 새 질문·화면 이탈 시
@api_view(['POST'])
def popybara_ask_cancel(request, job):
    """X 분석을 멈추고 세션을 지운다. 응답 `{interrupted}` — 이미 끝난 작업이면 false. 남의·위조 작업이면 404."""
    session_id = _popybara_load_job(request, job)
    if session_id is None:
        return Response({'error': '작업을 찾을 수 없습니다.'}, status=status.HTTP_404_NOT_FOUND)
    return Response({'interrupted': x_agent_client.discard(session_id, interrupt=True)})


@api_view(['POST'])
@permission_classes([IsAuthenticatedInProd])
def upload_image(request):
    """이미지 파일 업로드 API - mshot 이미지용"""
    logger = logging.getLogger(__name__)
    
    if 'image' not in request.FILES:
        return JsonResponse({'error': '이미지 파일이 없습니다'}, status=400)
    
    image = request.FILES['image']
    
    # 이미지 파일 검증
    if not image.content_type.startswith('image/'):
        return JsonResponse({'error': '이미지 파일만 업로드할 수 있습니다'}, status=400)
    
    # 파일 크기 제한 (2MB)
    max_size = 2 * 1024 * 1024  # 2MB
    if image.size > max_size:
        return JsonResponse({'error': '이미지 크기는 2MB 를 초과할 수 없습니다'}, status=400)
    
    # claude 수정 (2026-10-23): 확장자는 실제 이미지 포맷으로 서버가 정한다 (원본 파일명 확장자 사용 금지, B-02)
    ext = _detect_image_ext(image)
    if ext is None:
        return JsonResponse(
            {'error': f'지원하지 않는 이미지 형식입니다 ({UPLOAD_IMAGE_ALLOWED_LABEL} 만 가능)'}, status=400
        )

    # 파일명 생성 (UUID 사용)
    filename = f"mshot_{uuid.uuid4().hex}.{ext}"
    path = f"mshot_images/{filename}"
    
    try:
        # 파일 저장
        saved_path = default_storage.save(path, ContentFile(image.read()))
        file_url = default_storage.url(saved_path)
        
        logger.info(f"[UPLOAD_IMAGE] 이미지 업로드 성공: {saved_path}")
        
        return JsonResponse({
            'path': saved_path,
            'url': file_url,
            'original_name': image.name,
            'size': image.size
        })
    except Exception as e:
        logger.error(f"[UPLOAD_IMAGE] 이미지 업로드 실패: {e}")
        return JsonResponse({'error': UPLOAD_FAILED_MESSAGE}, status=500)


# 동영상 업로드 최대 크기 (50MB)
MAX_VIDEO_UPLOAD_SIZE = 50 * 1024 * 1024


# claude 수정 (2026-10-23): 무인증 업로드 차단 — upload_image 와 같은 이유 (B-02)
@api_view(['POST'])
@permission_classes([IsAuthenticatedInProd])
def upload_video(request):
    """동영상 파일 업로드 API - 가이드 동영상용"""
    logger = logging.getLogger(__name__)

    if 'video' not in request.FILES:
        return JsonResponse({'error': '동영상 파일이 없습니다'}, status=400)

    video = request.FILES['video']

    # 동영상 파일 검증
    if not video.content_type.startswith('video/'):
        return JsonResponse({'error': '동영상 파일만 업로드할 수 있습니다'}, status=400)

    # 파일 크기 제한 (50MB)
    if video.size > MAX_VIDEO_UPLOAD_SIZE:
        return JsonResponse({'error': '동영상 크기는 50MB 를 초과할 수 없습니다'}, status=400)

    # claude 수정 (2026-10-23): 확장자는 컨테이너 시그니처로 서버가 정한다 (원본 파일명 확장자 사용 금지, .mov 불허, B-02)
    ext = _detect_video_ext(video)
    if ext is None:
        return JsonResponse(
            {'error': f'지원하지 않는 동영상 형식입니다 ({UPLOAD_VIDEO_ALLOWED_LABEL} 만 가능)'}, status=400
        )

    # 파일명 생성 (UUID 사용)
    filename = f"guide_{uuid.uuid4().hex}.{ext}"
    path = f"guide_videos/{filename}"

    try:
        # 파일 저장
        saved_path = default_storage.save(path, ContentFile(video.read()))
        file_url = default_storage.url(saved_path)

        logger.info(f"[UPLOAD_VIDEO] 동영상 업로드 성공: {saved_path}")

        return JsonResponse({
            'path': saved_path,
            'url': file_url,
            'original_name': video.name,
            'size': video.size
        })
    except Exception as e:
        logger.error(f"[UPLOAD_VIDEO] 동영상 업로드 실패: {e}")
        return JsonResponse({'error': UPLOAD_FAILED_MESSAGE}, status=500)


# claude 수정 (2026-10-23): /media/ 를 인증 후 서빙한다 (B-34 — nginx 가 무인증·원본 MIME 으로 서빙해 같은 오리진 XSS 가 됐다)
# 서빙 허용 확장자(소문자) → Content-Type. 확장자는 대소문자를 무시하고 비교하며, 여기 없는 파일은 404.
# Content-Type 을 직접 지정해야 한다 — X-Accel-Redirect 응답은 nginx 가 업스트림 Content-Type
# (지정 안 하면 Django 기본값 text/html)을 그대로 내보낸다(nginx 1.25 실험으로 확인).
MEDIA_SERVE_CONTENT_TYPES = {
    'png': 'image/png',
    'jpg': 'image/jpeg',
    'jpeg': 'image/jpeg',
    'gif': 'image/gif',
    'webp': 'image/webp',
    'mp4': 'video/mp4',
    'webm': 'video/webm',
}
MEDIA_RESPONSE_CSP = "default-src 'none'; img-src 'self'; media-src 'self'; sandbox"
MEDIA_RESPONSE_CACHE_CONTROL = 'private, max-age=604800'


@api_view(['GET'])
@permission_classes([IsAuthenticatedInProd])
def serve_media(request, path):
    """업로드 미디어 서빙. 운영은 nginx internal 경로로 X-Accel-Redirect, 개발은 Django 가 직접 보낸다.

    settings.MEDIA_X_ACCEL_PREFIX 가 있으면(운영) 파일 전송은 nginx 가 맡고, 없으면(개발) FileResponse.
    """
    ext = path.rsplit('.', 1)[-1].lower() if '.' in path else ''
    content_type = MEDIA_SERVE_CONTENT_TYPES.get(ext)
    if content_type is None:
        raise Http404
    try:
        full_path = safe_join(settings.MEDIA_ROOT, path)
    except SuspiciousFileOperation:
        raise Http404
    if not os.path.isfile(full_path):
        raise Http404

    accel_prefix = getattr(settings, 'MEDIA_X_ACCEL_PREFIX', '')
    if accel_prefix:
        response = HttpResponse(content_type=content_type)
        response['X-Accel-Redirect'] = f'{accel_prefix}{quote(path)}'
    else:
        response = FileResponse(open(full_path, 'rb'), content_type=content_type)
    response['X-Content-Type-Options'] = 'nosniff'
    response['Content-Security-Policy'] = MEDIA_RESPONSE_CSP
    response['Cache-Control'] = MEDIA_RESPONSE_CACHE_CONTROL
    return response




class VocHistoryViewSet(viewsets.ModelViewSet):
    """VOC 처리 이력"""
    queryset = VocHistory.objects.all()
    serializer_class = VocHistorySerializer
    permission_classes = [IsAuthenticatedInProd]
    pagination_class = None  # 목록 전체 반환(앱 컨벤션). 전역 PAGE_SIZE=20 적용 방지.
    filter_backends = [DjangoFilterBackend, filters.OrderingFilter]
    filterset_fields = ['voc', 'action']
    ordering = ['-acted_at']

    @action(detail=False, methods=['get'])
    def by_voc(self, request):
        """특정 VOC 의 이력 목록 조회"""
        voc_id = request.query_params.get('voc_id')
        if not voc_id:
            return Response({'error': 'voc_id 가 필요합니다'}, status=status.HTTP_400_BAD_REQUEST)
        
        histories = VocHistory.objects.filter(voc_id=voc_id).order_by('acted_at')
        serializer = self.get_serializer(histories, many=True)
        return Response(serializer.data)


# claude 수정 (2026-10-23): 무인증 조회 차단(R-08) — 운영은 로그인 필요, 개발은 다른 API 와 같이 허용. 조회 실패 시 예외 원문(접속 정보 등)은 응답에 싣지 않고 로그로만 남긴다
@api_view(['GET'])
@permission_classes([IsAuthenticatedInProd])
def form_options_bb_external(request):
    """bb 외부 데이터 - {{request.line}} + {{request.process_id}} → api_steps (eqptype='PMAINF')"""
    import logging
    logger = logging.getLogger(__name__)
    
    line = request.GET.get('location', '')
    product = request.GET.get('product', '')  # {{request.partid_selection}} (현재는 사용 안 함)
    process_id = request.GET.get('process_id', '')  # {{request.process_id}}
    
    if not line or not process_id:
        logger.warning(f"[BB_EXTERNAL] {{request.line}} 또는 {{request.process_id}} 누락: line={line}, process_id={process_id}")
        return JsonResponse({'options': []})
    
    # {{request.line}} 별 모델 매핑
    model_map = {
        'line1': PhotoStepS1,
        'line3': PhotoStepS3,
        'line4': PhotoStepS4,
        'line5': PhotoStepS5,
    }
    
    model = model_map.get(line)
    if not model:
        logger.warning(f"[BB_EXTERNAL] 알 수 없는 {{request.line}}: {line}")
        return JsonResponse({'options': []})
    
    try:
        # eqptype='PMAINF' AND processid='{process_id}' 조건으로 조회
        # stepseq 오름차순 정렬
        queryset = model.objects.filter(
            eqptype='PMAINF',
            processid=process_id
        ).order_by('stepseq')
        
        options = []
        for item in queryset:
            options.append({
                'processid': item.processid,
                'stepseq': item.stepseq,
                'descript': item.descript,
                'layerid': item.layerid or '',
            })
        
        logger.info(f"[BB_EXTERNAL] {len(options)}건 조회 성공: {line}, {process_id}")
        return JsonResponse({'options': options})

    except Exception as e:
        logger.error(f"[BB_EXTERNAL] 조회 실패: {e}")
        return JsonResponse({'options': []})


# 흐름도 Step stepseq 숫자 비교에서 먼저 보는 앞자리 수 (프론트 helpers.ts STEPSEQ_LEAD_DIGITS 와 같은 값)
STEPSEQ_LEAD_DIGITS = 4


def _natural_key(s: str) -> list:
    """'{문자}{숫자}' 패턴(예: A1, B10)을 숫자 인식 오름차순으로 정렬하기 위한 키."""
    return [int(c) if c.isdigit() else c.lower() for c in re.split(r'(\d+)', s or '')]


# claude 수정 (2026-10-19): stepseq 숫자 자릿수가 서로 달라도(AAAA1235 vs AAAA12345) 앞 4자리 → 나머지 자리 순으로 비교하는 흐름도 Step 전용 정렬 키.
def _stepseq_sort_key(s: str) -> list:
    """흐름도 Step 목록 정렬 키 — 숫자 부분을 '앞 4자리.나머지 자리' 소수로 바꿔 비교한다.

    AAAA1234 → 1234.0, AAAA12345 → 1234.5, AAAA1235 → 1235.0 이므로 AAAA1234 < AAAA12345 < AAAA1235.
    문자 부분은 _natural_key 와 같이 대소문자 구분 없이 비교한다.
    프론트 순서 검증(RequestPage/helpers.ts splitStepseq)과 같은 규칙이다.
    """
    return [
        Decimal(f'{c[:STEPSEQ_LEAD_DIGITS]}.{c[STEPSEQ_LEAD_DIGITS:] or 0}') if c.isdigit() else c.lower()
        for c in re.split(r'(\d+)', s or '')
    ]


# claude 수정 (2026-10-19): (layerid, stepseq) 쌍의 정렬 키를 _natural_key → _stepseq_sort_key 로 바꿔 숫자 자릿수가 달라도 앞 4자리부터 비교한다(2026-10-15 도입).
# claude 수정 (2026-10-23): 무인증 조회 차단(R-08) — 운영은 로그인 필요, 개발은 다른 API 와 같이 허용
@api_view(['GET'])
@permission_classes([IsAuthenticatedInProd])
def form_options_layer_ids(request):
    """line + process → 중복 없는 {layerid, stepseq} 목록 (stepseq 정렬 — 숫자는 앞 4자리 → 나머지 자리 순, _stepseq_sort_key).

    같은 layerid 가 여러 stepseq 에 있으면 stepseq 마다 한 항목씩 나온다.
    """
    line = request.GET.get('line', '')
    process = request.GET.get('process', '')

    if not line or not process:
        return JsonResponse({'options': []})

    model_map = {
        'line1': PhotoStepS1,
        'line3': PhotoStepS3,
        'line4': PhotoStepS4,
        'line5': PhotoStepS5,
    }

    model = model_map.get(line)
    if not model:
        return JsonResponse({'options': []})

    try:
        rows = (
            model.objects.filter(eqptype='PMAINF', processid=process)
            .exclude(layerid='').exclude(layerid=None)
            .values('layerid', 'stepseq')
            .distinct()
        )
        sorted_rows = sorted(rows, key=lambda r: (_stepseq_sort_key(r['stepseq']), r['layerid']))
        return JsonResponse({'options': [{'layerid': r['layerid'], 'stepseq': r['stepseq']} for r in sorted_rows]})
    except Exception as e:
        return JsonResponse({'options': []})


# claude 수정 (2026-10-23): 무인증 조회 차단(R-08) — 운영은 로그인 필요, 개발은 다른 API 와 같이 허용
@api_view(['GET'])
@permission_classes([IsAuthenticatedInProd])
def form_options_barcode(request):
    """product_name → 유효한 바코드 옵션 목록 반환 (n7cancel_date, n7cancel_ok 없는 행만)"""
    product_name = request.GET.get('product_name', '')
    if not product_name:
        return JsonResponse({'options': []})

    try:
        qs = ProductBarcode.objects.filter(
            n7prod_code=product_name,
        ).filter(
            Q(n7cancel_date__isnull=True) | Q(n7cancel_date='')
        ).filter(
            Q(n7cancel_ok__isnull=True) | Q(n7cancel_ok='')
        )

        options = []
        for row in qs:
            spec = row.n7c_layer_num.split('_')[0]
            date = row.n7mto_date
            letters = ''.join(c for c in spec if c.isalpha())
            if letters:
                label = f"{row.n7barcode}_{letters} [{date}]" if date else f"{row.n7barcode}_{letters}"
            else:
                label = f"{row.n7barcode} [{date}]" if date else row.n7barcode
            options.append({
                'label': label,
                'spec': spec,
            })
        return JsonResponse({'options': options})
    except Exception as e:
        return JsonResponse({'options': []})


# claude 수정 (2026-10-23): 무인증 조회 차단(R-08) — 운영은 로그인 필요, 개발은 다른 API 와 같이 허용
@api_view(['GET'])
@permission_classes([IsAuthenticatedInProd])
def form_options_mapname(request):
    """원본 위치(라인명) → partid 목록 반환("_" 앞 8자리 코드만, 중복 제거·정렬)"""
    line = request.GET.get('line', '')
    lineid = LINE_TO_LINEID_MAP.get(line)
    if not lineid:
        return JsonResponse({'options': []})

    raw_partids = (
        MapName.objects.filter(lineid=lineid)
        .values_list('partid', flat=True)
        .distinct()
    )
    codes = {p.split('_')[0] for p in raw_partids if len(p.split('_')[0]) == 8}
    options = sorted(codes)
    return JsonResponse({'options': options})


# claude 수정 (2026-12-26): '숫자 확인 필수' 기준값 조회 API — 제외 분류의 조합법 목록(excluded_processes) 추가
@api_view(['GET'])
@permission_classes([IsAuthenticatedInProd])
def form_options_num_check_config(request):
    """STEP2 '숫자 확인 필수' 화면 설정 — 숫자 확인 값 드롭다운 보기 '<image_threshold> 이상' / '<lower_threshold> 이하'.

    '이상'을 고르면 사진 첨부(2장 이상)가 필수다.
    값은 `settings.NUM_CHECK_IMAGE_THRESHOLD`(기본 13) · `settings.NUM_CHECK_LOWER_THRESHOLD`(기본 9) — .env.
    정수면 정수로 돌려준다(화면 표시 '13.0' 방지).
    `excluded_processes` 는 숫자 확인을 요구하지 않는 조합법 목록이다(.env NUM_CHECK_EXCLUDED_NANO, 비우면 빈 목록).
    """
    def _num(value):
        value = float(value)
        return int(value) if value.is_integer() else value

    return JsonResponse({
        'image_threshold': _num(settings.NUM_CHECK_IMAGE_THRESHOLD),
        'lower_threshold': _num(settings.NUM_CHECK_LOWER_THRESHOLD),
        'excluded_processes': design_rule_stats.num_check_excluded_processes(),
    })


# claude 수정 (2026-11-16): J/O-ayer '자동 미진행' 키워드 조회 API 신설 — 화면이 '다음'·'상신' 때 같은 키워드로 행을 바꾼다
@api_view(['GET'])
@permission_classes([IsAuthenticatedInProd])
def form_options_layer_np_keywords(request):
    """J/O-ayer 표 '자동 미진행' 키워드 — `{'jayer': {'sd': [...], 'pp': [...]}, 'oayer': {...}}`.

    값은 `settings.LAYER_NP_KEYWORDS`(.env JAYER_/OAYER_AUTO_NP_SD/PP_KEYWORDS, 쉼표 구분). 비어 있으면 기능 꺼짐.
    """
    words = getattr(settings, 'LAYER_NP_KEYWORDS', {}) or {}

    def _table(key):
        table = words.get(key) or {}
        return {'sd': list(table.get('sd') or []), 'pp': list(table.get('pp') or [])}

    return JsonResponse({'jayer': _table('J'), 'oayer': _table('O')})


# claude 수정 (2026-11-12): 응답에 AAA4 추가(화면 표시 없음 — '숫자 확인 값' 자동 반려 비교용 값 제공)
@api_view(['GET'])
@permission_classes([IsAuthenticatedInProd])
def form_options_map_info(request):
    """원본 위치(라인명) + 원본 제품 코드(8자리) → AAA1/AAA2/AAA3/AAA4 참고 정보 + CC 참고값(oc) 반환.
    (2026-09 추가 — CLONE/EXISTING 작성 화면 참고용. AAA4 는 2026-11 추가 — 화면에는 아직 표시하지 않는다)
    무인증 조회는 운영에서 막는다(R-08, 2026-10-23).

    AAA1~3(ox/oy/sr)과 cc_status(oc) 전부 참고용일 뿐 상신 데이터에는 포함되지 않는다
    (작성 화면에만 표시). CC 존재/미존재 자체는 이 값을 참고해 사용자가 mshot_change_cc 에
    직접 선택한 값만 상신 데이터에 저장된다 — 이 함수 응답이 자동으로 반영되지 않는다.
    매 조회마다 최신 api_maptable 기준으로 다시 계산한다.
    """
    line = request.GET.get('line', '')
    partid = request.GET.get('partid', '')
    lineid = LINE_TO_LINEID_MAP.get(line)
    cc_status = compute_map_table_cc_status(line, partid)
    empty = {'AAA1': None, 'AAA2': None, 'AAA3': None, 'AAA4': None, 'cc_status': cc_status}
    if not lineid or not partid:
        return JsonResponse(empty)

    entry = (
        MapName.objects.filter(lineid=lineid)
        .filter(Q(partid=partid) | Q(partid__startswith=f'{partid}_'))
        .order_by('id')
        .first()
    )
    if not entry:
        return JsonResponse(empty)

    return JsonResponse({
        'AAA1': entry.AAA1, 'AAA2': entry.AAA2, 'AAA3': entry.AAA3, 'AAA4': entry.AAA4, 'cc_status': cc_status,
    })


# 변경 현황 화면이 한 번에 그룹핑 대상으로 읽어올 최대 변경 이력 행 수. 이 이상 쌓여 있으면
# 오래된 쪽은 이번 조회에서 제외되고 응답의 truncated 로 알린다(비정상적으로 큰 조회를 막는 안전판).
PHOTOSTEP_CHANGE_LOG_MAX_ROWS = 5000
PHOTOSTEP_CHANGE_LOG_ROW_FIELDS = ['stepseq', 'descript', 'recipeid', 'areaname', 'eqptype', 'layerid', 'updated']


@api_view(['GET'])
@permission_classes([IsAuthenticatedInProd])
def photostep_changes(request):
    """{{request.col_step}} 테이블(api_photosteps1/3~5 및 POVLAY/XXXXXX 하위 테이블) 변경 이력을
    sync_run_id + processid 단위로 묶어 반환한다 (변경 현황 화면 전용).

    쿼리 파라미터:
    - line: {{request.line}} 값으로 필터 (예: 라인1)
    - table_type: PhotoStepChangeLog.TABLE_TYPE_CHOICES 값으로 필터 (MF/OV/CD)
    - search: {{request.process_id}} ID(processid) 부분일치 검색
    - page, page_size: 그룹 단위 페이지네이션 (기본 1 / 20, page_size 최대 100)
    """
    qs = PhotoStepChangeLog.objects.all()
    line = request.GET.get('line')
    if line:
        qs = qs.filter(line=line)
    table_type = request.GET.get('table_type')
    if table_type:
        qs = qs.filter(table_type=table_type)
    search = request.GET.get('search', '').strip()
    if search:
        qs = qs.filter(processid__icontains=search)

    rows = list(qs.order_by('-detected_at', 'id')[:PHOTOSTEP_CHANGE_LOG_MAX_ROWS + 1])
    truncated = len(rows) > PHOTOSTEP_CHANGE_LOG_MAX_ROWS
    rows = rows[:PHOTOSTEP_CHANGE_LOG_MAX_ROWS]

    groups = {}
    order = []
    for row in rows:
        group_key = (row.sync_run_id, row.processid)
        if group_key not in groups:
            groups[group_key] = {
                'sync_run_id': str(row.sync_run_id),
                'line': row.line,
                'table_type': row.table_type,
                'processid': row.processid,
                'detected_at': row.detected_at,
                'added': [],
                'removed': [],
            }
            order.append(group_key)
        bucket = 'added' if row.change_type == PhotoStepChangeLog.CHANGE_ADDED else 'removed'
        groups[group_key][bucket].append({field: getattr(row, field) for field in PHOTOSTEP_CHANGE_LOG_ROW_FIELDS})

    all_groups = [groups[key] for key in order]
    for group in all_groups:
        group['added'].sort(key=lambda r: _natural_key(r['stepseq']))
        group['removed'].sort(key=lambda r: _natural_key(r['stepseq']))

    try:
        page = max(1, int(request.GET.get('page', 1)))
    except ValueError:
        page = 1
    try:
        page_size = min(100, max(1, int(request.GET.get('page_size', 20))))
    except ValueError:
        page_size = 20

    start = (page - 1) * page_size
    page_groups = all_groups[start:start + page_size]

    return JsonResponse({
        'count': len(all_groups),
        'page': page,
        'page_size': page_size,
        'truncated': truncated,
        'results': page_groups,
    })


# claude 수정 (2026-10-23): 사용자 삭제 실패 응답 고정 문구 — 예외 원문 대신 (B-77)
USER_DELETE_FAILED_MESSAGE = '사용자 삭제 중 오류가 발생했습니다.'
# claude 수정 (2026-10-27): 그룹 생성자 이관 시 새 생성자에게 같은 이름의 그룹이 있으면 붙일 접미사 (B-31)
GROUP_TRANSFER_NAME_SUFFIX = ' ({n})'
GROUP_TRANSFER_NAME_SUFFIX_START = 2
# claude 수정 (2026-12-28): 처리할 결재가 남은 사용자의 삭제·역할 변경 차단 (B-30)
# 담당자가 사라지면 이어받을 방법이 없거나 제한적인 단계 → 안내에 쓰는 이름(화면 표기와 같게).
# J/O/E/P/Q(검토중 선점)는 같은 팀이 이어서 처리할 수 있어 넣지 않는다.
PENDING_APPROVAL_STAGE_LABEL = {
    'PL': '검토',
    'SA': '영업/기술지원 합의자',
    'R': 'RFG',
    'RV': 'RFG 검토자',
    'PV': 'PHPSI 검토자',
    'QV': 'QQQ 검토자',
    'EV': 'MASK 검토자',
    'RA': 'R 후결자',
    'PA': '제품 후결자',
}
PENDING_APPROVAL_PLANNED_PA_LABEL = '제품 후결자 예정'
PENDING_APPROVAL_DOC_STATUSES = ('under_review', 'pause')
PENDING_APPROVAL_MAX_DOCS = 3
USER_BLOCK_ACTION_DELETE = '삭제할'
USER_BLOCK_ACTION_ROLE = '역할을 변경할'


def pending_approval_documents(user):
    """user 가 처리해야 할 결재가 남은 진행 중(중단 포함) 의뢰서를 [(제목, [단계 이름, ...]), ...] 로 돌려준다.

    - 현재 회차의 대기 단계만 본다(지난 회차에 남은 대기 단계는 이력일 뿐이다).
    - 상신 때 지정했지만 후결 단계가 아직 열리지 않은 제품 후결자도 포함한다 — 계정이 없으면
      `mailer.product_post_approver_users` 가 조용히 빼 버려 후결 단계 자체가 생기지 않는다.
    """
    found = {}
    steps = (
        ApprovalStep.objects.filter(
            assignee=user, action='pending', agent__in=PENDING_APPROVAL_STAGE_LABEL,
            document__status__in=PENDING_APPROVAL_DOC_STATUSES,
        )
        .annotate(current_round=Max('document__approval_steps__round'))
        .filter(round=F('current_round'))
        .order_by('document_id', 'id')
        .values_list('document_id', 'document__title', 'agent')
    )
    for doc_id, title, agent in steps:
        labels = found.setdefault(doc_id, (title, []))[1]
        label = PENDING_APPROVAL_STAGE_LABEL[agent]
        if label not in labels:
            labels.append(label)

    # additional_notes 전체를 파싱하지 않도록 loginid 가 들어 있는 문서로 먼저 좁힌다.
    candidates = RequestDocument.objects.filter(
        status__in=PENDING_APPROVAL_DOC_STATUSES, additional_notes__contains=user.loginid,
    ).order_by('id')
    for document in candidates:
        if document.is_map_delete_edit() or document.is_adi_cd_change():
            continue
        if user not in mailer.product_post_approver_users(document):
            continue
        current_round = document.approval_steps.aggregate(Max('round'))['round__max']
        if document.approval_steps.filter(round=current_round, agent__in=('RA', 'PA')).exists():
            continue
        found.setdefault(document.id, (document.title, []))[1].append(PENDING_APPROVAL_PLANNED_PA_LABEL)
    return list(found.values())


def pending_approval_block_response(user, action_text):
    """처리할 결재가 남아 있으면 의뢰서를 안내하는 400 Response, 없으면 None."""
    documents = pending_approval_documents(user)
    if not documents:
        return None
    listed = ', '.join(
        f"{title} ({', '.join(labels)})" for title, labels in documents[:PENDING_APPROVAL_MAX_DOCS]
    )
    rest = len(documents) - PENDING_APPROVAL_MAX_DOCS
    if rest > 0:
        listed += f' 외 {rest}건'
    return Response(
        {'error': f'처리할 결재가 남아 있어 {action_text} 수 없습니다: {listed}. '
                  '먼저 결재를 처리하거나 담당자를 변경해 주세요.'},
        status=status.HTTP_400_BAD_REQUEST,
    )


# claude 수정 (2026-12-28): MASTER 가 0명이 되면 화면에서 다시 지정할 수 없어 마지막 MASTER 의 삭제·역할 변경을 막는다
def last_master_block_response(user, action_text):
    """user 가 마지막 MASTER 면 안내하는 400 Response, 아니면 None. 반드시 transaction.atomic() 안에서 부른다.

    MASTER 행을 잠그고 세므로, 두 MASTER 가 동시에 서로를 내려도 뒤에 온 요청은 앞 요청이 반영된 수를 본다.
    """
    if user.role != 'MASTER':
        return None
    master_ids = list(
        User.objects.select_for_update().filter(role='MASTER').order_by('pk').values_list('pk', flat=True)
    )
    if master_ids != [user.pk]:
        return None
    return Response(
        {'error': f'마지막 MASTER는 {action_text} 수 없습니다. 먼저 다른 사용자를 MASTER로 지정해 주세요.'},
        status=status.HTTP_400_BAD_REQUEST,
    )


class UserViewSet(viewsets.ModelViewSet):
    """
    사용자 관리 ViewSet
    - list: 모든 사용자 목록 조회
    - create: login_id 로 사용자 생성 및 권한 부여
    - destroy: 사용자 삭제
    - for-assignment: 권한 부여 대상 사용자 목록
    - assign-role: 사용자에게 역할 부여 (MASTER: 모든 역할 변경 / 일반: NONE→자신의 역할만)
    """
    queryset = User.objects.all()
    serializer_class = UserSerializer
    permission_classes = [IsMasterOrReadOnly]
    pagination_class = None
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ['loginid', 'username', 'deptname']
    ordering_fields = ['id', 'loginid']
    ordering = ['id']

    def get_permissions(self):
        if self.action in ('assign_role', 'destroy', 'mail_lines', 'voc_mail', 'submit_mail'):
            from rest_framework.permissions import IsAuthenticated
            return [IsAuthenticated()]
        return super().get_permissions()

    def get_serializer_class(self):
        return UserSerializer

    def get_queryset(self):
        # mail_lines 는 목록 응답에 항상 포함되므로 미리 가져와 N+1 조회를 피한다.
        qs = User.objects.prefetch_related('mail_lines')
        role = self.request.query_params.get('role')
        if role:
            return qs.filter(role=role)
        return qs

    @action(detail=False, methods=['get'], url_path='for-assignment')
    def for_assignment(self, request):
        """권한 부여 대상 사용자 목록
        - MASTER + role 파라미터: 해당 역할 제외한 전체 사용자
        - 그 외: NONE 사용자만
        """
        is_master = request.user.is_authenticated and request.user.role == 'MASTER'
        target_role = request.query_params.get('role')

        if is_master and target_role:
            users = User.objects.exclude(role=target_role).order_by('loginid')
        else:
            users = User.objects.filter(role='NONE').order_by('loginid')

        data = [{
            'id': u.id,
            'username': u.loginid,
            'display_name': u.username,
            'department': u.deptname,
            'email': u.mail,
            'current_role': u.role,
        } for u in users]
        return Response(data)

    @action(detail=True, methods=['patch'], url_path='mail-lines')
    def mail_lines(self, request, pk=None):
        """라인별 메일 수신 설정 변경 (권한 관리 '이메일 설정' 컬럼).

        - 본인 행은 본인이, 그 외에는 MASTER 만 바꿀 수 있다.
        - 대상 역할은 UserProfile.MAIL_LINE_FILTER_ROLES 뿐이다(PL·NONE 은 이 설정을 쓰지 않음).
        - 요청 본문
          · {"receive_all": true} — '전체 받기'. 라인 구분 없이 모두 받는다(기본 상태).
            이때 lines 는 무시하고 비운다.
          · {"receive_all": false, "lines": ["라인1", "라인3"]} — 그 라인만 받는다(전체 교체).
            빈 배열은 '아무 메일도 받지 않는다'는 뜻이다.
        """
        user = self.get_object()
        caller = request.user
        is_master = caller.is_authenticated and getattr(caller, 'role', '') == 'MASTER'
        if not (is_master or (caller.is_authenticated and caller.pk == user.pk)):
            return Response({'error': '권한이 없습니다.'}, status=status.HTTP_403_FORBIDDEN)

        if user.role not in User.MAIL_LINE_FILTER_ROLES:
            return Response(
                {'error': '이 역할은 라인별 메일 수신 설정을 사용하지 않습니다.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        receive_all = request.data.get('receive_all', False)
        if not isinstance(receive_all, bool):
            return Response(
                {'error': 'receive_all 은 true/false 여야 합니다.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if receive_all:
            # 전체 받기는 개별 라인 선택을 대체한다 — 남은 선택을 비워 상태를 하나로 유지한다.
            user.receive_all_mail = True
            user.save(update_fields=['receive_all_mail'])
            user.mail_lines.clear()
            return Response({'id': user.id, 'receive_all_mail': True, 'mail_lines': []})

        names = request.data.get('lines')
        if not isinstance(names, list) or any(not isinstance(n, str) for n in names):
            return Response(
                {'error': 'lines 는 라인 이름 문자열 배열이어야 합니다.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        names = list(dict.fromkeys(names))
        lines = list(Line.objects.filter(is_active=True, name__in=names))
        if len(lines) != len(names):
            return Response(
                {'error': '존재하지 않는 라인이 포함돼 있습니다.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        user.receive_all_mail = False
        user.save(update_fields=['receive_all_mail'])
        user.mail_lines.set(lines)
        return Response({
            'id': user.id,
            'receive_all_mail': False,
            'mail_lines': [line.name for line in lines],
        })

    @action(detail=True, methods=['patch'], url_path='voc-mail')
    def voc_mail(self, request, pk=None):
        """VOC 알림 메일 수신 설정 변경 (권한 관리 '이메일 설정' 컬럼의 VOC 토글).

        - 본인 행은 본인이, 그 외에는 MASTER 만 바꿀 수 있다(mail-lines 와 동일 규칙).
        - 대상 역할은 MASTER(VOC 등록 알림)와 AGENT 팀원 TE_R/P/Q/J/O/E(같은 팀원이 쓴 VOC 의
          등록·답글 팀 발송)뿐이다 — 그 외 역할은 이 설정을 쓰지 않는다.
        - 요청 본문: {"receive_voc_mail": true/false}
        """
        user = self.get_object()
        caller = request.user
        is_master = caller.is_authenticated and getattr(caller, 'role', '') == 'MASTER'
        if not (is_master or (caller.is_authenticated and caller.pk == user.pk)):
            return Response({'error': '권한이 없습니다.'}, status=status.HTTP_403_FORBIDDEN)

        # claude 수정 (2026-11-20): AGENT 팀원도 VOC 팀 발송 수신 설정을 쓴다(VOC.TEAM_MAIL_ROLES)
        if user.role != 'MASTER' and user.role not in VOC.TEAM_MAIL_ROLES:
            return Response(
                {'error': 'MASTER 또는 AGENT 팀(R·P·Q·J·O·E) 역할만 VOC 메일 수신 설정을 사용합니다.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        receive_voc_mail = request.data.get('receive_voc_mail')
        if not isinstance(receive_voc_mail, bool):
            return Response(
                {'error': 'receive_voc_mail 은 true/false 여야 합니다.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        user.receive_voc_mail = receive_voc_mail
        user.save(update_fields=['receive_voc_mail'])
        return Response({'id': user.id, 'receive_voc_mail': receive_voc_mail})

    @action(detail=True, methods=['patch'], url_path='submit-mail')
    def submit_mail(self, request, pk=None):
        """상신 알림 메일 수신 설정 변경 (권한 관리 '이메일 설정' 컬럼의 '상신 받기' 토글).

        - 본인 행은 본인이, 그 외에는 MASTER 만 바꿀 수 있다(mail-lines/voc-mail 과 동일 규칙).
        - 대상 역할은 TE_P·TE_Q 뿐이다 — 상신·재상신 시 통보처와 동일한 메일(notify_submitted)을
          받을지 여부이며, 전체 받기/라인 설정(mail_lines)과는 별개로 관리된다(VOC 토글과 동일).
        - 요청 본문: {"receive_submit_mail": true/false}
        """
        user = self.get_object()
        caller = request.user
        is_master = caller.is_authenticated and getattr(caller, 'role', '') == 'MASTER'
        if not (is_master or (caller.is_authenticated and caller.pk == user.pk)):
            return Response({'error': '권한이 없습니다.'}, status=status.HTTP_403_FORBIDDEN)

        # claude 수정 (2026-12-28): TE_Q 도 TE_P 와 같게 상신 받기를 쓴다
        if user.role not in User.P_TEAM_ROLES:
            return Response(
                {'error': 'TE_P·TE_Q 역할만 상신 메일 수신 설정을 사용합니다.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        receive_submit_mail = request.data.get('receive_submit_mail')
        if not isinstance(receive_submit_mail, bool):
            return Response(
                {'error': 'receive_submit_mail 은 true/false 여야 합니다.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        user.receive_submit_mail = receive_submit_mail
        user.save(update_fields=['receive_submit_mail'])
        return Response({'id': user.id, 'receive_submit_mail': receive_submit_mail})

    @action(detail=True, methods=['post'], url_path='assign-role')
    def assign_role(self, request, pk=None):
        """사용자에게 역할 부여
        - MASTER: NONE 포함 모든 역할 변경 가능
        - 일반 사용자(PL/TE_*): 대상이 NONE이고 자신의 역할로만 부여 가능
        - NONE 사용자: 403
        """
        user = self.get_object()
        role = request.data.get('role')

        is_master = request.user.is_authenticated and request.user.role == 'MASTER'
        requester_role = getattr(request.user, 'role', None) if request.user.is_authenticated else None

        # claude 수정 (2026-12-28): TE_Q 권한 추가
        all_valid_roles = ['PL', 'PL_GL', 'TE_R', 'TE_P', 'TE_Q', 'TE_J', 'TE_O', 'TE_E', 'MASTER', 'NONE']
        assignable_roles = ['PL', 'PL_GL', 'TE_R', 'TE_P', 'TE_Q', 'TE_J', 'TE_O', 'TE_E']

        if role not in all_valid_roles:
            return Response({'error': '유효하지 않은 역할입니다.'}, status=status.HTTP_400_BAD_REQUEST)

        if not is_master:
            if requester_role not in assignable_roles:
                return Response({'error': '권한이 없습니다.'}, status=status.HTTP_403_FORBIDDEN)
            if user.role != 'NONE':
                return Response({'error': '권한 없는 사용자에게만 역할을 부여할 수 있습니다.'}, status=status.HTTP_403_FORBIDDEN)
            if role != requester_role:
                return Response({'error': '자신의 역할로만 부여할 수 있습니다.'}, status=status.HTTP_403_FORBIDDEN)

        # claude 수정 (2026-12-28): 처리할 결재가 남은 사용자는 역할 변경을 막는다(B-30). MASTER 로 올리는 변경은
        # 결재가 멈추지 않고, '권한 없음' 사용자에게 역할을 주는 것은 멈춘 결재를 푸는 방법이라 허용한다.
        if role not in (user.role, 'MASTER') and user.role != 'NONE':
            blocked = pending_approval_block_response(user, USER_BLOCK_ACTION_ROLE)
            if blocked:
                return blocked

        # 역할 배정 시각 갱신('최근 추가순' 정렬용). NONE(역할 회수)이면 초기화한다.
        assigned_at = timezone.now() if role != 'NONE' else None
        # claude 수정 (2026-12-28): 마지막 MASTER 의 역할은 바꿀 수 없다(MASTER 0명 방지)
        with transaction.atomic():
            if role != 'MASTER':
                blocked = last_master_block_response(user, USER_BLOCK_ACTION_ROLE)
                if blocked:
                    return blocked
            User.objects.filter(pk=user.pk).update(role=role, role_assigned_at=assigned_at)
        user.refresh_from_db()

        payload = {
            'id': user.id,
            'loginid': user.loginid,
            'name': user.username or '',
            'deptname': user.deptname or '',
            'role': role,
            'mail': user.mail or '',
            'role_assigned_at': user.role_assigned_at.isoformat() if user.role_assigned_at else None,
            # 역할 변경 응답으로 행 전체가 교체되므로 메일 수신 설정도 함께 실어 보낸다.
            'receive_all_mail': user.receive_all_mail,
            'mail_lines': list(user.mail_lines.values_list('name', flat=True)),
            'receive_voc_mail': user.receive_voc_mail,
            'receive_submit_mail': user.receive_submit_mail,
        }

        return Response(payload)
    
    def create(self, request, *args, **kwargs):
        # login_id 를 context 로 전달
        loginid = request.data.get('loginid')
        if not loginid:
            return Response(
                {'loginid': 'loginid is required'},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        serializer = self.get_serializer(data=request.data, context={'loginid': loginid})
        serializer.is_valid(raise_exception=True)
        self.perform_create(serializer)
        return Response(serializer.data, status=status.HTTP_201_CREATED)
    
    def perform_create(self, serializer):
        serializer.save()
    
    # claude 수정 (2026-10-27): 그룹 생성자 계정 삭제 시 그룹이 CASCADE 로 통째로 사라지던 문제(B-31) —
    # 삭제 직전에 이 사용자가 만든 그룹을 남은 멤버 중 무작위 1명에게 넘긴다
    def _transfer_created_groups(self, user):
        """user 가 만든 '나만의 그룹'을 남은 멤버 중 무작위 1명에게 넘긴다.

        - 새 생성자에게 같은 이름의 그룹이 이미 있으면(unique_together) 이름 뒤에 ' (2)', ' (3)'… 를 붙인다.
        - 남은 멤버가 없는 그룹은 건드리지 않는다 — user 삭제 시 CASCADE 로 함께 삭제된다.
        """
        max_len = UserGroup._meta.get_field('name').max_length
        for group in UserGroup.objects.filter(creator=user):
            successor = group.members.exclude(pk=user.pk).order_by('?').first()
            if successor is None:
                continue
            name = group.name
            n = GROUP_TRANSFER_NAME_SUFFIX_START
            while UserGroup.objects.filter(creator=successor, name=name).exists():
                suffix = GROUP_TRANSFER_NAME_SUFFIX.format(n=n)
                name = group.name[:max_len - len(suffix)] + suffix
                n += 1
            group.creator = successor
            group.name = name
            group.save(update_fields=['creator', 'name'])

    # claude 수정 (2026-10-27): 삭제 전에 생성한 그룹을 남은 멤버에게 넘기고, 이관·삭제를 한 트랜잭션으로 묶는다(B-31).
    # (2026-10-23, B-77) 예외 원문(DB 접속 정보 등)을 응답·화면 토스트에 싣지 않는다 — get_object() 를 try 밖으로 빼
    # 없는 사용자는 400 이 아니라 DRF 표준 404, 삭제 실패만 400 + 고정 문구(원문은 로그)
    def destroy(self, request, *args, **kwargs):
        user = self.get_object()
        caller = request.user
        caller_role = getattr(caller, 'role', '')
        target_role = getattr(user, 'role', '')

        if caller_role != 'MASTER':
            assignable_roles = ['PL', 'PL_GL', 'TE_R', 'TE_P', 'TE_Q', 'TE_J', 'TE_O', 'TE_E']
            if caller_role not in assignable_roles:
                return Response({'error': '권한이 없습니다.'}, status=status.HTTP_403_FORBIDDEN)
            if caller.id == user.id:
                return Response({'error': '자기 자신은 삭제할 수 없습니다.'}, status=status.HTTP_403_FORBIDDEN)
            if caller_role != target_role:
                return Response({'error': '권한이 없습니다.'}, status=status.HTTP_403_FORBIDDEN)

        # claude 수정 (2026-12-28): 처리할 결재가 남은 사용자는 MASTER 도 삭제할 수 없다 — 담당자 없는 단계가 남아 결재가 멈춘다(B-30)
        blocked = pending_approval_block_response(user, USER_BLOCK_ACTION_DELETE)
        if blocked:
            return blocked

        user_id = user.id
        try:
            with transaction.atomic():
                # claude 수정 (2026-12-28): 마지막 MASTER 는 삭제할 수 없다(MASTER 0명 방지)
                blocked = last_master_block_response(user, USER_BLOCK_ACTION_DELETE)
                if blocked:
                    return blocked
                self._transfer_created_groups(user)
                user.delete()
        except Exception:
            logging.getLogger(__name__).exception('[USER_DELETE] 사용자 삭제 실패: id=%s', user_id)
            return Response({'error': USER_DELETE_FAILED_MESSAGE}, status=status.HTTP_400_BAD_REQUEST)
        return Response(status=status.HTTP_204_NO_CONTENT)


class GuideViewSet(viewsets.ModelViewSet):
    """의뢰서 작성 가이드 CRUD"""
    serializer_class = GuideSerializer
    permission_classes = [GuideWritePermission]
    pagination_class = None  # 목록 전체 반환(앱 컨벤션). 전역 PAGE_SIZE=20 적용 방지.
    # GuidePage 검색창이 보내는 ?search= 를 제목·내용으로 거른다(VOCViewSet 과 같은 방식).
    filter_backends = [filters.SearchFilter]
    search_fields = ['title', 'content']

    def get_queryset(self):
        qs = Guide.objects.all()
        guide_type = self.request.query_params.get('guide_type')
        feature_key = self.request.query_params.get('feature_key')
        if guide_type:
            qs = qs.filter(guide_type=guide_type)
        if feature_key:
            qs = qs.filter(feature_key=feature_key)
        return qs

    def perform_create(self, serializer):
        serializer.save(
            author_name=self.request.user.username or self.request.user.loginid,
            author_role=self.request.user.role,
        )

    def perform_update(self, serializer):
        serializer.save()


class UserGroupViewSet(viewsets.ModelViewSet):
    """
    나만의 그룹 ViewSet
    - 현재 사용자가 멤버인 그룹만 조회 가능
    - 그룹 생성 시 creator가 자동으로 members에 추가됨
    - 멤버 추가/제거는 creator와 동일 role인 사용자만 허용
    - 모든 멤버가 그룹 관리 가능 (이름 변경, 멤버 추가/제거, 삭제)
    """
    serializer_class = UserGroupSerializer
    permission_classes = [IsAuthenticatedInProd]
    pagination_class = None

    def get_queryset(self):
        if not self.request.user.is_authenticated:
            return UserGroup.objects.none()
        return UserGroup.objects.filter(
            members=self.request.user
        ).select_related('creator').prefetch_related('members')

    def get_object(self):
        from django.shortcuts import get_object_or_404
        if not self.request.user.is_authenticated:
            from rest_framework.exceptions import PermissionDenied
            raise PermissionDenied()
        return get_object_or_404(
            UserGroup.objects.filter(members=self.request.user),
            pk=self.kwargs['pk']
        )

    def create(self, request, *args, **kwargs):
        if not request.user.is_authenticated or request.user.role == 'NONE':
            return Response(
                {'error': '역할이 없는 사용자는 그룹을 만들 수 없습니다.'},
                status=status.HTTP_403_FORBIDDEN
            )
        serializer = self.get_serializer(data=request.data, context={'request': request})
        serializer.is_valid(raise_exception=True)
        group = serializer.save(creator=request.user)
        group.members.add(request.user)
        return Response(UserGroupSerializer(group, context={'request': request}).data, status=status.HTTP_201_CREATED)

    def update(self, request, *args, **kwargs):
        kwargs['partial'] = True
        return super().update(request, *args, **kwargs)

    def perform_update(self, serializer):
        serializer.save()

    def destroy(self, request, *args, **kwargs):
        group = self.get_object()
        group.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=['get'], url_path='available-members')
    def available_members(self, request, pk=None):
        """creator와 동일 role이고 아직 멤버가 아닌 사용자 목록"""
        group = self.get_object()
        creator_role = group.creator.role
        current_member_ids = group.members.values_list('id', flat=True)
        candidates = User.objects.filter(role=creator_role).exclude(
            id__in=current_member_ids
        ).order_by('username', 'loginid')
        data = [
            {
                'id': u.id,
                'loginid': u.loginid,
                'name': u.username,
                'mail': u.mail,
                'deptname': u.deptname,
            }
            for u in candidates
        ]
        return Response(data)

    @action(detail=True, methods=['post'], url_path='add-member')
    def add_member(self, request, pk=None):
        """멤버 추가 — creator와 동일 role만 허용"""
        group = self.get_object()
        user_id = request.data.get('user_id')
        if not user_id:
            return Response({'error': 'user_id는 필수입니다.'}, status=status.HTTP_400_BAD_REQUEST)

        try:
            target = User.objects.get(pk=user_id)
        except User.DoesNotExist:
            return Response({'error': '사용자를 찾을 수 없습니다.'}, status=status.HTTP_404_NOT_FOUND)

        if target.role != group.creator.role:
            return Response(
                {'error': f'역할({group.creator.role})이 동일한 사용자만 추가할 수 있습니다.'},
                status=status.HTTP_400_BAD_REQUEST
            )
        if group.members.filter(pk=target.pk).exists():
            return Response({'error': '이미 그룹 멤버입니다.'}, status=status.HTTP_400_BAD_REQUEST)

        group.members.add(target)
        return Response(UserGroupSerializer(group, context={'request': request}).data)

    @action(detail=True, methods=['post'], url_path='remove-member')
    def remove_member(self, request, pk=None):
        """멤버 제거 — 본인 탈퇴 및 타 멤버 내보내기 모두 허용"""
        group = self.get_object()
        user_id = request.data.get('user_id')
        if not user_id:
            return Response({'error': 'user_id는 필수입니다.'}, status=status.HTTP_400_BAD_REQUEST)

        try:
            target = User.objects.get(pk=user_id)
        except User.DoesNotExist:
            return Response({'error': '사용자를 찾을 수 없습니다.'}, status=status.HTTP_404_NOT_FOUND)

        if not group.members.filter(pk=target.pk).exists():
            return Response({'error': '그룹 멤버가 아닙니다.'}, status=status.HTTP_400_BAD_REQUEST)

        group.members.remove(target)
        return Response(UserGroupSerializer(group, context={'request': request}).data)


class AddressBookViewSet(viewsets.ModelViewSet):
    """주소록 ViewSet — 통보처로 쓸 사람 묶음을 본인만 CRUD.

    - 조회/수정/삭제 모두 owner=본인 스코프 (타인 주소록 접근 불가)
    - 상신 모달의 '통보처 불러오기'가 이 목록을 읽어 통보처(detail.notifiers)에 채운다.
    """
    serializer_class = AddressBookSerializer
    permission_classes = [IsAuthenticatedInProd]
    pagination_class = None

    def get_queryset(self):
        if not self.request.user.is_authenticated:
            return AddressBook.objects.none()
        return AddressBook.objects.filter(owner=self.request.user)

    def get_object(self):
        from django.shortcuts import get_object_or_404
        if not self.request.user.is_authenticated:
            from rest_framework.exceptions import PermissionDenied
            raise PermissionDenied()
        return get_object_or_404(
            AddressBook.objects.filter(owner=self.request.user),
            pk=self.kwargs['pk']
        )

    def update(self, request, *args, **kwargs):
        kwargs['partial'] = True
        return super().update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        self.get_object().delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=['post'], url_path='add-members')
    def add_members(self, request, pk=None):
        """loginid 목록을 검증해 통과한 것만 구성원으로 추가한다(기존 구성원은 재검증하지 않음).

        - 이미 등록된 loginid 는 검증 없이 건너뛴다(중복 방지).
        - 신규 loginid 만 resolve_employee_by_loginid() 로 1건씩 검증한다.
        - 응답의 added/not_found 로 프론트가 결과 모달을 그린다.
        """
        import json
        book = self.get_object()
        loginids = request.data.get('loginids')
        if not isinstance(loginids, list) or not loginids:
            return Response({'error': 'loginids 는 비어있지 않은 배열이어야 합니다.'}, status=status.HTTP_400_BAD_REQUEST)

        existing = book.get_members()
        existing_ids = {m.get('loginid') for m in existing if isinstance(m, dict) and m.get('loginid')}

        added, not_found, seen = [], [], set()
        for raw_lid in loginids:
            lid = raw_lid.strip() if isinstance(raw_lid, str) else ''
            if not lid or lid in existing_ids or lid in seen:
                continue
            seen.add(lid)
            resolved = resolve_employee_by_loginid(lid)
            if resolved:
                added.append({'loginid': lid, 'name': resolved.get('name') or lid})
            else:
                not_found.append(lid)

        if added:
            book.members = json.dumps(existing + added, ensure_ascii=False)
            book.save(update_fields=['members', 'updated_at'])

        return Response({
            'book': AddressBookSerializer(book, context={'request': request}).data,
            'added': added,
            'not_found': not_found,
        })

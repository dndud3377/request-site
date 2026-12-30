from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import (
    RequestDocumentViewSet, ExternalRequestDocumentViewSet, ExternalExtraMatchListView,
    RejectionSnapshotViewSet, WithdrawSnapshotViewSet,
    VOCViewSet, LineViewSet, LayerFilterSetViewSet, AdminNoticeViewSet, VocHistoryViewSet,
    UserViewSet, GuideViewSet, UserGroupViewSet, AddressBookViewSet,
    ProcessDesignRuleOverrideViewSet, DocumentDesignRuleOverrideViewSet, PersonalMarkCategoryViewSet,
    PersonalFilterPresetViewSet, PersonalLayerFilterViewSet, CommentPhraseViewSet,
    health_check, upload_image, upload_video, popybara_ask, popybara_ask_status, popybara_ask_cancel,
    popybara_config,
    form_options_process, form_options_products, form_options_process_id,
    form_options_job_file_layer, form_options_ovl_layer, form_options_extra_layer, form_options_bb_external,
    form_options_layer_ids, form_options_barcode, form_options_mapname, form_options_map_info, form_options_num_check_config, form_options_layer_np_keywords,
    photostep_changes,
)
from .auth_views import me_view, refresh_token_view, oidc_login_init, oidc_callback, oidc_logout
from .auth_views_dev import dev_login_view

router = DefaultRouter()
router.register(r'documents', RequestDocumentViewSet, basename='document')
router.register(r'rejection-snapshots', RejectionSnapshotViewSet, basename='rejection-snapshot')
# claude 수정 (2026-11-22): 철회 이력 조회(MASTER 전용)
router.register(r'withdraw-snapshots', WithdrawSnapshotViewSet, basename='withdraw-snapshot')
router.register(r'voc', VOCViewSet, basename='voc')
router.register(r'voc-histories', VocHistoryViewSet, basename='voc-history')
router.register(r'lines', LineViewSet, basename='line')
router.register(r'layer-filter-sets', LayerFilterSetViewSet, basename='layer-filter-set')
router.register(r'notices', AdminNoticeViewSet, basename='notice')
router.register(r'users', UserViewSet, basename='user')
router.register(r'guides', GuideViewSet, basename='guide')
router.register(r'user-groups', UserGroupViewSet, basename='user-group')
router.register(r'address-books', AddressBookViewSet, basename='address-book')
router.register(r'design-rule-processes', ProcessDesignRuleOverrideViewSet, basename='design-rule-process')
router.register(r'design-rule-documents', DocumentDesignRuleOverrideViewSet, basename='design-rule-document')
router.register(r'mark-categories', PersonalMarkCategoryViewSet, basename='mark-category')
# claude 수정 (2026-11-09): 결재 현황 '나만의 필터'
router.register(r'filter-presets', PersonalFilterPresetViewSet, basename='filter-preset')
# claude 수정 (2026-11-28): 개인 J/O 필터·색상 필터 서버 저장(종전 localStorage)
router.register(r'personal-layer-filters', PersonalLayerFilterViewSet, basename='personal-layer-filter')
# claude 수정 (2026-12-21): 사유 입력 창 '내 문구'
router.register(r'comment-phrases', CommentPhraseViewSet, basename='comment-phrase')

# 외부 API Key 전용 read-only 라우트 — 내부 documents 라우트와 완전히 분리된 네임스페이스
external_router = DefaultRouter()
external_router.register(r'documents', ExternalRequestDocumentViewSet, basename='external-document')

urlpatterns = [
    path('', include(router.urls)),
    path('external/v1/', include(external_router.urls)),
    # claude 수정 (2026-12-30): '정규' 매칭 전용 외부 조회 — 키에 extra-matches 가 허용된 사람만 열 수 있다
    path('external/v1/extra-matches/', ExternalExtraMatchListView.as_view()),
    path('health/', health_check),
    path('upload-image/', upload_image),
    path('upload-video/', upload_video),
    path('popybara/config/', popybara_config),  # claude 수정 (2026-12-11): X 사용 가능 여부(채팅창 X/LLM 선택)
    path('popybara/ask/', popybara_ask),  # claude 수정 (2026-12-10): 포피바라 질문 답변(가이드 근거 + 사내 LLM)
    # claude 수정 (2026-12-11): 포피바라 X 에이전트 작업 결과 조회·중단(job 은 서명된 작업 id)
    path('popybara/ask/<str:job>/', popybara_ask_status),
    path('popybara/ask/<str:job>/cancel/', popybara_ask_cancel),
    path('auth/dev-login/', dev_login_view),
    path('auth/me/', me_view),
    path('auth/refresh/', refresh_token_view),
    # OIDC SSO 로그인 (form_post 모드)
    path('auth/oidc/login/', oidc_login_init, name='oidc_login'),
    path('auth/oidc/callback/', oidc_callback, name='oidc_callback'),
    path('auth/oidc/logout/', oidc_logout, name='oidc_logout'),
    path('form-options/processes/', form_options_process),
    path('form-options/products/', form_options_products),
    path('form-options/process-id/', form_options_process_id),
    path('form-options/job-file-layer/', form_options_job_file_layer),
    path('form-options/ovl-layer/', form_options_ovl_layer),
    path('form-options/extra-layer/', form_options_extra_layer),
    path('form-options/bb-external/', form_options_bb_external),
    path('form-options/layer-ids/', form_options_layer_ids),
    path('form-options/barcode/', form_options_barcode),
    path('form-options/map-names/', form_options_mapname),
    path('form-options/map-info/', form_options_map_info),
    path('form-options/num-check-config/', form_options_num_check_config),
    # claude 수정 (2026-11-16): J/O-ayer '자동 미진행' 키워드 조회 API 추가
    path('form-options/layer-np-keywords/', form_options_layer_np_keywords),
    path('photostep-changes/', photostep_changes),
]

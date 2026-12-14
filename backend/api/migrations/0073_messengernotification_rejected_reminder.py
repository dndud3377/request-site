# claude 수정 (2026-12-14): 0073 이름을 채우기 위한 빈(아무 일도 하지 않는) 마이그레이션 — 사용자 요청
from django.db import migrations


class Migration(migrations.Migration):
    dependencies = [('api', '0072_requestdocument_applied_map_option_snapshots')]
    operations = []

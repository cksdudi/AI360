/**
 * AI 360 — 기관 설정 (다른 기관 이식 시 이 파일만 수정)
 * - ORG_NAME: 보고서·안내문·메일 문구·AI 프롬프트에 들어가는 기관명
 * - ORG_SCOPE: 총괄 범위 표기
 * ※ 명단·조직도는 「목록관리 › 1. 교육생 목록」 엑셀 업로드로 교체합니다.
 */
window.AI360Config = {
  ORG_NAME: '산업통상부',
  ORG_SCOPE: '산업통상부 및 6개 소속기관'
};

// 머리글·탭 제목에도 기관명 반영
document.addEventListener('DOMContentLoaded', function () {
  var n = window.AI360Config.ORG_NAME;
  var org = document.querySelector('.brand-org-row span');
  if (org) org.textContent = n + ' · AI 역량관리 업무 자동화';
  document.title = 'AI 360 — ' + n + ' AI 역량관리 업무 자동화 플랫폼';
});

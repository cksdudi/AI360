/**
 * AI 360 — 기관 설정 (다른 기관 이식 시 이 파일만 수정)
 * - ORG_NAME: 보고서·안내문·메일 문구·AI 프롬프트에 들어가는 기관명
 * - ORG_SCOPE: 총괄 범위 표기
 * - 화면(설정·목록 › 범정부 공동활용)에서 기관 정보를 저장하면 그 값이 이 파일보다 우선합니다.
 * ※ 명단·조직도는 「목록관리 › 1. 교육생 목록」 엑셀 업로드로 교체합니다.
 */
window.AI360Config = {
  ORG_NAME: '산업통상부',
  ORG_SCOPE: '산업통상부 및 6개 소속기관',
  // 시연용 가상 진단점수에서 수료자 점수를 더 올릴지 여부. false 로 바꾸고 [초기화]하면 교육 효과가 없는 중립 데이터가 만들어집니다.
  SAMPLE_GROWTH_BOOST: true
};

// 머리글·탭 제목에도 기관명 반영
document.addEventListener('DOMContentLoaded', function () {
  var n = window.AI360Config.ORG_NAME;
  var org = document.querySelector('.brand-org-row span');
  if (org) org.textContent = n + ' · AI기반의 역량관리';
  document.title = 'AI 360 — ' + n + ' AI기반의 역량관리 플랫폼';
});

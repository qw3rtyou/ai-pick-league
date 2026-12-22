/*
 * 샘플 데이터 — 실제 GenRank 측정값이 아니다.
 * 실데이터는 GitHub Actions가 GenRank API로 생성한 data.json 스냅샷을
 * js/api-adapter.js가 읽어 쓴다. 이 파일은 data.json이 샘플이거나
 * 로드에 실패했을 때의 폴백이다.
 * 브랜드명은 일반 예시이며, 순위·점수·추세는 시연용으로 만든 값이다.
 * (9개 카테고리 × 8개 브랜드 = 72종목, 결정적 패턴으로 생성)
 *
 * brand 필드:
 *   id, name, category, rank(카테고리 내 현재 순위), prevRank(지난주 순위),
 *   score(현재 AI 추천 점수 0~100), trend(최근 4주 점수 [3주 전, 2주 전, 1주 전, 현재])
 */
(function () {
  var CATEGORIES = {
    "커피": ["스타벅스", "메가커피", "투썸플레이스", "컴포즈커피", "이디야", "빽다방", "할리스", "커피빈"],
    "노트북": ["맥북 에어", "LG 그램", "갤럭시북", "씽크패드", "젠북", "요가 슬림", "비보북", "서피스 랩탑"],
    "운동화": ["나이키", "뉴발란스", "아디다스", "아식스", "호카", "온 러닝", "살로몬", "푸마"],
    "배달앱": ["배달의민족", "쿠팡이츠", "요기요", "땡겨요", "배달특급", "먹깨비", "두잇", "배달114"],
    "OTT": ["넷플릭스", "티빙", "쿠팡플레이", "디즈니+", "웨이브", "왓챠", "애플TV+", "라프텔"],
    "스킨케어": ["아누아", "토리든", "코스알엑스", "라운드랩", "마녀공장", "메디힐", "닥터지", "에스트라"],
    "스마트폰": ["아이폰", "갤럭시 S", "갤럭시 Z 플립", "갤럭시 Z 폴드", "샤오미", "픽셀", "소니 엑스페리아", "낫싱 폰"],
    "자동차": ["현대차", "기아", "테슬라", "BMW", "메르세데스-벤츠", "아우디", "볼보", "토요타"],
    "게임": ["리그 오브 레전드", "발로란트", "배틀그라운드", "로스트아크", "메이플스토리", "던전앤파이터", "FC 온라인", "오버워치 2"]
  };
  // 주간 변동률 패턴 (상승/하락/횡보/고변동 섞음)
  var PATTERNS = [
    [0.06, 0.05, 0.04], [0.03, 0.04, 0.06], [-0.02, -0.03, -0.02],
    [0.01, 0.00, 0.01], [0.08, -0.05, 0.07], [-0.04, 0.02, 0.05],
    [0.02, 0.02, 0.02], [-0.05, -0.04, -0.03], [0.00, 0.01, -0.01],
    [0.04, 0.06, 0.03], [-0.01, -0.02, 0.03], [0.10, 0.02, -0.04]
  ];
  var brands = [];
  Object.keys(CATEGORIES).forEach(function (cat, ci) {
    var rows = CATEGORIES[cat].map(function (name, i) {
      var start = 90 - i * 4 - ci;
      var pat = PATTERNS[(ci * 7 + i * 5) % PATTERNS.length];
      var trend = [start];
      pat.forEach(function (r) {
        trend.push(Math.max(25, Math.min(96, Math.round(trend[trend.length - 1] * (1 + r)))));
      });
      return {
        id: "sample-" + ci + "-" + i, name: name, category: cat,
        score: trend[3], trend: trend, seedRank: i
      };
    });
    rows.sort(function (a, b) { return b.score - a.score; });
    rows.forEach(function (b, idx) {
      b.rank = idx + 1;
      // 지난주 순위는 추세 방향과 대체로 맞게 흔든다
      var drift = b.trend[3] > b.trend[2] ? 1 : b.trend[3] < b.trend[2] ? -1 : 0;
      b.prevRank = Math.max(1, Math.min(rows.length, b.rank + drift * ((idx % 3) + 1) * (drift ? 1 : 0)));
      delete b.seedRank;
      brands.push(b);
    });
  });
  window.SAMPLE_DATA = {
    weekLabel: "2026년 52주 측정 (샘플)",
    categories: ["전체"].concat(Object.keys(CATEGORIES)),
    brands: brands
  };
})();

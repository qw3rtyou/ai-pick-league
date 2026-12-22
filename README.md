# AI 픽 리그

매주 AI가 추천하는 브랜드 순위가 바뀌는 데이터(GenRank)를 게임으로 바꾼 드래프트 게임.
가상 코인 1,000,000개로 브랜드 5개를 골라 배분하면, 지난 4주 AI 추천 점수 추세로
"그때 샀으면 지금 얼마"를 즉시 정산해 보여준다. 친구 리그 초대 링크로 같은 주 픽끼리 겨룰 수 있다.

GenRank.com 개발·영상 공모전 2027 개발 트랙 출품작.

## 실행 방법

빌드 없음. 정적 파일 그대로 호스팅하면 된다.

```bash
cd genrank-contest
python3 -m http.server 8000
# http://localhost:8000 접속
```

`data.json`을 fetch로 읽으므로 파일 직접 열기(file://) 대신 로컬 서버로 여는 것을 권장한다.

## 파일 구조

```
index.html                       화면 구조
css/style.css                    스타일 (모바일 대응)
js/app.js                        게임 로직 (드래프트, 배분, 정산, 결과 카드, 리그 링크)
js/api-adapter.js                데이터 어댑터 — data.json 스냅샷 로드, 샘플 폴백
js/sample-data.js                시연용 샘플 데이터 (실제 측정값 아님, 폴백용)
data.json                        주간 데이터 스냅샷 (초기본은 sample=true)
scripts/fetch-data.mjs           GenRank API -> data.json 생성기 (Node 20, 의존성 없음)
.github/workflows/update-data.yml  주 1회 데이터 갱신 + 재배포
.github/workflows/pages.yml        GitHub Pages 배포
```

## 데이터 파이프라인 (주간 스냅샷)

GenRank API v2는 브라우저 직접 호출이 안 되고(CORS 없음) API 키를 브라우저에 넣으면
노출되므로, 키는 서버 쪽(GitHub Actions)에서만 쓰고 사이트는 스냅샷만 읽는다.

1. `.github/workflows/update-data.yml`이 매주 월요일 00:30 KST에 실행된다
   (GenRank 한국 지수는 일요일 00:00 KST 시작 주 단위 측정). 수동 실행도 가능.
2. `scripts/fetch-data.mjs`가 Actions secret `GENRANK_API_KEY`로
   `Authorization: Bearer <key>` 인증해 GenRank API v2를 호출한다.
   - `GET /categories?language=ko`에서 게임에 적합한 카테고리 9개를 고른다
     (소비자 카테고리 선호 + 레벨/브랜드 수/리더 수 기준, 부모 카테고리 중복 회피).
   - 카테고리마다 `GET /categories/{key}/rankings` 상위 10개와
     `GET /categories/{key}/history`를 받아 브랜드별 현재 점수·순위·지난주 순위·
     최근 4주 추세와 변동률을 계산한다.
   - 호출 한도(분당 10회/하루 100회)를 지키려고 순차 호출 + 6.5초 간격으로
     총 약 19회만 호출한다. 429 응답 시 대기 후 재시도한다.
   - 실패하면 에러로 종료하고 기존 `data.json`을 건드리지 않는다 (샘플로 덮지 않음).
3. `data.json`이 바뀌면 커밋하고, 같은 워크플로에서 GitHub Pages를 재배포한다.
4. 사이트(`js/api-adapter.js`)는 `data.json`을 읽는다. `sample=false`면 실데이터로
   측정 주를 표기하고, 초기 샘플이거나 로드 실패 시 샘플 데이터로 폴백해 화면에 표시한다.

API 키는 코드·저장소·브라우저 어디에도 들어가지 않는다. `.gitignore`가 `.env`류를 막는다.

## 배포 설정 (저장소 소유자용)

1. GitHub 저장소 **Settings → Pages → Build and deployment → Source**를
   **GitHub Actions**로 설정한다.
2. GenRank 공모전 참가 등록 후 API 키를 발급받는다 (발급 시 1회만 표시되니 바로 복사).
3. 저장소 **Settings → Secrets and variables → Actions → New repository secret**에서
   이름 `GENRANK_API_KEY`, 값에 발급받은 키를 등록한다.
4. **Actions 탭 → "GenRank 데이터 주간 갱신" → Run workflow**로 첫 실데이터 스냅샷을
   생성한다. 이후에는 매주 자동 갱신된다.

## 게임 규칙

- 브랜드 5개 드래프트 → 코인 배분(합계 100%) → 4주 추세 수익률로 정산, S/A/B/C 등급 판정
- 브랜드 수익률 = 현재 AI 추천 점수 / 4주 전 점수 − 1
- 종목 카드 분석: 최근 1주 모멘텀(가속/둔화/반전), 변동성, 연속 상승/하락 스트릭,
  리스크 등급(안정/성장/하이리스크), 4주 미니 추세선, 카테고리 내 상대강도
- 검색과 정렬(순위순/4주 상승률순/모멘텀순/변동성순/점수순)
- 포트폴리오 분석: 분산도, 예상 변동성, 평균 모멘텀, 스타일 판정(안정형/균형형/공격형/역발상형)
- 위클리 챌린지 3종(역발상/분산/안정)과 업적 배지 8종 — 달성 기록은 localStorage 저장
- 다음 주 예측 모드: 픽을 localStorage에 잠그면 다음 주 측정 스냅샷에서 자동 정산, 기록 누적
- 결과 카드는 캔버스로 PNG 생성해 저장/공유
- 리그 초대 링크는 픽·배분을 URL 해시에 인코딩 (서버 불필요)

## 사용한 AI 도구

- Muse (Anthropic 계열 AI 코딩 도구): HTML/CSS/JS 코드 생성, 게임 디자인 보조,
  샘플 데이터 구성, 데이터 파이프라인 스크립트와 워크플로 작성

## 데이터 출처

순위·점수 데이터 출처: GenRank.com (화면 하단과 결과 카드에도 표기)
초기 `data.json`과 `js/sample-data.js`의 순위·점수·추세는 시연용 샘플이며 실제 측정값이 아니다.
실데이터 스냅샷이 반영되면 `data.json`의 `sample`이 `false`가 되고 측정 주가 표기된다.

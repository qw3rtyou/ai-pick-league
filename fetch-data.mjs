#!/usr/bin/env node
/*
 * GenRank API v2 -> data.json 주간 스냅샷 생성기
 *
 * - 인증: Authorization: Bearer <GENRANK_API_KEY> (env에서만 읽는다. 코드/저장소에 키 금지)
 * - 브라우저 직접 호출이 안 되는 API라, GitHub Actions가 이 스크립트로
 *   data.json을 만들어 커밋하고 정적 사이트는 data.json만 읽는다.
 * - 호출 한도(분당 10회/하루 100회)를 지키려고 순차 호출 + 간격을 둔다.
 *   총 호출 수: 카테고리 목록 1 + 카테고리당 (rankings + history) 2 = 약 19회.
 * - 실패하면 명확한 에러로 종료하고 기존 data.json을 건드리지 않는다.
 *   (샘플 데이터로 덮어쓰는 일은 절대 없다.)
 *
 * env:
 *   GENRANK_API_KEY   (필수) API 키
 *   GENRANK_API_BASE  (선택) 기본 https://www.genrank.com/api/v2 (테스트용 오버라이드)
 *   DATA_OUT          (선택) 출력 경로, 기본 저장소 루트 data.json
 *   FETCH_DELAY_MS    (선택) 호출 간격 ms, 기본 6500 (분당 10회 한도 대응)
 */
import { writeFileSync, renameSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const API_BASE = (process.env.GENRANK_API_BASE || "https://www.genrank.com/api/v2").replace(/\/$/, "");
const API_KEY = process.env.GENRANK_API_KEY;
const DELAY_MS = Number(process.env.FETCH_DELAY_MS ?? 6500);
const OUT = process.env.DATA_OUT ||
  join(dirname(fileURLToPath(import.meta.url)), "..", "data.json");

const CATEGORY_COUNT = 9;      // 게임에 쓸 카테고리 수
const BRANDS_PER_CATEGORY = 10; // 카테고리당 상위 브랜드 수
const TREND_WEEKS = 4;         // 추세 정산 기간

// 소비자 카테고리 선호 부스트 (하드코딩 고정이 아니라 가점 요소일 뿐,
// 목록에 없어도 브랜드 수·리더 수 기준으로 뽑힌다)
const PREFERRED = ["커피", "노트북", "운동화", "배달", "OTT", "스킨케어", "화장품",
  "스마트폰", "자동차", "음식", "맛집", "여행", "호텔", "은행", "카드", "게임",
  "음악", "영화", "쇼핑", "패션", "가전", "냉장고", "세탁", "청소", "운동", "헬스"];

if (!API_KEY) {
  console.error("[fetch-data] GENRANK_API_KEY 환경변수가 없습니다. GitHub Actions secret으로 등록하세요.");
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let callCount = 0;

async function apiGet(path) {
  if (callCount > 0 && DELAY_MS > 0) await sleep(DELAY_MS);
  callCount++;
  const url = API_BASE + path;
  for (let attempt = 0; attempt <= 2; attempt++) {
    let res;
    try {
      console.log(`[fetch-data] GET ${path}`);
      res = await fetch(url, {
        headers: { Authorization: `Bearer ${API_KEY}`, Accept: "application/json" },
        signal: AbortSignal.timeout(30000),
      });
    } catch (err) {
      throw new Error(`네트워크 오류 ${path}: ${err.message}`);
    }
    if (res.ok) return res.json();
    if (res.status === 429 && attempt < 2) {
      const retryAfter = Number(res.headers.get("retry-after")) || 30;
      console.warn(`[fetch-data] 429 한도 초과, ${retryAfter}초 대기 후 재시도 (${path})`);
      await sleep(retryAfter * 1000);
      continue;
    }
    const body = await res.text().catch(() => "");
    throw new Error(`GenRank API ${res.status} ${path} ${body.slice(0, 200)}`);
  }
  throw new Error(`GenRank API 재시도 초과 ${path}`);
}

/* ---------- 카테고리 선택 ---------- */
function categoryScore(c) {
  const name = c.name_ko || "";
  const brands = c.brands ?? 0;
  const leaders = Array.isArray(c.leaders) ? c.leaders.length : 0;
  let score = 0;
  if (PREFERRED.some((k) => name.includes(k))) score += 100;
  if (c.level === 2) score += 30;          // 너무 넓지도 좁지도 않은 중간 레벨 선호
  else if (c.level === 1) score += 10;
  else if (c.level >= 3) score += 15;
  if (c.geo_mode === "country") score += 10; // 지역 한정 카테고리는 게임에 부적합
  score += Math.min(brands, 40);           // 브랜드가 많을수록 드래프트 풀이 풍부
  score += leaders * 4;
  score += Math.min(c.questions ?? 0, 20);
  return score;
}

function pickCategories(all) {
  const eligible = all.filter((c) =>
    c.key && c.name_ko &&
    (c.brands ?? 0) >= BRANDS_PER_CATEGORY &&
    Array.isArray(c.leaders) && c.leaders.length >= 3);
  const ranked = eligible
    .map((c) => ({ c, s: categoryScore(c) }))
    .sort((a, b) => b.s - a.s || String(a.c.key).localeCompare(String(b.c.key)));
  // 탐욕 선택: 부모 카테고리가 겹치면 감점만 주고(다양성), 이름 중복은 금지.
  // 선호 카테고리는 감점을 받아도 비선호 카테고리보다 앞에 남는다.
  const picked = [];
  const usedParents = new Set();
  const usedNames = new Set();
  while (picked.length < CATEGORY_COUNT) {
    let best = null, bestScore = -Infinity;
    for (const { c, s } of ranked) {
      if (usedNames.has(c.name_ko)) continue;
      const adjusted = s - (c.parent_key && usedParents.has(c.parent_key) ? 40 : 0);
      if (adjusted > bestScore) { best = c; bestScore = adjusted; }
    }
    if (!best) break;
    picked.push(best); usedNames.add(best.name_ko);
    if (best.parent_key) usedParents.add(best.parent_key);
  }
  return picked;
}

/* ---------- 브랜드 정규화 ---------- */
function trendFromHistory(history, entityId, currentScore) {
  const points = (history.points || []).filter((p) => String(p.entity_id) === String(entityId))
    .filter((p) => typeof p.score === "number")
    .sort((a, b) => String(a.week_start).localeCompare(String(b.week_start)));
  const scores = points.slice(-TREND_WEEKS).map((p) => p.score);
  if (!scores.length) return Array(TREND_WEEKS).fill(currentScore);
  while (scores.length < TREND_WEEKS) scores.unshift(scores[0]);
  // 마지막 점은 현재 점수와 일치시킨다 (history와 rankings의 시점 차이 보정)
  scores[TREND_WEEKS - 1] = currentScore;
  return scores;
}

async function main() {
  console.log(`[fetch-data] base=${API_BASE}`);
  const catRes = await apiGet("/categories?language=ko");
  const all = catRes.categories || [];
  if (!all.length) throw new Error("카테고리 목록이 비어 있습니다.");
  const picked = pickCategories(all);
  if (picked.length < 4) {
    throw new Error(`게임에 적합한 카테고리가 ${picked.length}개뿐입니다 (최소 4개 필요).`);
  }
  console.log("[fetch-data] 선택 카테고리:", picked.map((c) => `${c.name_ko}(${c.key})`).join(", "));

  const brands = [];
  let latestWeek = null;

  for (const cat of picked) {
    const key = encodeURIComponent(cat.key);
    const rankRes = await apiGet(`/categories/${key}/rankings?language=ko`);
    const history = await apiGet(`/categories/${key}/history?language=ko`);
    const rows = (rankRes.rankings || []).slice(0, BRANDS_PER_CATEGORY);
    if (rankRes.week_start && (!latestWeek || rankRes.week_start > latestWeek)) {
      latestWeek = rankRes.week_start;
    }
    if (rows.length < 5) {
      console.warn(`[fetch-data] ${cat.name_ko}: 순위 행이 ${rows.length}개뿐이라 건너뜁니다.`);
      continue;
    }
    for (const r of rows) {
      const trend = trendFromHistory(history, r.id, r.score);
      brands.push({
        // 같은 브랜드가 여러 카테고리에 나와도 픽이 구분되도록 카테고리 키를 붙인다
        id: `${cat.key}:${r.id}`,
        name: r.name,
        category: cat.name_ko,
        categoryKey: cat.key,
        rank: r.rank,
        prevRank: r.previous_rank ?? r.rank,
        score: r.score,
        trend,
        sourceUrl: "https://www.genrank.com",
      });
    }
  }

  const categories = ["전체", ...new Set(brands.map((b) => b.category))];
  if (brands.length < 20 || categories.length < 5) {
    throw new Error(`수집된 브랜드가 부족합니다: 브랜드 ${brands.length}개, 카테고리 ${categories.length - 1}개`);
  }

  // 점수 스케일 정규화: 0~1 스케일이면 0~100으로 맞춘다 (화면 가격 표시 기준)
  const maxScore = Math.max(...brands.map((b) => b.score));
  const scale = maxScore <= 1.5 ? 100 : 1;
  const round1 = (n) => Math.round(n * 10) / 10;
  for (const b of brands) {
    b.score = round1(b.score * scale);
    b.trend = b.trend.map((v) => round1(v * scale));
    // 4주 전 점수가 0이면 수익률이 폭발하므로 하한을 둔다
    if (b.trend[0] <= 0) b.trend[0] = Math.max(b.trend[1], 1);
    b.trendReturn = Math.round((b.trend[TREND_WEEKS - 1] / b.trend[0] - 1) * 10000) / 10000;
  }

  const data = {
    sample: false,
    source: "GenRank.com",
    weekStart: latestWeek,
    weekLabel: latestWeek ? `${latestWeek} 주 측정` : "이번 주 측정",
    generatedAt: new Date().toISOString(),
    categories,
    brands,
  };

  mkdirSync(dirname(OUT), { recursive: true });
  const tmp = OUT + ".tmp";
  writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n");
  renameSync(tmp, OUT); // 원자적 교체: 실패 시 기존 파일 보존
  console.log(`[fetch-data] 완료: 브랜드 ${brands.length}개, 카테고리 ${categories.length - 1}개, ` +
    `측정 주 ${latestWeek}, API 호출 ${callCount}회 -> ${OUT}`);
}

main().catch((err) => {
  console.error("[fetch-data] 실패:", err.message);
  console.error("[fetch-data] 기존 data.json은 변경하지 않았습니다.");
  process.exit(1);
});

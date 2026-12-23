/*
 * 데이터 어댑터 — 주간 스냅샷 방식
 *
 * GenRank API는 브라우저 직접 호출이 안 되고(CORS 없음) API 키를 브라우저에
 * 넣으면 노출되므로, GitHub Actions가 secret 키로 API를 호출해 data.json
 * 스냅샷을 커밋하고 이 사이트는 data.json만 읽는다.
 * (scripts/fetch-data.mjs, .github/workflows/update-data.yml 참고)
 *
 * - data.json이 있고 sample=false면 실데이터로 동작한다 (측정 주 표기).
 * - data.json이 sample=true(초기본)이거나 로드에 실패하면 샘플 데이터로
 *   동작하고 화면 하단에 그 사실을 표시한다.
 * 앱 본체(app.js)는 정규화 형태({ weekLabel, categories, brands, isSample })만 본다.
 */
(function () {
  function fromSample(fallbackReason) {
    var d = window.SAMPLE_DATA;
    return {
      weekLabel: d.weekLabel,
      categories: d.categories,
      brands: d.brands,
      isSample: true,
      fallbackReason: fallbackReason || null
    };
  }

  function isValidSnapshot(d) {
    return d && Array.isArray(d.brands) && d.brands.length >= 5 &&
      Array.isArray(d.categories) && d.categories.length >= 2 &&
      d.brands.every(function (b) {
        return b.id && b.name && b.category &&
          typeof b.rank === "number" && typeof b.score === "number" &&
          Array.isArray(b.trend) && b.trend.length === 4;
      });
  }

  window.DataAdapter = {
    load: function () {
      var ctrl = ("AbortController" in window) ? new AbortController() : null;
      var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 8000) : null;
      var prefix = location.pathname.indexOf("/category/") !== -1 ? "../" : "";
      return fetch(prefix + "data.json", { cache: "no-cache", signal: ctrl ? ctrl.signal : undefined })
        .then(function (r) { if (timer) clearTimeout(timer); return r; })
        .then(function (r) {
          if (!r.ok) throw new Error("data.json " + r.status);
          return r.json();
        })
        .then(function (d) {
          if (!isValidSnapshot(d)) throw new Error("data.json 형식이 올바르지 않음");
          if (d.sample) {
            // 초기 샘플 스냅샷: 실데이터로 오인되지 않게 샘플로 표시한다.
            return {
              weekLabel: d.weekLabel,
              categories: d.categories,
              brands: d.brands,
              isSample: true,
              fallbackReason: null
            };
          }
          return {
            weekLabel: d.weekLabel || "이번 주 측정",
            categories: d.categories,
            brands: d.brands,
            isSample: false,
            fallbackReason: null
          };
        })
        .catch(function (err) {
          console.warn("[AI 픽 리그] data.json 로드 실패, 샘플 데이터로 대체:", err);
          return fromSample("실데이터를 불러오지 못해 샘플 데이터로 표시 중입니다.");
        });
    }
  };
})();

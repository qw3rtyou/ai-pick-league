(function () {
  "use strict";
  var PICK_COUNT = 5, CAPITAL = 1000000;
  var BASE = location.pathname.indexOf("/category/") !== -1 ? "../" : "";
  var state = {
    data: null,
    category: (document.body && document.body.getAttribute("data-category")) || "전체",
    query: "", sort: "rank",
    picks: [],            // brand id 배열 (선택 순서)
    weights: {},          // id -> 배분 %
    challenger: null      // 초대 링크로 들어온 상대 포트폴리오
  };
  var $ = function (id) { return document.getElementById(id); };
  var fmt = function (n) { return Math.round(n).toLocaleString("ko-KR"); };
  var pct = function (r) { return (r >= 0 ? "+" : "") + (r * 100).toFixed(1) + "%"; };
  var esc = function (s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  };
  function categoryKeyOf(name) {
    if (name === "전체") return "all";
    var b = state.data.brands.filter(function (x) { return x.category === name; })[0];
    return b && b.categoryKey ? b.categoryKey : encodeURIComponent(name);
  }
  function categoryFromHash() {
    var m = location.hash.match(/^#\/category\/([^?&#]+)/);
    if (!m || !state.data) return null;
    var key = decodeURIComponent(m[1]);
    if (key === "all") return "전체";
    var b = state.data.brands.filter(function (x) { return x.categoryKey === key; })[0];
    if (b) return b.category;
    return state.data.categories.indexOf(key) !== -1 ? key : null;
  }
  function applyHashCategory() {
    var c = categoryFromHash();
    if (c && c !== state.category) {
      state.category = c; state.query = ""; $("searchInput").value = "";
      renderTabs(); renderBrands();
    }
  }
  window.addEventListener("hashchange", applyHashCategory);
  function categoryFromPath() {
    var m = location.pathname.match(/\/category\/([a-z0-9-]+)\.html$/);
    if (!m || !state.data) return null;
    var b = state.data.brands.filter(function (x) { return x.categoryKey === m[1]; })[0];
    return b ? b.category : null;
  }
  window.addEventListener("popstate", function () {
    if (!state.data) return;
    var c = categoryFromPath() || categoryFromHash() || "전체";
    if (c !== state.category) {
      state.category = c; state.query = ""; $("searchInput").value = "";
      renderTabs(); renderBrands();
    }
  });
  function brand(id) {
    return state.data.brands.filter(function (b) { return b.id === id; })[0];
  }
  function toast(msg) {
    $("toast").textContent = msg;
    setTimeout(function () { $("toast").textContent = ""; }, 3500);
  }

  /* ---------- 종목 분석 지표 ---------- */
  function weeklyReturns(b) {
    var out = [];
    for (var i = 1; i < b.trend.length; i++) {
      out.push(b.trend[i - 1] > 0 ? b.trend[i] / b.trend[i - 1] - 1 : 0);
    }
    return out;
  }
  function trendReturn(b) { return b.trend[3] / b.trend[0] - 1; }
  function momentum1w(b) { return b.trend[2] > 0 ? b.trend[3] / b.trend[2] - 1 : 0; }
  function volatility(b) {
    var r = weeklyReturns(b);
    var mean = r.reduce(function (s, v) { return s + v; }, 0) / r.length;
    var varSum = r.reduce(function (s, v) { return s + (v - mean) * (v - mean); }, 0) / r.length;
    return Math.sqrt(varSum);
  }
  function streak(b) {
    var dir = 0, count = 0;
    for (var i = b.trend.length - 1; i > 0; i--) {
      var d = Math.sign(b.trend[i] - b.trend[i - 1]);
      if (d === 0) break;
      if (dir === 0) dir = d;
      if (d !== dir) break;
      count++;
    }
    return { dir: dir, count: count };
  }
  function riskGrade(b) {
    var vol = volatility(b), ret = trendReturn(b), st = streak(b);
    if (vol >= 0.055 || (st.dir < 0 && st.count >= 3)) return { label: "하이리스크", cls: "risk-high" };
    if (ret >= 0.05) return { label: "성장", cls: "risk-growth" };
    return { label: "안정", cls: "risk-safe" };
  }
  function momentumLabel(b) {
    var m1 = momentum1w(b), r = weeklyReturns(b);
    var prevAvg = (r[0] + r[1]) / 2;
    if (Math.sign(m1) !== 0 && Math.sign(trendReturn(b)) !== 0 &&
        Math.sign(m1) !== Math.sign(trendReturn(b))) return "반전 신호";
    if (m1 > prevAvg + 0.01) return "모멘텀 가속";
    if (m1 < prevAvg - 0.01) return "모멘텀 둔화";
    return "모멘텀 유지";
  }
  function relativeStrength(b) {
    var peers = state.data.brands.filter(function (x) { return x.category === b.category; });
    if (peers.length < 2) return 50;
    var sorted = peers.slice().sort(function (a, c) { return trendReturn(c) - trendReturn(a); });
    var idx = sorted.indexOf(b);
    return Math.round(100 * (1 - idx / (sorted.length - 1)));
  }
  function sparkline(b) {
    var w = 84, h = 30, pad = 3;
    var min = Math.min.apply(null, b.trend), max = Math.max.apply(null, b.trend);
    var span = max - min || 1;
    var pts = b.trend.map(function (v, i) {
      var x = pad + (w - pad * 2) * i / (b.trend.length - 1);
      var y = h - pad - (h - pad * 2) * (v - min) / span;
      return x.toFixed(1) + "," + y.toFixed(1);
    }).join(" ");
    return '<svg class="spark" width="' + w + '" height="' + h + '" aria-hidden="true">' +
      '<polyline class="' + (trendReturn(b) >= 0 ? "spark-up" : "spark-down") +
      '" points="' + pts + '"/></svg>';
  }
  function moveHtml(b) {
    var d = b.prevRank - b.rank;
    if (d > 0) return '<span class="move up">▲ ' + d + '계단</span>';
    if (d < 0) return '<span class="move down">▼ ' + (-d) + '계단</span>';
    return '<span class="move flat">— 유지</span>';
  }

  /* ---------- 로컬 기록 (업적/챌린지/예측) ---------- */
  var STORE_KEY = "aiPickLeague.v1";
  var store = { achievements: {}, challenges: {}, prediction: null, predictionHistory: [] };
  try {
    var saved = JSON.parse(localStorage.getItem(STORE_KEY) || "null");
    if (saved) store = Object.assign(store, saved);
  } catch (e) { /* localStorage 불가 환경이면 메모리로만 동작 */ }
  function saveStore() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch (e) {}
  }

  /* ---------- 렌더링: 종목 목록 ---------- */
  function renderTicker() {
    var items = state.data.brands.slice()
      .sort(function (a, b) { return Math.abs(trendReturn(b)) - Math.abs(trendReturn(a)); })
      .slice(0, 14)
      .map(function (b) {
        var r = trendReturn(b);
        return "<span>" + esc(b.name) + ' <b class="' + (r >= 0 ? "t-up" : "t-down") + '">' +
          pct(r) + "</b></span>";
      }).join("");
    $("tickerTrack").innerHTML = items + items;
  }

  function renderTabs() {
    $("catTabs").innerHTML = state.data.categories.map(function (c) {
      var href = c === "전체" ? BASE + "index.html"
        : BASE + "category/" + categoryKeyOf(c) + ".html";
      return '<a class="cat-tab' + (c === state.category ? " active" : "") +
        '" href="' + esc(href) + '" data-cat="' + esc(c) +
        '"' + (c === state.category ? ' aria-current="true"' : "") + ">" + esc(c) + "</a>";
    }).join("");
    Array.prototype.forEach.call($("catTabs").children, function (btn) {
      btn.addEventListener("click", function (e) {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        state.category = btn.getAttribute("data-cat");
        state.query = ""; $("searchInput").value = "";
        try { history.pushState(null, "", btn.getAttribute("href")); } catch (err) {}
        renderTabs(); renderBrands();
      });
    });
  }

  var SORTERS = {
    rank: function (a, b) { return a.rank - b.rank || b.score - a.score; },
    return: function (a, b) { return trendReturn(b) - trendReturn(a); },
    momentum: function (a, b) { return momentum1w(b) - momentum1w(a); },
    volatility: function (a, b) { return volatility(b) - volatility(a); },
    score: function (a, b) { return b.score - a.score; }
  };

  function renderBrands() {
    var q = state.query.trim().toLowerCase();
    var list = state.data.brands.filter(function (b) {
      if (q) return (b.name + " " + b.category).toLowerCase().indexOf(q) !== -1;
      return state.category === "전체" || b.category === state.category;
    }).sort(SORTERS[state.sort] || SORTERS.rank);
    $("emptyNote").hidden = list.length > 0;
    $("brandList").innerHTML = list.map(function (b) {
      var picked = state.picks.indexOf(b.id) !== -1;
      var r = trendReturn(b), risk = riskGrade(b), st = streak(b);
      var streakText = st.count >= 2
        ? st.count + "주 연속 " + (st.dir > 0 ? "상승" : "하락") : "추세 혼조";
      var sourceUrl = b.sourceUrl && b.sourceUrl !== "https://www.genrank.com"
        ? b.sourceUrl
        : "https://www.genrank.com/ko-kr/c/" + encodeURIComponent(b.categoryKey || "");
      return '<div role="button" tabindex="0" class="brand-row' + (picked ? " picked" : "") +
        '" data-id="' + esc(b.id) + '" aria-pressed="' + picked +
        '" aria-label="' + esc(b.name) + (picked ? " 선택됨, 다시 누르면 빼기" : " 선택하기") + '">' +
        '<span class="brand-rank">' + b.rank + "<small>" + esc(b.category) + "</small></span>" +
        '<span class="brand-main"><span class="brand-name">' + esc(b.name) + "</span>" +
        '<span class="brand-meta" style="display:block">AI 추천 점수 ' + b.score +
        " · 지난주 " + b.prevRank + '위 · <a class="source-link" href="' + esc(sourceUrl) +
        '" target="_blank" rel="noopener">GenRank 원본 순위 보기</a></span>' +
        '<span class="brand-tags"><span class="tag ' + risk.cls + '">' + risk.label + "</span>" +
        '<span class="tag">' + momentumLabel(b) + "</span>" +
        '<span class="tag">' + streakText + "</span></span>" +
        '<span class="brand-analysis" style="display:block">최근 1주 ' + pct(momentum1w(b)) +
        " · 변동성 " + (volatility(b) * 100).toFixed(1) + "%" +
        " · 카테고리 상대강도 " + relativeStrength(b) + "</span></span>" +
        sparkline(b) +
        moveHtml(b) +
        '<span class="brand-price"><span class="price">' + fmt(b.score * 1000) + "</span>" +
        '<span class="trend" style="display:block;color:' + (r >= 0 ? "var(--up)" : "var(--down)") +
        '">4주 ' + pct(r) + "</span></span>" +
        '<span class="pick-tag">내 로스터에 있음 — 다시 누르면 빼기</span>' +
        "</div>";
    }).join("");
    Array.prototype.forEach.call($("brandList").children, function (row) {
      row.addEventListener("click", function (e) {
        if (e.target.closest && e.target.closest("a.source-link")) return;
        togglePick(row.getAttribute("data-id"));
      });
      row.addEventListener("keydown", function (e) {
        if ((e.key === "Enter" || e.key === " ") &&
            !(e.target.closest && e.target.closest("a.source-link"))) {
          e.preventDefault();
          togglePick(row.getAttribute("data-id"));
        }
      });
    });
  }

  function renderRoster() {
    var slots = "";
    for (var i = 0; i < PICK_COUNT; i++) {
      var b = state.picks[i] ? brand(state.picks[i]) : null;
      slots += '<div class="slot' + (b ? " filled" : "") + '">' +
        (b ? esc(b.name) : (i + 1) + "번 픽") + "</div>";
    }
    $("rosterSlots").innerHTML = slots;
    var btn = $("settleBtn"), left = PICK_COUNT - state.picks.length;
    btn.disabled = left !== 0;
    btn.textContent = left === 0 ? "정산하러 가기" :
      left + "개 더 고르면 정산 가능";
  }

  function togglePick(id) {
    var i = state.picks.indexOf(id);
    if (i !== -1) {
      state.picks.splice(i, 1); delete state.weights[id];
    } else {
      if (state.picks.length >= PICK_COUNT) {
        toast("로스터가 가득 찼다. 하나 빼고 다시 골라라.");
        return;
      }
      state.picks.push(id);
    }
    if (state.picks.length === PICK_COUNT) equalize();
    persistPicks();
    renderBrands(); renderRoster();
    if (state.picks.length === PICK_COUNT) renderSettle();
    else { $("settleSection").hidden = true; renderMissions(); }
  }

  function persistPicks() {
    try {
      sessionStorage.setItem("aiPickLeague.picks",
        JSON.stringify({ picks: state.picks, weights: state.weights }));
    } catch (e) {}
  }
  function restorePicks() {
    try {
      var saved = JSON.parse(sessionStorage.getItem("aiPickLeague.picks") || "null");
      if (!saved || !Array.isArray(saved.picks)) return;
      state.picks = saved.picks.filter(function (id) { return !!brand(id); })
        .slice(0, PICK_COUNT);
      state.weights = {};
      state.picks.forEach(function (id) {
        var w = saved.weights && saved.weights[id];
        state.weights[id] = typeof w === "number" ? w : 100 / PICK_COUNT;
      });
    } catch (e) {}
  }
  function equalize() {
    state.picks.forEach(function (id) { state.weights[id] = 100 / PICK_COUNT; });
  }

  /* ---------- 포트폴리오 분석 ---------- */
  function portfolioReturn(picks, weights) {
    return picks.reduce(function (sum, id) {
      var b = brand(id);
      return b ? sum + (weights[id] / 100) * trendReturn(b) : sum;
    }, 0);
  }
  function portfolioAnalysis() {
    var picks = state.picks.map(brand);
    var cats = {};
    picks.forEach(function (b) { cats[b.category] = true; });
    var uniqueCats = Object.keys(cats).length;
    var hhi = state.picks.reduce(function (s, id) {
      var w = state.weights[id] / 100; return s + w * w;
    }, 0);
    var diversification = Math.round((uniqueCats / PICK_COUNT) * 60 +
      Math.max(0, (1 - hhi) / 0.8) * 40);
    var expectedVol = Math.sqrt(state.picks.reduce(function (s, id) {
      var w = state.weights[id] / 100;
      return s + Math.pow(w * volatility(brand(id)), 2);
    }, 0));
    var avgMomentum = state.picks.reduce(function (s, id) {
      return s + (state.weights[id] / 100) * momentum1w(brand(id));
    }, 0);
    var highRisk = picks.filter(function (b) { return riskGrade(b).label === "하이리스크"; }).length;
    var safe = picks.filter(function (b) { return riskGrade(b).label === "안정"; }).length;
    var fallers = picks.filter(function (b) { return trendReturn(b) < 0; }).length;
    var style = highRisk >= 3 ? "공격형" :
      fallers >= 3 ? "역발상형" :
      safe >= 4 ? "안정형" : "균형형";
    return {
      uniqueCats: uniqueCats, diversification: diversification,
      expectedVol: expectedVol, avgMomentum: avgMomentum, style: style,
      highRisk: highRisk, safe: safe, fallers: fallers
    };
  }
  function gradeOf(r) {
    if (r >= 0.30) return "S";
    if (r >= 0.15) return "A";
    if (r >= 0) return "B";
    return "C";
  }
  /* ---------- AI 대결: AI가 직접 고른 픽 ---------- */
  function aiDuel() {
    // AI 픽: 최근 1주 모멘텀이 가장 강한 종목을 카테고리당 1개씩, 균등 배분.
    var sorted = state.data.brands.slice().sort(function (a, b) {
      return momentum1w(b) - momentum1w(a);
    });
    var seen = {}, picks = [];
    sorted.forEach(function (b) {
      if (picks.length < PICK_COUNT && !seen[b.category]) {
        seen[b.category] = true; picks.push(b);
      }
    });
    var ret = picks.reduce(function (sum, b) { return sum + trendReturn(b); }, 0) / picks.length;
    return { picks: picks, ret: ret, asset: CAPITAL * (1 + ret) };
  }
  var VERDICTS = {
    S: ["AI 추천 흐름을 제대로 읽었다. 이 픽, 다음 주에도 들고 갈 만하다.",
        "드래프트 만점이다. 오르는 계단만 골라 탔다."],
    A: ["상승 픽을 잘 골랐다. 하락 픽 하나만 갈아타면 S등급이다.",
        "모멘텀이 살아 있는 종목 위주였다. 배분만 다듬으면 된다."],
    B: ["본전 위. 순위가 꺾이는 픽이 발목을 잡고 있다.",
        "무난한 픽이다. 다음 주엔 스트릭이 이어지는 종목에 더 걸어봐라."],
    C: ["AI 추천이 식는 브랜드를 너무 오래 들고 있었다.",
        "전부 역행했다. 다음 주 드래프트에서는 오르는 계단부터 봐라."]
  };
  function verdict(r) {
    var list = VERDICTS[gradeOf(r)];
    var seed = state.picks.join("").length + Math.round(r * 1000);
    return list[Math.abs(seed) % list.length];
  }

  /* ---------- 위클리 챌린지 / 업적 ---------- */
  var CHALLENGES = [
    { id: "contrarian", name: "역발상 챌린지",
      desc: "4주 하락 종목 3개 이상을 포함하고 전체 수익 +로 정산하기",
      test: function (a, r) { return a.fallers >= 3 && r > 0; } },
    { id: "diversified", name: "분산 챌린지",
      desc: "카테고리 5개 전부 다르게 골라 +10% 이상 정산하기",
      test: function (a, r) { return a.uniqueCats >= 5 && r >= 0.10; } },
    { id: "safe", name: "안정 챌린지",
      desc: "안정 등급 종목만으로 +5% 이상 정산하기",
      test: function (a, r) { return a.safe >= 5 && r >= 0.05; } }
  ];
  var ACHIEVEMENTS = [
    { id: "first", name: "첫 정산", desc: "처음으로 포트폴리오 정산하기",
      test: function () { return true; } },
    { id: "plus30", name: "+30% 달성", desc: "한 번의 정산에서 +30% 넘기기",
      test: function (a, r) { return r >= 0.30; } },
    { id: "sgrade", name: "S등급", desc: "정산 등급 S 받기",
      test: function (a, r) { return gradeOf(r) === "S"; } },
    { id: "underdog", name: "역배 픽 성공", desc: "카테고리 7위 이하 종목이 +15% 이상 오르기",
      test: function () {
        return state.picks.map(brand).some(function (b) {
          return b.rank >= 7 && trendReturn(b) >= 0.15;
        });
      } },
    { id: "diversifier", name: "분산왕", desc: "카테고리 5개 전부 다르게 골라 수익 내기",
      test: function (a, r) { return a.uniqueCats >= 5 && r > 0; } },
    { id: "concentrated", name: "집중왕", desc: "한 종목에 50% 이상 걸고 수익 내기",
      test: function (a, r) {
        return r > 0 && state.picks.some(function (id) { return state.weights[id] >= 50; });
      } },
    { id: "contrarian", name: "역발상왕", desc: "하락 종목 3개 이상 포함하고 수익 내기",
      test: function (a, r) { return a.fallers >= 3 && r > 0; } },
    { id: "aiwin", name: "AI 격파", desc: "정산에서 AI가 고른 픽보다 높은 수익 내기",
      test: function (a, r) { return r > aiDuel().ret; } },
    { id: "predictor", name: "예언자", desc: "다음 주 예측 정산에서 수익 내기",
      test: function () {
        return store.predictionHistory.some(function (h) { return h.return > 0; });
      } }
  ];

  function currentAnalysisAndReturn() {
    if (state.picks.length !== PICK_COUNT) return null;
    var sum = state.picks.reduce(function (s, id) { return s + state.weights[id]; }, 0);
    if (sum !== 100) return null;
    return { a: portfolioAnalysis(), r: portfolioReturn(state.picks, state.weights) };
  }

  /* ---------- 이번 주 발견: 데이터에서 계산한 숨은 사실 ---------- */
  function sourceOf(b) {
    return b.sourceUrl && b.sourceUrl !== "https://www.genrank.com"
      ? b.sourceUrl
      : "https://www.genrank.com/ko-kr/c/" + encodeURIComponent(b.categoryKey || "");
  }
  function insightCard(tag, title, body, take, b, catName) {
    var link = b ? sourceOf(b)
      : "https://www.genrank.com/ko-kr/c/" + encodeURIComponent(categoryKeyOf(catName));
    return '<article class="insight-card"><p class="insight-tag">' + esc(tag) + "</p><h3>" +
      esc(title) + '</h3><p class="insight-body">' + esc(body) +
      '</p><p class="insight-take">' + esc(take) + '</p><p class="insight-foot">' +
      (b ? '<button type="button" class="insight-pick" data-pick-id="' + esc(b.id) + '">' +
        esc(b.name) + " 픽에 넣기</button>" : "") +
      '<a class="source-link" href="' + esc(link) +
      '" target="_blank" rel="noopener">GenRank 원본에서 근거 확인</a></p></article>';
  }
  function renderInsights() {
    var grid = $("insightGrid");
    if (!grid || !state.data.brands.length) return;
    var brands = state.data.brands;
    var rise = brands.slice().sort(function (a, b) { return trendReturn(b) - trendReturn(a); })[0];
    var jump = brands.slice().sort(function (a, b) {
      return (b.prevRank - b.rank) - (a.prevRank - a.rank);
    })[0];
    var byCat = {};
    brands.forEach(function (b) { (byCat[b.category] = byCat[b.category] || []).push(b); });
    var catNames = Object.keys(byCat);
    function avgRet(c) {
      return byCat[c].reduce(function (s, b) { return s + trendReturn(b); }, 0) / byCat[c].length;
    }
    function gap(c) {
      var sorted = byCat[c].slice().sort(function (a, b) { return a.rank - b.rank; });
      return sorted[0].score / sorted[sorted.length - 1].score;
    }
    var hot = catNames.slice().sort(function (a, b) { return avgRet(b) - avgRet(a); })[0];
    var cold = catNames.slice().sort(function (a, b) { return avgRet(a) - avgRet(b); })[0];
    var wide = catNames.slice().sort(function (a, b) { return gap(b) - gap(a); })[0];
    var narrow = catNames.slice().sort(function (a, b) { return gap(a) - gap(b); })[0];
    var wideSorted = byCat[wide].slice().sort(function (a, b) { return a.rank - b.rank; });
    grid.innerHTML =
      insightCard("숨은 사실 1 · 최대 상승",
        rise.name + ", 4주 만에 " + pct(trendReturn(rise)),
        rise.category + " " + rise.rank + "위인데 점수는 " + rise.trend[0] + "에서 " + rise.score +
        "로 뛰었다. 상위권이 아니라 " + rise.rank + "위에서 나온 이번 주 최대 상승이라, 순위만 보면 놓치는 픽이다.",
        "그래서: 순위가 낮아도 점수가 뛰는 종목이 수익률 1등이다. 드래프트에서 순위보다 4주 상승률을 먼저 봐라.", rise) +
      insightCard("숨은 사실 2 · 순위 역전",
        jump.name + ", 한 주 만에 " + jump.prevRank + "위 → " + jump.rank + "위",
        jump.category + "에서 가장 크게 계단을 오른 브랜드다. 점수 " + jump.trend[2] + " → " + jump.score +
        ", 4주 수익률 " + pct(trendReturn(jump)) + ". 지난주 순위표에는 없던 이름이 드래프트 풀에 들어왔다.",
        "그래서: 새로 진입한 종목은 모멘텀이 살아 있을 때가 많다. 한 자리만 비워서 이런 역전 픽에 걸어봐라.", jump) +
      insightCard("숨은 사실 3 · 카테고리 온도차",
        hot + " 평균 " + pct(avgRet(hot)) + " vs " + cold + " " + pct(avgRet(cold)),
        "같은 4주인데 " + hot + " 상위 10개 평균 수익률은 " + pct(avgRet(hot)) + ", " + cold + "는 " +
        pct(avgRet(cold)) + "에 그쳤다. 어느 카테고리에서 고르느냐가 브랜드 선택만큼 결과를 갈랐다.",
        "그래서: 뜨거운 카테고리에서 3개, 식은 카테고리에서 2개처럼 섞으면 분산과 수익을 같이 잡을 수 있다.", null, hot) +
      insightCard("숨은 사실 4 · 독점 격차",
        wide + " 1위는 10위의 " + gap(wide).toFixed(2) + "배",
        wideSorted[0].name + " " + wideSorted[0].score + "점 대 " +
        wideSorted[wideSorted.length - 1].name + " " + wideSorted[wideSorted.length - 1].score +
        "점. 반대로 " + narrow + "는 1·10위 격차가 " + gap(narrow).toFixed(2) +
        "배로 가장 좁아 역전이 잦은 판이다.",
        "그래서: 격차가 큰 카테고리는 1위가 안전하고, 격차가 좁은 카테고리는 역전 픽의 수익이 크다. 성향대로 골라라.", wideSorted[0]);
    Array.prototype.forEach.call(grid.querySelectorAll("[data-pick-id]"), function (btn) {
      btn.addEventListener("click", function () {
        togglePick(btn.getAttribute("data-pick-id"));
        $("draftSection").scrollIntoView({ behavior: "smooth" });
      });
    });
  }

  /* ---------- 재방문 이유: 내 기록 / 다음 측정 카운트다운 ---------- */
  function nextMondayKST() {
    var nowKst = new Date(Date.now() + 9 * 3600 * 1000);
    var d = new Date(Date.UTC(nowKst.getUTCFullYear(), nowKst.getUTCMonth(),
      nowKst.getUTCDate(), 0, 30));
    var add = (8 - d.getUTCDay()) % 7;
    if (add === 0 && nowKst.getTime() >= d.getTime()) add = 7;
    d.setUTCDate(d.getUTCDate() + add);
    return d;
  }
  function renderReturnStrip() {
    var el = $("returnStrip");
    if (!el) return;
    var hist = store.predictionHistory || [];
    if (hist.length) {
      var wins = hist.filter(function (h) { return h.return > 0; }).length;
      var last = hist[0];
      el.innerHTML = "<strong>내 예측 기록: " + hist.length + "전 " + wins + "승" +
        " (적중률 " + Math.round(100 * wins / hist.length) + "%)</strong>" +
        "<span>최근 정산 " + esc(last.fromWeek) + " → " + esc(last.toWeek) + " " + pct(last.return) +
        ". 이번 주 픽을 다시 잠그면 다음 월요일 새 측정에서 또 정산된다.</span>";
      return;
    }
    if (store.prediction) {
      el.innerHTML = "<strong>예측 잠금 완료 — 다음 월요일 새 측정에서 정산된다</strong>" +
        "<span>" + esc(store.prediction.weekLabel) + " 픽 " +
        store.prediction.picks.map(function (x) { return esc(x.name); }).join(", ") +
        ". 결과가 나오면 이 화면 맨 위에서 바로 확인할 수 있다.</span>";
      return;
    }
    var next = nextMondayKST();
    var days = Math.ceil((next.getTime() - (Date.now() + 9 * 3600 * 1000)) / 86400000);
    var label = (next.getUTCMonth() + 1) + "월 " + next.getUTCDate() + "일(월)";
    el.innerHTML = "<strong>다음 측정 반영: " + label + " 새벽" +
      (days <= 0 ? " (오늘)" : " · D-" + days) + "</strong>" +
      "<span>매주 일요일 새 순위가 매겨지고 월요일 새벽에 이 게임에 반영된다. " +
      "지금 픽을 잠가 두면 다음 측정에서 진짜로 정산된다 — 다시 올 이유가 생긴다.</span>";
  }

  function renderMissions() {
    var week = state.data.weekLabel;
    var doneThisWeek = store.challenges[week] || {};
    var cur = currentAnalysisAndReturn();
    $("missionList").innerHTML = CHALLENGES.map(function (c) {
      var done = !!doneThisWeek[c.id] || (cur && c.test(cur.a, cur.r));
      return '<div class="mission-row' + (done ? " done" : "") + '">' +
        "<div><b>" + esc(c.name) + "</b><p>" + esc(c.desc) + "</p></div>" +
        '<span class="mission-state">' + (done ? "달성" : "미달성") + "</span></div>";
    }).join("");
    var stripText = $("challengeStripText");
    if (stripText) {
      var doneCount = CHALLENGES.filter(function (c) {
        return !!doneThisWeek[c.id] || (cur && c.test(cur.a, cur.r));
      }).length;
      stripText.textContent = doneCount > 0
        ? "이번 주 챌린지 " + CHALLENGES.length + "개 중 " + doneCount + "개 달성. 나머지도 픽을 바꾸면 실시간으로 판정된다."
        : "역발상 · 분산 · 안정 챌린지가 열려 있다. 픽을 고르면 실시간으로 달성 여부가 판정된다.";
    }
  }

  function renderBadges() {
    $("badgeGrid").innerHTML = ACHIEVEMENTS.map(function (a) {
      var unlockedAt = store.achievements[a.id];
      return '<div class="badge' + (unlockedAt ? " unlocked" : "") + '">' +
        "<b>" + esc(a.name) + "</b><span>" + esc(a.desc) + "</span>" +
        (unlockedAt ? '<span class="badge-date">' + esc(unlockedAt) + " 달성</span>" : "") +
        "</div>";
    }).join("");
  }

  function recordProgress() {
    var cur = currentAnalysisAndReturn();
    if (!cur) return;
    var week = state.data.weekLabel;
    store.challenges[week] = store.challenges[week] || {};
    var newly = [];
    CHALLENGES.forEach(function (c) {
      if (!store.challenges[week][c.id] && c.test(cur.a, cur.r)) {
        store.challenges[week][c.id] = true;
        newly.push(c.name);
      }
    });
    ACHIEVEMENTS.forEach(function (a) {
      if (!store.achievements[a.id] && a.test(cur.a, cur.r)) {
        store.achievements[a.id] = new Date().toISOString().slice(0, 10);
        newly.push("업적: " + a.name);
      }
    });
    if (newly.length) {
      saveStore();
      toast(newly.join(" · ") + " 달성!");
    }
    renderMissions(); renderBadges();
  }

  /* ---------- 정산 ---------- */
  function renderSettle() {
    $("settleSection").hidden = false;
    $("allocList").innerHTML = state.picks.map(function (id) {
      var b = brand(id), w = state.weights[id];
      return '<div class="alloc-row">' +
        '<span class="alloc-name">' + esc(b.name) + "<small>" + esc(b.category) +
        " " + b.rank + "위 · 4주 " + pct(trendReturn(b)) + " · " + riskGrade(b).label + "</small></span>" +
        '<span class="alloc-ctrl">' +
        '<button type="button" data-adj="' + esc(id) + ':-5" aria-label="배분 줄이기">−</button>' +
        '<span class="alloc-pct">' + w + "%</span>" +
        '<button type="button" data-adj="' + esc(id) + ':5" aria-label="배분 늘리기">+</button>' +
        "</span>" +
        '<span class="alloc-bar"><i style="width:' + w + '%"></i></span></div>';
    }).join("");
    Array.prototype.forEach.call(
      $("allocList").querySelectorAll("[data-adj]"), function (btn) {
        btn.addEventListener("click", function () {
          var raw = btn.getAttribute("data-adj");
          var cut = raw.lastIndexOf(":");
          var id = raw.slice(0, cut), delta = parseInt(raw.slice(cut + 1), 10);
          state.weights[id] = Math.max(0, Math.min(100, state.weights[id] + delta));
          renderSettle();
        });
      });
    renderResult();
  }

  function renderResult() {
    var sum = state.picks.reduce(function (s, id) { return s + state.weights[id]; }, 0);
    var foot = $("allocSum").parentElement;
    $("allocSum").textContent = "합계 " + sum + "%" + (sum === 100 ? "" : " — 100%로 맞춰야 정산된다");
    foot.classList.toggle("bad", sum !== 100);
    if (sum !== 100) {
      $("resultGrade").textContent = "";
      $("resultAsset").textContent = "—";
      $("resultDelta").textContent = "배분 합계를 100%로 맞춰라";
      $("portfolioAnalysis").innerHTML = "";
      $("resultPicks").innerHTML = ""; $("resultVerdict").textContent = "";
      if ($("duelBox")) $("duelBox").innerHTML = "";
      renderMissions();
      return;
    }
    var r = portfolioReturn(state.picks, state.weights);
    var asset = CAPITAL * (1 + r);
    var a = portfolioAnalysis();
    $("resultGrade").textContent = gradeOf(r) + "등급 · " + a.style;
    animateNumber($("resultAsset"), asset);
    $("resultAsset").classList.toggle("neg", r < 0);
    $("resultDelta").textContent = (r >= 0 ? "+" : "−") + fmt(Math.abs(asset - CAPITAL)) +
      " 코인 (" + pct(r) + ")";
    $("portfolioAnalysis").innerHTML =
      '<div class="pa-item"><b>' + a.diversification + '점</b><span>분산도 · 카테고리 ' + a.uniqueCats + '개</span></div>' +
      '<div class="pa-item"><b>' + (a.expectedVol * 100).toFixed(1) + '%</b><span>예상 변동성</span></div>' +
      '<div class="pa-item"><b>' + pct(a.avgMomentum) + '</b><span>평균 1주 모멘텀</span></div>' +
      '<div class="pa-item"><b>' + a.style + '</b><span>포트폴리오 스타일</span></div>';
    $("resultPicks").innerHTML = state.picks.map(function (id) {
      var b = brand(id), br = trendReturn(b);
      return '<div class="rp-row"><span><b>' + esc(b.name) + "</b> · " +
        state.weights[id] + "% 배분 · " + riskGrade(b).label + "</span>" +
        '<span class="rp-ret ' + (br >= 0 ? "up" : "down") + '">' + pct(br) + "</span></div>";
    }).join("");
    var duel = aiDuel();
    var duelWin = r > duel.ret, duelDraw = Math.abs(r - duel.ret) < 0.00005;
    if ($("duelBox")) {
      $("duelBox").innerHTML =
        '<p class="duel-title">AI 대결 — AI가 직접 고른 픽과 승패</p>' +
        '<div class="duel-vs">' +
        '<div class="duel-side' + (duelWin ? " win" : "") + '"><span>내 픽</span><b>' + pct(r) +
        '</b><small>' + fmt(asset) + ' 코인</small></div>' +
        '<div class="duel-mid">' + (duelDraw ? "무승부" : duelWin ? "내 승리" : "AI 승리") + '</div>' +
        '<div class="duel-side' + (!duelWin && !duelDraw ? " win" : "") + '"><span>AI 픽</span><b>' +
        pct(duel.ret) + '</b><small>' + fmt(duel.asset) + ' 코인</small></div></div>' +
        '<p class="duel-picks">AI 픽(최근 1주 모멘텀 상위, 카테고리당 1개·균등 배분): ' +
        duel.picks.map(function (b) {
          return esc(b.name) + " " + pct(trendReturn(b));
        }).join(" · ") + "</p>" +
        '<p class="duel-note">' + (duelWin
          ? "AI의 모멘텀 추종을 이겼다. 다음 주에도 AI 취향을 읽을 수 있는지 예측을 잠가봐라."
          : duelDraw ? "AI와 정확히 비겼다. 배분 하나만 바꿔도 승패가 갈린다."
          : "이번엔 AI의 모멘텀 추종이 앞섰다. AI 픽 중 하나를 내 로스터에 넣어 재대결해라.") + "</p>";
    }
    var v = verdict(r);
    if (state.challenger) {
      var cr = portfolioReturn(state.challenger.picks, state.challenger.weights);
      v += " 상대(" + state.challenger.name + ")는 " + pct(cr) + " — " +
        (r > cr ? "네 승리다." : r < cr ? "상대 승리. 픽을 바꿔 재대결해라." : "무승부다.");
    }
    v += duelDraw ? " AI 대결은 무승부." :
      duelWin ? " AI 대결 승리 — AI 격파다." : " AI 대결 패배.";
    $("resultVerdict").textContent = v;
    recordProgress();
  }

  function animateNumber(el, target) {
    var start = null, from = CAPITAL;
    function frame(t) {
      if (!start) start = t;
      var p = Math.min(1, (t - start) / 700);
      el.textContent = fmt(from + (target - from) * (1 - Math.pow(1 - p, 3)));
      if (p < 1) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  /* ---------- 다음 주 예측 모드 ---------- */
  function lockPrediction() {
    var cur = currentAnalysisAndReturn();
    if (!cur) { toast("픽 5개와 배분 합계 100%를 먼저 맞춰라."); return; }
    store.prediction = {
      weekLabel: state.data.weekLabel,
      lockedAt: new Date().toISOString().slice(0, 10),
      picks: state.picks.map(function (id) {
        var b = brand(id);
        return { id: id, name: b.name, category: b.category,
                 weight: state.weights[id], baseScore: b.score };
      })
    };
    saveStore();
    renderPrediction(); renderReturnStrip();
    toast("예측을 잠갔다. 다음 측정에서 정산된다.");
    $("predictionBox").scrollIntoView({ behavior: "smooth" });
  }

  function settlePredictionIfDue() {
    var p = store.prediction;
    if (!p || p.weekLabel === state.data.weekLabel) return;
    var ret = 0, missing = 0;
    p.picks.forEach(function (pick) {
      var b = brand(pick.id);
      if (!b || !pick.baseScore) { missing++; return; }
      ret += (pick.weight / 100) * (b.score / pick.baseScore - 1);
    });
    store.predictionHistory.unshift({
      fromWeek: p.weekLabel, toWeek: state.data.weekLabel,
      lockedAt: p.lockedAt, return: Math.round(ret * 10000) / 10000,
      picks: p.picks.map(function (x) { return x.name; }), missing: missing
    });
    store.predictionHistory = store.predictionHistory.slice(0, 10);
    store.prediction = null;
    if (ret > 0 && !store.achievements.predictor) {
      store.achievements.predictor = new Date().toISOString().slice(0, 10);
    }
    saveStore();
  }

  function renderPrediction() {
    var box = $("predictionBox");
    var p = store.prediction;
    if (!p) {
      box.innerHTML = "아직 잠근 예측이 없다. 픽 5개를 고르고 정산 화면에서 " +
        "<b>다음 주 예측으로 잠그기</b>를 누르면, 다음 주 측정 점수로 진짜 정산된다.";
    } else {
      box.innerHTML = "<b>" + esc(p.weekLabel) + "</b> 픽을 잠갔다 (" + esc(p.lockedAt) + ").<br>" +
        p.picks.map(function (x) {
          return esc(x.name) + " " + x.weight + "% (기준 점수 " + x.baseScore + ")";
        }).join(" · ") +
        "<br>다음 측정(일요일)이 반영되면 자동으로 정산된다." +
        '<br><button class="btn-ghost" id="cancelPredictBtn" type="button">예측 취소</button>';
      $("cancelPredictBtn").addEventListener("click", function () {
        store.prediction = null; saveStore(); renderPrediction();
        toast("예측을 취소했다.");
      });
    }
    $("predictionHistory").innerHTML = store.predictionHistory.map(function (h) {
      return '<div class="ph-row"><span>' + esc(h.fromWeek) + " → " + esc(h.toWeek) +
        " · " + esc(h.picks.join(", ")) + "</span>" +
        '<span class="ph-ret ' + (h.return >= 0 ? "up" : "down") + '">' + pct(h.return) + "</span></div>";
    }).join("");
  }

  /* ---------- 결과 카드 (캔버스) ---------- */
  function drawCard() {
    var r = portfolioReturn(state.picks, state.weights);
    var asset = CAPITAL * (1 + r);
    var a = portfolioAnalysis();
    var c = document.createElement("canvas");
    c.width = 1080; c.height = 1350;
    var x = c.getContext("2d");
    x.fillStyle = "#141310"; x.fillRect(0, 0, 1080, 1350);
    x.fillStyle = "#c8f31d"; x.fillRect(0, 0, 1080, 26);
    x.fillStyle = "#f4f1e6"; x.font = "900 54px sans-serif";
    x.fillText("AI 픽 리그", 72, 130);
    x.font = "700 30px sans-serif"; x.fillStyle = "#b9b39c";
    x.fillText(state.data.weekLabel + " · 4주 추세 정산 · " + gradeOf(r) + "등급 " + a.style, 72, 185);
    x.fillStyle = r >= 0 ? "#c8f31d" : "#ff7a6e";
    x.font = "900 118px sans-serif";
    x.fillText(fmt(asset), 72, 360);
    x.font = "900 44px sans-serif"; x.fillStyle = "#f4f1e6";
    x.fillText((r >= 0 ? "+" : "−") + fmt(Math.abs(asset - CAPITAL)) + " 코인 (" + pct(r) + ")", 72, 435);
    var y = 560;
    state.picks.forEach(function (id) {
      var b = brand(id), br = trendReturn(b);
      x.strokeStyle = "#3a382e"; x.beginPath(); x.moveTo(72, y - 44); x.lineTo(1008, y - 44); x.stroke();
      x.fillStyle = "#f4f1e6"; x.font = "900 42px sans-serif";
      x.fillText(b.name, 72, y);
      x.font = "700 30px sans-serif"; x.fillStyle = "#b9b39c";
      x.fillText(b.category + " " + b.rank + "위 · " + state.weights[id] + "% · " + riskGrade(b).label, 72, y + 44);
      x.fillStyle = br >= 0 ? "#c8f31d" : "#ff7a6e";
      x.font = "900 46px sans-serif"; x.textAlign = "right";
      x.fillText(pct(br), 1008, y + 8); x.textAlign = "left";
      y += 128;
    });
    var duel2 = aiDuel();
    x.fillStyle = r > duel2.ret ? "#c8f31d" : "#ff7a6e";
    x.font = "900 34px sans-serif";
    x.fillText("AI 대결 " + pct(r) + " vs AI " + pct(duel2.ret) +
      (r > duel2.ret ? " — 내 승리" : " — AI 승리"), 72, 1242);
    x.fillStyle = "#b9b39c"; x.font = "700 28px sans-serif";
    x.fillText("출처: GenRank.com", 72, 1296);
    return c;
  }

  /* ---------- 친구 리그 초대 링크 ---------- */
  function encodeLeague() {
    var payload = {
      n: "도전자",
      p: state.picks,
      w: state.picks.map(function (id) { return state.weights[id]; })
    };
    var b64 = btoa(unescape(encodeURIComponent(JSON.stringify(payload))))
      .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    return location.origin + location.pathname + "#league=" + b64;
  }
  function decodeLeague() {
    var m = location.hash.match(/#league=([A-Za-z0-9\-_]+)/);
    if (!m) return null;
    try {
      var b64 = m[1].replace(/-/g, "+").replace(/_/g, "/");
      var payload = JSON.parse(decodeURIComponent(escape(atob(b64))));
      var weights = {};
      payload.p.forEach(function (id, i) { weights[id] = payload.w[i]; });
      return { name: payload.n || "상대", picks: payload.p, weights: weights };
    } catch (e) { return null; }
  }

  function copyText(text, doneMsg) {
    function fallback() {
      var ta = document.createElement("textarea");
      ta.value = text; document.body.appendChild(ta);
      ta.select(); document.execCommand("copy"); ta.remove();
      toast(doneMsg);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast(doneMsg); }, fallback);
    } else fallback();
  }

  /* ---------- 이벤트 ---------- */
  $("settleBtn").addEventListener("click", function () {
    $("settleSection").scrollIntoView({ behavior: "smooth" });
  });
  $("equalBtn").addEventListener("click", function () { equalize(); renderSettle(); });
  $("searchInput").addEventListener("input", function (e) {
    state.query = e.target.value; renderBrands();
  });
  $("sortSelect").addEventListener("change", function (e) {
    state.sort = e.target.value; renderBrands();
  });
  $("cardBtn").addEventListener("click", function () {
    var sum = state.picks.reduce(function (s, id) { return s + state.weights[id]; }, 0);
    if (sum !== 100) { toast("배분 합계를 100%로 맞춘 뒤 저장해라."); return; }
    var a = document.createElement("a");
    a.download = "ai-pick-league-result.png";
    a.href = drawCard().toDataURL("image/png");
    a.click();
    toast("결과 카드를 저장했다.");
  });
  $("leagueBtn").addEventListener("click", function () {
    var sum = state.picks.reduce(function (s, id) { return s + state.weights[id]; }, 0);
    if (sum !== 100) { toast("배분 합계를 100%로 맞춘 뒤 초대해라."); return; }
    var url = encodeLeague();
    var box = $("leagueBox");
    box.hidden = false;
    box.textContent = "이 링크를 친구에게 보내라. 친구가 같은 주 픽을 고르면 네 자산과 바로 비교된다. " + url;
    if (navigator.share) {
      navigator.share({ title: "AI 픽 리그", text: "내 AI 픽 이길 수 있어?", url: url })
        .catch(function () { copyText(url, "초대 링크를 복사했다."); });
    } else {
      copyText(url, "초대 링크를 복사했다.");
    }
  });
  $("predictBtn").addEventListener("click", lockPrediction);
  var redoBtn = $("redoBtn");
  if (redoBtn) redoBtn.addEventListener("click", function () {
    state.picks = []; state.weights = {}; persistPicks();
    $("settleSection").hidden = true;
    $("leagueBox").hidden = true;
    renderBrands(); renderRoster(); renderMissions();
    $("draftSection").scrollIntoView({ behavior: "smooth" });
    toast("로스터를 비웠다. 다른 조합으로 다시 골라라.");
  });

  /* ---------- 시작 ---------- */
  function setStatus(msg, isError) {
    var el = $("dataStatus");
    if (!el) return;
    el.hidden = !msg;
    el.classList.toggle("error", !!isError);
    el.innerHTML = msg || "";
    var retry = $("retryBtn");
    if (retry) retry.addEventListener("click", loadData);
  }
  function loadData() {
    setStatus("최신 측정 데이터를 확인하는 중… 아래 목록은 직전 측정 기준이다.");
    var slow = setTimeout(function () {
      setStatus("응답이 느리다. 아래 목록은 직전 측정 기준이며, 최신 데이터가 도착하면 자동으로 바뀐다.");
    }, 2500);
    window.DataAdapter.load().then(function (data) {
    clearTimeout(slow);
    state.data = data;
    $("weekBadge").textContent = data.weekLabel;
    $("statBrands").textContent = data.brands.length;
    $("dataNote").textContent = data.fallbackReason ||
      (data.isSample
        ? "지금 화면은 시연용 샘플 데이터다. 실제 순위·점수는 GenRank 주간 스냅샷이 반영되면 표시된다."
        : "GenRank 주간 측정 데이터로 정산한다.");
    settlePredictionIfDue();
    state.challenger = decodeLeague();
    if (state.challenger) {
      var names = state.challenger.picks.map(function (id) {
        var b = brand(id); return b ? b.name : id;
      }).join(", ");
      var banner = $("challengeBanner");
      banner.hidden = false;
      banner.innerHTML = "<strong>리그 도전장이 도착했다.</strong> 상대 픽: " + esc(names) +
        ". 브랜드 5개를 골라 정산하면 승패가 바로 갈린다.";
    }
    var fromPath = categoryFromPath();
    var fromHash = categoryFromHash();
    if (fromPath) state.category = fromPath;
    else if (fromHash) state.category = fromHash;
    restorePicks();
    renderTicker(); renderTabs(); renderBrands(); renderRoster();
    renderInsights(); renderReturnStrip();
    renderMissions(); renderBadges(); renderPrediction();
    if (state.picks.length === PICK_COUNT) renderSettle();
    if (data.fallbackReason) {
      setStatus(esc(data.fallbackReason) +
        ' <button type="button" class="btn-ghost btn-retry" id="retryBtn">다시 시도</button>', true);
    } else {
      setStatus(esc(data.weekLabel) + " · 브랜드 " + data.brands.length +
        "개 · 카테고리 " + (data.categories.length - 1) + "개 — 카드를 눌러 5개를 골라라.");
    }
    }).catch(function (err) {
      clearTimeout(slow);
      setStatus('최신 데이터를 불러오지 못했다. 아래 목록은 직전 측정 기준이다. ' +
        '<button type="button" class="btn-ghost btn-retry" id="retryBtn">다시 시도</button>', true);
      console.error(err);
    });
  }
  loadData();
})();

/* ============================================================
   🔎 筛选面板（V9.9，独立模块）
   ------------------------------------------------------------
   用户原话："我想要的就是贝壳这样的手动的可变动筛选，点击一个筛选方式，
   自动弹出这些可以自助设置的筛选设置……一比一还原贝壳的筛选功能以及 UI。"

   所以我们把原来的"点一个 chip 就选一个值"的小弹窗，换成：
     · 底部弹出的大面板（手机）/ 顶部面板（桌面）
     · 区域：左侧「城区 / 板块」竖排页签 + 右侧可多选列表
     · 价格：总价 / 单价 分段 + 档位 + 自定义最低最高
     · 户型：1~5 室多选
     · 类型：住宅 / 别墅多选
     · 排序：竖排单选（带对勾）
     · 底部固定「重置」+「确定」：只点确定才生效（和贝壳一致）

   这个文件同时是"筛选模型"：档位定义、匹配规则、标签文案都在这里，
   92-mobile 只负责把数据喂进来、把结果画出去。这样规则可以单独测。
   ============================================================ */
(function () {
  "use strict";

  const PRICE_TOTAL = [
    { v: "", t: "不限" },
    { v: "lt50", t: "50 万以下", lo: 0, hi: 50 },
    { v: "50-80", t: "50-80 万", lo: 50, hi: 80 },
    { v: "80-100", t: "80-100 万", lo: 80, hi: 100 },
    { v: "100-150", t: "100-150 万", lo: 100, hi: 150 },
    { v: "150-200", t: "150-200 万", lo: 150, hi: 200 },
    { v: "200-300", t: "200-300 万", lo: 200, hi: 300 },
    { v: "300-500", t: "300-500 万", lo: 300, hi: 500 },
    { v: "gt500", t: "500 万以上", lo: 500, hi: 1e9 }
  ];
  const PRICE_UNIT = [
    { v: "", t: "不限" },
    { v: "u-lt6", t: "6000 元/㎡以下", lo: 0, hi: 6000 },
    { v: "u-6-8", t: "6000-8000 元/㎡", lo: 6000, hi: 8000 },
    { v: "u-8-10", t: "8000-1 万/㎡", lo: 8000, hi: 10000 },
    { v: "u-10-13", t: "1-1.3 万/㎡", lo: 10000, hi: 13000 },
    { v: "u-13-16", t: "1.3-1.6 万/㎡", lo: 13000, hi: 16000 },
    { v: "u-16-20", t: "1.6-2 万/㎡", lo: 16000, hi: 20000 },
    { v: "u-gt20", t: "2 万/㎡以上", lo: 20000, hi: 1e9 }
  ];
  const AREA = [
    { v: "", t: "不限" },
    { v: "lt50", t: "50㎡以下", lo: 0, hi: 50 },
    { v: "50-70", t: "50-70㎡", lo: 50, hi: 70 },
    { v: "70-90", t: "70-90㎡", lo: 70, hi: 90 },
    { v: "90-120", t: "90-120㎡", lo: 90, hi: 120 },
    { v: "120-150", t: "120-150㎡", lo: 120, hi: 150 },
    { v: "150-200", t: "150-200㎡", lo: 150, hi: 200 },
    { v: "gt200", t: "200㎡以上", lo: 200, hi: 1e9 }
  ];
  const ROOMS = [
    { v: "1", t: "1 室" }, { v: "2", t: "2 室" }, { v: "3", t: "3 室" },
    { v: "4", t: "4 室" }, { v: "5", t: "5 室及以上" }
  ];
  const PTYPE = [{ v: "住宅", t: "住宅" }, { v: "别墅", t: "别墅" }];
  const OPEN_YEARS = [
    { v: "", t: "不限" },
    { v: "2026", t: "2026 年" }, { v: "2025", t: "2025 年" },
    { v: "2024", t: "2024 年" }, { v: "2023", t: "2023 年" },
    { v: "old", t: "2022 年及以前", lo: 0, hi: 2023 }
  ];
  const SORT = [
    { v: "recommend", t: "推荐优先" },
    { v: "default", t: "默认排序" },
    { v: "priceAsc", t: "总价从低到高" },
    { v: "priceDesc", t: "总价从高到低" },
    { v: "unitAsc", t: "单价从低到高" },
    { v: "unitDesc", t: "单价从高到低" },
    { v: "areaDesc", t: "面积从大到小" },
    { v: "openDesc", t: "开盘时间：新 → 旧" }
  ];

  const DEFAULT_STATE = function () {
    return {
      q: "",
      districts: [],
      blocks: [],
      priceMode: "total",   // total（总价 万） | unit（单价 元/㎡）
      priceBand: "",
      priceMin: "",
      priceMax: "",
      area: "",
      rooms: [],
      ptypes: [],
      open: "",
      sort: "default"
    };
  };

  /* ---------------- 匹配规则（纯函数，可单测） ---------------- */
  function bandOf(list, key) { return list.find((b) => b.v === key) || list[0]; }
  function inBand(value, band) {
    if (!band || !band.v) return true;
    const v = Number(value) || 0;
    if (!(v > 0)) return false;
    return v >= band.lo && v < band.hi;
  }
  function areaOverlap(lo, hi, band) {
    if (!band || !band.v) return true;
    const a = Number(lo) || 0, b = Number(hi) || a;
    if (!(a > 0)) return false;
    return !(b < band.lo || a >= band.hi);
  }
  function parseRooms(v) {
    const out = [];
    const re = /(\d+)\s*(?:室|房)/g;
    let m;
    while ((m = re.exec(String(v || "")))) out.push(Number(m[1]));
    if (!out.length) {
      String(v || "").split("/").forEach((p) => { const n = Number(String(p).trim()); if (n) out.push(n); });
    }
    return out;
  }
  function dateVal(s) {
    const m = String(s || "").match(/(\d{4})\D+(\d{1,2})(?:\D+(\d{1,2}))?/);
    if (!m) return 0;
    return Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3] || 1);
  }
  function openYear(s) {
    const m = String(s || "").match(/(\d{4})/);
    return m ? Number(m[1]) : 0;
  }

  function priceHit(totalWan, unitYuan, st) {
    const mode = st.priceMode === "unit" ? "unit" : "total";
    const hasCustom = (st.priceMin !== "" && st.priceMin != null) || (st.priceMax !== "" && st.priceMax != null);
    if (hasCustom) {
      const v = mode === "unit" ? Number(unitYuan) : Number(totalWan);
      const lo = (st.priceMin === "" || st.priceMin == null) ? 0 : Number(st.priceMin);
      const hi = (st.priceMax === "" || st.priceMax == null) ? Infinity : Number(st.priceMax);
      if (!(v > 0)) return false;
      return v >= lo && v <= hi;
    }
    const list = mode === "unit" ? PRICE_UNIT : PRICE_TOTAL;
    const band = bandOf(list, st.priceBand);
    const v = mode === "unit" ? Number(unitYuan) : Number(totalWan);
    return inBand(v, band);
  }

  function commonHit(st, o) {
    if (st.q) {
      const hay = String(o.q || "").toLowerCase();
      if (hay.indexOf(String(st.q).toLowerCase()) < 0) return false;
    }
    if (st.districts && st.districts.length && st.districts.indexOf(o.district) < 0) return false;
    if (st.blocks && st.blocks.length && st.blocks.indexOf(o.block) < 0) return false;
    if (st.rooms && st.rooms.length) {
      const want5 = st.rooms.indexOf("5") >= 0;
      const hit = (o.rooms || []).some((n) => st.rooms.indexOf(String(n)) >= 0 || (want5 && n >= 5));
      if (!hit) return false;
    }
    if (st.ptypes && st.ptypes.length && st.ptypes.indexOf(o.ptype) < 0) return false;
    if (st.open) {
      const band = bandOf(OPEN_YEARS, st.open);
      const y = openYear(o.open);
      if (band.v === "old") { if (!(y > 0) || y > 2022) return false; }
      else if (String(y) !== band.v) return false;
    }
    return true;
  }

  function matchProject(p, st) {
    if (!p || !p.onsale) return false;
    const rooms = parseRooms(p.rooms);
    const o = {
      q: [p.name, p.district, p.block, p.developer].join(" "),
      district: p.district, block: p.block,
      rooms: rooms.length ? rooms : (p.huxing || []).map((h) => parseRooms(h.room)[0]).filter(Boolean),
      ptype: p.property_type,
      open: p.open_date
    };
    if (!commonHit(st, o)) return false;
    if (!priceHit(Number(p.total_min_wan) || 0, Number(p.price) || 0, st)) return false;
    const ab = bandOf(AREA, st.area);
    if (!areaOverlap(p.area_min, p.area_max, ab)) return false;
    return true;
  }

  function matchUsed(x, st) {
    if (!x) return false;
    const o = {
      q: [x.community, x.title, x.district_name, x.block, x.project_name].join(" "),
      district: x.district_name, block: x.block,
      rooms: [parseRooms(x.bedrooms)[0]].filter(Boolean),
      ptype: "住宅",
      open: ""
    };
    if (!commonHit(st, o)) return false;
    const totalWan = (Number(x.total_price) || 0) / 10000;
    if (!priceHit(totalWan, Number(x.price_sqm) || 0, st)) return false;
    const ab = bandOf(AREA, st.area);
    if (!areaOverlap(x.area_sqm, x.area_sqm, ab)) return false;
    return true;
  }

  /* ---------------- 筛选 → 接口参数（V12 筛选下推的唯一翻译处） ----------------
     档位是界面概念，服务端只认数字区间。这里把两者对上，
     并保证边界与本地 matchUsed 一致（档位是"含下界、不含上界"）：
       · 上界减一个最小单位，避免 80 万同时落进"50-80"和"80-100"；
       · "5 室"是 5 室及以上，翻译成 rooms_gte=5，不是 rooms=5。
     规则只写在 70-filter-sheet.js 一处，92-mobile 不再自己拼参数。 */
  function toQuery(st) {
    const out = {
      districts: (st.districts || []).join(","),
      blocks: (st.blocks || []).join(","),
      rooms: "",
      rooms_gte: "",
      sort: st.sort || "default",
      q: st.q || ""
    };
    // V18：通勤起点 + 预算匹配度（推荐排序用）
    if (st.work && st.work.lat && st.work.lng) {
      out.work_lat = st.work.lat;
      out.work_lng = st.work.lng;
    }
    var budget = 0;
    if (st.priceMax !== "" && st.priceMax != null && st.priceMode !== "unit") budget = Number(st.priceMax);
    else if (st.priceMode !== "unit") {
      const b = bandOf(PRICE_TOTAL, st.priceBand);
      if (b && isFinite(b.hi) && b.hi < 1e9) budget = b.hi;
    }
    if (st.budgetWan > 0) budget = Number(st.budgetWan);
    if (budget > 0) out.budget_wan = budget;
    const mode = st.priceMode === "unit" ? "unit" : "total";
    const hasCustom = (st.priceMin !== "" && st.priceMin != null) || (st.priceMax !== "" && st.priceMax != null);
    let lo = null, hi = null;
    if (hasCustom) {
      lo = (st.priceMin === "" || st.priceMin == null) ? null : Number(st.priceMin);
      hi = (st.priceMax === "" || st.priceMax == null) ? null : Number(st.priceMax);
      if (mode === "unit") {
        if (lo != null) out.min_unit_price = lo;
        if (hi != null) out.max_unit_price = hi;
      } else {
        if (lo != null) out.min_price_wan = lo;
        if (hi != null) out.max_price_wan = hi;
      }
    } else {
      const band = bandOf(mode === "unit" ? PRICE_UNIT : PRICE_TOTAL, st.priceBand);
      if (band.v) {
        const hiAdj = band.hi >= 1e9 ? null : (mode === "unit" ? band.hi - 1 : band.hi - 0.01);
        if (mode === "unit") {
          out.min_unit_price = band.lo;
          if (hiAdj != null) out.max_unit_price = hiAdj;
        } else {
          out.min_price_wan = band.lo;
          if (hiAdj != null) out.max_price_wan = hiAdj;
        }
      }
    }
    const ab = bandOf(AREA, st.area);
    if (ab.v) {
      out.min_area = ab.lo;
      if (ab.hi < 1e9) out.max_area = ab.hi - 0.01;
    }
    const rooms = (st.rooms || []).filter((v) => v !== "5");
    if (rooms.length) out.rooms = rooms.join(",");
    if ((st.rooms || []).indexOf("5") >= 0) out.rooms_gte = 5;
    return out;
  }

  /* ---------------- 文案与激活态 ---------------- */
  function labelOf(st, kind) {
    if (kind === "region") {
      const n = st.districts.length + st.blocks.length;
      if (!n) return "区域";
      return st.districts.length === 1 && !st.blocks.length ? st.districts[0] : "区域 " + n;
    }
    if (kind === "price") {
      const mode = st.priceMode === "unit" ? "unit" : "total";
      if ((st.priceMin !== "" && st.priceMin != null) || (st.priceMax !== "" && st.priceMax != null)) {
        const unit = mode === "unit" ? " 元" : " 万";
        const lo = (st.priceMin === "" || st.priceMin == null) ? "不限" : st.priceMin + unit;
        const hi = (st.priceMax === "" || st.priceMax == null) ? "不限" : st.priceMax + unit;
        return lo + "~" + hi;
      }
      const list = mode === "unit" ? PRICE_UNIT : PRICE_TOTAL;
      const b = bandOf(list, st.priceBand);
      return b.v ? b.t : "总价";
    }
    if (kind === "area") { const b = bandOf(AREA, st.area); return b.v ? b.t : "面积"; }
    if (kind === "rooms") {
      if (!st.rooms.length) return "户型";
      return st.rooms.length === 1 ? (st.rooms[0] === "5" ? "5 室+" : st.rooms[0] + " 室") : "户型 " + st.rooms.length;
    }
    if (kind === "ptype") {
      if (!st.ptypes.length) return "类型";
      return st.ptypes.length === 1 ? st.ptypes[0] : "类型 " + st.ptypes.length;
    }
    if (kind === "sort") { const b = bandOf(SORT, st.sort); return b.v === "default" ? "排序" : b.t; }
    return "";
  }
  function isActive(st, kind) {
    if (kind === "region") return !!(st.districts.length + st.blocks.length);
    if (kind === "price") return !!(st.priceBand || ((st.priceMin !== "" && st.priceMin != null) || (st.priceMax !== "" && st.priceMax != null)));
    if (kind === "area") return !!st.area;
    if (kind === "rooms") return !!st.rooms.length;
    if (kind === "ptype") return !!st.ptypes.length;
    if (kind === "sort") return st.sort !== "default";
    return false;
  }
  function activeCount(st) {
    return ["region", "price", "area", "rooms", "ptype"].filter((k) => isActive(st, k)).length;
  }

  function sortProjects(list, st) {
    const a = (list || []).slice();
    const g = (p) => ({
      price: Number(p.total_min_wan) || 0,
      unit: Number(p.price) || 0,
      area: Number(p.area_max) || Number(p.area_min) || 0,
      open: dateVal(p.open_date)
    });
    if (st.sort === "priceAsc") a.sort((x, y) => (g(x).price || 1e9) - (g(y).price || 1e9));
    else if (st.sort === "priceDesc") a.sort((x, y) => g(y).price - g(x).price);
    else if (st.sort === "unitAsc") a.sort((x, y) => (g(x).unit || 1e9) - (g(y).unit || 1e9));
    else if (st.sort === "unitDesc") a.sort((x, y) => g(y).unit - g(x).unit);
    else if (st.sort === "areaDesc") a.sort((x, y) => g(y).area - g(x).area);
    else if (st.sort === "openDesc") a.sort((x, y) => g(y).open - g(x).open);
    return a;
  }

  /* ---------------- 面板 UI ---------------- */
  let cfg = null;
  let draft = null;
  let tabIdx = 0;

  function ensureDom() {
    let sheet = document.getElementById("fltSheet");
    if (sheet) return sheet;
    const mask = document.createElement("div");
    mask.id = "fltMask";
    mask.addEventListener("click", close);
    document.body.appendChild(mask);

    sheet = document.createElement("div");
    sheet.id = "fltSheet";
    sheet.innerHTML =
      '<div class="flt-head"><span class="flt-grip"></span><b id="fltTitle">筛选</b>' +
      '<button type="button" class="flt-x" id="fltClose">✕</button></div>' +
      '<div class="flt-body" id="fltBody"></div>' +
      '<div class="flt-foot">' +
      '<button type="button" class="flt-reset" id="fltReset">⟲<span>重置</span></button>' +
      '<button type="button" class="flt-ok" id="fltOk">确定</button>' +
      "</div>";
    document.body.appendChild(sheet);
    sheet.querySelector("#fltClose").onclick = close;
    sheet.querySelector("#fltOk").onclick = function () {
      if (cfg && cfg.onConfirm) cfg.onConfirm(clone(draft));
      close();
    };
    sheet.querySelector("#fltReset").onclick = function () {
      if (cfg && cfg.onReset) { cfg.onReset(draft); render(); }
    };
    return sheet;
  }

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function open(c) {
    cfg = c;
    draft = clone(c.state || DEFAULT_STATE());
    tabIdx = 0;
    const sheet = ensureDom();
    document.getElementById("fltTitle").textContent = c.title || "筛选";
    render();
    sheet.classList.add("on");
    document.getElementById("fltMask").classList.add("on");
    document.body.classList.add("flt-open");
  }

  function close() {
    const sheet = document.getElementById("fltSheet");
    const mask = document.getElementById("fltMask");
    if (sheet) sheet.classList.remove("on");
    if (mask) mask.classList.remove("on");
    document.body.classList.remove("flt-open");
  }

  function optionRows(opts, selected, multi, onPick) {
    return opts.map(function (o) {
      const on = multi ? selected.indexOf(o.v) >= 0 : String(selected) === String(o.v);
      return '<button type="button" class="flt-row' + (on ? " on" : "") + '" data-v="' + esc(o.v) + '">' +
        '<span class="t">' + esc(o.t) + "</span>" +
        (o.sub ? '<span class="sub">' + esc(o.sub) + "</span>" : "") +
        '<span class="ck">✓</span></button>';
    }).join("");
  }

  function chipOptions(opts, selected, multi) {
    return '<div class="flt-chips">' + opts.map(function (o) {
      const on = multi ? selected.indexOf(o.v) >= 0 : String(selected) === String(o.v);
      return '<button type="button" class="flt-chip' + (on ? " on" : "") + '" data-v="' + esc(o.v) + '">' +
        esc(o.t) + "</button>";
    }).join("") + "</div>";
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function render() {
    const body = document.getElementById("fltBody");
    if (!body || !cfg) return;
    const sections = (cfg.build ? cfg.build(draft) : cfg.sections) || [];
    let html = "";

    // 左侧竖排页签（贝壳的「城区 / 地铁 / 板块」）
    const tabs = sections.filter(function (s) { return s.type === "tabs"; })[0];
    const rest = sections.filter(function (s) { return s.type !== "tabs"; });
    if (tabs) {
      if (tabIdx >= tabs.tabs.length) tabIdx = 0;
      html += '<div class="flt-split"><div class="flt-side">' + tabs.tabs.map(function (tb, i) {
        return '<button type="button" class="flt-side-btn' + (i === tabIdx ? " on" : "") +
          '" data-tab="' + i + '">' + esc(tb.label) + "</button>";
      }).join("") + '</div><div class="flt-main" id="fltTabBody">' + tabBodyHtml(tabs.tabs[tabIdx]) + "</div></div>";
    }

    rest.forEach(function (sec) {
      if (sec.type === "segmented") {
        html += '<div class="flt-sec"><div class="flt-seg">' + sec.options.map(function (o) {
          const on = String(draft[sec.key] || "") === String(o.v);
          return '<button type="button" class="flt-seg-btn' + (on ? " on" : "") + '" data-seg="' +
            sec.key + '" data-v="' + esc(o.v) + '">' + esc(o.t) + "</button>";
        }).join("") + "</div></div>";
      } else if (sec.type === "chips") {
        html += '<div class="flt-sec" data-key="' + esc(sec.key) + '" data-multi="' + (sec.multi ? "1" : "0") + '">' +
          (sec.label ? '<div class="flt-sec-title">' + esc(sec.label) + "</div>" : "") +
          chipOptions(sec.options, multiVal(sec.key), !!sec.multi) + "</div>";
      } else if (sec.type === "range") {
        html += '<div class="flt-sec"><div class="flt-sec-title">' + esc(sec.label || "自定义") + '</div>' +
          '<div class="flt-range">' +
          '<input type="number" inputmode="numeric" id="fltMin" placeholder="最低" value="' + esc(draft[sec.minKey] || "") + '">' +
          "<span>至</span>" +
          '<input type="number" inputmode="numeric" id="fltMax" placeholder="最高" value="' + esc(draft[sec.maxKey] || "") + '">' +
          (sec.suffix ? '<em>' + esc(sec.suffix) + "</em>" : "") + "</div></div>";
      } else if (sec.type === "list") {
        html += '<div class="flt-sec flt-list">' + optionRows(sec.options, multiVal(sec.key), false) + "</div>";
      }
    });

    if (cfg.note) html += '<p class="flt-note">' + esc(cfg.note) + "</p>";
    body.innerHTML = html;

    // 左侧页签切换
    body.querySelectorAll("[data-tab]").forEach(function (b) {
      b.onclick = function () { tabIdx = Number(b.getAttribute("data-tab")); render(); };
    });

    // 页签内容里的多选
    const tabBody = document.getElementById("fltTabBody");
    if (tabs && tabBody) {
      const tb = tabs.tabs[tabIdx];
      tabBody.querySelectorAll(".flt-row").forEach(function (b) {
        b.onclick = function () {
          const v = b.getAttribute("data-v");
          const arr = draft[tb.key] || (draft[tb.key] = []);
          const i = arr.indexOf(v);
          if (tb.multi === false) {
            draft[tb.key] = i >= 0 ? [] : [v];
          } else if (i >= 0) arr.splice(i, 1);
          else arr.push(v);
          render();
        };
      });
    }

    // 芯片多选 / 单选：靠 section 上的 data-key 找状态字段
    body.querySelectorAll(".flt-chip").forEach(function (b) {
      b.onclick = function () {
        const secEl = b.closest(".flt-sec");
        if (!secEl || !secEl.dataset.key) return;
        const key = secEl.dataset.key;
        const multi = secEl.dataset.multi === "1";
        const v = b.getAttribute("data-v");
        if (multi) {
          const arr = draft[key] || (draft[key] = []);
          const i = arr.indexOf(v);
          if (i >= 0) arr.splice(i, 1);
          else arr.push(v);
        } else {
          draft[key] = String(draft[key] || "") === v ? "" : v;
          // 选了档位就清掉自定义区间（两者互斥，和贝壳一致）
          if (key === "priceBand") { draft.priceMin = ""; draft.priceMax = ""; }
        }
        render();
      };
    });

    // 分段（总价 / 单价）：换口径就清掉上一套档位与自定义区间
    body.querySelectorAll("[data-seg]").forEach(function (b) {
      b.onclick = function () {
        const key = b.getAttribute("data-seg");
        draft[key] = b.getAttribute("data-v");
        if (key === "priceMode") { draft.priceBand = ""; draft.priceMin = ""; draft.priceMax = ""; }
        render();
      };
    });

    // 排序单选
    body.querySelectorAll(".flt-list .flt-row").forEach(function (b) {
      b.onclick = function () {
        draft.sort = b.getAttribute("data-v");
        render();
      };
    });

    // 自定义价格：填了就清掉档位（两者互斥）
    const minI = document.getElementById("fltMin");
    const maxI = document.getElementById("fltMax");
    if (minI && maxI) {
      const sync = function () {
        draft.priceMin = minI.value;
        draft.priceMax = maxI.value;
        if (minI.value !== "" || maxI.value !== "") draft.priceBand = "";
      };
      minI.oninput = sync;
      maxI.oninput = sync;
    }
  }

  function multiVal(key) {
    const v = draft[key];
    if (Array.isArray(v)) return v;
    return v == null ? "" : String(v);
  }

  function tabBodyHtml(tb) {
    return optionRows(tb.options || [], draft[tb.key] || [], tb.multi !== false);
  }

  window.JWFilter = {
    PRICE_TOTAL: PRICE_TOTAL, PRICE_UNIT: PRICE_UNIT, AREA: AREA,
    ROOMS: ROOMS, PTYPE: PTYPE, SORT: SORT, OPEN_YEARS: OPEN_YEARS,
    defaultState: DEFAULT_STATE,
    matchProject: matchProject, matchUsed: matchUsed,
    sortProjects: sortProjects,
    labelOf: labelOf, isActive: isActive, activeCount: activeCount,
    parseRooms: parseRooms, dateVal: dateVal, toQuery: toQuery,
    open: open, close: close
  };
})();

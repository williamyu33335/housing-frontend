
    (function () {
      "use strict";

      /* ---------- V10.0 主题已拆到 js/78-me.js（window.JWMe） ---------- */

      const MQ = window.matchMedia("(max-width: 760px)");
      const body = document.body;
      const $ = (id) => document.getElementById(id);
      const isMobile = () => MQ.matches;

      let tab = "list";
      let screen = "params";
      let compact = true;
      let summaryBox = null;
      let listingTimer = null;
      let usedSubText = "正在读取房源…";

      /* ---------- 小工具 ---------- */
      const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => (
        { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
      ));
      const wan = (v, d) => (v == null || isNaN(v)) ? "—" : Number(v).toFixed(d === undefined ? 1 : d);
      const signWan = (v, d) => (v > 0 ? "+" : "") + wan(v, d === undefined ? 2 : d);
      const near = (a, b, eps = 0.05) => Math.abs(a - b) < eps;

      /* ---------- 结论卡容器 ---------- */
      function ensureSummary() {
        if (summaryBox && document.contains(summaryBox)) return summaryBox;
        const rp = $("rightPanel");
        if (!rp) return null;
        summaryBox = document.createElement("div");
        summaryBox.id = "mSummary";
        summaryBox.className = "m-keep";
        // 顶部匹配入口是导航，必须排在结论卡前面——不能把入口顶下去
        const dock = $("matchDock");
        if (dock && dock.parentNode === rp) rp.insertBefore(summaryBox, dock.nextSibling);
        else rp.insertBefore(summaryBox, rp.firstChild);
        return summaryBox;
      }

      /* ============================================================
         V9.8 视图互斥（并联电路，不是串联）
         ------------------------------------------------------------
         用户的原话：地图、匹配、详情、周边，应该像并联电路一样，
         各走各的，一个坏了别把另一个拖下水；现在点"在地图上查看周边"，
         匹配面板又跟着弹回来，两个界面叠在一屏。

         病根：closeListingPage() 里有一句"如果是从匹配面板进来的，
         就把匹配面板 .on 加回去"。于是关详情 = 打开匹配，
         再切到地图，匹配还盖在上面。

         治法只有一条：所有"进入某个界面"的动作，先调 closeOtherViews(keep)，
         把别的界面显式关掉；关闭动作永远不负责打开另一个界面。
         ============================================================ */
      function closeMatchOverlay() {
        const ov = document.getElementById("matchOverlay");
        if (ov) ov.classList.remove("on");
        // 下次打开要是展开的，别把上次的折叠状态带进去
        try { setMatchCollapsed(false); } catch (_) { }
      }

      function hidePoiChrome() {
        document.body.classList.remove("poi-focus");
        const pf = document.getElementById("poiFilter");
        if (pf) pf.remove();
        const bar = document.getElementById("poiBackBar");
        if (bar) bar.remove();
      }

      function clearPoiAll() {
        poiItemsAll = [];
        poiFocusListing = null;
        poiFocusUnit = null;
        hidePoiChrome();
        removePoiCircle();
        clearPoi();
      }

      function closeListingPage(opts) {
        opts = opts || {};
        const page = document.getElementById("listingPage");
        if (page) page.classList.remove("on");
        closeUnitPage();
        document.body.classList.remove("listing-open");
        clearHighlight(true);
        // 没要求保留周边数据，就连图层一起清掉（不然地图上会留下一堆没人认领的点）
        if (!opts.keepPoi) clearPoiAll();
      }

      /* ---------- V9.9 户型详情页 ----------
         楼盘详情里点一个户型 → 先进这里看信息；"用这套户型去推演"在页面最底部，
         不再"点一下就直接跳推演"。 */
      let unitCtx = null;

      function openUnitPage(project, unit) {
        const page = document.getElementById("unitPage");
        const body = document.getElementById("upBody");
        if (!page || !body || !window.JWUnitPage) return;
        unitCtx = { project: project, unit: unit };
        try {
          const title = document.getElementById("upTitle");
          if (title) title.textContent = (project.name || "楼盘") + " · " + (unit.room || "户型");
          window.JWUnitPage.render(body, {
            project: project,
            unit: unit,
            poiItems: poiItemsAll || [],
            loanRate: (Number(nv("loanRatePct")) || 3.9),
            decoration: "rough"
          });
          window.JWUnitPage.bind(body, {
            onMap: function () { openUnitPoiOnMap(); }
          });
        } catch (e) {
          // 一个页面画不出来，不能把整个 App 拖死：留横幅、给出口
          console.error("[V9.9] 户型页渲染失败", e);
          body.innerHTML = '<div class="lp-note">户型信息暂时渲染不出来（' + esc(String(e && e.message || e)) +
            "）。返回楼盘再试一次，或把这个提示发给经纬。</div>";
        }

        // 底部：收藏 / 分享 / 对比 + 主按钮（主按钮永远在最后一行）
        const foot = document.getElementById("upFoot");
        if (foot) {
          const x = unitToListing(project, unit);
          const fav = isFav(x);
          foot.innerHTML =
            '<div class="lp-actions">' +
            '<button type="button" class="lp-btn fav' + (fav ? " on" : "") + '" id="upFav">' +
            (fav ? "★ 已收藏" : "☆ 收藏") + "</button>" +
            '<button type="button" class="lp-btn" id="upShare">↗ 分享</button>' +
            '<button type="button" class="lp-btn" id="upCompare">⚖ 对比</button>' +
            "</div>" +
            '<button type="button" class="lp-use-main" id="upUse">用这套户型去推演 →</button>';
          const f = document.getElementById("upFav");
          if (f) f.onclick = function () {
            const on = toggleFav(x);
            f.classList.toggle("on", on);
            f.textContent = on ? "★ 已收藏" : "☆ 收藏";
            if (window.HousingApp && window.HousingApp.toast) {
              window.HousingApp.toast(on ? "已收藏，可在「我的」里找到" : "已取消收藏");
            }
          };
          const sh = document.getElementById("upShare");
          if (sh) sh.onclick = function () { shareListing(x); };
          const cmp = document.getElementById("upCompare");
          if (cmp) cmp.onclick = function () { toggleCompare(x); };
          const use = document.getElementById("upUse");
          if (use) use.onclick = function () {
            closeListingPage();
            closeMatchOverlay();
            matchOrigin = null;
            useProjectUnit(project, unit);
          };
        }

        page.classList.add("on");
        document.body.classList.add("listing-open");
        document.body.classList.add("unit-open");
        try { if (map) map.invalidateSize(); } catch (_) { }
      }

      function closeUnitPage() {
        const page = document.getElementById("unitPage");
        if (!page) return;
        page.classList.remove("on");
        document.body.classList.remove("unit-open");
        // 楼盘详情还开着的话，listing-open 要留着（否则地图控件会冒出来压在详情上）
        const lp = document.getElementById("listingPage");
        if (!(lp && lp.classList.contains("on"))) document.body.classList.remove("listing-open");
      }

      /** 户型 → 房源对象：收藏/对比/分享沿用同一套本机存储 */
      function unitToListing(project, unit) {
        const base = projectToData(project);
        const built = Number(unit.area) || 0;
        const total = Number(unit.total) || base.price_wan;
        return Object.assign({}, base, {
          community: project.name + (unit.room ? " · " + unit.room : ""),
          price_wan: total,
          area_sqm: built || base.area_sqm,
          live_area_sqm: built ? Math.round(built * 0.78 * 10) / 10 : base.live_area_sqm,
          bedrooms: unit.room || "",
          price_sqm: built > 0 && total > 0 ? total * 10000 / built : base.price_sqm,
          _unit: true
        });
      }

      function openUnitPoiOnMap() {
        if (!unitCtx) return;
        const x = unitToListing(unitCtx.project, unitCtx.unit);
        focusPoiOnMap(x, { unit: unitCtx });
      }

      /** 并联：进入任一界面前，先把别的都关掉。keep = match | detail | unit | settings | poi | modal */
      function closeOtherViews(keep, opts) {
        keep = keep || "";
        opts = opts || {};
        const keepPoiData = keep === "poi" || !!opts.keepPoiData;
        if (keep !== "match") closeMatchOverlay();
        if (keep !== "detail") closeListingPage({ keepPoi: keepPoiData });
        if (keep !== "unit") closeUnitPage();
        if (keep !== "settings") { try { closeSettings(); } catch (_) { } }
        if (keep !== "poi") hidePoiChrome();
        if (keep !== "modal") {
          const m = document.getElementById("jwModal");
          if (m) m.classList.remove("on");
        }
      }

      /* ---------- Tab / 屏切换 ---------- */
      function paintTabs() {
        document.querySelectorAll("#mTabBar .m-tab").forEach((b) => {
          b.classList.toggle("on", b.getAttribute("data-tab") === tab);
        });
      }

      function setTab(name, opts) {
        opts = opts || {};
        if (opts.keepPoi) {
          // 去地图看周边：只关浮层，周边图层和数据留着，地图上的筛选条随后重画
          closeMatchOverlay();
          closeListingPage({ keepPoi: true });
          try { closeSettings(); } catch (_) { }
          hidePoiChrome();
        } else {
          // 进 Tab 就等于离开所有浮层（并联电路：同一时刻只通一路）
          closeOtherViews(opts.keep || "");
        }
        if (!isMobile()) return;
        if (!name) return;
        tab = name;
        body.dataset.mtab = name;
        // 切 Tab 等于"离开当前视图"：匹配覆盖层已经关了，视图状态必须跟着走，
        // 否则 body 上还挂着 data-view="match"，回推演时会看见两个面板互斥打架。
        if (body.dataset.view === "match") {
          body.dataset.view = (name === "sim" && screen === "result") ? "result" : "params";
        } else if (name !== "sim" && body.dataset.view === "result") {
          // 离开「推演」时把视图状态停在 params：否则桌面规则会让"改参数"口袋
          // 继续挂在房源/我的页面上（V9.8 的实测截图里它压住了卡片文字）
          body.dataset.view = "params";
        }
        if (name === "sim") body.dataset.mscreen = screen;
        paintTabs();
        // 切 Tab 顺手收起中央弧形：它是"菜单"，点完就该收（默认展开只用于首屏）
        try { setArc(false); } catch (_) { }
        if (name === "list") ensureListings();
        if (name === "me") renderMe();
        if (name === "msg") renderMsg();
        else if (window.JWMsg) { try { window.JWMsg.stop(); } catch (_) { } }
        // 地图容器从 display:none 变回来时尺寸是旧的，不 invalidateSize 会只剩一条窄带
        setTimeout(function () {
          try { if (map) map.invalidateSize(); } catch (_) { }
        }, 60);
        bumpViz();
        if (!(opts && opts.silent)) {
          const el = name === "list" ? $("mScreenList") : (name === "me" ? $("mScreenMe") : null);
          if (el && name !== tab) el.scrollTop = 0;
        }
      }

      /* ---------- V9.6 中央弧形：推演 / 推演结果 / 推荐匹配 ---------- */
      function hasResult() {
        return !!(window.HousingApp && window.HousingApp.currentResult);
      }

      function setArc(open) {
        document.body.classList.toggle("arc-open", !!open);
        const icon = $("mCenterIcon");
        if (icon) icon.textContent = open ? "－" : "＋";
      }

      function needResultModal(title) {
        showJwModal("<h3>" + title + "</h3>" +
          '<p class="m-sub">你还没有跑过推演，暂时没有可以匹配的方案。' +
          "先去「推演」填一次收入、存款和目标房价，这里才会长出属于你的推荐。</p>" +
          '<div class="m-actions" style="margin-top:14px;">' +
          '<button type="button" class="m-btn" id="jwGoSim">去推演</button></div>');
        const b = document.getElementById("jwGoSim");
        if (b) b.onclick = function () {
          if (window.JWUI) window.JWUI.close();
          setArc(false);
          setTab("sim");
          setScreen("params");
        };
      }

      function openMatchIfReady() {
        if (!hasResult()) { needResultModal("推荐房源匹配"); return; }
        setArc(false);
        openMatchPanel();
      }

      function showResultIfReady() {
        if (!hasResult()) { needResultModal("推演结果"); return; }
        setArc(false);
        setTab("sim");
        setScreen("result");
      }

      (function bindArc() {
        const center = $("mCenterBtn");
        if (center) {
          center.onclick = function () {
            setArc(!document.body.classList.contains("arc-open"));
          };
        }
        document.querySelectorAll("#mArc [data-arc]").forEach(function (b) {
          b.onclick = function () {
            const act = b.getAttribute("data-arc");
            if (act === "sim") { setArc(false); setTab("sim"); setScreen("params"); }
            else if (act === "result") showResultIfReady();
            else if (act === "match") openMatchIfReady();
          };
        });
        // 默认展开：让第一次用的人一眼看到三个主功能
        setArc(true);
      })();

      /* ---------- V10.0 消息屏已拆到 js/82-messages.js（window.JWMsg） ---------- */

      function setScreen(s) {
        if (!isMobile()) return;
        const prev = screen;
        screen = (s === "result") ? "result" : "params";
        if (tab === "sim") body.dataset.mscreen = screen;
        if (screen === "result") setCompact(true);
        // 只有真的换了屏才回到顶部：改个片区就把人弹回页首，很烦
        if (screen !== prev) {
          const el = screen === "result" ? $("rightPanel") : $("leftPanel");
          if (el) el.scrollTop = 0;
        }
        bumpViz();
      }

      function setCompact(on) {
        compact = !!on;
        body.classList.toggle("m-compact", compact);
        const btn = document.querySelector("#mSummary [data-mact='expand']");
        if (btn) btn.textContent = compact ? "展开全部明细（图表 / 全部方案 / 报告）" : "收起，只看结论";
      }

      /* ---------- 尺寸校正：面板是显隐切换的，图要重新量 ---------- */
      function bumpViz() {
        const ha = window.HousingApp;
        const run = () => { if (ha && ha.resizeViz) ha.resizeViz(); };
        run();
        setTimeout(run, 120);
        setTimeout(run, 420);
      }

      /* ---------- 结论卡 ---------- */
      const DIMS = [
        ["时间效率", "time_efficiency"],
        ["居住舒适", "comfort_score"],
        ["抗风险", "adapt_score"],
        ["结余幸福", "surplus_happiness"],
        ["期末资产", "liquid_asset_end_wan"]
      ];

      function kpi(label, value, unit, tone) {
        return '<div class="m-kpi ' + (tone || "") + '">' +
          '<div class="k">' + label + '</div>' +
          '<div class="v">' + value + '<span class="u">' + (unit || "") + '</span></div></div>';
      }

      function chip(text, warn) {
        return '<span class="m-chip' + (warn ? " warn" : "") + '">' + text + '</span>';
      }

      function anchorChips(a, b) {
        const mine = [], theirs = [];
        DIMS.forEach(([label, key]) => {
          const av = Number(a[key]), bv = Number(b[key]);
          if (isNaN(av) || isNaN(bv) || near(av, bv)) return;
          (av > bv ? mine : theirs).push(label);
        });
        let html = "";
        if (mine.length) html += chip("你的优势：" + mine.join(" / "));
        if (theirs.length) html += chip("推荐优势：" + theirs.join(" / "), true);
        return html ? '<div class="m-chips">' + html + '</div>' : "";
      }

      // 两句话说完：你赢在哪 / 你输在哪 + 推荐方案的代价。
      // 更细的逐项解释放「逐项对比」，不在这里堆。
      function verdictFor(a, b, d) {
        const ai = Number(a.total_interest_wan) || 0;
        const bi = Number(b.total_interest_wan) || 0;
        const da = Number(d.asset_wan) || 0;

        let s1;
        if (Math.abs(ai - bi) < 0.05) {
          s1 = "两边利息一样（<b>" + wan(ai) + " 万</b>）";
        } else if (ai < bi) {
          s1 = "你利息省了 <b>" + wan(bi - ai) + " 万</b>";
        } else {
          s1 = "你利息多了 <b>" + wan(ai - bi) + " 万</b>";
        }

        let s2;
        if (da > 0.05) {
          s2 = "，但 30 年后少 <b>" + wan(da) + " 万</b>" +
            (d.real_asset_wan != null ? "（今天的 " + wan(d.real_asset_wan) + " 万）" : "") + "。";
        } else if (da < -0.05) {
          s2 = "，钱反而多 <b>" + wan(-da) + " 万</b>；推荐是赢在别的维度。";
        } else {
          s2 = "，家底（含房子）也几乎一样。";
        }

        const cost = [];
        const dd = Number(b.down_payment_wan) - Number(a.down_payment_wan);
        if (dd > 0.5) cost.push("首付多 " + wan(dd) + " 万");
        cost.push("现金最低 " + wan(b.min_cash_wan) + " 万（撑 " + wan(b.buffer_months, 1) + " 个月）");
        return s1 + s2 + "推荐方案的代价：" + cost.join("，") + "。";
      }

      function renderSummary(res) {
        const box = ensureSummary();
        if (!box) return;
        if (!res) { box.innerHTML = ""; return; }

        /* 情况一：用户自报的方案不可行 */
        if (res.mode === "anchor" && res.feasible === false) {
          const nb = (res.near_feasible || []).slice(0, 3).map((x) =>
            '<div class="m-row"><span>租 ' + x.rent_year + " 年 · 贷 " + x.loan_year + " 年</span>" +
            '<span style="color:#6ee7b7">综合 ' + wan(x.comprehensive_score, 1) + "</span></div>"
          ).join("");
          box.innerHTML =
            '<div class="m-sum-card">' +
            '<div class="m-sum-eyebrow">你的方案</div>' +
            '<div class="m-sum-title">❌ 你这个预期实现不了</div>' +
            '<div class="m-sum-verdict">' + esc(res.reason || "在当前参数下，这个组合过不了红线。") + "</div>" +
            (nb ? '<div class="m-kpis" style="grid-template-columns:1fr"><div class="m-kpi"><div class="k">同一租房年限下最接近的可行方案</div>' + nb + "</div></div>" : "") +
            '<div class="m-actions"><button class="m-btn" data-mact="params">改参数再算一次</button></div>' +
            "</div>";
          return;
        }

        const a = (res.mode === "anchor" && res.feasible) ? res.anchor : null;
        const b = a ? res.best : (res.top_comprehensive || [])[0];
        if (!b) { box.innerHTML = ""; return; }
        const d = res.delta || {};

        let title, sub, verdict;
        title = "推荐 租 " + b.rent_year + " 年 · 贷 " + b.loan_year + " 年";
        if (a) {
          sub = "你的方案：租 " + a.rent_year + " · 贷 " + a.loan_year +
            "　·　第 " + res.rank + " / " + res.total + " 名";
          verdict = verdictFor(a, b, d);
        } else {
          sub = "首付 " + wan(b.down_payment_wan) + " 万 · 贷款 " + wan(b.loan_principal_wan) + " 万";
          // 极端参数下抗风险会退化成 0（所有可行方案都贴着 70% 红线），
          // 直接写“抗风险 0.0”会让人以为模型坏了，这里说清楚。
          const adaptTxt = Number(b.adapt_score) < 1
            ? "贴线（可行方案都卡在 70% 红线）"
            : "<b>" + wan(b.adapt_score) + "</b>";
          verdict = "综合 " + wan(b.comprehensive_score, 1) + " 分 · 抗风险 " + adaptTxt +
            " · 住得舒服 " + wan(b.comfort_score) + " · 时间效率 " + wan(b.time_efficiency) + "。";
        }

        // 普通人最先问的是“每月要还多少”，所以这一格必须有。
        // 有逐月明细（锚点接口）就用真实自付；没有就退到月供口径并说明。
        // 和报告里“实际自付月供”用同一套口径，避免一屏两个数打架
        let payVal = null, payUnit = "元", payLabel = "每月自付";
        try {
          const sm = schemeMonthly(b);
          const fundM = Number(nv("monthIncomeNet") || 0) * Number(nv("housingFundPct") || 0) / 100;
          payVal = Math.max(0, Math.round(sm.monthly - Math.min(sm.monthly, fundM)));
        } catch (_) { payVal = null; }

        const kpis =
          kpi("综合得分", wan(b.comprehensive_score, 1), "分") +
          kpi("30 年后家底", wan(b.net_worth_end_wan), "万") +
          kpi(payLabel, payVal == null ? "—" : Number(payVal).toLocaleString(), payUnit) +
          kpi("总利息", wan(b.total_interest_wan), "万") +
          kpi("首付", wan(b.down_payment_wan), "万") +
          kpi("最低现金", wan(b.min_cash_wan), "万", Number(b.buffer_months) < Number(b.buffer_required) ? "bad" : "good");

        box.innerHTML =
          '<div class="m-sum-card">' +
          '<div class="m-sum-eyebrow">' + (a ? "你的方案 vs 系统推荐" : "系统推荐") +
          (b.house_type === "new" ? " · 新房" : " · 二手房") +
          (b.purchase_tax_rate_pct != null ? " · 税费 " + wan(b.purchase_tax_rate_pct, 1) + "%" : "") + "</div>" +
          '<div class="m-sum-title">' + title + "</div>" +
          '<div class="m-sum-sub">' + sub + "</div>" +
          '<div class="m-sum-verdict">' + verdict + "</div>" +
          '<div class="m-kpis">' + kpis + "</div>" +
          '<div class="m-sum-note">家底=现金+房−房贷；车不算资产。</div>' +
          (() => {
            const am = res.spatial && res.spatial.area_match;
            if (!am || am.status !== "over") return "";
            return '<div class="m-sum-note" style="color:#fcd34d;">按这个预算，你能买到约 ' +
              am.live_area_sqm + " ㎡ 套内，比你要的 " + am.target_area_sqm +
              " ㎡ 还大；只想要 " + am.target_area_sqm + " ㎡ 的话，总价大约 " +
              am.need_total_wan + " 万。</div>";
          })() +
          (a ? anchorChips(a, b) : "") +
          '<div class="m-actions">' +
          '<button class="m-btn" data-mact="go-match">根据目前情况，查看最推荐的房子 →</button>' +
          "</div>" +
          '<div class="m-actions">' +
          '<button class="m-btn m-btn-rent" data-mact="go-rent">根据目前情况，查看最推荐租的房子 →</button>' +
          "</div>" +
          '<div class="m-actions">' +
          '<button class="m-btn plain" data-mact="compare">逐项对比</button>' +
          '<button class="m-btn plain" data-mact="params">改参数</button>' +
          "</div>" +
          '<div class="m-actions"><button class="m-btn ghost" data-mact="expand">看图表与全部方案</button></div>' +
          "</div>";
        setCompact(compact);
      }

      /* ---------- 房源闭环第一步：先匹配，再摆清单 ----------
         用户打开「房源」，第一个问题不是"你有多少套房"，
         是"我这个预算、这个面积，到底有没有对得上的房子"。
         规则在后端 listings_match.py（纯函数），这里只负责问和显示。 */
      let matchRows = [];

      function currentMatchParams() {
        const ha = window.HousingApp || {};
        const city = ha.currentCity || null;
        const num = (id, d) => {
          const el = $(id);
          const v = el ? parseFloat(el.value) : NaN;
          return isNaN(v) ? d : v;
        };
        const htBtn = document.querySelector("[data-htype].active");
        return {
          city_code: city ? String(city.code) : "450100",
          budget_wan: num("houseTotalWan", 0),
          target_area_sqm: num("targetAreaSqm", 0),
          house_type: htBtn ? htBtn.getAttribute("data-htype") : "unspecified",
          public_share_pct: (() => {
            const el = $("publicSharePct");
            const v = el ? parseFloat(el.value) : NaN;
            return isNaN(v) ? -1 : v;
          })(),
          limit: 12,
          // V8.10：偏好与权重一起发给后端，后端和前端用同一套排序口径
          pref: currentPref,
          amenity_weight: 0.12
        };
      }

      /* 后端还是旧版时的本地兜底：规则和后端 listings_match.py 一致，
         界面上会标明"本地规则"，绝不假装是后端算的。 */
      function localMatch(p, rows) {
        const share = p.public_share_pct >= 0
          ? p.public_share_pct / 100
          : ({ new: 0.22, used: 0.15 }[p.house_type] || 0.18);
        const liveOf = (x) => {
          const live = Number(x.live_area_sqm) || 0;
          if (live > 0) return live;
          const built = Number(x.area_sqm) || 0;
          return built > 0 ? built * Math.max(0.55, 1 - share) : 0;
        };
        const pool = (rows || []).filter((x) => (Number(x.total_price) || 0) > 0);
        const deco = (x, budget, target) => {
          const wanP = (Number(x.total_price) || 0) / 10000;
          const live = liveOf(x);
          const o = {
            id: x.id, community: x.community || x.title || "未命名小区",
            district_name: x.district_name, total_price: x.total_price,
            price_wan: Math.round(wanP * 100) / 100,
            area_sqm: Math.round((Number(x.area_sqm) || 0) * 10) / 10,
            live_area_sqm: Math.round(live * 10) / 10,
            price_sqm: Math.round(Number(x.price_sqm) || 0),
            bedrooms: x.bedrooms, decoration: x.decoration, source: x.source,
            geo_level: x.geo_level, geo_approximate: !!x.geo_approximate,
            lat: x.lat, lng: x.lng
          };
          if (budget > 0) o.price_delta_pct = Math.round((wanP - budget) / budget * 1000) / 10;
          if (target > 0 && live > 0) o.area_delta_pct = Math.round((live - target) / target * 1000) / 10;
          return o;
        };
        if (!pool.length) {
          return { data: [], count: 0, reason: "no_pool", pool: { n: 0 }, band: {},
                   nearest: [], message: "这个城市还没有入库房源。我们不编数据，所以这里就是空的。" };
        }
        if (!(p.budget_wan > 0) && !(p.target_area_sqm > 0)) {
          return { data: [], count: 0, reason: "no_budget", pool: { n: pool.length }, band: {},
                   nearest: [], message: "先填「房屋总价」或「想住多大」，我才能去库里找。" };
        }
        const lo = p.budget_wan > 0 ? p.budget_wan * 0.9 : 0;
        const hi = p.budget_wan > 0 ? p.budget_wan * 1.1 : Infinity;
        const aLo = p.target_area_sqm > 0 ? p.target_area_sqm * 0.85 : 0;
        const aHi = p.target_area_sqm > 0 ? p.target_area_sqm * 1.15 : Infinity;
        const hits = [];
        pool.forEach((x) => {
          const wanP = (Number(x.total_price) || 0) / 10000;
          if (wanP < lo || wanP > hi) return;
          const live = liveOf(x);
          if (p.target_area_sqm > 0 && (live < aLo || live > aHi)) return;
          const o = deco(x, p.budget_wan, p.target_area_sqm);
          o._s = Math.abs(o.price_delta_pct || 0) + Math.abs(o.area_delta_pct || 0);
          hits.push(o);
        });
        hits.sort((a, b) => a._s - b._s);
        hits.forEach((h) => { delete h._s; });
        const out = { data: hits.slice(0, 12), count: hits.length, band: {}, nearest: [], __local: true };
        const prices = pool.map((x) => (Number(x.total_price) || 0) / 10000);
        out.pool = { n: pool.length, min_wan: Math.round(Math.min.apply(null, prices) * 10) / 10,
                     max_wan: Math.round(Math.max.apply(null, prices) * 10) / 10 };
        if (!hits.length) {
          out.reason = "no_match";
          out.message = "库里 " + pool.length + " 套在售，总价 " + out.pool.min_wan + "~" +
            out.pool.max_wan + " 万；你要的 " + (p.budget_wan > 0 ? wan(p.budget_wan, 0) + " 万" : "") +
            (p.target_area_sqm > 0 ? " / 套内 " + wan(p.target_area_sqm, 0) + " ㎡" : "") + " 里没有对得上的。";
          out.nearest = pool.slice().sort((a, b) =>
            Math.abs((Number(a.total_price) || 0) / 10000 - p.budget_wan) -
            Math.abs((Number(b.total_price) || 0) / 10000 - p.budget_wan)
          ).slice(0, 3).map((x) => deco(x, p.budget_wan, p.target_area_sqm));
        }
        return out;
      }

      function decoLabel(v) {
        return { rough: "毛坯", partial: "带装修要改造", finished: "已装修" }[v] || "";
      }

      function matchCard(x, i, isNearest) {
        const pps = x.price_sqm ? Math.round(x.price_sqm) : null;
        const bits = [];
        if (x.price_delta_pct != null) {
          const d = x.price_delta_pct;
          bits.push((d > 0 ? "比预算贵 " : (d < 0 ? "比预算便宜 " : "与预算持平 ")) +
            (d === 0 ? "" : wan(Math.abs(d), 1) + "%"));
        }
        if (x.area_delta_pct != null) {
          const a = x.area_delta_pct;
          bits.push((a >= 0 ? "套内大 " : "套内小 ") + wan(Math.abs(a), 1) + "%");
        }
        if (x.decoration) bits.push(decoLabel(x.decoration));
        return '<div class="m-lcard">' +
          '<div class="m-lcard-top"><b>' + esc(x.community || "未命名小区") + "</b>" +
          '<span class="m-price">' + wan(x.price_wan) + " 万</span></div>" +
          '<div class="m-lcard-sub">套内 ' + wan(x.live_area_sqm, 1) + " ㎡ · 建面 " + wan(x.area_sqm, 1) + " ㎡" +
          (pps ? " · " + pps.toLocaleString() + " 元/㎡" : "") +
          (x.bedrooms ? " · " + esc(x.bedrooms) + " 室" : "") + "</div>" +
          (bits.length ? '<div class="m-lcard-sub" style="color:#94a3b8;">' + esc(bits.join(" · ")) + "</div>" : "") +
          '<div class="m-lcard-foot"><span>📍 ' + esc(x.district_name || "区位未知") + "</span>" +
          "<span>" + (x.geo_approximate ? "区位中心近似" : "精确坐标") + "</span></div>" +
          '<div class="m-actions"><button class="m-btn plain" data-use="' + i + '">用这套去推演</button></div>' +
          "</div>";
      }

      function renderMatch(json, p) {
        const box = $("mMatchBox");
        if (!box) return;
        const list = (json && json.data) || [];
        const nearList = (json && json.nearest) || [];
        matchRows = list.concat(nearList);

        const want = [
          p.budget_wan > 0 ? wan(p.budget_wan, 0) + " 万" : "",
          p.target_area_sqm > 0 ? "套内 " + wan(p.target_area_sqm, 0) + " ㎡" : ""
        ].filter(Boolean).join(" / ");

        if (json && json.reason === "no_db") {
          box.innerHTML = '<div class="m-note" style="color:#fca5a5;">' + esc(json.message || "数据库没连上") + "</div>";
          return;
        }
        if (json && json.reason === "no_budget") {
          box.innerHTML = '<div class="m-note">' + esc(json.message || "") + "</div>";
          return;
        }

        const localNote = json.__local
          ? '<div class="m-note" style="color:#94a3b8;">（这批结果是本地按同一套规则算的：后端还没升级到 V8.13.0，部署后会自动改为后端计算。）</div>'
          : "";

        if (list.length) {
          // V12：房源涨到 1700+ 后，匹配区一次铺 20 张卡会把「房源列表」挤出屏幕。
          // 默认只留一行结论；想看前 3 套再展开，其余交回列表页的筛选/排序。
          const top = list.slice(0, 3);
          const total = Number(json.count) || list.length;
          const head = "按你的 " + esc(want) + "，库里 " + total + " 套对得上" +
            (total > top.length ? "（先给你最接近的 " + top.length + " 套）" : "") + "：";
          box.innerHTML =
            '<div class="m-note" style="color:#86efac;">✅ ' + head + "</div>" + localNote +
            '<div class="m-match-more" id="mMatchMore" hidden>' +
            top.map((x, i) => matchCard(x, i, false)).join("") +
            '<div class="m-note">点「用这套去推演」，总价和套内会自动填进参数。</div></div>' +
            '<button type="button" class="m-more" id="mMatchToggle" style="margin-bottom:10px;">展开前 ' +
            top.length + " 套</button>";
          const tg = document.getElementById("mMatchToggle");
          const more = document.getElementById("mMatchMore");
          if (tg && more) {
            tg.onclick = function () {
              const open = more.hidden;
              more.hidden = !open;
              tg.textContent = open ? "收起匹配" : ("展开前 " + top.length + " 套");
            };
          }
          return;
        }

        // 没匹配上：先把原因说对，再给"最接近的"——但绝不叫推荐
        let html = '<div class="m-note" style="color:#fcd34d;">⚠️ ' +
          esc((json && json.message) || "库里没有对得上的房子") + "</div>" + localNote;
        if (nearList.length) {
          html += '<div class="m-note">下面 3 套不是匹配结果，只是让你看看差多少：</div>' +
            nearList.map((x, i) => matchCard(x, list.length + i, true)).join("");
        }
        box.innerHTML = html;
      }

      async function ensureMatch() {
        const box = $("mMatchBox");
        if (!box) return;
        const ha = window.HousingApp || {};
        const p = currentMatchParams();
        if (!(p.budget_wan > 0) && !(p.target_area_sqm > 0)) {
          matchRows = [];
          box.innerHTML = '<div class="m-note">先填「房屋总价」或「想住多大」，这里就能告诉你：这个预算在库里有没有对得上的房子。</div>';
          return;
        }
        box.innerHTML = '<div class="m-note">正在按你的预算找房…</div>';
        try {
          const res = await fetch((ha.apiHost || "") + "/api/listings/match", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(p),
            signal: (window.AbortSignal && AbortSignal.timeout) ? AbortSignal.timeout(30000) : undefined
          });
          if (!res.ok) throw new Error("HTTP " + res.status);
          renderMatch(await res.json(), p);
        } catch (e) {
          const msg = String((e && e.message) || e);
          // 后端 5xx / 404：先尽量拿一份房源池，在本地按同一套规则算。
          // （V12.1 线上就遇到过：main.py 升级了、listings_match.py 没传，
          //   接口 500，但房源池接口是好的——不能因此让用户看不到匹配结果。）
          if (/404|HTTP 5\d\d/.test(msg)) {
            let rows = (ha.listings || []).slice();
            if (!rows.length) {
              try {
                const rr = await fetch((ha.apiHost || "") + "/api/listings?city_code=" +
                  encodeURIComponent(p.city_code || "450100") + "&limit=500", {
                  signal: (window.AbortSignal && AbortSignal.timeout) ? AbortSignal.timeout(12000) : undefined
                });
                const jj = await rr.json();
                rows = (jj && jj.data) || [];
              } catch (_) { rows = []; }
            }
            if (rows.length) {
              const local = localMatch(p, rows);
              local.__local = true;
              renderMatch(local, p);
              return;
            }
          }
          const sleepy = /abort|timeout|timed out|failed to fetch/i.test(msg);
          box.innerHTML = '<div class="m-note" style="color:#fcd34d;">' +
            (sleepy ? "后端还在唤醒（Render 免费实例冷启动要 20~30 秒），再点一次「房源」就好。" :
                      "房源匹配接口没通（" + esc(msg) + "）。") +
            "<br><span style='font-size:12px;'>" +
            '这里不会拿"最接近的"冒充匹配结果。</span></div>';
        }
      }

      /* ---------- 独立匹配面板（桌面/手机通用） ---------- */
      let panelRows = [];
      let panelShown = 7;
      let currentPref = "commute";     // commute | family | leisure

      function ensureOverlay() {
        if (document.getElementById("matchOverlay")) return;
        const ov = document.createElement("div");
        ov.id = "matchOverlay";
        ov.innerHTML =
          '<div id="matchPanel">' +
          '<div class="mp-head"><div><h3>🔎 推荐房源匹配</h3>' +
          '<div class="mp-sub" id="mpSub">按你算出来的条件，在真实房源里挑</div>' +
          '<div class="mp-prefs" style="display:flex;gap:8px;margin:6px 0 10px;">' +
          Object.keys(AMENITY_PREFS).map((k, idx) =>
            '<button type="button" class="pref-chip' + (idx === 0 ? " on" : "") + '" data-pref="' + k + '">' +
            AMENITY_PREFS[k].label + "</button>").join("") +
          "</div></div>" +
          '<div style="display:flex;gap:6px;flex:0 0 auto;">' +
          '<button class="mp-close" id="mpCollapse" type="button">收起 ↩</button>' +
          '<button class="mp-close" id="mpClose" type="button" title="关闭匹配，回到结果分析">✕</button>' +
          "</div></div>" +
          '<div class="mp-grid" id="mpGrid"></div>' +
          '<button class="mp-more" id="mpMore" type="button" style="display:none;"></button>' +
          '<div id="mpHuxing"></div>' +
          "</div>";
        document.body.appendChild(ov);
        ov.addEventListener("click", (e) => { if (e.target === ov) closeMatchPanel(); });
        ov.querySelector("#mpClose").onclick = closeMatchPanel;
        // 「收起」= 把面板折叠成一条，地图留在原地（这就是用户要的"看看这个地方长啥样"），
        // 不是回到结果分析。再点一次展开。
        ov.querySelector("#mpCollapse").onclick = () => setMatchCollapsed(!mpCollapsed);
        ov.querySelectorAll("[data-pref]").forEach((b) => {
          b.onclick = () => {
            currentPref = b.getAttribute("data-pref");
            ov.querySelectorAll("[data-pref]").forEach((x) => x.classList.toggle("on", x === b));
            sortPanelRows();
            paintMatchPanel();
          };
        });
        ov.querySelector("#mpMore").onclick = () => {
          panelShown = panelRows.length;
          paintMatchPanel();
        };
      }

      /* 收起/展开：折叠只动"列表"，不动视图。
         折叠后 overlay 背景透明、点击穿透，地图可以继续拖、继续放大——
         用户点完一套房想看清这块地方，不该被弹回结果页。 */
      let mpCollapsed = false;
      function setMatchCollapsed(on) {
        mpCollapsed = !!on;
        const ov = document.getElementById("matchOverlay");
        const panel = document.getElementById("matchPanel");
        const btn = document.getElementById("mpCollapse");
        if (ov) ov.classList.toggle("collapsed", mpCollapsed);
        if (panel) panel.classList.toggle("collapsed", mpCollapsed);
        if (btn) btn.textContent = mpCollapsed ? "展开 ⇣" : "收起 ↩";
        const sub = document.getElementById("mpSub");
        if (sub && mpCollapsed) sub.dataset.keep = sub.textContent;
      }

      function closeMatchPanel() {
        closeMatchOverlay();
        closeListingPage();
        const back = matchOrigin;
        matchOrigin = null;
        if (isMobile() && back && back.tab && back.tab !== "sim") {
          // 从「房源 / 地图 / 我的」的弧形入口进来的：关掉回原 Tab，别把人拽去结果页
          setTab(back.tab, { silent: true });
          if (window.__setView) window.__setView("params");
          return;
        }
        if (window.__setView) window.__setView("result");
      }

      function poiOf(any) {
        // V13：后端匹配结果已经带了房源级便利分（来自本地 POI 库），优先用它
        if (any && typeof any.amenity_score === "number") return any.amenity_score;
        try { return amenityScoreOfRow(any, currentPref); } catch (_) { return null; }
      }

      // 排序：预算/面积贴合为主（这是刚需的第一约束），便利分只做微调。
      // 12% 这个权重是刻意压住的：豆包提醒过，配套权重一高，预算就沦为次要条件，
      // 那不是"更智能"，那是把用户带去看买不起的房子。
      function sortPanelRows() {
        panelRows.sort((a, b) => {
          const sa = Math.abs(a.price_delta_pct || 0) + Math.abs(a.area_delta_pct || 0)
            - (poiOf(a) || 0) * 0.12;
          const sb = Math.abs(b.price_delta_pct || 0) + Math.abs(b.area_delta_pct || 0)
            - (poiOf(b) || 0) * 0.12;
          return sa - sb;
        });
      }

      function paintMatchPanel() {
        const grid = document.getElementById("mpGrid");
        if (!grid) return;
        const rows = panelRows.slice(0, panelShown);
        grid.innerHTML = rows.map((x, i) => {
          const pps = x.price_sqm ? Math.round(x.price_sqm) : null;
          const backendScore = typeof x.amenity_score === "number" ? x.amenity_score : null;
          const info = backendScore == null
            ? ((window.__amenityInfoFor && window.__amenityInfoFor(x, currentPref)) || null)
            : null;
          const metro = info && info.items ? info.items.filter((it) => it.key === "metro")[0] : null;
          const poiLine = backendScore != null
            ? '<div class="mp-poi">🧭 周边便利 ' + backendScore + " 分 · 按这套房坐标量</div>"
            : (info && info.score != null
              ? '<div class="mp-poi">🧭 周边便利 ' + info.score + " 分" +
                (info.level === "listing"
                  ? (metro && metro.near != null ? " · 最近地铁 " + metro.near + " 米" : " · 按这套房坐标量")
                  : " · 片区级（还没有这套房的楼下数据）") + "</div>"
              : "");
          return '<div class="mp-card" data-card="' + i + '">' +
            '<div style="display:flex;justify-content:space-between;gap:8px;">' +
            "<b>" + esc(x.community || "未命名小区") + "</b>" +
            '<span class="mp-price">' + wan(x.price_wan) + " 万</span></div>" +
            '<div class="mp-meta">套内 ' + wan(x.live_area_sqm, 1) + " ㎡ · 建面 " + wan(x.area_sqm, 1) + " ㎡" +
            (pps ? " · " + pps.toLocaleString() + " 元/㎡" : "") +
            (x.bedrooms ? " · " + x.bedrooms + " 室" : "") + "</div>" +
            '<div class="mp-meta">📍 ' + esc(x.district_name || "区位未知") +
            (x.price_delta_pct != null ? " · 比预算" + (x.price_delta_pct > 0 ? "贵 " : "便宜 ") +
              wan(Math.abs(x.price_delta_pct), 1) + "%" : "") + "</div>" +
            poiLine +
            '<button type="button" data-panel-open="' + i + '">看看这套 →</button>' +
            "</div>";
        }).join("");

        // 卡片和按钮都只做一件事：打开详情。推演按钮只在详情里出现——
        // 用户还没看过这套房，先让他相信，再问要不要拿它算。
        grid.querySelectorAll("[data-panel-open]").forEach((b) => {
          b.onclick = (ev) => {
            ev.stopPropagation();
            openListingDetail(Number(b.getAttribute("data-panel-open")));
          };
        });
        // 点卡片本身 → 定位到这套房 + 看明细（不是让它再选一次）
        grid.querySelectorAll(".mp-card").forEach((card) => {
          card.onclick = () => openListingDetail(Number(card.getAttribute("data-card")));
        });

        const more = document.getElementById("mpMore");
        if (more) {
          const left = panelRows.length - rows.length;
          more.style.display = left > 0 ? "block" : "none";
          more.textContent = left > 0 ? "看剩下的 " + left + " 套" : "";
        }
        paintHuxingMatches();
      }

      /* 🏗 新房在售户型：把 168 个楼盘 / 852 个在售户型按"你的预算和面积"筛一遍。
         为什么要它：二手房只有 35 套，用户填 96 万 85㎡ 常常"一套都没对上"，
         但其实南宁有 177 个在售楼盘、765 个户型带参考总价——这才是能回答
         "这个预算在这片能买多大"的真实数据。
         口径：新房是期房，参考总价是页面标价、不是成交价；面积是建面。 */
      function huxingMatches(p) {
        const items = (window.HousingApp && window.HousingApp.projects) || [];
        const budget = Number(p.budget_wan) || 0;
        const area = Number(p.target_area_sqm) || 0;
        if (!(budget > 0) && !(area > 0)) return [];
        const out = [];
        const seen = new Set();
        items.forEach((proj) => {
          (proj.huxing || []).forEach((h) => {
            if (!(h.total > 0) || !(h.area > 0)) return;   // 没有参考总价的没法比价
            // 同一个楼盘同面积同总价的户型会出现多次（页面重复行），只留一条
            const key = [proj.name, Math.round(h.area * 10), Math.round(h.total * 10)].join("|");
            if (seen.has(key)) return;
            let score = 0;
            if (budget > 0) {
              const dp = (h.total - budget) / budget * 100;
              if (Math.abs(dp) > 12) return;
              score += Math.abs(dp);
            }
            if (area > 0) {
              const da = (h.area - area) / area * 100;
              if (Math.abs(da) > 18) return;
              score += Math.abs(da) * 0.6;
            }
            seen.add(key);
            out.push({ proj, h, score });
          });
        });
        out.sort((a, b) => a.score - b.score);
        return out;
      }

      function paintHuxingMatches() {
        const box = document.getElementById("mpHuxing");
        if (!box) return;
        const p = currentMatchParams();
        const hits = huxingMatches(p);
        // 摘要行带上"新房户型有多少个"，否则用户在卡片下面根本不知道还有这一块
        const sub = document.getElementById("mpSub");
        if (sub) {
          const base = sub.textContent.split(" · 新房户型")[0];
          sub.textContent = hits.length ? base + " · 新房户型 " + hits.length + " 个" : base;
        }
        if (!hits.length) { box.innerHTML = ""; return; }
        const shown = hits.slice(0, 6);
        const cond = [
          p.budget_wan > 0 ? wan(p.budget_wan, 0) + " 万" : "",
          p.target_area_sqm > 0 ? wan(p.target_area_sqm, 0) + " ㎡" : "",
        ].filter(Boolean).join(" / ");
        box.innerHTML =
          '<div class="mp-hux">' +
          '<div class="mp-hux-head">🏗 新房在售户型 · ' +
          hits.length + " 个对得上" + (cond ? "（按你的 " + cond + "）" : "") + "</div>" +
          '<div class="mp-hux-sub">' +
          "期房，参考总价是页面标价（不是成交价）；面积是建面，到手要减公摊。</div>" +
          '<div class="mp-grid">' +
          shown.map((x) =>
            '<div class="mp-card">' +
            '<div class="mp-card-top">' +
            "<b>" + esc(x.proj.name) + "</b>" +
            '<span class="mp-price">' + wan(x.h.total) + " 万</span></div>" +
            '<div class="mp-meta">' + (x.h.room ? esc(x.h.room) + " · " : "") +
            "<b>" + wan(x.h.area, 1) + " ㎡</b> 建面" +
            (x.proj.property_type === "别墅" ? " · 别墅" : "") + "</div>" +
            '<div class="mp-meta">📍 ' + esc(x.proj.district || "") +
            (x.proj.block ? " · " + esc(x.proj.block) : "") +
            (p.budget_wan > 0 ? " · 比预算" + (x.h.total > p.budget_wan ? "贵 " : "便宜 ") +
              wan(Math.abs((x.h.total - p.budget_wan) / p.budget_wan * 100), 1) + "%" : "") +
            "</div></div>").join("") +
          "</div>" +
          (hits.length > shown.length
            ? '<div class="mp-more" style="cursor:default;">还有 ' + (hits.length - shown.length) +
              " 个在售——点上面的筛选可以继续收窄。</div>"
            : "") +
          "</div>";
      }

      /* ============================================================
         🏠 V8.13 房源详情：独立一页（App 的做法）
         ------------------------------------------------------------
         以前是"在匹配面板的格子里塞一张详情卡"——列表没了、地图还在旁边，
         用户根本不知道说的是哪一套。现在点进去就是新一页：
           · 地图上给这套房一个呼吸光点，其它房源点变淡（一眼知道选的是哪套）；
           · 页面独占，返回才回到列表；
           · 手机上整屏，底部固定操作条（拇指够得到）。
         ============================================================ */
      let highlightMarker = null;
      let highlightItem = null;
      // 详情页从哪来：list（房源列表）/ match（推荐匹配）/ poi（地图周边）
      // 只用来决定"返回"去哪，绝不在关闭时顺手打开别的界面（V9.8 并联电路）
      let lpOrigin = "list";
      let matchOrigin = null;

      /* ---------- V9.8 房源周边 POI（真坐标，画到地图上）
         ------------------------------------------------------------
         用户说："POI 展示不全，只有餐饮、生活、商场。"
         原因不在前端配色，在后端只问了一次 keywords="" 的周边——
         高德按距离返回最近的 25 个点，永远是餐饮/商场/生活服务。
         现在每类单独问（地铁/公交/学校/幼儿园/医院/药店/商场/超市/
         菜市场/公园/银行/餐饮），图例和芯片也按类分开。 */
      let poiLayer = null;
      let poiCircle = null;
      let poiFocusListing = null;
      let poiItemsAll = [];
      let poiKindEnabled = {};

      const POI_KINDS = [
        { key: "metro", label: "地铁", icon: "🚇", color: "#38bdf8", test: (t) => /地铁|轻轨/.test(t) },
        { key: "bus", label: "公交", icon: "🚌", color: "#60a5fa", test: (t) => /公交|巴士/.test(t) },
        { key: "school", label: "学校", icon: "🏫", color: "#fbbf24", test: (t) => /学校|小学|中学|教育/.test(t) },
        { key: "kindergarten", label: "幼儿园", icon: "🧒", color: "#fcd34d", test: (t) => /幼儿园|托儿/.test(t) },
        { key: "hospital", label: "医院", icon: "🏥", color: "#f87171", test: (t) => /医院|诊所|医疗/.test(t) },
        { key: "pharmacy", label: "药店", icon: "💊", color: "#fb7185", test: (t) => /药店|药房/.test(t) },
        { key: "mall", label: "商场", icon: "🛍️", color: "#a78bfa", test: (t) => /购物|商场|商业/.test(t) },
        { key: "supermarket", label: "超市", icon: "🛒", color: "#c084fc", test: (t) => /超市/.test(t) },
        { key: "market", label: "菜市场", icon: "🥬", color: "#4ade80", test: (t) => /菜市场|农贸/.test(t) },
        { key: "park", label: "公园", icon: "🌳", color: "#34d399", test: (t) => /公园|广场|景点|休闲|体育/.test(t) },
        { key: "bank", label: "银行", icon: "🏦", color: "#22d3ee", test: (t) => /银行|金融|信用社/.test(t) },
        { key: "food", label: "餐饮", icon: "🍜", color: "#fb923c", test: (t) => /餐饮|美食|饭店|餐厅|咖啡/.test(t) },
        { key: "life", label: "生活", icon: "🧰", color: "#94a3b8", test: (t) => /生活服务|公司|商务|维修|汽车|其他/.test(t) }
      ];

      function poiKindDef(key) {
        return POI_KINDS.find((k) => k.key === key) || null;
      }

      function poiKind(typeText) {
        const t = String(typeText || "");
        return POI_KINDS.find((k) => k.test(t)) || { key: "life", label: "生活", icon: "🧰", color: "#94a3b8" };
      }

      /* 楼盘的周边数据是提前采好、随前端一起发布的（数据/fetch_project_pois.py）。
         手机上打开详情零请求，也不用等高德配额。 */
      let projectPoiData = null;
      let projectPoiLoading = null;
      let poiKindsMeta = {};

      function loadProjectPoi() {
        if (projectPoiData) return Promise.resolve(projectPoiData);
        if (projectPoiLoading) return projectPoiLoading;
        projectPoiLoading = fetch("amenities_projects.json", { cache: "force-cache" })
          .then((r) => (r.ok ? r.json() : null))
          .then((j) => { projectPoiData = j || null; return projectPoiData; })
          .catch(() => null);
        return projectPoiLoading;
      }

      function poiMetaOf(kindKey, typeText) {
        const m = poiKindsMeta[kindKey] || {};
        const def = poiKindDef(kindKey) || poiKind(typeText);
        return {
          key: kindKey,
          label: m.label || def.label,
          icon: m.icon || def.icon || "📍",
          color: m.color || def.color
        };
      }

      function poiItemsFromProject(name) {
        const d = projectPoiData;
        if (!d || !name) return null;
        const row = (d.by_name || {})[name];
        if (!row) return null;
        const kinds = d.kinds || {};
        Object.keys(kinds).forEach((k) => { poiKindsMeta[k] = kinds[k]; });
        const out = [];
        Object.keys(row).forEach((k) => {
          if (k === "lat" || k === "lng" || k === "district") return;
          const cell = row[k];
          if (!cell || !Array.isArray(cell.items)) return;
          cell.items.forEach((it) => {
            out.push({
              name: it[0], type: it[1], kind: k,
              kind_label: (kinds[k] || {}).label || k,
              lat: it[2], lng: it[3], distance: it[4]
            });
          });
        });
        return out.length ? out : null;
      }

      function clearPoi() {
        if (poiLayer && map && map.hasLayer(poiLayer)) {
          try { map.removeLayer(poiLayer); } catch (_) { }
        }
        poiLayer = null;
        const box = document.getElementById("lpPoiLive");
        if (box) box.innerHTML = "";
      }

      function drawPoi(items, x) {
        if (!map || !items || !items.length) return;
        if (poiLayer && map.hasLayer(poiLayer)) map.removeLayer(poiLayer);
        poiLayer = L.layerGroup();
        items.forEach((p) => {
          if (!isFinite(Number(p.lat)) || !isFinite(Number(p.lng))) return;
          const k = p.kind ? poiMetaOf(p.kind, p.type) : poiKind(p.type);
          if (poiKindEnabled[k.key] === false) return;
          // 坐标是 WGS-84（后端/预采文件都已换算好），画之前按当前底图转
          const m = L.circleMarker(mapLL(Number(p.lat), Number(p.lng)), {
            radius: 6, color: "#0b1220", weight: 1.5,
            fillColor: k.color, fillOpacity: 0.92
          });
          m.bindTooltip((k.icon ? k.icon + " " : "") + esc(p.name || k.label) +
            (p.distance != null ? " · " + p.distance + " 米" : ""), {
              direction: "top", className: "poi-tip"
            });
          m.addTo(poiLayer);
        });
        poiLayer.addTo(map);
      }

      function poiCountsOf(items) {
        const counts = {};
        (items || []).forEach((p) => {
          const k = p.kind ? poiMetaOf(p.kind, p.type) : poiKind(p.type);
          counts[k.key] = counts[k.key] || { label: k.label, icon: k.icon, color: k.color, n: 0, near: null };
          counts[k.key].n += 1;
          const d = Number(p.distance);
          if (isFinite(d) && d > 0 && (counts[k.key].near == null || d < counts[k.key].near)) counts[k.key].near = d;
        });
        return counts;
      }

      function renderPoiSummary(items, x, source) {
        const box = document.getElementById("lpPoiLive");
        if (!box) return;
        if (!items || !items.length) {
          box.innerHTML = '<div class="lp-note">这一带没有取到 POI 明细；地图上只保留房源位置。</div>';
          return;
        }
        const counts = poiCountsOf(items);
        const chips = Object.values(counts).map((c) =>
          '<span class="poi-chip"><i style="background:' + c.color + '"></i>' +
          (c.icon || "") + " " + c.label + " " + c.n +
          (c.near != null ? " · 最近 " + c.near + " 米" : "") + "</span>").join("");
        const srcNote = source === "static"
          ? "这批周边是随 App 一起打包的预采数据（高德 place/around，直线距离），打开即看，不联网。"
          : "这批周边来自本地 POI 库（高德历史采集，2026-12），直线距离，不联网、不耗配额。";
        box.innerHTML =
          '<div class="lp-sec">周边设施 <span class="poi-hint">' + items.length + " 个点 · " + Object.keys(counts).length + " 类</span></div>" +
          '<div class="poi-chips">' + chips + "</div>" +
          '<div class="lp-note">' + srcNote + "点一下地图上的圆点看名字和距离。</div>";
      }

      // 缩放阈值：缩到市级以上（z<13）时不画周边点、收起分类条，
      // 否则"全国的图钉都堆在屏幕上"且关不掉。
      function syncPoiZoom() {
        if (!map) return;
        if (!document.body.classList.contains("poi-focus")) return;
        const z = map.getZoom();
        if (z < 13) {
          if (poiLayer && map.hasLayer(poiLayer)) map.removeLayer(poiLayer);
          const pf = document.getElementById("poiFilter");
          if (pf) pf.remove();
        } else if (poiItemsAll.length) {
          drawPoi(poiItemsAll, poiFocusListing || {});
          renderPoiFilterBar();
        }
      }
      window.__syncPoiZoom = syncPoiZoom;

      function renderPoiFilterBar() {
        // 分类芯片是"地图周边"视图的一部分：不在那个视图时，一个都不许出现。
        // （以前详情页里也会画出来，结果它浮在详情页/匹配面板上面，把价格压住了）
        if (!document.body.classList.contains("poi-focus")) {
          const stale = document.getElementById("poiFilter");
          if (stale) stale.remove();
          return;
        }
        let bar = document.getElementById("poiFilter");
        if (!bar) {
          bar = document.createElement("div");
          bar.id = "poiFilter";
          bar.className = "poi-filter";
          document.body.appendChild(bar);
        }
        const counts = poiCountsOf(poiItemsAll);
        const chips = Object.keys(counts).map((key) => {
          const c = counts[key];
          const on = poiKindEnabled[key] !== false;
          return '<button type="button" class="poi-chip-btn' + (on ? " on" : "") + '" data-poi-kind="' + key + '">' +
            '<i style="background:' + c.color + '"></i>' + (c.icon || "") + " " + c.label + " " + c.n + "</button>";
        }).join("");
        bar.innerHTML = '<button type="button" class="poi-chip-btn poi-exit" data-poi-kind="__exit">✕ 退出周边</button>' +
          '<button type="button" class="poi-chip-btn all on" data-poi-kind="__all">全部</button>' + chips;
        bar.querySelectorAll("[data-poi-kind]").forEach((b) => {
          b.onclick = function () {
            const key = b.getAttribute("data-poi-kind");
            if (key === "__exit") { clearPoiAll(); return; }
            if (key === "__all") {
              const anyOff = Object.keys(counts).some((k) => poiKindEnabled[k] === false);
              Object.keys(counts).forEach((k) => { poiKindEnabled[k] = anyOff ? true : false; });
            } else {
              poiKindEnabled[key] = poiKindEnabled[key] === false;
            }
            drawPoi(poiItemsAll, poiFocusListing || {});
            renderPoiFilterBar();
          };
        });
      }

      async function fetchPoiLive(host, x) {
        try {
          const res = await fetch(host + "/api/poi/around?lat=" + Number(x.lat) + "&lng=" + Number(x.lng) +
            "&radius=1500&per_kind=6", {
            signal: (window.AbortSignal && AbortSignal.timeout) ? AbortSignal.timeout(20000) : undefined
          });
          const json = await res.json();
          if (!json || !json.ok) return null;
          if (json.kinds) Object.keys(json.kinds).forEach((k) => { poiKindsMeta[k] = json.kinds[k]; });
          return (json.items || []).map((it) => ({
            name: it.name, type: it.type, lat: it.lat, lng: it.lng,
            distance: it.distance, kind: it.kind, kind_label: it.kind_label
          }));
        } catch (_) { return null; }
      }

      async function loadPoiFor(x) {
        const box = document.getElementById("lpPoiLive");
        if (box) box.innerHTML = '<div class="lp-note">正在取周边 POI…</div>';
        const ha = window.HousingApp || {};
        const host = ha.apiHost || "";
        if (!isFinite(Number(x.lat)) || !isFinite(Number(x.lng)) || !Number(x.lat) || !Number(x.lng)) {
          if (box) box.innerHTML = '<div class="lp-note">这套房只有区位坐标，不画假点；周边数据请看上面按区中心量的结果。</div>';
          return;
        }
        // 1) 在售楼盘：静态预采（0 请求，手机 4G 下也不用等）
        await loadProjectPoi();
        const name = x.project_name || x._project || (x._huxing ? x.community : "");
        let items = poiItemsFromProject(name);
        let source = "static";
        // 2) 二手房 / 静态里没有的：在线查（后端已按 12 类分开问）
        if (!items) {
          source = "live";
          items = await fetchPoiLive(host, x);
        }
        if (!items || !items.length) {
          if (box) box.innerHTML = '<div class="lp-note">本地 POI 库在这一带没有记录。不调用高德（额度为零），也不拿区均值的空白冒充结论。</div>';
          return;
        }
        poiItemsAll = items;
        poiKindEnabled = {};
        items.forEach((p) => { poiKindEnabled[p.kind || poiKind(p.type).key] = true; });
        renderPoiSummary(items, x, source);
        drawPoi(items, x);
        // 分类芯片只在"地图看周边"时才画；这里不画，等用户真的点「在地图上查看周边设施」
      }

      async function loadCommuteFor(x) {
        const box = document.getElementById("lpRoute");
        if (!box) return;
        const ha = window.HousingApp || {};
        const city = ha.currentCity || null;
        if (!city || !isFinite(Number(x.lat)) || !isFinite(Number(x.lng)) || !Number(x.lat)) return;
        const host = ha.apiHost || "";
        box.innerHTML = '<div class="lp-note">正在算到市中心的通勤…</div>';
        try {
          const res = await fetch(host + "/api/commute?from_lat=" + Number(x.lat) + "&from_lng=" + Number(x.lng) +
            "&to_lat=" + Number(city.lat) + "&to_lng=" + Number(city.lng), {
            signal: (window.AbortSignal && AbortSignal.timeout) ? AbortSignal.timeout(12000) : undefined
          });
          const json = await res.json();
          if (!json || !json.ok) {
            box.innerHTML = '<div class="lp-note">路网通勤暂时取不到（' + esc((json && json.message) || "后端未升级") + "）。</div>";
            return;
          }
          const km = (Number(json.distance_m) / 1000).toFixed(1);
          const min = Math.max(1, Math.round(Number(json.duration_s) / 60));
          const peak = Math.max(1, Math.round(min * 1.45));
          box.innerHTML = '<div class="lp-route">约 ' + km + " 公里 · 现在 " + min + " 分钟" +
            (json.traffic_lights ? " · " + json.traffic_lights + " 个红绿灯" : "") + "</div>" +
            '<div class="lp-note">早高峰约 ' + peak + " 分钟（按 ×1.45 估算，不是实测）。耗时来自高德驾车路径规划，" +
            "按当前实时路况算。</div>";
        } catch (_) {
          box.innerHTML = '<div class="lp-note">路网通勤暂时取不到。</div>';
        }
      }

      function removePoiCircle() {
        if (poiCircle && map && map.hasLayer && map.hasLayer(poiCircle)) {
          try { map.removeLayer(poiCircle); } catch (_) { }
        }
        poiCircle = null;
      }

      /* 从"户型详情"点去看周边时，记住是哪套户型：返回要回户型页，而不是楼盘页 */
      let poiFocusUnit = null;

      function showPoiBackBar() {
        let bar = document.getElementById("poiBackBar");
        if (!bar) {
          bar = document.createElement("button");
          bar.type = "button";
          bar.id = "poiBackBar";
          bar.className = "poi-back-bar";
          document.body.appendChild(bar);
        }
        const x = poiFocusListing;
        bar.textContent = poiFocusUnit ? "← 返回这套户型" : "← 返回房源详情";
        if (x && x.community) bar.title = x.community;
        bar.onclick = function () {
          const unit = poiFocusUnit;
          poiFocusUnit = null;
          hidePoiChrome();
          if (unit) {
            hidePoiChrome();
            openListingDetailByData(unitToListing(unit.project, unit.unit), "list");
            openUnitPage(unit.project, unit.unit);
            return;
          }
          if (x) openListingDetailByData(x, "poi");
          else setTab("map");
        };
      }

      /** V9.8：从详情跳到地图看周边。
          这是一次"换视图"：匹配面板、详情页、设置全部关掉，只留地图 + 周边图层。
          以前这里会顺手把匹配面板 .on 加回来（closeListingPage 的旧逻辑），
          结果整块匹配列表盖在地图上——用户说的"叠在一起"就是它。 */
      function focusPoiOnMap(x, opts) {
        poiFocusUnit = (opts && opts.unit) || null;
        poiFocusListing = x;
        setTab("map", { keepPoi: true });   // 关匹配/详情，保留已取到的 POI 数据
        closeMatchOverlay();                // 双保险：并联电路里不许有两路同时通电
        document.body.classList.add("poi-focus");
        if (!map) return;
        if (poiItemsAll.length) {
          drawPoi(poiItemsAll, x);
          renderPoiFilterBar();
        }
        showPoiBackBar();
        if (map && !window.__poiZoomBound) {
          window.__poiZoomBound = true;
          map.on("zoomend", syncPoiZoom);
        }
        const lat = Number(x.lat), lng = Number(x.lng);
        if (isFinite(lat) && isFinite(lng) && lat && lng) {
          // 面板刚从隐藏变可见，地图尺寸还是旧的：先量一次再飞，否则只见一条窄带
          try { map.invalidateSize(); } catch (_) { }
          map.flyTo(mapLL(lat, lng), 14, { duration: 0.9 });
          drawPoiCircle(x);
        }
      }

      function drawPoiCircle(x) {
        if (!map || !x) return;
        removePoiCircle();
        const lat = Number(x.lat), lng = Number(x.lng);
        if (!isFinite(lat) || !isFinite(lng) || !lat || !lng) return;
        poiCircle = L.circle(mapLL(lat, lng), {
          radius: 1500, color: getComputedStyle(document.documentElement).getPropertyValue("--theme-accent").trim() || "#38bdf8",
          weight: 2, opacity: 0.9, fillColor: "#38bdf8", fillOpacity: 0.08
        }).addTo(map);
      }

      // 切底图 = 换坐标系：周边点、房源光点、1.5 公里圆都要按新坐标系重画
      window.__redrawPoiForBasemap = function () {
        if (!map) return;
        if (poiItemsAll.length) drawPoi(poiItemsAll, poiFocusListing || {});
        if (document.body.classList.contains("poi-focus") && poiFocusListing) drawPoiCircle(poiFocusListing);
      };
      window.__redrawHighlightForBasemap = function () {
        if (highlightItem && map) highlightListing(highlightItem);
      };

      function highlightListing(x) {
        clearHighlight(false);
        if (!map) return;
        // 没有坐标的房源（只到区的 4 套）不画呼吸点：硬画会落到 (undefined, undefined)
        if (!isFinite(Number(x.lat)) || !isFinite(Number(x.lng)) || !Number(x.lat) || !Number(x.lng)) return;
        highlightItem = x;
        highlightMarker = L.marker(mapLL(x.lat, x.lng), {
          zIndexOffset: 1200,
          icon: L.divIcon({
            className: "", html: '<div class="pin-pulse"></div>',
            iconSize: [18, 18], iconAnchor: [9, 9],
          }),
        }).addTo(map);
        // 其它房源点变淡：不然旁边一堆点，看不出选的是哪一套
        if (listingsLayer) {
          try { listingsLayer.eachLayer((l) => l.setOpacity && l.setOpacity(0.18)); } catch (_) { }
        }
      }

      function clearHighlight(restore) {
        if (highlightMarker && map) {
          try { map.removeLayer(highlightMarker); } catch (_) { }
        }
        highlightMarker = null;
        highlightItem = null;
        if (restore !== false && listingsLayer) {
          try { listingsLayer.eachLayer((l) => l.setOpacity && l.setOpacity(1)); } catch (_) { }
        }
      }

      /* ---------- V9.2 收藏 / 浏览历史 / 分享（都存在本机，不上传） ---------- */
      const LS_FAV = "jw_favs";
      const LS_HIS = "jw_history";

      function readList(key) {
        try { const v = JSON.parse(localStorage.getItem(key) || "[]"); return Array.isArray(v) ? v : []; }
        catch (_) { return []; }
      }

      function writeList(key, arr) {
        try { localStorage.setItem(key, JSON.stringify((arr || []).slice(0, 60))); } catch (_) { }
      }

      function listingKey(x) {
        return [x.city_code || "", x.community || x.title || "", x.price_wan || 0, x.area_sqm || 0].join("|");
      }

      function slimListing(x) {
        return {
          id: x.id || x.listing_id || null,
          key: listingKey(x),
          community: x.community || x.title || "未命名小区",
          price_wan: x.price_wan,
          area_sqm: x.area_sqm,
          live_area_sqm: x.live_area_sqm,
          price_sqm: x.price_sqm,
          bedrooms: x.bedrooms,
          district_name: x.district_name || "",
          block: x.block || "",
          source: x.source || "",
          house_type: x.house_type || "used",
          geo_level: x.geo_level,
          geo_approximate: !!x.geo_approximate,
          lat: x.lat, lng: x.lng,
          at: Date.now()
        };
      }

      function isFav(x) {
        const k = listingKey(x);
        return readList(LS_FAV).some((it) => it.key === k);
      }

      function toggleFav(x) {
        const k = listingKey(x);
        const list = readList(LS_FAV);
        const i = list.findIndex((it) => it.key === k);
        const ref = x.id || x.listing_id || k;
        const payload = {
          lid: x.id || x.listing_id || null,
          title: x.community || x.title || "房源",
          price_wan: x.price_wan,
          area: x.live_area_sqm || x.area_sqm,
          district: x.district_name || "",
          house_type: x.house_type || "used"
        };
        if (i >= 0) {
          list.splice(i, 1);
          writeList(LS_FAV, list);
          if (window.JWMe && window.JWMe.unrecord) window.JWMe.unrecord("fav", ref);
          return false;
        }
        list.unshift(slimListing(x));
        writeList(LS_FAV, list);
        if (window.JWMe && window.JWMe.record) window.JWMe.record("fav", ref, payload);
        return true;
      }

      function pushHistory(x) {
        const list = readList(LS_HIS).filter((it) => it.key !== listingKey(x));
        list.unshift(slimListing(x));
        writeList(LS_HIS, list);
        if (window.JWMe && window.JWMe.record) {
          window.JWMe.record("view", x.id || x.listing_id || listingKey(x), {
            lid: x.id || x.listing_id || null,
            title: x.community || x.title || "房源",
            price_wan: x.price_wan,
            area: x.live_area_sqm || x.area_sqm,
            district: x.district_name || "",
            house_type: x.house_type || "used"
          });
        }
      }

      function shareLink(x) {
        const id = x && (x.id || x.listing_id);
        if (!id) return "";
        return location.origin + location.pathname + "?listing=" + encodeURIComponent(id);
      }

      function shareListing(x) {
        const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
          ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
        const link = shareLink(x);
        const head = (x.community || "这套房") + " · " + wan(x.price_wan) + " 万 · " +
          wan(x.live_area_sqm || x.area_sqm, 0) + "㎡" + (x.district_name ? " · " + x.district_name : "");
        const text = head + (link ? "\n" + link : "");
        const done = (m) => { try { window.showToast ? window.showToast(m) : (window.HousingApp && window.HousingApp.toast && window.HousingApp.toast(m)); } catch (_) { } };
        const ui = window.JWUI;
        if (!ui) {
          try { navigator.clipboard.writeText(text).then(() => done("已复制")).catch(() => done(text)); } catch (_) { done(text); }
          return;
        }
        ui.show("<h3>分享这套房</h3>" +
          '<div class="chat-lcard static"><b>' + esc(x.community || "房源") + "</b>" +
          '<span class="chat-lcard-price">' + esc(wan(x.price_wan)) + " 万 · " +
          esc(wan(x.live_area_sqm || x.area_sqm, 0)) + "㎡" + (x.district_name ? " · " + esc(x.district_name) : "") + "</span></div>" +
          '<div class="msg-menu">' +
          (link ? '<button type="button" class="msg-menu-item" id="shCopy"><i>🔗</i><b>复制链接</b><span>发给微信 / QQ，对方点开就能看这套房</span></button>' : "") +
          '<button type="button" class="msg-menu-item" id="shChat"><i>💬</i><b>发给聊天</b><span>直接发到经纬置业的对话里</span></button>' +
          '<button type="button" class="msg-menu-item" id="shSys"><i>↗</i><b>系统分享</b><span>用手机自带的分享面板</span></button>' +
          "</div>");
        const copyBtn = document.getElementById("shCopy");
        if (copyBtn) copyBtn.onclick = function () {
          try {
            navigator.clipboard.writeText(text).then(function () { ui.close(); done("链接已复制"); })
              .catch(function () { done(text); });
          } catch (_) { done(text); }
        };
        const chatBtn = document.getElementById("shChat");
        if (chatBtn) chatBtn.onclick = function () {
          ui.close();
          if (window.JWMsg && window.JWMsg.shareListing) window.JWMsg.shareListing(x);
          else done("消息模块还没加载");
        };
        const sysBtn = document.getElementById("shSys");
        if (sysBtn) sysBtn.onclick = function () {
          ui.close();
          try {
            if (navigator.share) {
              navigator.share({ title: "经纬置业", text: head, url: link || undefined }).catch(() => { });
              return;
            }
          } catch (_) { }
          done(text);
        };
      }

      function quickPayHtml(x) {
        const price = Number(x.price_wan) || 0;
        if (!price) return "";
        let rate = 3.9;
        try {
          const el = document.getElementById("loanRatePct");
          if (el && Number(el.value) > 0) rate = Number(el.value);
        } catch (_) { }
        const down = price * 0.3;
        const loanYuan = price * 0.7 * 10000;
        let m30 = 0, m20 = 0;
        try {
          const r30 = calcMonthlyMortgage(loanYuan, rate, 30, "equal_principal_interest");
          const r20 = calcMonthlyMortgage(loanYuan, rate, 20, "equal_principal_interest");
          m30 = r30 && r30.monthly;
          m20 = r20 && r20.monthly;
        } catch (_) { }
        const cell = (v, unit, label) => '<div class="q"><b>' + v + unit + '</b><span>' + label + "</span></div>";
        return '<div class="lp-quick">' +
          cell(wan(down), " 万", "首付 3 成") +
          cell(m30 ? Math.round(m30).toLocaleString() : "—", " 元", "商贷 30 年月供") +
          cell(m20 ? Math.round(m20).toLocaleString() : "—", " 元", "商贷 20 年月供") +
          "</div>";
      }

      function huxingToData(item) {
        const proj = item.proj || {};
        const h = item.h || {};
        const area = Number(h.area) || 0;
        return {
          city_code: proj.city_code,
          community: proj.name || "未命名楼盘",
          price_wan: Number(h.total) || 0,
          area_sqm: area,
          live_area_sqm: Math.round(area * 0.78 * 10) / 10,
          price_sqm: area > 0 ? (Number(h.total) || 0) * 10000 / area : 0,
          bedrooms: h.room || "",
          district_name: proj.district || "",
          block: proj.block || "",
          property_type: proj.property_type || "",
          source: "新房 · 参考价",
          house_type: "new",
          lat: proj.lat, lng: proj.lng,
          geo_level: "exact", geo_approximate: false,
          _huxing: true
        };
      }

      function openListingCard(x) {
        if (!x) return;
        setArc(false);
        openListingDetailByData(x);
      }
      window.__openListingCard = openListingCard;   // 验收用：直接喂一个房源对象

      function openListingDetail(i) {
        openListingDetailByData(panelRows[i], "match");
      }

      /* V9.3：房源详情改成"吃一个房源对象"，匹配结果 / 二手房列表 / 新房户型都能进 */
      /* ---------- V9.4 房源对比（最多两套，只在本机） ---------- */
      const LS_CMP = "jw_compare";

      function compareList() { return readList(LS_CMP); }

      function compareKey(x) { return listingKey(x); }

      function toggleCompare(x) {
        const list = compareList();
        const k = compareKey(x);
        const i = list.findIndex((it) => it.key === k);
        if (i >= 0) {
          list.splice(i, 1);
          writeList(LS_CMP, list);
          if (window.HousingApp && window.HousingApp.toast) window.HousingApp.toast("已移出对比");
          return list;
        }
        if (list.length >= 2) list.shift();
        list.push(slimListing(x));
        writeList(LS_CMP, list);
        if (window.HousingApp && window.HousingApp.toast) {
          window.HousingApp.toast(list.length === 2 ? "已选两套，正在对比" : "已加入对比，再选一套");
        }
        if (list.length === 2) showCompare();
        return list;
      }

      function monthlyOf(x, years) {
        const price = Number(x.price_wan) || 0;
        if (!price) return 0;
        let rate = 3.9;
        try {
          const el = document.getElementById("loanRatePct");
          if (el && Number(el.value) > 0) rate = Number(el.value);
        } catch (_) { }
        try {
          const r = calcMonthlyMortgage(price * 0.7 * 10000, rate, years, "equal_principal_interest");
          return r && r.monthly ? Math.round(r.monthly) : 0;
        } catch (_) { return 0; }
      }

      function showCompare() {
        const list = compareList();
        if (list.length < 2) {
          showJwModal("<h3>房源对比</h3><p class=\"m-sub\">再选一套就能对比。</p>");
          return;
        }
        const [a, b] = list;
        const row = (label, va, vb) =>
          '<div class="cmp-row"><span>' + label + "</span><b>" + va + "</b><b>" + vb + "</b></div>";
        showJwModal(
          "<h3>两套房对比</h3>" +
          '<div class="cmp-head"><span></span><b>' + esc(a.community) + "</b><b>" + esc(b.community) + "</b></div>" +
          row("总价", wan(a.price_wan) + " 万", wan(b.price_wan) + " 万") +
          row("单价", Math.round(a.price_sqm || 0).toLocaleString() + " 元/㎡", Math.round(b.price_sqm || 0).toLocaleString() + " 元/㎡") +
          row("建面", wan(a.area_sqm, 1) + " ㎡", wan(b.area_sqm, 1) + " ㎡") +
          row("套内", wan(a.live_area_sqm, 1) + " ㎡", wan(b.live_area_sqm, 1) + " ㎡") +
          row("户型", esc(a.bedrooms || "—"), esc(b.bedrooms || "—")) +
          row("区位", esc(a.district_name || "—"), esc(b.district_name || "—")) +
          row("首付 3 成", wan((a.price_wan || 0) * 0.3) + " 万", wan((b.price_wan || 0) * 0.3) + " 万") +
          row("月供 30 年", monthlyOf(a, 30).toLocaleString() + " 元", monthlyOf(b, 30).toLocaleString() + " 元") +
          '<div class="m-actions" style="margin-top:14px;"><button type="button" class="m-btn" id="cmpClear">清空对比</button></div>'
        );
        const c = document.getElementById("cmpClear");
        if (c) c.onclick = () => {
          writeList(LS_CMP, []);
          if (window.JWUI) window.JWUI.close();
        };
      }

      /* 套内面积：有实测用实测；没有就按公摊率估一个，并写明"约" */
      function liveAreaText(x) {
        const live = Number(x && x.live_area_sqm) || 0;
        if (live > 0) return wan(live, 1) + " ㎡";
        const built = Number(x && x.area_sqm) || 0;
        if (!built) return "—";
        // 二手房默认公摊 15%、新房 22%（和引擎一致）；只有类型不明时才读输入框
        let share;
        if (x && x.house_type === "new") share = 22;
        else if (x && x.house_type === "used") share = 15;
        else {
          share = Number((document.getElementById("publicSharePct") || {}).value);
          if (!(share >= 0 && share <= 45)) share = 15;
        }
        return "约 " + wan(built * (1 - share / 100), 1) + " ㎡";
      }

      function openListingDetailByData(x, origin) {
        if (!x) return;
        // 记下"从哪来"，只为了返回按钮知道该回哪；关闭时绝不再打开别的界面
        if (origin) lpOrigin = origin;
        else if (document.getElementById("matchOverlay") && document.getElementById("matchOverlay").classList.contains("on")) lpOrigin = "match";
        else if (document.body.classList.contains("poi-focus")) lpOrigin = "poi";
        else lpOrigin = "list";
        closeOtherViews("detail", { keepPoiData: lpOrigin === "poi" });

        // 📍 只有"精确坐标"才飞过去；区中心近似的房源飞过去等于骗人
        const exact = !x.geo_approximate && x.geo_level && x.geo_level !== "district";
        if (exact && x.lat && x.lng && window.HousingApp && window.HousingApp.map) {
          const m = window.HousingApp.map;
          try {
            m.flyTo(mapLL(x.lat, x.lng), 16, { duration: 0.9 });
            // 桌面端详情页占右边 62%，把选中的点挪到"可见那半边"的中间
            const drawer = window.innerWidth > 760 ? Math.min(760, window.innerWidth * 0.62) : 0;
            if (drawer) {
              setTimeout(() => { try { m.panBy([Math.round(drawer / 2), 0], { animate: true, duration: .4 }); } catch (_) { } }, 1000);
            }
          } catch (_) { }
        }
        highlightListing(x);

        pushHistory(x);

        const pref = currentPref;
        const info = window.__amenityInfoFor ? window.__amenityInfoFor(x, pref) : null;
        // V12.1：片区级数据是"以区中心为圆心"量的，和这套房无关；有了房源级
        // （本地 POI 库）就不再显示它，免得同一屏出现两套互相矛盾的距离。
        const infoUse = info && info.level === "listing" ? info : null;
        const pps = x.price_sqm ? Math.round(x.price_sqm) : null;

        const poiRows = infoUse ? (infoUse.items || []).map((it) =>
          '<div class="d-item">' + (it.kind === "negative" ? "🔇 " : "") + it.label + "：" +
          (it.near == null ? '<span>这个范围内没有</span>' :
            "最近 <span>" + it.near + " 米</span>" + (it.n != null ? " · 周边共 " + it.n + " 处" : "")) +
          "</div>").join("") : "";

        const poiSource = infoUse
          ? "周边距离以这套房的坐标为圆心，按各类设施的搜索范围（2~3 公里）量的直线距离；不是步行时间。"
          : "";

        const promoTop = detailPromoHtml(x, "top");
        const promoBottom = detailPromoHtml(x, "bottom");
        const unitCells = [
          ["楼层", x.floor_info || x.floor],
          ["总楼层", x.total_floors],
          ["朝向", x.orientation],
          ["建成", x.built_year],
          ["电梯", x.elevator],
          ["房号", x.unit_no],
          ["装修", x.decoration === "rough" ? "毛坯" : (x.decoration === "finished" ? "已装修" : x.decoration)],
          ["挂牌", x.listed_at],
        ].filter(([, v]) => v != null && v !== "");

        const title = document.getElementById("lpTitle");
        if (title) title.textContent = (x.community || "未命名小区") + " · " + wan(x.price_wan) + " 万";

        const body = document.getElementById("lpBody");
        if (!body) return;
        body.innerHTML =
          promoTop +
          '<div class="lp-price"><b>' + wan(x.price_wan) + " 万</b>" +
          '<span>' + (pps ? pps.toLocaleString() + " 元/㎡" : "单价未填") + " · " +
          (exact ? "精确到小区" : "只到区（区位中心近似）") + "</span></div>" +
          '<div class="lp-facts">' +
          '<div><div class="k">建面</div><div class="v">' + wan(x.area_sqm, 1) + " ㎡</div></div>" +
          '<div><div class="k">套内</div><div class="v">' + liveAreaText(x) + "</div></div>" +
          '<div><div class="k">户型</div><div class="v">' +
          (x.bedrooms ? (/室/.test(String(x.bedrooms)) ? x.bedrooms : x.bedrooms + " 室") : "—") + "</div></div>" +
          '<div><div class="k">区位</div><div class="v">' + esc(x.district_name || "—") + "</div></div>" +
          '<div><div class="k">便利分</div><div class="v" id="lpAmenity">' + (infoUse && infoUse.score != null ? infoUse.score + " 分" : "—") + "</div></div>" +
          (x.property_type ? '<div><div class="k">类型</div><div class="v">' + esc(x.property_type) + "</div></div>" : "") +
          (x.block ? '<div><div class="k">板块</div><div class="v">' + esc(x.block) + "</div></div>" : "") +
          (x.open_date ? '<div><div class="k">开盘</div><div class="v">' + esc(x.open_date) + "</div></div>" : "") +
          (x.developer ? '<div><div class="k">开发商</div><div class="v">' + esc(x.developer) + "</div></div>" : "") +
          (Number(x.property_fee) > 0 ? '<div><div class="k">物业费</div><div class="v">' + wan(x.property_fee, 1) + " 元/㎡·月</div></div>" : "") +
          unitCells.map(([k, v]) => '<div><div class="k">' + k + '</div><div class="v">' + esc(v) + "</div></div>").join("") +
          "</div>" +
          '<div id="lpPhotos"></div>' +
          '<div id="lpAgent"></div>' +
          '<div id="lpDesc"></div>' +
          (() => {
            const p = x._project;
            if (!p) return "";
            const units = (p.huxing || []).filter((h) => Number(h.area) > 0);
            const priced = units.filter((h) => Number(h.total) > 0).length;
            const head = '<div class="lp-sec">在售户型 <span class="poi-hint">' +
              (units.length
                ? (priced
                  ? units.length + " 个建面/参考总价"
                  : units.length + " 个建面（这个盘没公布逐户型参考价）")
                : "只有面积区间") + "</span></div>";
            if (!units.length) {
              return head + '<div class="lp-note">这个盘只有建面 ' + (areaLabel(p) || "—") +
                "，没有逐户型的参考总价；参考总价 " + totalLabel(p) + "。</div>";
            }
            const rows = units.slice(0, 12).map((h, i) =>
              '<button type="button" class="lp-unit" data-unit="' + i + '">' +
              (h.plan && window.JWAssets && window.JWAssets.plan
                ? '<img class="lp-unit-plan" loading="lazy" src="' + window.JWAssets.plan(h.plan) +
                  '" alt="户型图" onerror="this.remove()">'
                : "") +
              "<b>" + esc(h.room || "户型") + "</b>" +
              "<span>建面 " + wan(h.area, 1) + " ㎡ · 套内约 " + wan(h.area * 0.78, 0) + " ㎡</span>" +
              "<em>" + (Number(h.total) > 0 ? wan(h.total) + " 万" : "暂无参考价") + "</em>" +
              "</button>").join("");
            return head + '<div class="lp-units">' + rows + "</div>" +
              '<div class="lp-note">参考总价是页面标价，不是成交价；点一个户型会把「总价 + 套内面积」填进推演参数。</div>';
          })() +
          quickPayHtml(x) +
          (poiRows ? '<div class="lp-sec">周边（直线距离）</div><div class="lp-poi">' + poiRows + "</div>" : "") +
          '<div id="lpPoiLive"></div>' +
          '<button type="button" class="lp-poi-map" id="lpPoiMap">在地图上查看周边设施 →</button>' +
          (x._huxing ? "" : '<div class="lp-sec">通勤（到市中心）</div><div id="lpRoute"></div>') +
          '<div class="lp-note">' + poiSource + "</div>" +
          (x._huxing
            ? '<div class="lp-note">这是新房在售户型：参考总价是页面标价，不是成交价；面积是建面，套内按 22% 公摊估算。</div>'
            : (unitCells.length ? "" :
              '<div class="lp-note">这套房只有楼盘级信息（小区、总价、面积），没有「哪层哪套」：楼层、朝向、建成年代还不清楚。</div>')) +
          '<div class="lp-note">位置精度：' + (exact ? "精确到小区" : "只到区（区位中心近似，不是楼栋）") + "。价格是挂牌价，不是成交价。</div>" +
          promoBottom +
          '<div class="lp-end-gap" aria-hidden="true"></div>';

        const fav = isFav(x);
        const foot = document.getElementById("lpFoot");
        if (foot) {
          foot.innerHTML =
            '<div class="lp-actions">' +
            '<button type="button" class="lp-btn fav' + (fav ? " on" : "") + '" id="lpFav2">' +
            (fav ? "★ 已收藏" : "☆ 收藏") + "</button>" +
            '<button type="button" class="lp-btn" id="lpShare2">↗ 分享</button>' +
            '<button type="button" class="lp-btn" id="lpCompare2">⚖ 对比</button>' +
            "</div>" +
            '<span id="lpContactSlot"></span>' +
            '<button type="button" class="lp-link-use" id="lpUse2">用这套去推演 →</button>';
          const f = document.getElementById("lpFav2");
          if (f) f.onclick = () => {
            const on = toggleFav(x);
            f.classList.toggle("on", on);
            f.textContent = on ? "★ 已收藏" : "☆ 收藏";
            if (window.HousingApp && window.HousingApp.toast) {
              window.HousingApp.toast(on ? "已收藏，可在「我的」里找到" : "已取消收藏");
            }
          };
          const sh = document.getElementById("lpShare2");
          if (sh) sh.onclick = () => shareListing(x);
          const cp = document.getElementById("lpCompare2");
          if (cp) cp.onclick = () => toggleCompare(x);
          const u = document.getElementById("lpUse2");
          if (u) u.onclick = () => {
            closeListingPage();
            closeMatchOverlay();
            matchOrigin = null;
            useMatchRowById(x);
          };
        }

        const page = document.getElementById("listingPage");
        if (page) page.classList.add("on");
        document.body.classList.add("listing-open");
        const backBtn = document.getElementById("lpBack");
        if (backBtn) {
          backBtn.textContent = lpOrigin === "match" ? "← 返回匹配"
            : lpOrigin === "poi" ? "← 返回地图周边" : "← 返回列表";
        }
        loadPoiFor(x);
        loadCommuteFor(x);
        hydrateServerDetail(x);
        paintProjectGallery(x);
        document.querySelectorAll("[data-promo-detail]").forEach(function (b) {
          b.onclick = function () {
            var use = document.getElementById("lpUse2");
            if (use) use.click();
            else { closeListingPage(); setTab("sim"); setScreen("params"); }
          };
        });
        const pm = document.getElementById("lpPoiMap");
        if (pm) pm.onclick = function () { focusPoiOnMap(x); };
        // 在售户型：点一个进"户型详情"先看信息；推演按钮在户型页最底部（V9.9）
        body.querySelectorAll("[data-unit]").forEach((b) => {
          b.onclick = function () {
            const p = x._project;
            if (!p) return;
            const units = (p.huxing || []).filter((h) => Number(h.area) > 0);
            const h = units[Number(b.getAttribute("data-unit"))];
            if (!h) return;
            openUnitPage(p, h);
          };
        });
      }

      /* ---------- V12 服务端详情：实拍照片 / 经纪人 / 预采周边 ----------
         为什么异步补：列表接口不带大字段（照片 base64、说明），详情才取；
         取不到就如实写"没取到"，不拿占位图糊弄。 */
      function openPhotoViewer(photos, index) {
        if (!photos || !photos.length) return;
        let box = document.getElementById("jwPhotoView");
        if (!box) {
          box = document.createElement("div");
          box.id = "jwPhotoView";
          box.className = "photo-view";
          box.innerHTML = '<div class="pv-head"><span id="pvCount"></span>' +
            '<button type="button" class="pv-close" id="pvClose">✕</button></div>' +
            '<div class="pv-stage"><img id="pvImg" alt="房源实拍"></div>' +
            '<div class="pv-nav"><button type="button" id="pvPrev">‹</button><button type="button" id="pvNext">›</button></div>';
          document.body.appendChild(box);
          box.querySelector("#pvClose").onclick = function () { box.classList.remove("on"); };
          box.addEventListener("click", function (e) { if (e.target === box) box.classList.remove("on"); });
        }
        let i = Math.max(0, Math.min(index || 0, photos.length - 1));
        function paint() {
          document.getElementById("pvImg").src = window.JWL.photoUrl(photos[i].id);
          document.getElementById("pvCount").textContent = (i + 1) + " / " + photos.length;
        }
        document.getElementById("pvPrev").onclick = function () { i = (i - 1 + photos.length) % photos.length; paint(); };
        document.getElementById("pvNext").onclick = function () { i = (i + 1) % photos.length; paint(); };
        paint();
        box.classList.add("on");
      }

      function contactAgent(x) {
        if (!window.JWAuth || !window.JWAuth.isLoggedIn()) {
          if (window.JWAuth) window.JWAuth.openLogin();
          return;
        }
        const btn = document.getElementById("lpContact");
        if (btn) { btn.disabled = true; btn.textContent = "正在连接…"; }
        window.JWAuth.api("/api/listings/" + x.id + "/contact", { method: "POST", body: "{}" })
          .then(function (j) {
            if (window.JWMsg && window.JWMsg.openChatById) {
              window.JWMsg.openChatById(j.chat_id, {
                id: j.peer && j.peer.id, nickname: (j.peer && j.peer.nickname) || "经纪人",
                phone_masked: (j.peer && j.peer.company) || ""
              });
            } else if (window.HousingApp && window.HousingApp.toast) {
              window.HousingApp.toast(j.hint || "会话已建立，在「消息」里能看到");
            }
          })
          .catch(function (e) {
            if (window.HousingApp && window.HousingApp.toast) {
              window.HousingApp.toast(e && e.message ? e.message : "联系不上经纪人");
            }
          })
          .then(function () {
            if (btn) { btn.disabled = false; btn.textContent = "💬 联系经纪人"; }
          });
      }

      function detailPromoHtml(x, where) {
        var idx = Math.abs(Number((x && (x.id || x.esf_id)) || 0)) % 5;
        var isRent = false;
        var title = where === "top" ? "先别急着划走：这套值不值，算一遍就知道" : "看完这套，算算「租这里 + 买别处」的十年账";
        var sub = where === "top"
          ? "3 分钟，把通勤、首付、月供、30 年资产一次算清。"
          : "很多人不是买不起，是没算过租多久、买哪里更划算。";
        return '<button type="button" class="lp-promo lpc' + idx + '" data-promo-detail="' + where + '">' +
          '<span class="lp-promo-ic">📊</span>' +
          '<span class="lp-promo-copy"><b>' + title + "</b><small>" + sub + "</small></span>" +
          '<span class="lp-promo-go">去推演 →</span></button>';
      }

      function paintProjectGallery(x) {
        var box = document.getElementById("lpPhotos");
        var p = x && x._project;
        if (!box || !p) return;
        var A = window.JWAssets || {};
        var urls = [];
        if (p.has_cover && A.project) urls.push(A.project(p.loupan_id));
        var n = Math.min(Number(p.photos) || 0, 10);
        for (var i = 0; i < n; i++) {
          if (A.projectPhoto) urls.push(A.projectPhoto(p.loupan_id, i));
        }
        (p.onsale_ids || []).slice(0, 6).forEach(function (id) {
          if (A.onsale) urls.push(A.onsale(id));
        });
        if (!urls.length) return;
        box.innerHTML = '<div class="lp-sec">楼盘实景 <span class="poi-hint">' +
          urls.length + " 张</span></div>" +
          '<div class="lp-photos">' + urls.map(function (u, i) {
            return '<button type="button" class="lp-photo" data-pimg="' + i + '">' +
              '<img loading="lazy" src="' + u + '" alt="楼盘图" onerror="this.parentNode.remove()"></button>';
          }).join("") + "</div>";
        box.querySelectorAll("[data-pimg]").forEach(function (b) {
          b.onclick = function () {
            if (window.JWOpenImage) window.JWOpenImage(urls[Number(b.getAttribute("data-pimg"))]);
          };
        });
      }

      function hydrateServerDetail(x) {
        if (!window.JWL || !x || !x.id || x._huxing) return;
        const photos = document.getElementById("lpPhotos");
        const agentBox = document.getElementById("lpAgent");
        if (photos) photos.innerHTML = '<div class="lp-sec">实拍照片</div><div class="lp-note">正在读取照片…</div>';
        window.JWL.detail(x.id).then(function (item) {
          if (!item) return;
          const list = item.photos || [];
          if (photos) {
            photos.innerHTML = '<div class="lp-sec">实拍照片 <span class="poi-hint">' +
              (list.length ? list.length + " 张 · 经纪人上传"
                           : (x.esf_id ? "1 张 · 本地实拍" : "暂无")) + "</span></div>" +
              (list.length
                ? '<div class="lp-photos">' + list.map(function (p, i) {
                  return '<button type="button" class="lp-photo" data-photo="' + i + '">' +
                    '<img loading="lazy" src="' + window.JWL.photoUrl(p.id) + '" alt="实拍 ' + (i + 1) + '"></button>';
                }).join("") + "</div>"
                : (function () {
                  var u = (x.esf_id && window.JWAssets && window.JWAssets.esf)
                    ? window.JWAssets.esf(x.esf_id) : "";
                  if (!u) return '<div class="lp-note">这套房还没有实拍照片。没有就不画图——等经纪人来上传，或者你实地看。</div>';
                  return '<div class="lp-photos"><button type="button" class="lp-photo" data-local="1">' +
                    '<img loading="lazy" src="' + u + '" alt="实拍照片" onerror="this.parentNode.remove()"></button></div>';
                })());
            photos.querySelectorAll("[data-photo]").forEach(function (b) {
              b.onclick = function () { openPhotoViewer(list, Number(b.getAttribute("data-photo"))); };
            });
            var localBtn = photos.querySelector("[data-local]");
            if (localBtn) localBtn.onclick = function () {
              var img = localBtn.querySelector("img");
              if (img && window.JWOpenImage) window.JWOpenImage(img.src);
            };
          }
          const ag = item.agent;
          if (agentBox) {
            agentBox.innerHTML = ag
              ? '<div class="lp-sec">经纪人</div><div class="lp-agent">' +
                '<div class="lp-agent-av">' + esc(String(ag.display_name || "经").slice(0, 1)) + "</div>" +
                '<div class="lp-agent-main"><b>' + esc(ag.display_name || "经纪人") + "</b>" +
                "<span>" + esc(ag.company || "个人房源") +
                (ag.service_areas && ag.service_areas.length ? " · " + esc(ag.service_areas.join("、")) : "") +
                "</span></div></div>"
              : '<div class="lp-note">这套是平台采集的公开挂牌信息，没有专属经纪人。<br>' +
                '<button type="button" class="lp-btn" id="lpContact" style="margin-top:8px;">💬 咨询平台顾问</button></div>';
          }
          var contactBtn = document.getElementById("lpContact");
          if (contactBtn) contactBtn.onclick = function () { contactAgent(x); };
          if (ag) {
            const slot = document.getElementById("lpContactSlot");
            if (slot && !document.getElementById("lpContact")) {
              slot.innerHTML = '<button type="button" class="lp-btn primary" id="lpContact">💬 联系经纪人</button>';
              document.getElementById("lpContact").onclick = function () { contactAgent(x); };
            }
          }
          const desc = document.getElementById("lpDesc");
          if (desc && item.description) {
            desc.innerHTML = '<div class="lp-sec">房源说明</div><div class="lp-desc">' + esc(item.description) + "</div>";
          }
          const scoreEl = document.getElementById("lpAmenity");
          const sc = item.amenity_scores || item.amenities && item.amenities.scores || {};
          if (scoreEl && typeof sc.commute === "number") scoreEl.textContent = sc.commute + " 分";
        }).catch(function () {
          if (photos) photos.innerHTML = '<div class="lp-sec">实拍照片</div>' +
            '<div class="lp-note">照片没取到（网络或后端没通），不是没有照片。</div>';
        });
      }

      /** 从详情页退出：回到"它被打开时"的那个界面，而不是随便打开一个 */      function backFromListing() {
        const origin = lpOrigin;
        const x = poiFocusListing;
        if (origin === "poi" && x) {
          focusPoiOnMap(x);            // 回地图周边（数据还在）
          return;
        }
        if (origin === "match") {
          closeListingPage();
          openMatchPanel();            // 回匹配列表（不重新记来源）
          return;
        }
        closeListingPage();
        setTab("list");
      }

      // 详情页的返回/关闭/点遮罩关闭，只绑一次
      (function bindListingPage() {
        const back = document.getElementById("lpBack");
        if (back) back.onclick = backFromListing;
        const close = document.getElementById("lpClose");
        if (close) close.onclick = backFromListing;
        const page = document.getElementById("listingPage");
        if (page) {
          page.addEventListener("click", (e) => { if (e.target === page) backFromListing(); });
        }
        document.addEventListener("keydown", (e) => {
          if (e.key !== "Escape") return;
          const up = document.getElementById("unitPage");
          if (up && up.classList.contains("on")) { closeUnitPage(); return; }
          if (document.body.classList.contains("listing-open")) backFromListing();
        });
      })();

      // 户型页：返回只关户型（楼盘详情留在下面），关掉之后如果什么都不剩就回列表
      (function bindUnitPage() {
        const upBackToList = function () {
          closeUnitPage();
          const lp = document.getElementById("listingPage");
          if (!(lp && lp.classList.contains("on"))) setTab("list");
        };
        const back = document.getElementById("upBack");
        if (back) back.onclick = upBackToList;
        const close = document.getElementById("upClose");
        if (close) close.onclick = upBackToList;
        const page = document.getElementById("unitPage");
        if (page) page.addEventListener("click", (e) => { if (e.target === page) upBackToList(); });
      })();

      function useMatchRowById(x) {
        if (x.house_type === "new") {
          const t = document.querySelector('.type-btn[data-htype="new"]');
          if (t) t.click();
        } else if (x.house_type === "used") {
          const t = document.querySelector('.type-btn[data-htype="used"]');
          if (t) t.click();
        }
        const priceEl = $("houseTotalWan");
        const areaEl = $("targetAreaSqm");
        if (priceEl) { priceEl.value = Math.round(x.price_wan * 10) / 10; priceEl.dispatchEvent(new Event("input", { bubbles: true })); }
        if (areaEl) { areaEl.value = Math.round(x.live_area_sqm); areaEl.dispatchEvent(new Event("input", { bubbles: true })); }
        const ha = window.HousingApp || {};
        if (ha.toast) ha.toast("已填好：" + wan(x.price_wan) + " 万 · 套内 " + wan(x.live_area_sqm, 0) + " ㎡");
        setTab("sim");
        setScreen("params");
      }

      async function openMatchPanel() {
        // V19：不再弹"匹配小面板"，直接把房源页切成推荐模式：
        // 用模拟参数里的预算 + 工作区算推荐分，房源页展示 Top0/1/2 + 星级。
        closeMatchOverlay();
        const budgetEl = $("houseTotalWan");
        const budget = budgetEl ? Number(budgetEl.value) || 0 : 0;
        let work = lf.work;
        if (!work) {
          const zone = (window.HousingApp || {}).currentZone;
          if (zone && zone.lat && zone.lng) {
            work = { name: zone.name || "当前片区", lat: zone.lat, lng: zone.lng };
          }
        }
        if (!work) {
          const city = (window.HousingApp || {}).currentCity;
          if (city) work = { name: city.name || "市中心", lat: city.lat, lng: city.lng };
        }
        lf.work = work || null;
        lf.budgetWan = budget > 0 ? budget : 0;
        lf.sort = "recommend";
        setListSeg("used");
        setTab("list");
        try { lfPaintLabels(); } catch (_) { }
        refreshList();
        if (budget > 0 && window.HousingApp && window.HousingApp.toast) {
          window.HousingApp.toast("按 " + Math.round(budget) + " 万 · " +
            (work ? work.name : "市中心") + " 给你排好了");
        }
      }

      function useMatchRow(i) {
        const x = matchRows[i];
        if (!x) return;
        const priceEl = $("houseTotalWan");
        const areaEl = $("targetAreaSqm");
        if (priceEl) {
          priceEl.value = Math.round(x.price_wan * 10) / 10;
          priceEl.dispatchEvent(new Event("input", { bubbles: true }));
        }
        if (areaEl) {
          areaEl.value = Math.round(x.live_area_sqm);
          areaEl.dispatchEvent(new Event("input", { bubbles: true }));
        }
        const ha = window.HousingApp || {};
        if (ha.toast) ha.toast("已填好：" + wan(x.price_wan) + " 万 · 套内 " + wan(x.live_area_sqm, 0) + " ㎡，点「开始推演」");
        setTab("sim");
        setScreen("params");
      }

      /* ---------- 房源列表 ---------- */
      /* ---------- V9.9 房源筛选 / 排序（贝壳式面板） ----------
         数据底座：
           · 二手房 = 后端 listings（南宁 34 套，挂牌价）
           · 新房   = projects_nanning.json 里 onsale=true 的楼盘（177 个在售）
         规则与档位定义在 js/70-filter-sheet.js（纯函数，可单独测）；
         这里只负责：喂数据、画按钮、把结果渲染出来。 */
      let lf = (window.JWFilter ? window.JWFilter.defaultState()
        : { q: "", districts: [], blocks: [], priceMode: "total", priceBand: "", priceMin: "", priceMax: "", area: "", rooms: [], ptypes: [], open: "", sort: "default" });
      let currentListItemsAll = [];
      let currentProjectItems = [];

      function roomsNum(v) {
        const t = String(v || "");
        const m = t.match(/(\d+)\s*[室房]/) || t.match(/^(\d+)$/);
        return m ? Number(m[1]) : 0;
      }

      /** "3/4/5室" 或 "3室2厅" → [3,4,5] */
      function roomList(v) {
        const t = String(v || "");
        const nums = [];
        const re = /(\d+)\s*(?:室|房)/g;
        let m;
        while ((m = re.exec(t))) nums.push(Number(m[1]));
        if (!nums.length) {
          t.split("/").forEach((p) => { const n = Number(String(p).trim()); if (n) nums.push(n); });
        }
        return nums;
      }

      function sortRows(arr, get, sortKey) {
        const key = sortKey || lf.sort;
        const a = arr.slice();
        const g = (x) => get(x) || {};
        if (key === "priceAsc") a.sort((x, y) => (g(x).price || 0) - (g(y).price || 0));
        else if (key === "priceDesc") a.sort((x, y) => (g(y).price || 0) - (g(x).price || 0));
        else if (key === "unitAsc") a.sort((x, y) => (g(x).unit || 0) - (g(y).unit || 0));
        else if (key === "unitDesc") a.sort((x, y) => (g(y).unit || 0) - (g(x).unit || 0));
        else if (key === "areaDesc") a.sort((x, y) => (g(y).area || 0) - (g(x).area || 0));
        else if (key === "openDesc") a.sort((x, y) => (g(y).open || 0) - (g(x).open || 0));
        return a;
      }

      /* 筛选按钮上的文字与激活态：全部交给筛选模型算，避免两处口径打架 */
      function lfPaintLabels() {
        const F = window.JWFilter;
        if (!F) return;
        const set = (id, kind) => {
          const b = $(id);
          if (!b) return;
          b.textContent = F.labelOf(lf, kind);
          b.classList.toggle("on", F.isActive(lf, kind));
        };
        set("lfDistrict", "region");
        set("lfPrice", "price");
        set("lfArea", "area");
        set("lfRooms", "rooms");
        set("lfPtype", "ptype");
        set("lfSort", "sort");
        var wk = $("lfWork");
        if (wk) {
          wk.textContent = lf.work ? lf.work.name : "通勤";
          wk.classList.toggle("on", !!lf.work);
        }
      }

      function loadDistCenters() {
        fetch("districts_centers.json").then(function (r) { return r.json(); })
          .then(function (d) { window.__distCenters = d; }).catch(function () { });
      }
      loadDistCenters();

      function districtOptions() {
        const f = window.JWL ? window.JWL.districtFacets() : {};
        if (Object.keys(f).length) {
          return Object.keys(f).sort((a, b) => f[b].n - f[a].n).map((d) => ({
            v: d, t: d,
            sub: (f[d].avg_price_sqm ? "均价 " + Math.round(f[d].avg_price_sqm).toLocaleString() + " 元/㎡ · " : "") +
              f[d].n + " 套"
          }));
        }
        const stat = {};
        ((window.HousingApp && window.HousingApp.projects) || []).forEach((p) => {
          if (!p.onsale || !p.district) return;
          const s = stat[p.district] || (stat[p.district] = { n: 0, sum: 0, c: 0 });
          s.n += 1;
          if (Number(p.price) > 0) { s.sum += Number(p.price); s.c += 1; }
        });
        return Object.keys(stat).sort().map((d) => ({
          v: d, t: d,
          sub: (stat[d].c ? "均价 " + Math.round(stat[d].sum / stat[d].c).toLocaleString() + " 元/㎡ · " : "") +
            stat[d].n + " 个在售"
        }));
      }

      function blockOptions() {
        const f = window.JWL ? window.JWL.blockFacets() : {};
        if (Object.keys(f).length) {
          return Object.keys(f).sort((a, b) => f[b].n - f[a].n).map((b) => ({
            v: b, t: b, sub: f[b].n + " 套" +
              (f[b].avg_price_sqm ? " · " + Math.round(f[b].avg_price_sqm).toLocaleString() + " 元/㎡" : "")
          }));
        }
        const set = {};
        ((window.HousingApp && window.HousingApp.projects) || []).forEach((p) => {
          if (!p.onsale || !p.block) return;
          set[p.block] = (set[p.block] || 0) + 1;
        });
        return Object.keys(set).sort().map((b) => ({ v: b, t: b, sub: set[b] + " 个" }));
      }

      function openFilterSheet(kind) {
        const F = window.JWFilter;
        if (!F) return;
        const cfg = {
          state: lf,
          onConfirm: function (st) {
            lf = st;
            lfPaintLabels();
            refreshList();          // V12：筛选下推，重新向服务端要第一页
            paintNewhome();
          }
        };
        if (kind === "work") {
          var code = ((window.HousingApp || {}).currentCity || {}).code || "450100";
          var cache = window.__workDistricts || (window.__workDistricts = {});
          if (!cache[code]) {
            fetch(((window.HousingApp || {}).apiHost || "") + "/api/cities/" + code + "/districts")
              .then(function (r) { return r.json(); })
              .then(function (j) {
                cache[code] = (j && j.data) || [];
                openFilterSheet("work");
              })
              .catch(function () { cache[code] = []; openFilterSheet("work"); });
            return;
          }
          cfg.title = "通勤起点（工作地点）";
          cfg.build = function () {
            var opts = [{ v: "", t: "不设置", sub: "不设置就按默认排序" }];
            (cache[code] || []).forEach(function (d) {
              if (d.lat == null || d.lng == null) return;
              opts.push({
                v: d.name + "|" + d.lat + "|" + d.lng,
                t: d.name,
                sub: "均价 " + Math.round(Number(d.price_sqm) || 0).toLocaleString() + " 元/㎡"
              });
            });
            return [{ type: "chips", key: "workPoint", options: opts }];
          };
          cfg.onReset = function (d) { d.workPoint = ""; d.work = null; };
          cfg.onConfirm = function (st) {
            if (st.workPoint) {
              var pp = String(st.workPoint).split("|");
              st.work = { name: pp[0], lat: Number(pp[1]), lng: Number(pp[2]) };
              st.sort = "recommend";
            } else {
              st.work = null;
            }
            lf = st;
            lfPaintLabels();
            refreshList();
            paintNewhome();
          };
          F.open(cfg);
          return;
        }
        if (kind === "region") {
          cfg.title = "区域";
          cfg.build = function () {
            return [{
              type: "tabs", tabs: [
                { key: "districts", label: "城区", multi: true, options: districtOptions() },
                { key: "blocks", label: "板块", multi: true, options: blockOptions() }
              ]
            }];
          };
          cfg.onReset = function (d) { d.districts = []; d.blocks = []; };
        } else if (kind === "price") {
          cfg.title = "价格";
          cfg.build = function (d) {
            const bands = d.priceMode === "unit" ? F.PRICE_UNIT : F.PRICE_TOTAL;
            return [
              { type: "segmented", key: "priceMode", options: [{ v: "total", t: "总价（万/套）" }, { v: "unit", t: "单价（元/㎡）" }] },
              { type: "chips", key: "priceBand", options: bands, multi: false },
              { type: "range", label: "自定义区间", minKey: "priceMin", maxKey: "priceMax", suffix: d.priceMode === "unit" ? "元/㎡" : "万" }
            ];
          };
          cfg.onReset = function (d) { d.priceBand = ""; d.priceMin = ""; d.priceMax = ""; };
        } else if (kind === "area") {
          cfg.title = "面积";
          cfg.build = function () { return [{ type: "chips", key: "area", options: F.AREA, multi: false }]; };
          cfg.onReset = function (d) { d.area = ""; };
        } else if (kind === "rooms") {
          cfg.title = "户型";
          cfg.build = function () { return [{ type: "chips", label: "居室", key: "rooms", options: F.ROOMS, multi: true }]; };
          cfg.onReset = function (d) { d.rooms = []; };
        } else if (kind === "ptype") {
          cfg.title = "类型";
          cfg.build = function () { return [{ type: "chips", key: "ptypes", options: F.PTYPE, multi: true }]; };
          cfg.onReset = function (d) { d.ptypes = []; };
        } else {
          cfg.title = "排序";
          cfg.build = function () { return [{ type: "list", key: "sort", options: F.SORT }]; };
          cfg.onReset = function (d) { d.sort = "default"; };
        }
        F.open(cfg);
      }

      function bindListFilters() {
        const bar = $("mListFilter");
        if (!bar) return;
        bar.addEventListener("click", (e) => {
          const b = e.target.closest ? e.target.closest("[data-lf]") : null;
          if (b) openFilterSheet(b.getAttribute("data-lf"));
        });
      }

      bindListFilters();
      lfPaintLabels();

      // 搜索框：楼盘名 / 区域 / 板块 / 开发商，输入即筛（150ms 防抖）
      (function bindListSearch() {
        const inp = $("mListSearch");
        if (!inp) return;
        const apply = function () {
          const q = (inp.value || "").trim();
          if (listSeg === "rent") {
            rentState.q = q;
            loadRent(true);
            return;
          }
          lf.q = q;
          refreshList();
          paintNewhome();
        };
        if (window.JWSearch) {
          window.JWSearch.bind(inp, apply, { delay: 220, blur: true });
        } else {
          let t = null;
          inp.addEventListener("input", function () {
            clearTimeout(t);
            t = setTimeout(apply, 220);
          });
          inp.addEventListener("keydown", function (e) {
            if (e.key === "Enter") { e.preventDefault(); clearTimeout(t); apply(); inp.blur(); }
          });
        }
      })();

      function filterUsed(x) {
        const F = window.JWFilter;
        return F ? F.matchUsed(x, lf) : true;
      }

      /* ---------- V12 房源列表：条件交给服务端，前端只负责画 ----------
         以前这里 filter→sort→slice 一条龙，房源一多就变成"只看得见前 500 套"。
         现在只做四件事：拼参数（JWFilter.toQuery）、请求（JWL）、画卡片、管分页。 */
      let currentListItems = [];
      let listMoreObserver = null;

      function listingCardHtml(x, i) {
        const priceWan = (x.total_price || 0) / 10000;
        const pps = x.price_sqm ? Math.round(x.price_sqm) : null;
        const cover = (x.photo_count && x.cover_photo_id)
          ? window.JWL.photoUrl(x.cover_photo_id)
          : (x.esf_id ? ((window.JWAssets && window.JWAssets.esf(x.esf_id)) || ("esf_images/" + x.esf_id + ".jpg")) : "");
        const tags = (x.tags || []).slice(0, 3).map((t) => "<i>" + esc(t) + "</i>").join("");
        const facts = [
          x.area_sqm ? wan(x.area_sqm, 1) + " ㎡" : "",
          x.bedrooms ? x.bedrooms + " 室" : "",
          x.living_rooms ? x.living_rooms + " 厅" : "",
          x.floor ? esc(x.floor) : "",
          x.orientation ? esc(x.orientation) : ""
        ].filter(Boolean).join(" · ");
        return '<div class="m-lcard has-cover" data-li="' + i + '">' +
          '<div class="m-lcover">' +
          '<div class="m-lcover-ph"><span>🏠</span><i>实拍图待上传</i></div>' +
          (cover ? '<img loading="lazy" src="' + cover + '" alt="实拍照片" onerror="if(!this.dataset.r){this.dataset.r=1;this.src=this.src+(this.src.indexOf(\'?\')>=0?\'&\':\'?\')+\'r=\'+Date.now();}else{this.remove();}">' : "") +
          "</div>" +
          '<div class="m-lcard-main">' +
          '<div class="m-lcard-top"><b>' + esc(x.community || "未命名小区") + "</b>" +
          '<span class="m-price">' + wan(priceWan) + " 万</span></div>" +
          '<div class="m-lcard-sub">' + facts + (pps ? " · " + pps.toLocaleString() + " 元/㎡" : "") + "</div>" +
          (tags ? '<div class="m-ltags">' + tags + "</div>" : "") +
          '<div class="m-lcard-foot"><span>📍 ' + esc(x.district_name || "区位未知") +
          (x.block ? " · " + esc(x.block) : "") + "</span><span>" +
          (x.geo_approximate ? "区位中心" : "精确坐标") +
          (x.price_suspect ? " · 单价存疑" : "") + "</span></div>" +
          (x.rec_index != null
            ? '<div class="m-rec"><span class="m-rec-stars">' +
              "★".repeat(Math.max(1, Math.round(Number(x.rec_stars) || 0))) +
              "☆".repeat(Math.max(0, 5 - Math.round(Number(x.rec_stars) || 0))) +
              '</span><span class="m-rec-obj">评分 ' + (x.objective_score != null ? x.objective_score : "--") + "</span>" +
              '<span class="m-rec-score">推荐指数 ' + x.rec_index + "</span></div>"
            : "") +
          "</div></div>";
      }

      function tierHeaderHtml(tier) {
        const map = {
          Top0: ["Top 0 · 强推荐", "综合最合适，先看这几套"],
          Top1: ["Top 1 · 优先考虑", "预算/通勤/配套都比较顺"],
          Top2: ["Top 2 · 可看", "有亮点，也有取舍"],
          Top3: ["Top 3 · 备选", "可以对比，不必优先"],
          Top4: ["Top 4 · 一般", "合适度一般，谨慎考虑"],
          Top5: ["Top 5 · 不优先", "目前条件不太匹配"]
        };
        const m = map[tier] || [tier, ""];
        return '<div class="tier-head tier-' + tier + '"><b>' + m[0] + "</b><span>" + m[1] + "</span></div>";
      }

      function promoCardHtml(idx) {
        var c = "promo-c" + (Math.abs(Number(idx) || 0) % 5);
        return '<button type="button" class="promo-card ' + c + '" data-promo="sim">' +
          '<div class="promo-art"><span>📈</span><i>3 分钟</i></div>' +
          '<div class="promo-copy">' +
          '<span class="promo-badge">新人第一步</span>' +
          "<b>还在纠结？让推演直接给你答案</b>" +
          "<span>填收入、首付、租几年，算完 30 年账，直接告诉你最适合的 3 套，还差多少钱。</span>" +
          "<em>免费推演，3 分钟出结果 →</em>" +
          "<span class='promo-free'>平台自带算法功能 · 不需要付费使用</span></div></button>";
      }

      function insertPromoCards(box, mode) {
        box.querySelectorAll(".promo-card").forEach(function (n) { n.remove(); });
        var cards = [].slice.call(box.querySelectorAll(".m-lcard"));
        cards.forEach(function (c, i) {
          if ((i + 1) % 4 === 0) c.insertAdjacentHTML("afterend", promoCardHtml(i));
        });
        box.querySelectorAll("[data-promo]").forEach(function (b) {
          b.onclick = function () {
            // 租房列表里的推演卡：先按"无房要租（先租后买）"进推演，
            // 不是直接进纯租模式——租客也可能是未来买家。
            setTab("sim");
            setScreen("params");
            if (mode === "rent") setLife("rent-buy");
          };
        });
      }

      function paintListPage(res, append) {
        const box = $("mListBody");
        if (!box) return;
        clearTimeout(listingTimer);
        if (!append) box.innerHTML = "";
        const old = box.querySelector(".m-more-row");
        if (old) old.remove();
        const start = append ? box.querySelectorAll("[data-li]").length : 0;
        const pageItems = res.pageItems || res.items || [];
        let lastTier = append ? (window.__lastRecTier || null) : null;
        let html = "";
        pageItems.forEach((x, idx) => {
          if (x.rec_tier && x.rec_tier !== lastTier) {
            html += tierHeaderHtml(x.rec_tier);
            lastTier = x.rec_tier;
          }
          html += listingCardHtml(x, start + idx);
        });
        window.__lastRecTier = lastTier;
        box.insertAdjacentHTML("beforeend", html);
        currentListItems = (res.items || []).slice();
        box.dataset.loaded = "1";
        const total = Number(res.total) || 0;
        const showing = currentListItems.length;
        const sub = "共 " + total + " 套" + (showing < total ? " · 已显示 " + showing : "");
        if (listSeg === "used" && $("mListSub")) $("mListSub").textContent = sub;
        usedSubText = sub;
        const cnt = $("mSegUsedCount");
        if (cnt) cnt.textContent = total + " 套";

        if (!total) {
          box.innerHTML = '<div class="m-empty">🏚️ 没有对得上的房源<br><span style="font-size:12px;">' +
            "当前条件下一套都没有。把区域、总价或面积放宽一点试试——我们不编房源。</span></div>";
          return;
        }
        box.insertAdjacentHTML("beforeend", res.hasMore
          ? '<div class="m-more-row"><button type="button" class="m-more" id="mMoreBtn">加载更多（还有 ' +
            (total - showing) + " 套）</button></div>"
          : '<div class="m-more-row m-more-end">已经到底了 · 共 ' + total + " 套</div>");
        insertPromoCards(box);
        const more = document.getElementById("mMoreBtn");
        if (more) more.onclick = loadMoreListings;
        // 手机端不用点：滚到底自动加载（IntersectionObserver 不可用就保留按钮）
        if (res.hasMore && window.IntersectionObserver) {
          if (listMoreObserver) listMoreObserver.disconnect();
          const row = box.querySelector(".m-more-row");
          listMoreObserver = new IntersectionObserver(function (entries) {
            if (entries.some((e) => e.isIntersecting)) loadMoreListings();
          }, { rootMargin: "220px" });
          if (row) listMoreObserver.observe(row);
        }
      }

      function loadMoreListings() {
        if (!window.JWL || window.JWL.state.loading) return;
        const btn = document.getElementById("mMoreBtn");
        if (btn) { btn.disabled = true; btn.textContent = "正在加载…"; }
        window.JWL.more().then((res) => {
          if (res) paintListPage(res, true);
        }).catch((e) => {
          if (btn) { btn.disabled = false; btn.textContent = "加载失败，点一下重试"; }
          if (window.HousingApp && window.HousingApp.toast) window.HousingApp.toast("加载更多失败：" + (e.message || "网络"));
        });
      }

      function refreshList() {
        const ha = window.HousingApp || {};
        const city = ha.currentCity || null;
        const code = city ? city.code : "450100";
        const box = $("mListBody");
        const title = $("mListTitle");
        if (title) title.textContent = (city ? city.name : "南宁") + "在售房源";
        const hc = $("homeCity");
        if (hc) hc.textContent = (city ? city.name : "南宁") + " ▾";
        if ($("mListSub")) $("mListSub").textContent = "正在读取房源…";
        if (box) {
          box.dataset.loaded = "";
          // 骨架屏：比一行"正在读取…"更像一个产品，也让等待感觉短一点
          box.innerHTML = '<div class="m-skel tall"></div><div class="m-skel"></div>' +
            '<div class="m-skel"></div><div class="m-skel"></div>';
        }
        if (!window.JWL) {
          if (box) box.innerHTML = '<div class="m-empty">房源模块还没接上。</div>';
          return;
        }
        window.JWL.load(lf, code, false).then((res) => {
          if (res) paintListPage(res, false);
        }).catch((err) => {
          if (!box) return;
          box.dataset.loaded = "";
          $("mListSub").textContent = "房源接口没有响应。";
          box.innerHTML = '<div class="m-empty">暂时连不上房源接口。<br><span style="font-size:12px;">' +
            esc(err && err.message ? err.message : "网络或后端没通") +
            "<br>这不是没有房子。</span></div>";
        });
      }

      function renderList(list, meta) {
        // 兼容旧调用：还有本地数据（比如地图缓存）时，仍能按当前条件画出来
        const box = $("mListBody");
        if (!box) return;
        currentListItems = (list || []).filter(filterUsed);
        paintListPage({ items: currentListItems, pageItems: currentListItems, total: currentListItems.length, hasMore: false }, false);
      }

      function ensureListings() {
        ensureMatch();          // 每次进「房源」都按当前参数重算一次，参数改了要跟着变
        paintNewhome();         // 新房列表是本地数据，先画，别让它等接口超时
        setListSeg(listSeg);
        const ha = window.HousingApp || {};
        const city = ha.currentCity || null;
        const code = city ? city.code : "450100";
        const box = $("mListBody");
        if (box && box.dataset.code === code && box.dataset.loaded === "1") return;
        if (box) box.dataset.code = code;
        refreshList();
      }

      function onListings(list) {
        // 地图接口也返回一份房源（给地图打点用），列表已经由服务端分页驱动，不再拿它重画
        if (!window.JWL || !window.JWL.state.total) {
          const box = $("mListBody");
          if (box && box.dataset.loaded !== "1") renderList(list);
        }
      }

      (function bindListClicks() {
        const box = $("mListBody");
        if (!box) return;
        box.addEventListener("click", (e) => {
          const card = e.target && e.target.closest ? e.target.closest("[data-li]") : null;
          if (!card) return;
          const it = currentListItems[Number(card.getAttribute("data-li"))];
          if (!it) return;
          openListingCard(Object.assign({}, it, {
            price_wan: (Number(it.total_price) || 0) / 10000,
            house_type: "used"
          }), "list");
        });
      })();

      /* ---------- 🏗 V9.8 新房：按「在售楼盘」列表（不再是零散户型） ----------
         为什么换：用户要的是"看房 App"的逛法——先看楼盘、看总价区间、
         按区域/价格/面积/户型/类型筛，再进详情看具体户型。
         以前这里只有"852 个户型"平铺，没有区域/面积/类型筛选，像一张表。 */
      let mProjectRows = [];

      function projectTotal(p) {
        const min = Number(p.total_min_wan) || 0;
        const max = Number(p.total_max_wan) || 0;
        return { min: min, max: max, from: p.total_source || "" };
      }

      function projectRooms(p) {
        const r = roomList(p.rooms);
        if (r.length) return r;
        const out = [];
        (p.huxing || []).forEach((h) => { const n = roomsNum(h.room); if (n) out.push(n); });
        return out;
      }

      function filterProject(p) {
        const F = window.JWFilter;
        return F ? F.matchProject(p, lf) : !!p.onsale;
      }

      function totalLabel(p) {
        const t = projectTotal(p);
        if (t.min > 0 && t.max > t.min) return wan(t.min, 0) + "~" + wan(t.max, 0) + " 万";
        if (t.min > 0) return wan(t.min, 0) + " 万起";
        if (Number(p.price) > 0 && Number(p.area_min) > 0) {
          return "约 " + wan(Number(p.price) * Number(p.area_min) / 10000, 0) + " 万起";
        }
        return "暂无参考价";
      }

      function areaLabel(p) {
        const a = Number(p.area_min) || 0, b = Number(p.area_max) || 0;
        if (a && b && b > a) return wan(a, 0) + "~" + wan(b, 0) + "㎡";
        if (a) return wan(a, 0) + "㎡";
        return "";
      }

      function paintNewhome() {
        const box = $("mHuxing");
        if (!box) return;
        const projects = (window.HousingApp && window.HousingApp.projects) || [];
        if (!projects.length) {
          mProjectRows = [];
          const c1 = $("mSegNewCount"); if (c1) c1.textContent = "…";
          box.innerHTML = '<div class="m-sect"><span>🏗 新房在售楼盘</span></div>' +
            '<div class="m-note">正在读取在售楼盘（177 个 / 852 个户型）…数据没到之前不给你编数字。</div>';
          return;
        }
        let hits = projects.filter(filterProject);
        if (lf.sort !== "default" && window.JWFilter) {
          hits = window.JWFilter.sortProjects(hits, lf);
        } else {
          // 默认：有参考价的在前，然后按起价从低到高——"逛"的时候先看便宜的不会错
          hits.sort((a, b) => {
            const ta = projectTotal(a), tb = projectTotal(b);
            if (!ta.min !== !tb.min) return ta.min ? -1 : 1;
            return (ta.min || 1e9) - (tb.min || 1e9);
          });
        }
        const newCnt = $("mSegNewCount");
        if (newCnt) newCnt.textContent = hits.length + " 个楼盘";
        // 两个页签共用一行副标题：只有当前在看「新房」时才由这里改，否则会把二手房那行覆盖掉
        if (listSeg === "new") $("mListSub").textContent = "共 " + hits.length + " 个在售楼盘 · 参考价（不是成交价）";
        // V21：推荐排序也覆盖新房（用预算 + 通勤；新房暂无 POI 评分，标"参考"）
        if (lf.sort === "recommend" && hits.length) {
          const city = (window.HousingApp || {}).currentCity || {};
          const work = lf.work || (city.lat && city.lng
            ? { name: city.name || "市中心", lat: city.lat, lng: city.lng } : null);
          if (work && !lf.work) lf.work = work;
          const budget = Number(lf.budgetWan) || 0;
          hits.forEach(function (p) {
            const tt = projectTotal(p);
            const total = Number(tt.min) || 0;
            const budgetScore = budget > 0 && total > 0
              ? Math.max(0, 100 - Math.abs(total - budget) / budget * 100) : 60;
            let commute = 55;
            if (work && p.lat && p.lng) {
              const km = rentKm(work, { lat: p.lat, lng: p.lng });
              if (km != null) commute = Math.max(0, 100 - km * 2.2);
            }
            p.__rec = Math.round((0.60 * budgetScore + 0.40 * commute) * 10) / 10;
          });
          hits.sort(function (a, b) { return b.__rec - a.__rec; });
          const n = hits.length || 1;
          hits.forEach(function (p, i) {
            const pct = i / n;
            let tier = 5;
            [0.02, 0.07, 0.17, 0.35, 0.60].some(function (edge, k) {
              if (pct < edge) { tier = k; return true; }
              return false;
            });
            p.__tier = "Top" + tier;
          });
        }
        mProjectRows = hits;
        if (!hits.length) {
          box.innerHTML = '<div class="m-sect"><span>🏗 新房在售楼盘</span></div>' +
            '<div class="m-note">当前筛选下没有对得上的楼盘，把区域、总价、面积或户型放宽一点试试。</div>';
          return;
        }
        box.innerHTML = '<div class="m-sect"><span>🏗 新房在售楼盘</span><em>' + hits.length + ' 个在售</em></div>' +
          '<div class="m-note" style="color:#fcd34d;">参考总价是楼盘/户型的页面标价，不是成交价；面积是建面，套内要减公摊（新房默认 22%）。点卡片看详情与在售户型。</div>' +
          mProjectRows.map((p, i) => {
            const t = projectTotal(p);
            const rooms = projectRooms(p);
            const roomTxt = rooms.length ? (rooms.length > 1 ? rooms[0] + "~" + rooms[rooms.length - 1] + " 室" : rooms[0] + " 室") : "";
            const cov = (p.has_cover && p.loupan_id &&
              window.JWAssets && window.JWAssets.project)
              ? window.JWAssets.project(p.loupan_id) : "";
            const ustat = Object.keys(p.unit_status || {})
              .filter((k) => k && k !== "在售");
            return (p.__tier && (i === 0 || mProjectRows[i - 1].__tier !== p.__tier)
                ? tierHeaderHtml(p.__tier) : "") +
              '<div class="m-lcard m-proj" data-proj="' + i + '">' +
              '<div class="m-lcover"><div class="m-lcover-ph"><span>🏗</span><i>楼盘图待上传</i></div>' +
              (cov ? '<img loading="lazy" src="' + cov + '" alt="楼盘图" onerror="this.remove()">' : "") +
              "</div>" +
              '<div class="m-lcard-main">' +
              '<div class="m-lcard-top"><b>' + esc(p.name) + "</b>" +
              '<span class="m-price">' + totalLabel(p) + "</span></div>" +
              '<div class="m-lcard-sub">' + (Number(p.price) > 0 ? Math.round(p.price).toLocaleString() + " 元/㎡" : "暂无均价") +
              (areaLabel(p) ? " · 建面 " + areaLabel(p) : "") +
              (roomTxt ? " · " + roomTxt : "") +
              (ustat.length ? " · 含" + ustat.join("/") + "户型" : "") + "</div>" +
              '<div class="m-lcard-foot"><span>📍 ' + esc(p.district || "") +
              (p.block ? " · " + esc(p.block) : "") +
              (p.property_type === "别墅" ? " · 别墅" : "") + "</span>" +
              "<span>" + ((p.huxing || []).length ? (p.huxing || []).length + " 个户型" : (p.open_date || "在售")) + "</span></div>" +
              (p.__rec != null
                ? '<div class="m-rec"><span class="m-rec-obj">评分 --（新房未接 POI）</span>' +
                  '<span class="m-rec-score">推荐指数 ' + p.__rec + "</span></div>"
                : "") +
              "</div></div>";
          }).join("") +
          (hits.length > 60
            ? '<div class="m-note">共 ' + hits.length + " 个在售楼盘；用上面的区域 / 总价 / 面积 / 户型 / 类型把范围收窄，找起来更快。</div>"
            : "");
        insertPromoCards(box);
      }

      // 兼容旧调用名（验收脚本 / 其他地方还在叫 paintMobileHuxing）
      const paintMobileHuxing = paintNewhome;
      window.__repaintNewhome = paintNewhome;   // 90-export.js 里的 repaintMobileHuxing 走这个

      /** 楼盘卡 → 详情页（用最便宜的在售户型当代表，详情里可切换户型） */
      function projectToData(p) {
        let h = null;
        const units = (p.huxing || []).filter((x) => Number(x.total) > 0 && Number(x.area) > 0);
        if (units.length) h = units.slice().sort((a, b) => a.total - b.total)[0];
        const total = h ? Number(h.total) : (Number(p.total_min_wan) || (Number(p.price) > 0 && Number(p.area_min) > 0 ? Number(p.price) * Number(p.area_min) / 10000 : 0));
        const area = h ? Number(h.area) : Number(p.area_min) || 0;
        const pps = Number(p.price) || (area > 0 ? total * 10000 / area : 0);
        return {
          city_code: "450100",
          community: p.name,
          price_wan: total,
          area_sqm: area,
          live_area_sqm: Math.round(area * 0.78 * 10) / 10,
          price_sqm: pps,
          bedrooms: h ? h.room : (p.rooms ? String(p.rooms).replace("/", "~") : ""),
          district_name: p.district || "",
          block: p.block || "",
          property_type: p.property_type || "",
          decoration: "rough",
          source: "新房 · 参考价",
          house_type: "new",
          lat: p.lat, lng: p.lng,
          geo_level: "exact", geo_approximate: false,
          open_date: p.open_date || "",
          developer: p.developer || "",
          property_fee: p.property_fee || 0,
          _project: p,
          _huxing: false
        };
      }

      function useProjectUnit(p, h) {
        const typeBtn = document.querySelector('.type-btn[data-htype="new"]');
        if (typeBtn) typeBtn.click();          // 新房口径：毛坯 + 公摊 22%
        const priceEl = $("houseTotalWan");
        const areaEl = $("targetAreaSqm");
        const total = Number(h.total) || (Number(p.price) > 0 && Number(h.area) > 0 ? Number(p.price) * Number(h.area) / 10000 : 0);
        const live = Math.max(1, Math.round(Number(h.area) * 0.78));
        if (priceEl && total > 0) {
          priceEl.value = Math.round(total * 10) / 10;
          priceEl.dispatchEvent(new Event("input", { bubbles: true }));
        }
        if (areaEl && live > 0) {
          areaEl.value = live;
          areaEl.dispatchEvent(new Event("input", { bubbles: true }));
        }
        const ha = window.HousingApp || {};
        if (ha.toast) ha.toast("已填好：" + wan(total) + " 万 · 建面 " + wan(h.area, 0) + " ㎡，套内约 " + live + " ㎡");
        setTab("sim");
        setScreen("params");
      }

      /* ---------- 租房（V17） ---------- */
      var rentState = {
        district: "", min: 0, max: 0, rooms: "", type: "", sort: "default",
        q: "", offset: 0, total: 0, items: [], loading: false,
        work: null, budget: 0, rec: false
      };
      var rentFacetsCache = null;
      var RENT_BANDS = [
        { label: "不限", min: 0, max: 0 },
        { label: "≤1000", min: 0, max: 1000 },
        { label: "1000~1500", min: 1000, max: 1500 },
        { label: "1500~2000", min: 1500, max: 2000 },
        { label: "2000~3000", min: 2000, max: 3000 },
        { label: "3000~5000", min: 3000, max: 5000 },
        { label: "5000+", min: 5000, max: 0 }
      ];

      function rentQuery(extra) {
        var ha = window.HousingApp || {};
        var code = (ha.currentCity && ha.currentCity.code) || "450100";
        var p = new URLSearchParams();
        p.set("city_code", code);
        if (rentState.district) p.set("districts", rentState.district);
        if (rentState.min) p.set("min_rent", rentState.min);
        if (rentState.max) p.set("max_rent", rentState.max);
        if (rentState.rooms) p.set("rooms", rentState.rooms);
        if (rentState.type) p.set("rent_type", rentState.type);
        if (rentState.q) p.set("q", rentState.q);
        p.set("sort", rentState.sort);
        p.set("limit", rentState.rec ? "60" : "20");
        p.set("offset", rentState.rec ? "0" : rentState.offset);
        Object.keys(extra || {}).forEach(function (k) { p.set(k, extra[k]); });
        return (ha.apiHost || "") + "/api/rent/listings?" + p.toString();
      }

      function rentCenterOf(name, code) {
        var cache = (window.__workDistricts || {})[code || "450100"] || [];
        for (var i = 0; i < cache.length; i++) {
          if (cache[i].name === name) return cache[i];
        }
        return null;
      }

      function rentKm(a, b) {
        if (!a || !b || a.lat == null || b.lat == null) return null;
        var R = 6371, dLat = (b.lat - a.lat) * Math.PI / 180,
          dLng = (b.lng - a.lng) * Math.PI / 180;
        var s = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
          Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) *
          Math.sin(dLng / 2) * Math.sin(dLng / 2);
        return R * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
      }

      function rentScore(x) {
        var budget = Number(rentState.budget) || 0;
        var rent = Number(x.rent_month) || 0;
        var budgetScore = budget > 0
          ? Math.max(0, 100 - Math.abs(rent - budget) / budget * 100)
          : 60;
        var ideal = Number(rentState.area) || 45;
        var area = Number(x.area_sqm) || ideal;
        var areaScore = Math.max(0, 100 - Math.abs(area - ideal) / ideal * 100);
        var commuteScore = 55;
        if (rentState.work) {
          var c = rentCenterOf(x.district_text, x.city_code);
          var km = c ? rentKm(rentState.work, c) : null;
          if (km != null) commuteScore = Math.max(0, 100 - km * 2.2);
        }
        if (rentState.maxCommute > 0) {
          var minutes = (100 - commuteScore) / 2.2 * 2;
          if (minutes > rentState.maxCommute) commuteScore *= 0.35;
        }
        var roomScore = rentState.rooms
          ? (String(x.bedrooms) === String(rentState.rooms) ? 100 : 55)
          : 80;
        var score = 0.35 * budgetScore + 0.25 * areaScore + 0.25 * commuteScore + 0.15 * roomScore;
        x.rec_index = Math.round(score * 10) / 10;
        x.rec_score = x.rec_index;
        x.rec_stars = Math.round(Math.max(0, Math.min(5, score / 20)) * 10) / 10;
        return x;
      }

      function rentCard(x, i) {
        var cover = (x.image_key && window.JWAssets && window.JWAssets.rent)
          ? window.JWAssets.rent(x.rent_id) : "";
        var facts = [
          x.area_sqm ? Number(x.area_sqm).toFixed(0) + " ㎡" : "",
          x.bedrooms ? x.bedrooms + " 室" : "",
          x.living_rooms ? x.living_rooms + " 厅" : "",
          x.rent_type || "",
          x.floor_info ? String(x.floor_info).replace(/\s+/g, " ") : ""
        ].filter(Boolean).join(" · ");
        var tags = (x.tags || []).slice(0, 3).map(function (t) { return "<i>" + esc(t) + "</i>"; }).join("");
        return '<div class="m-lcard has-cover m-rent-card" data-rent="' + i + '">' +
          '<div class="m-lcover">' +
          '<div class="m-lcover-ph"><span>🔑</span><i>暂无实拍</i></div>' +
          (cover ? '<img loading="lazy" src="' + cover + '" alt="租房照片" onerror="this.remove()">' : "") +
          "</div>" +
          '<div class="m-lcard-main">' +
          '<div class="m-lcard-top"><b>' + esc(x.community || x.title || "租房") + "</b>" +
          '<span class="m-price rent">' + Math.round(Number(x.rent_month) || 0) + '<small> 元/月</small></span></div>' +
          '<div class="m-lcard-sub">' + esc(facts) + "</div>" +
          (tags ? '<div class="m-ltags">' + tags + "</div>" : "") +
          '<div class="m-lcard-foot"><span>📍 ' + esc(x.district_text || "区域未知") +
          (x.block ? " · " + esc(x.block) : "") + "</span><span>" + esc(x.source_platform || "") + "</span></div>" +
          (x.rec_index != null
            ? '<div class="m-rec"><span class="m-rec-stars">' +
              "★".repeat(Math.max(1, Math.round(Number(x.rec_stars) || 0))) +
              "☆".repeat(Math.max(0, 5 - Math.round(Number(x.rec_stars) || 0))) +
              '</span><span class="m-rec-score">推荐指数 ' + x.rec_index + "</span></div>"
            : "") +
          "</div></div>";
      }

      function paintRent(list, append) {
        var box = $("mRentBody");
        if (!box) return;
        if (!append) box.innerHTML = "";
        var oldMore = box.querySelector(".m-more-row");
        if (oldMore) oldMore.remove();
        var start = append ? box.querySelectorAll("[data-rent]").length : 0;
        var html = "";
        var lastTier = append ? (window.__lastRentTier || null) : null;
        list.forEach(function (x, i) {
          if (x.rec_tier && x.rec_tier !== lastTier) {
            html += tierHeaderHtml(x.rec_tier);
            lastTier = x.rec_tier;
          }
          html += rentCard(x, start + i);
        });
        window.__lastRentTier = lastTier;
        box.insertAdjacentHTML("beforeend", html);
        insertPromoCards(box, "rent");
        if (!rentState.rec && rentState.total > rentState.offset + list.length) {
          box.insertAdjacentHTML("beforeend",
            '<div class="m-more-row"><button type="button" class="m-more" id="rentMore">加载更多（还有 ' +
            (rentState.total - rentState.offset - list.length) + " 套）</button></div>");
          var mb = document.getElementById("rentMore");
          if (mb) mb.onclick = function () { rentState.offset += 20; loadRent(false); };
        } else if (list.length) {
          box.insertAdjacentHTML("beforeend", '<div class="m-more-row m-more-end">已经到底了 · 共 ' + rentState.total + " 套</div>");
        }
      }

      function loadRent(reset) {
        var box = $("mRentBody");
        if (!box) return;
        if (reset) { rentState.offset = 0; box.innerHTML = '<div class="m-skel tall"></div><div class="m-skel"></div><div class="m-skel"></div>'; }
        rentState.loading = true;
        fetch(rentQuery()).then(function (r) { return r.json(); }).then(function (j) {
          rentState.loading = false;
          if (!j || !j.ok) throw new Error(j && j.detail || "租房接口没通");
          rentState.total = Number(j.total) || 0;
          var incoming = j.items || [];
          if (rentState.rec) {
            incoming = incoming.map(rentScore).sort(function (a, b) { return b.rec_index - a.rec_index; });
            var n2 = incoming.length || 1;
            rentState.total = incoming.length;
            incoming.forEach(function (x, i) {
              var pct = i / n2;
              var tier = 5;
              [0.02, 0.07, 0.17, 0.35, 0.60].some(function (edge, k) {
                if (pct < edge) { tier = k; return true; }
                return false;
              });
              x.rec_tier = "Top" + tier;
            });
          }
          rentState.items = reset ? incoming : rentState.items.concat(incoming);
          var cnt = $("mSegRentCount");
          if (cnt) cnt.textContent = rentState.total + " 套";
          if (listSeg === "rent" && $("mListSub")) {
            $("mListSub").textContent = "共 " + rentState.total + " 套租房 · 租金为月租（元/月）";
          }
          if (reset && !rentState.total) {
            box.innerHTML = '<div class="m-empty">🔑 当前条件下没有租房<br><span style="font-size:12px;">把区域或租金放宽一点试试。</span></div>';
            return;
          }
          paintRent(incoming, !reset);
        }).catch(function (e) {
          rentState.loading = false;
          if (box) box.innerHTML = '<div class="m-empty">租房接口没通<br><span style="font-size:12px;">' + esc(e.message || "网络") + "</span></div>";
        });
      }

      // 参数输入框里按回车只是确认输入，绝不自动开始推演
      document.addEventListener("keydown", function (e) {
        if (e.key !== "Enter") return;
        var t = e.target;
        if (!t || !t.closest) return;
        if (t.closest("#leftPanel") && (t.tagName === "INPUT" || t.tagName === "SELECT")) {
          e.preventDefault();
          e.stopPropagation();
          if (t.tagName === "INPUT") t.blur();
        }
      }, true);

      // 手机 WebView 禁止页面缩放（地图内部的缩放仍交给 Leaflet）
      ["gesturestart", "gesturechange", "gestureend"].forEach(function (ev) {
        document.addEventListener(ev, function (e) { e.preventDefault(); }, { passive: false });
      });
      document.addEventListener("dblclick", function (e) { e.preventDefault(); }, { passive: false });

      var lifeMode = "rent-buy";

      function setLife(mode) {
        lifeMode = mode === "rent-only" ? "rent-only" : (mode === "own-buy" ? "own-buy" : "rent-buy");
        document.querySelectorAll("#lifePick [data-life]").forEach(function (b) {
          b.classList.toggle("on", b.getAttribute("data-life") === lifeMode);
        });
        var panel = $("leftPanel");
        if (panel) panel.classList.toggle("rent-only", lifeMode === "rent-only");
        var rp = $("rentSimPanel");
        if (rp) rp.style.display = lifeMode === "rent-only" ? "block" : "none";
      }

      function initRentFields() {
        var sel = $("rspWork");
        if (!sel) return;
        var code = ((window.HousingApp || {}).currentCity || {}).code || "450100";
        var cache = window.__workDistricts || (window.__workDistricts = {});
        var fill = function (ds) {
          ds = ds || [];
          sel.innerHTML = '<option value="">不设置（按市中心估算）</option>' + ds.map(function (d) {
            return '<option value="' + esc(d.name) + '" data-lat="' + d.lat + '" data-lng="' + d.lng + '">' +
              esc(d.name) + "</option>";
          }).join("");
          sel.dataset.ready = ds.length ? "1" : "";
        };
        if (cache[code] && cache[code].length) { fill(cache[code]); return; }
        fetch(((window.HousingApp || {}).apiHost || "") + "/api/cities/" + code + "/districts")
          .then(function (r) { return r.json(); })
          .then(function (j) {
            var ds = (j && j.data) || [];
            if (!ds.length && code !== "450100") {
              return fetch(((window.HousingApp || {}).apiHost || "") + "/api/cities/450100/districts")
                .then(function (r2) { return r2.json(); })
                .then(function (j2) { return (j2 && j2.data) || []; });
            }
            return ds;
          })
          .then(function (ds) {
            cache[code] = ds || [];
            fill(cache[code]);
          })
          .catch(function () { fill([]); });
      }

      function openRentSim(presetBudget) {
        setTab("sim");
        setScreen("params");
        setLife("rent-only");
        initRentFields();
        if (presetBudget) {
          var b = $("rspBudget");
          if (b) b.value = Math.round(presetBudget);
        }
      }

      function runRentSim() {
        var income = Number(($("rspIncome") || {}).value) || 0;
        var expense = Number(($("rspExpense") || {}).value) || 0;
        var budgetEl = $("rspBudget");
        var budget = budgetEl ? Number(budgetEl.value) || 0 : 0;
        if (!budget && income > 0) {
          var suggest = Math.min(income * 0.3, Math.max(500, income - expense - 500));
          budget = Math.round(suggest / 100) * 100;
        }
        var workSel = $("rspWork");
        var opt = workSel && workSel.options[workSel.selectedIndex];
        rentState.work = opt && opt.value
          ? { name: opt.value, lat: Number(opt.getAttribute("data-lat")), lng: Number(opt.getAttribute("data-lng")) }
          : null;
        rentState.budget = budget;
        rentState.area = Number(($("rspArea") || {}).value) || 45;
        rentState.rooms = ($("rspRooms") || {}).value || "";
        rentState.maxCommute = Number(($("rspCommute") || {}).value) || 0;
        rentState.type = ($("rspType") || {}).value || "";
        rentState.sort = "recommend";
        rentState.district = "";
        rentState.q = "";
        rentState.rec = true;
        setTab("list");
        setListSeg("rent");
        loadRent(true);
        if ($("mListSub")) {
          $("mListSub").textContent = "按 " + (budget || "不限") + " 元/月 · " +
            (rentState.area || "") + "㎡ · " + (rentState.rooms ? rentState.rooms + " 室" : "户型不限") +
            " · 已按推荐指数排好前 60 套";
        }
        if (window.HousingApp && window.HousingApp.toast) {
          window.HousingApp.toast(income > 0
            ? "按收入 " + Math.round(income) + "、预算 " + budget + " 元排好了"
            : "按预算 " + budget + " 元排好了");
        }
      }

      (function bindLife() {
        var box = $("lifePick");
        if (box) box.addEventListener("click", function (e) {
          var b = e.target.closest ? e.target.closest("[data-life]") : null;
          if (b) setLife(b.getAttribute("data-life"));
        });
        var rb = $("rentRunBtn");
        if (rb) rb.onclick = runRentSim;
      })();

      function openRentDetail(x) {
        if (!x) return;
        closeOtherViews("listing");
        var cover = (x.image_key && window.JWAssets && window.JWAssets.rent)
          ? window.JWAssets.rent(x.rent_id) : "";
        var tags = (x.tags || []).map(function (t) { return '<span class="up-tag">' + esc(t) + "</span>"; }).join("");
        var body = document.getElementById("lpBody");
        var page = document.getElementById("listingPage");
        var title = document.getElementById("lpTitle");
        if (title) title.textContent = (x.community || "租房") + " · 租房";
        body.innerHTML =
          detailPromoHtml({ id: x.id, rent_id: x.rent_id }, "top") +
          '<div class="lp-price"><b>' + Math.round(x.rent_month) + '</b><span> 元/月 · ' +
          esc(x.rent_type || "") + " · " + (x.area_sqm ? Number(x.area_sqm).toFixed(0) + " ㎡" : "面积未知") +
          "</span></div>" +
          '<div class="up-tags">' + tags + "</div>" +
          (cover ? '<div class="up-plan-img" style="margin-top:10px;"><img src="' + cover + '" alt="租房照片" onerror="this.parentNode.remove()"></div>' : "") +
          '<div class="lp-facts">' +
          '<div><div class="k">户型</div><div class="v">' + (x.bedrooms ? x.bedrooms + " 室" + (x.living_rooms ? x.living_rooms + " 厅" : "") : "—") + "</div></div>" +
          '<div><div class="k">面积</div><div class="v">' + (x.area_sqm ? x.area_sqm + " ㎡" : "—") + "</div></div>" +
          '<div><div class="k">朝向</div><div class="v">' + esc(x.orientation || "—") + "</div></div>" +
          '<div><div class="k">楼层</div><div class="v">' + esc(x.floor_info || "—") + "</div></div>" +
          '<div><div class="k">区域</div><div class="v">' + esc(x.district_text || "—") + "</div></div>" +
          '<div><div class="k">方式</div><div class="v">' + esc(x.rent_type || "—") + "</div></div>" +
          "</div>" +
          (x.title ? '<div class="lp-sec">房源描述</div><div class="lp-desc">' + esc(x.title) + "</div>" : "") +
          (x.facilities ? '<div class="lp-sec">配套</div><div class="lp-note">' + esc(x.facilities) + "</div>" : "") +
          (x.commute ? '<div class="lp-sec">通勤</div><div class="lp-note">' + esc(x.commute) + "</div>" : "") +
          '<div class="lp-note">来源：' + esc(x.source_platform || "") + "（本地保存页）。这套租房没有坐标，地图和按工作地点算的通勤评分暂时用不了。</div>" +
          detailPromoHtml({ id: x.id, rent_id: x.rent_id }, "bottom") +
          '<div class="lp-end-gap"></div>';
        var foot = document.getElementById("lpFoot");
        if (foot) {
          foot.innerHTML = '<div class="lp-actions">' +
            '<button type="button" class="lp-btn" id="rentClose">关闭</button>' +
            '<button type="button" class="lp-btn primary" id="rentUse">用这个租金推演</button></div>';
          var c = document.getElementById("rentClose");
          if (c) c.onclick = function () { closeListingPage(); };
          var u = document.getElementById("rentUse");
          if (u) u.onclick = function () {
            closeListingPage();
            openRentSim(Math.round(x.rent_month));
          };
        }
        if (page) page.classList.add("on");
        document.body.classList.add("listing-open");
        body.scrollTop = 0;
        body.querySelectorAll("[data-promo-detail]").forEach(function (b) {
          b.onclick = function () {
            closeListingPage();
            setTab("sim");
            setScreen("params");
            setLife("rent-buy");
          };
        });
      }

      function openRentFilter(kind) {
        var F = window.JWFilter;
        if (!F) return;
        var bands = RENT_BANDS.filter(function (b) { return b.label !== "不限"; });
        var st = {
          rDistrict: rentState.district || "",
          rBand: (rentState.min || rentState.max) ? (rentState.min + "-" + rentState.max) : "",
          rRooms: rentState.rooms || "",
          rType: rentState.type || "",
          rSort: rentState.sort || "default"
        };
        var ds = (rentFacetsCache && rentFacetsCache.districts) || [];
        F.open({
          state: st,
          title: "租房筛选",
          build: function () {
            return [
              { type: "chips", key: "rDistrict", label: "区域", multi: false,
                options: [{ v: "", t: "不限" }].concat(ds.map(function (d) {
                  return { v: d.name, t: d.name + "（" + d.n + "）" };
                })) },
              { type: "chips", key: "rBand", label: "月租", multi: false,
                options: [{ v: "", t: "不限" }].concat(bands.map(function (b) {
                  return { v: b.min + "-" + b.max, t: b.label };
                })) },
              { type: "chips", key: "rRooms", label: "户型", multi: false,
                options: [{ v: "", t: "不限" }, { v: "1", t: "1 室" }, { v: "2", t: "2 室" },
                          { v: "3", t: "3 室" }, { v: "4", t: "4 室+" }] },
              { type: "chips", key: "rType", label: "方式", multi: false,
                options: [{ v: "", t: "不限" }, { v: "整租", t: "整租" }, { v: "合租", t: "合租" },
                          { v: "独栋公寓", t: "独栋公寓" }] },
              { type: "chips", key: "rSort", label: "排序", multi: false,
                options: [{ v: "default", t: "最新" }, { v: "recommend", t: "推荐优先" },
                          { v: "priceAsc", t: "租金从低到高" },
                          { v: "priceDesc", t: "租金从高到低" }, { v: "areaDesc", t: "面积从大到小" }] }
            ];
          },
          onConfirm: function (c) {
            rentState.district = c.rDistrict || "";
            if (c.rBand) {
              var pp = String(c.rBand).split("-");
              rentState.min = Number(pp[0]) || 0;
              rentState.max = Number(pp[1]) || 0;
            } else { rentState.min = 0; rentState.max = 0; }
            rentState.rooms = c.rRooms || "";
            rentState.type = c.rType || "";
            rentState.sort = c.rSort || "default";
            if (rentState.sort === "recommend") {
              rentState.rec = true;
              if (!rentState.work) {
                var city = (window.HousingApp || {}).currentCity || {};
                rentState.work = { name: city.name || "市中心", lat: city.lat, lng: city.lng };
              }
            } else {
              rentState.rec = false;
            }
            loadRent(true);
            paintRentFilterLabels();
          }
        });
      }

      function paintRentFilterLabels() {
        var d = $("rfDistrict"), r = $("rfRent"), ro = $("rfRooms"), t = $("rfType"), s = $("rfSort");
        if (d) d.textContent = rentState.district || "区域";
        if (r) {
          var b = RENT_BANDS.find(function (x) { return x.min === rentState.min && x.max === rentState.max; });
          r.textContent = (b && b.label !== "不限") ? b.label : "租金";
        }
        if (ro) ro.textContent = rentState.rooms ? rentState.rooms + " 室" : "户型";
        if (t) t.textContent = rentState.type || "方式";
        if (s) s.textContent = rentState.rec ? "推荐优先" : rentState.sort === "priceAsc" ? "租金↑" : rentState.sort === "priceDesc" ? "租金↓" : rentState.sort === "areaDesc" ? "面积↓" : "排序";
      }

      function bindRent() {
        var bar = $("mRentBar");
        if (bar) bar.addEventListener("click", function (e) {
          var b = e.target.closest ? e.target.closest("[data-rf]") : null;
          if (b) openRentFilter(b.getAttribute("data-rf"));
        });
        var simBtn = $("rentSimBtn");
        if (simBtn) simBtn.onclick = function () { openRentSim(); };
        var body = $("mRentBody");
        if (body) body.addEventListener("click", function (e) {
          var card = e.target.closest ? e.target.closest("[data-rent]") : null;
          if (!card) return;
          var it = rentState.items[Number(card.getAttribute("data-rent"))];
          if (it) openRentDetail(it);
        });
        fetch(((window.HousingApp || {}).apiHost || "") + "/api/rent/facets?city_code=450100")
          .then(function (r) { return r.json(); })
          .then(function (j) { if (j && j.ok) rentFacetsCache = j.data; })
          .catch(function () { });
      }
      bindRent();

      /* ---------- 二手 / 新房 分段开关 ---------- */
      let listSeg = "used";

      function setListSeg(s) {
        listSeg = (s === "new" || s === "rent") ? s : "used";
        document.querySelectorAll("#mListSeg [data-seg]").forEach((b) => {
          b.classList.toggle("on", b.getAttribute("data-seg") === listSeg);
        });
        const pu = $("mPaneUsed"), pn = $("mPaneNew"), pr = $("mPaneRent");
        if (pu) pu.style.display = listSeg === "used" ? "" : "none";
        if (pn) pn.style.display = listSeg === "new" ? "" : "none";
        if (pr) pr.style.display = listSeg === "rent" ? "" : "none";
        const lfBar = $("mListFilter");
        if (lfBar) lfBar.style.display = listSeg === "rent" ? "none" : "";
        const rb = $("mRentBar");
        if (rb) rb.style.display = listSeg === "rent" ? "flex" : "none";
        if (listSeg === "new") paintNewhome();
        else if (listSeg === "rent") loadRent(true);
        else $("mListSub").textContent = usedSubText;
      }

      (function bindListSeg() {
        const seg = $("mListSeg");
        if (!seg) return;
        seg.addEventListener("click", (e) => {
          const b = e.target && e.target.closest ? e.target.closest("[data-seg]") : null;
          if (!b) return;
          setListSeg(b.getAttribute("data-seg"));
        });
      })();

      (function bindProjectBox() {
        const box = $("mHuxing");
        if (!box) return;
        box.addEventListener("click", (e) => {
          const card = e.target && e.target.closest ? e.target.closest("[data-proj]") : null;
          if (!card) return;
          const p = mProjectRows[Number(card.getAttribute("data-proj"))];
          if (p) openListingDetailByData(projectToData(p), "list");
        });
      })();

      (function bindMatchBox() {
        const box = $("mMatchBox");
        if (!box) return;
        box.addEventListener("click", (e) => {
          const btn = e.target && e.target.closest ? e.target.closest("[data-use]") : null;
          if (!btn) return;
          useMatchRow(Number(btn.getAttribute("data-use")));
        });
      })();

      /* ---------- V10.0 我的 / 设置 / 资料 / 统计 已拆到 js/78-me.js ----------
         这里只留薄包装：92-mobile 里的旧调用点不用一个个改，逻辑都在模块里。 */
      function showJwModal(html) { if (window.JWUI) window.JWUI.show(html); }
      function renderMe() { if (window.JWMe) window.JWMe.renderMe(); }
      function openSettings() { if (window.JWMe) window.JWMe.openSettings(); }
      function closeSettings() { if (window.JWMe) window.JWMe.closeSettings(); }
      function openStat(kind) { if (window.JWMe) window.JWMe.openStat(kind); }
      function openProfileEdit() { if (window.JWMe) window.JWMe.openProfileEdit(); }
      function renderMsg() { if (window.JWMsg) window.JWMsg.render(); else if (window.JWMe) window.JWMe.renderMe(); }

      /* ---------- 前 7 套方案（默认只给这些，大表收起来） ---------- */
      let schemeLists = null;
      const TAB_ORDER = ["tab-comp", "tab-comfort", "tab-wealth", "tab-steady", "tab-speed", "tab-aggressive", "tab-all"];

      function buildSchemeLists(res) {
        const all = res.all_scheme || [];
        const byKey = (k) => all.slice().sort((a, b) => (b[k] || 0) - (a[k] || 0)).slice(0, 20);
        const sb = res.style_boards || {};
        schemeLists = {
          "tab-comp": res.top_comprehensive || [],
          "tab-comfort": byKey("comfort_score"),
          "tab-wealth": byKey("net_worth_end_wan"),
          "tab-steady": sb["稳健型"] || [],
          "tab-speed": sb["速度型"] || [],
          "tab-aggressive": sb["进取型"] || [],
          "tab-all": all.slice().sort((a, b) => (b.comprehensive_score || 0) - (a.comprehensive_score || 0))
        };
        schemeLists.__total = all.length;
      }

      function activeTabId() {
        const tabs = Array.prototype.slice.call(document.querySelectorAll("#tabWrap .tab"));
        const i = tabs.findIndex((t) => t.classList.contains("active"));
        return TAB_ORDER[i < 0 ? 0 : i] || "tab-comp";
      }

      function monthlyPayFor(it) {
        try {
          const sm = schemeMonthly(it);
          const fundM = Number(nv("monthIncomeNet") || 0) * Number(nv("housingFundPct") || 0) / 100;
          return Math.max(0, Math.round(sm.monthly - Math.min(sm.monthly, fundM)));
        } catch (_) { return null; }
      }

      function renderSchemeCards() {
        const box = $("mSchemes");
        if (!box || !schemeLists) return;
        const list = (schemeLists[activeTabId()] || []).slice(0, 7);
        if (!list.length) {
          box.innerHTML = '<div class="m-empty">这个视角暂时没有可行方案。</div>';
          return;
        }
        const rows = list.map((it, i) => {
          const pay = monthlyPayFor(it);
          return '<button class="m-scheme" data-scheme="' + i + '">' +
            '<span class="rank">' + (i + 1) + "</span>" +
            '<span class="main"><b>租 ' + it.rent_year + " 年 · 贷 " + it.loan_year + " 年</b>" +
            "<small>首付 " + wan(it.down_payment_wan) + " 万 · 每月 " +
            (pay == null ? "—" : pay.toLocaleString()) + " 元</small></span>" +
            '<span class="score">' + wan(it.comprehensive_score, 1) + "<span>分</span></span>" +
            "</button>";
        }).join("");
        box.innerHTML = rows +
          '<button class="m-show-all" data-mact="show-all">看全部 ' + (schemeLists.__total || 0) + " 个方案（大表）</button>";
      }

      /* ---------- 地图控件：缩放 + 选城市（V12 已搬到 js/76-map.js） ----------
         这里只留三个薄包装：92 里还有别的地方（事件委托、data-mact）要调它们。 */
      function openCitySheet() { window.JWMapChrome.openCitySheet(); }

      function closeCitySheet() { window.JWMapChrome.closeCitySheet(); }

      function bindMapChrome() {
        window.JWMapChrome.init({
          $: $,
          esc: esc,
          setTab: setTab,
          isMobile: isMobile,
          renderSchemeCards: renderSchemeCards,
          activeTabId: activeTabId,
          getSchemeLists: function () { return schemeLists; }
        });
      }

      /* ---------- 与既有流程的接口 ---------- */
      /**
       * 朋友的原话：先说答案，再说为什么。
       * 所以手机上把「方案 / 图 / 解释」提到结论卡后面，
       * 长分析（薪资曲线、城市与通勤、模型假设）留在最后。
       */
      function arrangeResult(isMob) {
        const rp = $("rightPanel");
        if (!rp) return;
        document.body.classList.remove("m-report-open");
        document.body.classList.remove("m-show-all");

        // 锚点：手机是结论卡；电脑是“你的方案”卡，没有就挂到标题下
        let anchor = isMob ? $("mSummary") : null;
        if (!anchor) {
          const cands = [$("anchorBox"), $("globalBestBox"), rp.querySelector(".panel-head")];
          anchor = cands.find((el) => el && getComputedStyle(el).display !== "none") || rp.firstElementChild;
        }
        if (!anchor) return;

        const chain = [
          $("globalBestBox"),
          $("viewBar"),
          $("mSchemes"),
          rp.querySelector(".m-scroll-hint"),
          $("tabContents"),
          rp.querySelector(".chart-toolbar"),
          $("chartDom"),
          $("aiReportBox")
        ];
        chain.forEach((el) => {
          if (!el || el === anchor) return;
          // 面板此刻可能还是 display:none，子元素的 computed display 全是 none，
          // 所以只按显式的 inline 开关判断（全局最优卡是 display:none 内联）
          if (el.id === "globalBestBox" && el.style.display === "none") return;
          rp.insertBefore(el, anchor.nextSibling);
          anchor = el;
        });
        const aw = rp.querySelector(".assumption-wrapper");
        if (aw) rp.appendChild(aw);
        // 入口要在报告最末：重排之后重新挂一次（它只动自己的位置，不改内容）
        if (window.__ensureMatchFooter) { try { window.__ensureMatchFooter(); } catch (_) { } }
      }

      function showMatchCoach() {
        if (!isMobile()) return;
        setArc(false);   // 让中间的 ＋ 露出来，和提示文案一致
        let c = document.getElementById("matchCoach");
        if (!c) {
          c = document.createElement("div");
          c.id = "matchCoach";
          c.className = "match-coach";
          c.textContent = "下一步：点中间「＋」，选「推荐匹配」，看看你的预算能买到哪些房";
          document.body.appendChild(c);
        }
        c.classList.add("on");
        const center = document.getElementById("mCenterBtn");
        if (center) center.classList.add("pulse");
        clearTimeout(c._t);
        c._t = setTimeout(() => {
          c.classList.remove("on");
          if (center) center.classList.remove("pulse");
        }, 9000);
      }

      function onResult(res) {
        if (!res) return;
        try {
          const n = Number(localStorage.getItem("jw_runs") || 0) + 1;
          localStorage.setItem("jw_runs", String(n));
        } catch (_) { }
        if (!isMobile()) { arrangeResult(false); return; }
        renderSummary(res);
        buildSchemeLists(res);
        setTimeout(showMatchCoach, 600);
        renderSchemeCards();
        arrangeResult(true);
        setScreen("result");
        setTab("sim");
        // ?expand=1：验收/分享时直接看全量（默认收成结论卡）
        if (new URLSearchParams(location.search).get("expand") === "1") setCompact(false);
      }

      /* ---------- 事件 ---------- */
      function bind() {
        const bar = $("mTabBar");
        if (bar) {
          bar.addEventListener("click", (e) => {
            const btn = e.target.closest(".m-tab");
            if (!btn) return;
            const t = btn.getAttribute("data-tab");
            setTab(t);
            if (t === "sim") body.dataset.mscreen = screen;
          });
        }

        document.addEventListener("click", (e) => {
          const t = e.target.closest("[data-mact]");
          if (!t) return;
          const act = t.getAttribute("data-mact");
          if (act === "params") { setTab("sim"); setScreen("params"); }
          else if (act === "compare") {
            const res = (window.HousingApp && HousingApp.currentResult) || null;
            const item = res ? (res.best || (res.top_comprehensive || [])[0]) : null;
            if (item && window.openModal) window.openModal(item);
          }
          else if (act === "expand") { setCompact(!compact); setTimeout(bumpViz, 60); }
          else if (act === "report") {
            const open = document.body.classList.toggle("m-report-open");
            t.textContent = open ? "收起完整解释 ↑" : "展开完整解释 ↓";
          }
          else if (act === "close-city") closeCitySheet();
          else if (act === "show-all") {
            const on = document.body.classList.toggle("m-show-all");
            t.textContent = on ? "收起大表，只看前 7 套" : ("看全部 " + ((schemeLists && schemeLists.__total) || 0) + " 个方案（大表）");
            if (on) bumpViz();
          }
          else if (act === "go-sim") { setTab("sim"); setScreen("params"); }
          else if (act === "go-match") { openMatchIfReady(); }
          else if (act === "go-rent") { openRentSim(); }
          else if (act === "go-map") { setTab("map"); }
          else if (act === "go-list") { setTab("list"); }
          else if (act === "go-collect") {
            const ct = document.getElementById("jwCollectToggle");
            if (ct) {
              ct.scrollIntoView({ behavior: "smooth", block: "center" });
              const card = ct.closest(".m-card");
              if (card) {
                card.style.transition = "box-shadow .3s";
                card.style.boxShadow = "0 0 0 2px rgba(251,191,36,.55)";
                setTimeout(() => { card.style.boxShadow = ""; }, 1400);
              }
            }
          }
          else if (act === "go-anchor") {
            setTab("sim"); setScreen("params");
            setTimeout(() => {
              const g = $("anchorGroup");
              if (g) { g.open = true; g.scrollIntoView({ behavior: "smooth", block: "center" }); }
            }, 120);
          }
          else if (act === "reset") {
            const b = $("resetParamBtn");
            if (b) b.click();
            renderMe();
          }
        });

        window.addEventListener("resize", () => {
          if (!isMobile()) {
            body.classList.remove("m-compact");
            body.removeAttribute("data-mtab");
            body.removeAttribute("data-mscreen");
          } else if (!body.dataset.mtab) {
            body.dataset.mtab = "map";
            body.dataset.mscreen = "params";
            paintTabs();
          }
        });

        if (window.MQ && MQ.addEventListener) MQ.addEventListener("change", () => window.dispatchEvent(new Event("resize")));
      }

      /* ---------- V14 分享链接：?listing=<id> 直接打开那套房 ---------- */
      function openSharedListing(id, tries) {
        tries = tries === undefined ? 12 : tries;
        if (window.JWL && window.__openListingCard) {
          window.JWL.detail(id).then((item) => {
            if (item) window.__openListingCard(item);
            else if (window.showToast) window.showToast("这套房不在了（可能已下架）");
          }).catch(() => {
            if (window.showToast) window.showToast("取不到这套房，检查网络后再试");
          });
          return;
        }
        if (tries <= 0) return;
        setTimeout(() => openSharedListing(id, tries - 1), 400);
      }

      // 地图换城市后：首页列表跟着刷新（否则会停在上一座城市的房源）
      window.__onCityChanged = function () {
        try {
          if (document.body.dataset.mtab === "list") ensureListings();
          else {
            ensureMatch();
            paintNewhome();
          }
        } catch (_) { }
      };

      function bindHome() {
        var hq = $("homeQuick");
        if (hq) hq.addEventListener("click", function (e) {
          var b = e.target.closest("[data-hq]");
          if (!b) return;
          var k = b.getAttribute("data-hq");
          if (k === "used" || k === "new") {
            setTab("list");
            setListSeg(k);
            var sc = $("mScreenList");
            if (sc) sc.scrollTop = 0;
          } else if (k === "search") {
            setTab("list");
            var i = $("mListSearch");
            if (i) i.focus();
          } else if (k === "sim") {
            setTab("sim");
            setScreen("params");
          } else if (k === "fav") {
            setTab("me");
            setTimeout(function () { if (window.JWMe) window.JWMe.openStat("favs"); }, 350);
          }
        });
        var rz = $("rentZeroBtn");
        if (rz) rz.onclick = function () {
          var el = $("rentBase");
          if (el) { el.value = 0; el.dispatchEvent(new Event("input", { bubbles: true })); }
          if (window.HousingApp && window.HousingApp.toast) {
            window.HousingApp.toast("已设为：自有住房，不租房");
          }
        };
        var hb = $("homeSimBanner");
        if (hb) hb.onclick = function () {
          setTab("sim");
          setScreen("params");
        };
        var hc = $("homeCity");
        if (hc) hc.onclick = function () {
          // 直接在首页弹城市列表，不把人先扔到地图
          try { window.JWMapChrome.openCitySheet(); } catch (_) { setTab("map"); }
        };
      }

      function init() {
        bind();
        bindMapChrome();
        if (!isMobile()) return;
        bindHome();
        setTab("list", { silent: true });
        const q = new URLSearchParams(location.search);
        const qt = q.get("tab");
        if (qt && ["map", "sim", "list", "me"].indexOf(qt) >= 0) setTab(qt, { silent: true });
        if (q.get("mscreen") === "result") { screen = "result"; body.dataset.mscreen = "result"; setCompact(true); }
        if (q.get("expand") === "1") setCompact(false);
        const lid = q.get("listing");
        if (lid) setTimeout(() => openSharedListing(lid), 900);
      }

      window.MApp = {
        init: init,
        setTab: setTab,
        setScreen: setScreen,
        setCompact: setCompact,
        renderSummary: renderSummary,
        renderMe: renderMe,
        onResult: onResult,
        onListings: onListings,
        openListing: openListingCard,
        openMatchPanel: openMatchPanel,
        openRentSim: openRentSim,
        setArc: setArc,
        get tab() { return tab; },
        get screen() { return screen; }
      };

      init();
    })();
  
/* ============================================================
   🏠 户型详情页（V9.9，独立模块）
   ------------------------------------------------------------
   为什么单独一个文件：
     用户原话："点进去居然直接跳推演，我们作为买房卖房的 App，
     用户居然查看不了详细的房子信息。"
     所以先给"看"，再给"算"：这里只负责把一套户型的信息摊开，
     "用这套户型去推演"是页面最底部的一个明确动作，不是入口。

   这个模块只做两件事：
     · render(container, ctx)  —— 把 HTML 画出来（纯视图，不碰状态机）
     · bind(root, handlers)    —— 把按钮接上回调（回调由 92-mobile 提供）
   好处：页面结构可以单独改、单独测，不用动主状态机。
   ============================================================ */
(function () {
  "use strict";

  var esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  };
  var wan = function (v, d) {
    return (v == null || isNaN(v)) ? "—" : Number(v).toFixed(d === undefined ? 1 : d);
  };
  var num = function (v) { var n = Number(v); return isFinite(n) ? n : 0; };

  function monthly(loanYuan, rate, years) {
    if (!(loanYuan > 0) || !(years > 0)) return 0;
    var r = num(rate) / 100 / 12;
    var n = years * 12;
    if (r <= 0) return loanYuan / n;
    return loanYuan * r * Math.pow(1 + r, n) / (Math.pow(1 + r, n) - 1);
  }

  function facts(p, h) {
    var built = num(h.area);
    var live = built > 0 ? Math.round(built * 0.78 * 10) / 10 : 0;
    var total = num(h.total);
    var pps = total > 0 && built > 0 ? Math.round(total * 10000 / built) : num(p.price);
    return { built: built, live: live, total: total, pps: pps };
  }

  function render(container, ctx) {
    var p = ctx.project || {};
    var h = ctx.unit || {};
    var f = facts(p, h);
    var down = f.total > 0 ? f.total * 0.3 : 0;
    var loan = f.total > 0 ? f.total * 0.7 * 10000 : 0;
    var rate = num(ctx.loanRate) || 3.9;
    var m30 = monthly(loan, rate, 30);
    var m20 = monthly(loan, rate, 20);
    var poiItems = ctx.poiItems || [];
    var counts = {};
    poiItems.forEach(function (it) {
      var k = it.kind || "life";
      counts[k] = counts[k] || { n: 0, label: it.kind_label || k };
      counts[k].n += 1;
    });
    var poiChips = Object.keys(counts).slice(0, 8).map(function (k) {
      return '<span class="poi-chip">' + esc(counts[k].label) + " " + counts[k].n + "</span>";
    }).join("");

    var assets = window.JWAssets || {};
    var lid = p.loupan_id || "";
    var cover = (p.has_cover && lid && assets.project) ? assets.project(lid) : "";
    var planUrl = (h.plan && assets.plan) ? assets.plan(h.plan) : "";
    var gallery = [];
    if (cover) gallery.push(cover);
    var photoN = Math.min(Number(p.photos) || 0, 8);
    for (var gi = 0; gi < photoN; gi++) {
      if (lid && assets.projectPhoto) gallery.push(assets.projectPhoto(lid, gi));
    }
    (p.onsale_ids || []).slice(0, 4).forEach(function (hid) {
      if (assets.onsale) gallery.push(assets.onsale(hid));
    });

    var addr = [p.district || "", p.block || "", p.address || ""].filter(Boolean).join(" · ");
    var tags = [
      p.sale_status || "在售",
      p.property_type || "",
      ctx.decoration === "finished" ? "带装修" : "毛坯"
    ].filter(Boolean).map(function (t) { return '<span class="up-tag">' + esc(t) + "</span>"; }).join("");

    var factsRows = [
      ["户型", h.room || "—"],
      ["建面", f.built > 0 ? wan(f.built, 1) + " ㎡" : "—"],
      ["套内", f.live > 0 ? wan(f.live, 1) + " ㎡" : "—"],
      ["得房率", f.built > 0 ? "约 78%（公摊 22%）" : "—"],
      ["朝向", h.orient || "来源里没写"],
      ["装修", ctx.decoration === "finished" ? "带装修" : "毛坯（要自己装）"]
    ];
    var projectRows = [
      ["楼盘", p.name || "—"],
      ["区域", p.district || "—"],
      ["板块", p.block || "—"],
      ["类型", p.property_type || "—"],
      ["开盘", p.open_date || "—"],
      ["开发商", p.developer || "—"],
      ["物业费", num(p.property_fee) > 0 ? wan(p.property_fee, 1) + " 元/㎡·月" : "—"],
      ["地址", addr || "—"]
    ];

    var html =
      '<div class="up-price"><b>' + (f.total > 0 ? wan(f.total) + " 万" : "暂无参考价") + "</b>" +
      '<span>' + (f.pps > 0 ? Math.round(f.pps).toLocaleString() + " 元/㎡（建筑面积）" : "单价未公布") +
      " · 参考价，不是成交价</span></div>" +
      '<div class="up-tags">' + tags + "</div>" +
      '<div class="up-grid">' + factsRows.map(function (r) {
        return '<div><div class="k">' + r[0] + '</div><div class="v">' + esc(r[1]) + "</div></div>";
      }).join("") + "</div>" +
      '<div class="lp-sec">首付与月供<span class="poi-hint">按 3 成首付、商贷利率 ' + wan(rate, 1) + "%</span></div>" +
      '<div class="lp-quick">' +
      '<div class="q"><b>' + (down > 0 ? wan(down) : "—") + " 万</b><span>首付 3 成</span></div>" +
      '<div class="q"><b>' + (m30 ? Math.round(m30).toLocaleString() : "—") + " 元</b><span>贷 30 年月供</span></div>" +
      '<div class="q"><b>' + (m20 ? Math.round(m20).toLocaleString() : "—") + " 元</b><span>贷 20 年月供</span></div>" +
      "</div>" +
      '<div class="lp-note">月供是估算：真实利率、组合贷、公积金抵扣会在推演里逐月算。</div>' +
      '<div class="lp-sec">户型图<span class="poi-hint">' + (planUrl ? "点击可放大" : "暂未收录") + "</span></div>" +
      (planUrl
        ? '<div class="up-plan up-plan-img"><button type="button" class="up-shot" data-img="' + planUrl + '">' +
          '<img loading="lazy" src="' + planUrl + '" alt="户型图" onerror="this.parentNode.remove()"></button></div>'
        : '<div class="up-plan"><span>户型图暂未收录</span>' +
          '<small>我们只展示来源里有的信息，不画假图。面积、户型、朝向是页面标价口径。</small></div>') +
      (gallery.length
        ? '<div class="lp-sec">楼盘实景<span class="poi-hint">' + gallery.length + " 张</span></div>" +
          '<div class="up-gallery">' + gallery.map(function (u) {
            return '<button type="button" class="up-shot" data-img="' + u + '">' +
              '<img loading="lazy" src="' + u + '" alt="楼盘实景"></button>';
          }).join("") + "</div>"
        : "") +
      '<div class="lp-sec">楼盘信息</div>' +
      '<div class="up-rows">' + projectRows.map(function (r) {
        return '<div class="up-row"><span>' + r[0] + "</span><b>" + esc(r[1]) + "</b></div>";
      }).join("") + "</div>" +
      '<div class="lp-sec">周边设施<span class="poi-hint">' +
      (poiItems.length ? poiItems.length + " 个点 · 直线距离" : "打开后可在地图上查看") + "</span></div>" +
      (poiChips ? '<div class="poi-chips">' + poiChips + "</div>" : "") +
      '<button type="button" class="lp-poi-map" id="upPoiMap">在地图上查看这套房源的周边 →</button>' +
      '<div class="lp-note">位置精度：精确到小区（楼盘坐标）。周边是直线距离，不是步行时间。</div>';

    container.innerHTML = html;
    return f;
  }

  function bind(root, handlers) {
    var h = handlers || {};
    var on = function (id, fn) {
      var el = root.querySelector("#" + id);
      if (el && fn) el.onclick = fn;
    };
    on("upPoiMap", h.onMap);
    root.querySelectorAll("[data-img]").forEach(function (b) {
      b.onclick = function () {
        var u = b.getAttribute("data-img");
        if (u && window.JWOpenImage) window.JWOpenImage(u);
      };
    });
  }

  window.JWUnitPage = { render: render, bind: bind, monthly: monthly };
})();

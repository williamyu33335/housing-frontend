/* ============================================================
   🗺️ 地图控件（V12.0，从 92-mobile.js 拆出）
   ------------------------------------------------------------
   拆的是"缩放 / 换城市 / 城市列表"这一块：它只跟地图和 DOM 打交道，
   不碰推演状态，是 92 里最适合先搬出来的一段。
   拆法：不复制逻辑，只是换一个文件住；初始化时把 92 里的工具函数传进来，
   所以 setTab、renderSchemeCards 的行为和以前完全一样。

   以后 77-result.js 会用同样的方式搬「结论卡 / 方案卡」。
   ============================================================ */
(function () {
  "use strict";

  var deps = null;

  function $(id) { return deps.$(id); }
  function esc(s) { return deps.esc(s); }

  function renderCityList(keyword) {
    var box = $("mCityList");
    if (!box) return;
    var ha = window.HousingApp || {};
    var db = (ha.cityDb || []).slice().sort(function (a, b) { return (a.tier || 9) - (b.tier || 9); });
    var kw = String(keyword || "").trim();
    var rows = db.filter(function (c) { return !kw || c.name.indexOf(kw) >= 0; });
    if (!rows.length) {
      box.innerHTML = '<div class="m-empty">没有这个城市。<br><span style="font-size:12px;">我们只有 42 个城市有基准数据。</span></div>';
      return;
    }
    box.innerHTML = rows.map(function (c) {
      return '<div class="m-city-row" data-city="' + esc(c.code) + '">' +
        "<span>" + esc(c.name) + ' <small>' + (c.tier ? c.tier + " 线" : "") + "</small></span>" +
        '<small>均价 ' + (c.price ? Math.round(c.price).toLocaleString() : "--") + " 元/㎡</small></div>";
    }).join("");
  }

  function openCitySheet() {
    renderCityList("");
    var s = $("mCitySearch");
    if (s) s.value = "";
    var mask = $("mSheetMask");
    var sheet = $("mCitySheet");
    if (mask) mask.classList.add("on");
    if (sheet) sheet.classList.add("on");
  }

  function closeCitySheet() {
    var mask = $("mSheetMask");
    var sheet = $("mCitySheet");
    if (mask) mask.classList.remove("on");
    if (sheet) sheet.classList.remove("on");
  }

  function bind() {
    var btn = $("mCityBtn");
    if (btn) btn.addEventListener("click", openCitySheet);

    var locBtn = $("mLocateBtn");
    if (locBtn) locBtn.addEventListener("click", function () {
      var ha = window.HousingApp || {};
      if (!navigator.geolocation) { ha.toast && ha.toast("这台设备不支持定位"); return; }
      locBtn.disabled = true;
      navigator.geolocation.getCurrentPosition(function (pos) {
        locBtn.disabled = false;
        var lat = pos.coords.latitude, lng = pos.coords.longitude;
        var best = null, bd = 1e9;
        (ha.cityDb || []).forEach(function (c) {
          if (!c.lat || !c.lng) return;
          var dy = c.lat - lat;
          var dx = (c.lng - lng) * Math.cos(lat * Math.PI / 180);
          var d = dx * dx + dy * dy;
          if (d < bd) { bd = d; best = c; }
        });
        if (best) {
          ha.applyCity(best);
          deps.setTab("map");
          if (ha.resizeViz) ha.resizeViz();
          ha.toast && ha.toast("已定位到最近的城市：" + best.name);
        } else {
          ha.toast && ha.toast("没找到离你最近的城市");
        }
      }, function (err) {
        locBtn.disabled = false;
        var ha2 = window.HousingApp || {};
        ha2.toast && ha2.toast(err && err.code === 1 ? "没有定位权限，去系统设置里打开" : "定位失败，稍后再试");
      }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
    });

    var vecBtn = $("mVecBtn");
    if (vecBtn) {
      var setVec = function (on) {
        vecBtn.classList.toggle("on", on);
        document.body.classList.toggle("vec-off", !on);
      };
      setVec(true);
      vecBtn.addEventListener("click", function () {
        setVec(document.body.classList.contains("vec-off"));
      });
      // 地图可能还没建好（76 在地图初始化之前绑定），轮询等它出现
      (function hookVec(times) {
        var m0 = (window.HousingApp || {}).map;
        if (!m0) {
          if (times > 0) setTimeout(function () { hookVec(times - 1); }, 300);
          return;
        }
        var syncFar = function () {
          document.body.classList.toggle("vec-far", m0.getZoom() < 8);
        };
        m0.on("zoomend", syncFar);
        syncFar();
      })(30);
    }

    var zoom = $("mZoomBtns");
    if (zoom) {
      zoom.addEventListener("click", function (e) {
        var b = e.target.closest("[data-mapact]");
        if (!b) return;
        var m = (window.HousingApp || {}).map;
        if (!m) return;
        if (b.getAttribute("data-mapact") === "zoom-in") m.zoomIn(); else m.zoomOut();
      });
    }

    var mask = $("mSheetMask");
    if (mask) mask.addEventListener("click", closeCitySheet);

    var jump = document.querySelector(".m-scroll-jump");
    if (jump) {
      jump.addEventListener("click", function (e) {
        var b = e.target.closest("[data-scrolljump]");
        if (!b) return;
        var panel = $("leftPanel");
        if (!panel) return;
        panel.scrollTo({
          top: b.getAttribute("data-scrolljump") === "top" ? 0 : panel.scrollHeight,
          behavior: "smooth"
        });
      });
    }

    var schemes = $("mSchemes");
    if (schemes) {
      schemes.addEventListener("click", function (e) {
        var btn2 = e.target.closest("[data-scheme]");
        var lists = deps.getSchemeLists();
        if (!btn2 || !lists) return;
        var list = (lists[deps.activeTabId()] || []).slice(0, 7);
        var item = list[Number(btn2.getAttribute("data-scheme"))];
        if (item && window.openModal) window.openModal(item);
      });
    }

    var tabWrap = $("tabWrap");
    if (tabWrap) {
      tabWrap.addEventListener("click", function () {
        setTimeout(function () { if (deps.isMobile()) deps.renderSchemeCards(); }, 30);
      });
    }

    var search = $("mCitySearch");
    if (search) {
      if (window.JWSearch) window.JWSearch.bind(search, function () { renderCityList(search.value); }, { delay: 120 });
      else search.addEventListener("input", function (e) { renderCityList(e.target.value); });
    }

    var list = $("mCityList");
    if (list) {
      list.addEventListener("click", function (e) {
        var row = e.target.closest("[data-city]");
        if (!row) return;
        var code = row.getAttribute("data-city");
        var ha = window.HousingApp || {};
        var city = (ha.cityDb || []).find(function (c) { return String(c.code) === code; });
        if (!city) return;
        ha.applyCity(city);
        closeCitySheet();
        // 从首页选城市就留在首页；从地图选就留在地图
        deps.setTab(document.body.dataset.mtab || "list");
        if (ha.resizeViz) ha.resizeViz();
      });
    }
  }

  window.JWMapChrome = {
    init: function (d) { deps = d; bind(); },
    renderCityList: renderCityList,
    openCitySheet: openCitySheet,
    closeCitySheet: closeCitySheet
  };
})();

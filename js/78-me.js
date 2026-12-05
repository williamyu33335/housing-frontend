/* ============================================================
   👤 「我的」屏：主题 / 资料 / 统计 / 设置（V10.0，独立模块）
   ------------------------------------------------------------
   为什么从 92-mobile 里搬出来：
     92-mobile 已经 3000 多行，主题、头像、统计、设置这些跟地图和
     房源没有关系的代码再堆在里面，改一处要通读全文。
   这个模块只依赖：localStorage、全局 showToast、window.HousingApp。
   对外只暴露 window.JWMe 和 window.JWUI（弹窗）。
   ============================================================ */
(function () {
  "use strict";

  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  };
  var wan = function (v, d) {
    return (v == null || isNaN(v)) ? "—" : Number(v).toFixed(d === undefined ? 1 : d);
  };
  var toast = function (m) { try { window.showToast && window.showToast(m); } catch (_) { } };

  /* ---------------- 主题 ---------------- */
  var THEMES = [
    { key: "light", name: "白昼", bg: "#f4f6fb", accent: "#2563eb" },
    { key: "blue", name: "深空蓝", bg: "#0b1220", accent: "#38bdf8" },
    { key: "forest", name: "松林绿", bg: "#0b1512", accent: "#34d399" },
    { key: "sunset", name: "落日橙", bg: "#17100c", accent: "#fb923c" },
    { key: "ink", name: "石墨黑", bg: "#0a0a0b", accent: "#a3a3a3" },
    { key: "rose", name: "玫瑰紫", bg: "#150d12", accent: "#f472b6" }
  ];

  function currentTheme() {
    try { return localStorage.getItem("jw_theme") || "light"; } catch (_) { return "light"; }
  }

  function themeName() {
    var t = THEMES.find(function (x) { return x.key === currentTheme(); }) || THEMES[0];
    return t.name;
  }

  function applyTheme(key, save) {
    var t = THEMES.find(function (x) { return x.key === key; }) || THEMES[0];
    document.documentElement.dataset.theme = t.key;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", t.bg);
    if (save !== false) { try { localStorage.setItem("jw_theme", t.key); } catch (_) { } }
    try {
      if (window.Capacitor && Capacitor.Plugins && Capacitor.Plugins.StatusBar) {
        Capacitor.Plugins.StatusBar.setBackgroundColor({ color: t.bg });
      }
    } catch (_) { }
    var nameEl = document.getElementById("sThemeName");
    if (nameEl) nameEl.textContent = t.name;
    document.querySelectorAll("[data-theme-pick]").forEach(function (b) {
      b.classList.toggle("on", b.getAttribute("data-theme-pick") === t.key);
    });
    // 换主题要通知别的模块（参数分组的配色跟着换一组）
    try { document.dispatchEvent(new CustomEvent("jw:theme", { detail: { key: t.key } })); } catch (_) { }
  }

  function openThemePicker() {
    var cur = currentTheme();
    JWUI.show("<h3>主题颜色</h3><p class=\"m-sub\">状态栏、页面底色和按钮会一起变，选完自动保存。</p>" +
      '<div class="theme-grid">' + THEMES.map(function (t) {
        return '<button type="button" class="theme-swatch' + (t.key === cur ? " on" : "") +
          '" data-theme-pick="' + t.key + '"><i style="background:' + t.accent + '"></i>' + t.name + "</button>";
      }).join("") + "</div>");
    document.querySelectorAll("#jwModal [data-theme-pick]").forEach(function (b) {
      b.onclick = function () {
        applyTheme(b.getAttribute("data-theme-pick"), true);
        document.querySelectorAll("#jwModal [data-theme-pick]").forEach(function (x) {
          x.classList.toggle("on", x === b);
        });
      };
    });
  }

  /* ---------------- 本地资料 / 存储 ---------------- */
  var LS_PROFILE = "jw_profile";

  function getProfile() {
    try { return JSON.parse(localStorage.getItem(LS_PROFILE) || "{}") || {}; } catch (_) { return {}; }
  }
  function setProfile(p) {
    try { localStorage.setItem(LS_PROFILE, JSON.stringify(p || {})); } catch (_) { }
  }
  function readList(key) {
    try {
      var v = JSON.parse(localStorage.getItem(key) || "[]");
      return Array.isArray(v) ? v : [];
    } catch (_) { return []; }
  }

  /* ---------------- 云端：资料 / 头像 / 记录 ---------------- */
  var CLOUD = { summary: null, loading: false, at: 0 };

  function hostUrl() { return (window.API_HOST || "").replace(/\/$/, ""); }
  function authed() { return !!(window.JWAuth && window.JWAuth.isLoggedIn()); }
  function api(path, opts) {
    if (window.JWAuth && window.JWAuth.api) return window.JWAuth.api(path, opts);
    return Promise.reject(new Error("未登录"));
  }
  function avatarUrl(id, ver) {
    return hostUrl() + "/api/users/" + encodeURIComponent(id) + "/avatar?v=" + encodeURIComponent(ver || "0");
  }
  /* 浏览/收藏同步到云端；没登录就静默跳过，本机那份仍然留着 */
  function record(kind, ref, payload) {
    if (!authed() || ref === undefined || ref === null || ref === "") return;
    api("/api/me/records", {
      method: "POST",
      body: JSON.stringify({ kind: kind, ref: String(ref), payload: payload || null })
    }).catch(function () { });
  }
  function unrecord(kind, ref) {
    if (!authed() || !ref) return;
    api("/api/me/records?kind=" + encodeURIComponent(kind) + "&ref=" + encodeURIComponent(String(ref)),
      { method: "DELETE" }).catch(function () { });
  }
  function loadSummary() {
    if (!authed()) { CLOUD.summary = null; return Promise.resolve(null); }
    if (CLOUD.loading) return Promise.resolve(CLOUD.summary);
    CLOUD.loading = true;
    return api("/api/me/records/summary").then(function (j) {
      CLOUD.loading = false;
      if (j && j.ok) { CLOUD.summary = j.counts || null; CLOUD.at = Date.now(); }
      return CLOUD.summary;
    }).catch(function () { CLOUD.loading = false; return null; });
  }

  /* ---------------- 通用弹窗（别处也在用） ---------------- */
  function ensureJwModal() {
    var m = document.getElementById("jwModal");
    if (m) return m;
    m = document.createElement("div");
    m.id = "jwModal";
    m.innerHTML = '<div class="jwm-card"><button type="button" class="jw-close" data-jwm="close">✕</button>' +
      '<div id="jwModalBody"></div></div>';
    document.body.appendChild(m);
    m.addEventListener("click", function (e) {
      if (e.target === m || (e.target.closest && e.target.closest("[data-jwm='close']"))) {
        m.classList.remove("on");
      }
    });
    return m;
  }

  function showModal(html) {
    var m = ensureJwModal();
    document.getElementById("jwModalBody").innerHTML = html;
    m.classList.add("on");
  }
  function closeModal() {
    var m = document.getElementById("jwModal");
    if (m) m.classList.remove("on");
  }

  var JWUI = { show: showModal, close: closeModal };

  /* ---------------- 资料编辑（头像上传） ---------------- */
  function readSquareImage(file, size, cb) {
    var fr = new FileReader();
    fr.onload = function () {
      var img = new Image();
      img.onload = function () {
        try {
          var s = Math.min(img.width || 1, img.height || 1);
          var cv = document.createElement("canvas");
          cv.width = size; cv.height = size;
          var ctx = cv.getContext("2d");
          ctx.fillStyle = "#0b1220";
          ctx.fillRect(0, 0, size, size);
          ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
          cb(cv.toDataURL("image/jpeg", 0.82));
        } catch (_) { cb(null); }
      };
      img.onerror = function () { cb(null); };
      img.src = fr.result;
    };
    fr.onerror = function () { cb(null); };
    fr.readAsDataURL(file);
  }

  function openProfileEdit() {
    var p = getProfile();
    var user = window.JWAuth && window.JWAuth.user();
    var avatars = ["🏠", "🐟", "🌊", "🐱", "🚗", "🍊"];
    var picked = p.avatar || "🏠";
    var imgData = p.avatarImg || "";
    var cloudUrl = (user && user.avatar_at) ? avatarUrl(user.id, user.avatar_at) : "";
    var preview = function () {
      if (imgData) return '<img src="' + imgData + '" alt="头像">';
      if (cloudUrl) return '<img src="' + cloudUrl + '" alt="头像">';
      return esc(picked);
    };
    showModal("<h3>个人资料</h3>" +
      '<p class="m-sub">' + (authed()
        ? "头像、昵称、简介会同步到云端：聊天里对方看得到，手机号仍然只显示脱敏号。"
        : "还没登录，资料只存在这台手机上。登录后会自动同步一次。") + "</p>" +
      '<div class="jw-avatar-edit">' +
      '<div class="jw-avatar-big" id="jwAvatarBig">' + preview() + "</div>" +
      '<div class="jw-avatar-actions">' +
      '<button type="button" class="m-btn" id="jwAvatarPick">📷 上传照片</button>' +
      ((imgData || cloudUrl) ? '<button type="button" class="m-btn plain" id="jwAvatarDel">删除照片</button>' : "") +
      "</div></div>" +
      '<input type="file" id="jwAvatarFile" accept="image/*" style="display:none;">' +
      '<p class="m-sub" style="margin:6px 0 4px;">或者用下面的图标：</p>' +
      '<div class="jw-avatars">' + avatars.map(function (a) {
        return '<button type="button" class="' + (!imgData && !cloudUrl && a === picked ? "on" : "") +
          '" data-avatar="' + a + '">' + a + "</button>";
      }).join("") + "</div>" +
      '<label class="jw-field">昵称<input id="jwNick" maxlength="12" value="' +
      esc((user && user.nickname) || p.name || "本地用户") + '"></label>' +
      '<label class="jw-field">一句话简介（可选）<input id="jwBio" maxlength="40" value="' +
      esc((user && user.bio) || p.bio || "") + '" placeholder="例如：在南宁看第一套房"></label>' +
      '<label class="jw-field">常驻城市（可选）<input id="jwCity" maxlength="10" value="' +
      esc((user && user.city) || p.city || "") + '" placeholder="例如：南宁"></label>' +
      '<div class="m-actions" style="margin-top:14px;"><button type="button" class="m-btn" id="jwSaveProfile">保存</button></div>');

    var repaint = function () {
      var big = document.getElementById("jwAvatarBig");
      if (big) big.innerHTML = preview();
      document.querySelectorAll("#jwModal [data-avatar]").forEach(function (b) {
        b.classList.toggle("on", !imgData && !cloudUrl && b.getAttribute("data-avatar") === picked);
      });
    };

    var pick = document.getElementById("jwAvatarPick");
    var file = document.getElementById("jwAvatarFile");
    if (pick && file) {
      pick.onclick = function () { file.click(); };
      file.onchange = function () {
        var f = file.files && file.files[0];
        if (!f) return;
        if (f.type && f.type.indexOf("image/") !== 0) { toast("请选一张 JPG / PNG 图片"); return; }
        readSquareImage(f, 320, function (data) {
          if (!data) { toast("这张图读不出来，换一张试试"); return; }
          imgData = data;
          repaint();
          toast("图片已选好，点「保存」生效");
        });
      };
    }
    var delBtn = document.getElementById("jwAvatarDel");
    if (delBtn) delBtn.onclick = function () { imgData = ""; cloudUrl = ""; repaint(); };

    document.querySelectorAll("#jwModal [data-avatar]").forEach(function (b) {
      b.onclick = function () { picked = b.getAttribute("data-avatar"); imgData = ""; cloudUrl = ""; repaint(); };
    });

    document.getElementById("jwSaveProfile").onclick = function () {
      var name = (document.getElementById("jwNick").value || "").trim() || "本地用户";
      var bio = (document.getElementById("jwBio").value || "").trim();
      var city = (document.getElementById("jwCity").value || "").trim();
      setProfile({ name: name, avatar: picked, avatarImg: imgData, bio: bio, city: city });
      if (!authed()) {
        closeModal();
        renderMe();
        toast("已保存到本机");
        return;
      }
      var btn = document.getElementById("jwSaveProfile");
      if (btn) btn.disabled = true;
      var first = (imgData && imgData.indexOf("data:") === 0)
        ? api("/api/me/avatar", { method: "POST", body: JSON.stringify({ image: imgData }) })
        : Promise.resolve(null);
      first.then(function () {
        return api("/api/auth/profile", {
          method: "PATCH",
          body: JSON.stringify({ nickname: name, bio: bio, city: city })
        });
      }).then(function () {
        return window.JWAuth.refresh();
      }).then(function () {
        var u = window.JWAuth.user();
        setProfile({ name: name, avatar: picked, avatarImg: u && u.avatar_at ? "" : imgData, bio: bio, city: city });
        closeModal();
        renderMe();
        toast("已保存，聊天里对方也能看到");
      }).catch(function (e) {
        if (btn) btn.disabled = false;
        toast((e && e.message) || "保存失败，检查网络");
      });
    };
  }

  /* ---------------- 记录：浏览 / 收藏 / 推演 ---------------- */
  var REC_KIND = { history: "view", favs: "fav", runs: "sim", plans: "sim" };
  var REC_TITLE = { view: "浏览记录", fav: "我的收藏", sim: "推演记录" };
  var recKind = "view";
  var recItems = null;

  function ensureRecordsPage() {
    var page = document.getElementById("recordsPage");
    if (page) return page;
    page = document.createElement("div");
    page.id = "recordsPage";
    page.className = "prof-page";
    page.innerHTML =
      '<div class="prof-head"><button type="button" class="s-back" id="recBack">‹</button>' +
      "<b>我的记录</b></div>" +
      '<div class="prof-body">' +
      '<div class="rec-tabs">' +
      '<button type="button" data-rec="view">浏览</button>' +
      '<button type="button" data-rec="fav">收藏</button>' +
      '<button type="button" data-rec="sim">推演</button>' +
      "</div>" +
      '<div class="rec-list" id="recList"></div>' +
      "</div>";
    document.body.appendChild(page);
    document.getElementById("recBack").onclick = function () { page.classList.remove("on"); };
    page.querySelectorAll("[data-rec]").forEach(function (b) {
      b.onclick = function () { setRecTab(b.getAttribute("data-rec")); };
    });
    return page;
  }

  function openStat(kind) {
    try { if (window.MApp && window.MApp.setArc) window.MApp.setArc(false); } catch (_) { }
    var k = REC_KIND[kind] || kind || "view";
    ensureRecordsPage();
    var page = document.getElementById("recordsPage");
    page.classList.add("on");
    setRecTab(k);
  }

  function setRecTab(kind) {
    recKind = kind;
    recItems = null;
    var page = document.getElementById("recordsPage");
    if (page) {
      page.querySelectorAll("[data-rec]").forEach(function (b) {
        b.classList.toggle("on", b.getAttribute("data-rec") === kind);
      });
    }
    var list = document.getElementById("recList");
    if (list) list.innerHTML = '<div class="rec-empty">正在读取…</div>';
    loadRecords();
  }

  function localRecords(kind) {
    if (kind === "sim") {
      var sims = readList("jw_sims");
      return sims.map(function (x) {
        return { kind: "sim", ref: x.ref, payload: x.payload, updated_at: new Date(x.at || Date.now()).toISOString() };
      });
    }
    var list = readList(kind === "fav" ? "jw_favs" : "jw_history");
    return list.map(function (x) {
      return {
        kind: kind, ref: x.key,
        payload: {
          lid: x.id || x.listing_id || null,
          title: x.community || x.title || "房源",
          price_wan: x.price_wan, area: x.live_area_sqm || x.area_sqm,
          district: x.district_name || "", house_type: x.house_type
        },
        updated_at: new Date(x.at || Date.now()).toISOString()
      };
    });
  }

  function loadRecords() {
    if (!authed()) { recItems = localRecords(recKind); renderRecords(); return; }
    api("/api/me/records?kind=" + recKind + "&limit=100").then(function (j) {
      recItems = (j && j.items) || [];
      renderRecords();
    }).catch(function () {
      recItems = localRecords(recKind);
      renderRecords();
    });
  }

  function renderRecords() {
    var list = document.getElementById("recList");
    if (!list) return;
    var items = recItems || [];
    if (!items.length) {
      list.innerHTML = '<div class="rec-empty">' + (recKind === "sim"
        ? "还没跑过推演。去「推演」填一次参数，这里就会留下记录。"
        : "这里还是空的。去「房源」里看看，点开的房子会自动记下来。") + "</div>";
      return;
    }
    list.innerHTML = items.map(function (it, i) {
      var p = it.payload || {};
      var time = timeAgo(it.updated_at || it.created_at);
      if (it.kind === "sim") {
        var b = p.best || {};
        return '<button type="button" class="rec-row" data-rec-i="' + i + '">' +
          '<div class="rec-main"><b>租 ' + esc(b.rent_year || "—") + " 年 · 贷 " +
          esc(b.loan_year || "—") + " 年</b><span>" + esc(p.city || "未选城市") + " · " +
          esc(p.summary || "推演结果") + "</span></div>" +
          '<div class="rec-side"><b>' + (b.net_worth_wan != null ? esc(b.net_worth_wan) + " 万" : "—") +
          "</b><span>" + esc(time) + "</span></div></button>";
      }
      return '<button type="button" class="rec-row" data-rec-i="' + i + '">' +
        '<div class="rec-main"><b>' + esc(p.title || "房源") + "</b><span>" +
        (p.price_wan ? esc(p.price_wan) + " 万 · " : "") +
        (p.area ? esc(p.area) + "㎡" : "面积未知") +
        (p.district ? " · " + esc(p.district) : "") + "</span></div>" +
        '<div class="rec-side"><span>' + esc(time) + "</span></div></button>";
    }).join("");
    list.querySelectorAll("[data-rec-i]").forEach(function (b) {
      b.onclick = function () { openRecord(items[Number(b.getAttribute("data-rec-i"))]); };
    });
  }

  function timeAgo(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    var diff = (Date.now() - d.getTime()) / 1000;
    if (diff < 60) return "刚刚";
    if (diff < 3600) return Math.floor(diff / 60) + " 分钟前";
    if (diff < 86400) return Math.floor(diff / 3600) + " 小时前";
    if (diff < 86400 * 30) return Math.floor(diff / 86400) + " 天前";
    return (d.getMonth() + 1) + "月" + d.getDate() + "日";
  }

  function openRecord(it) {
    if (!it) return;
    if (it.kind === "sim") { openSimDetail(it); return; }
    var p = it.payload || {};
    var lid = p.lid || p.id || (/^\d+$/.test(String(it.ref || "")) ? it.ref : 0);
    if (lid && window.JWL) {
      document.getElementById("recordsPage").classList.remove("on");
      window.JWL.detail(lid).then(function (item) {
        if (item && window.__openListingCard) window.__openListingCard(item);
        else toast("这套房不在了");
      }).catch(function () { toast("取不到这套房，可能已下架"); });
      return;
    }
    toast("这条是旧记录，去「房源」里搜一下小区名");
  }

  function openSimDetail(it) {
    var p = it.payload || {};
    var b = p.best || {};
    showModal("<h3>这次推演</h3>" +
      '<p class="m-sub">' + esc(timeAgo(it.updated_at || it.created_at)) + " · " + esc(p.city || "未选城市") + "</p>" +
      '<div class="m-row"><span class="t">推荐组合</span><span>租 ' + esc(b.rent_year || "—") + " 年 · 贷 " + esc(b.loan_year || "—") + " 年</span></div>" +
      '<div class="m-row"><span class="t">30 年后净值</span><span>' + (b.net_worth_wan != null ? esc(b.net_worth_wan) + " 万" : "—") + "</span></div>" +
      '<div class="m-row"><span class="t">月供（真实自付）</span><span>' + (b.self_pay != null ? esc(b.self_pay) + " 元" : "—") + "</span></div>" +
      '<div class="m-row"><span class="t">综合得分</span><span>' + (b.score != null ? esc(b.score) + " 分" : "—") + "</span></div>" +
      '<p class="m-sub">这是当时的结果留档。要改参数重新算，回「推演」页。</p>');
  }

  function saveSim(result, payload) {
    try {
      if (!result) return;
      var best = result.top_comprehensive && result.top_comprehensive[0];
      if (!best) return;
      var cityName = (window.HousingApp && window.HousingApp.currentCity && window.HousingApp.currentCity.name) || "未选城市";
      var rec = {
        ref: "sim-" + Date.now().toString(36),
        payload: {
          city: cityName,
          summary: "月入 " + (payload && payload.monthly_income_net || "—") + " · 房 " + (payload && payload.house_total_wan || "—") + " 万",
          best: {
            rent_year: best.rent_year, loan_year: best.loan_year,
            net_worth_wan: best.net_worth_end_wan != null ? Number(best.net_worth_end_wan).toFixed(1) : null,
            self_pay: best.monthly_self_pay != null ? Math.round(best.monthly_self_pay) : null,
            score: best.comprehensive_score
          }
        }
      };
      var sims = readList("jw_sims");
      sims.unshift({ ref: rec.ref, payload: rec.payload, at: Date.now() });
      try { localStorage.setItem("jw_sims", JSON.stringify(sims.slice(0, 40))); } catch (_) { }
      if (authed()) {
        api("/api/me/records", {
          method: "POST",
          body: JSON.stringify({ kind: "sim", ref: rec.ref, payload: rec.payload })
        }).catch(function () { });
      }
    } catch (_) { }
  }

  /* ---------------- 设置 ---------------- */
  function closeSettings() {
    var p = document.getElementById("jwSettings");
    if (p) p.classList.remove("on");
  }

  function openSettings() {
    var p = document.getElementById("jwSettings");
    if (!p) {
      p = document.createElement("div");
      p.id = "jwSettings";
      document.body.appendChild(p);
    }
    var ver = ($("appBadge") && $("appBadge").textContent) || "V14.3.1";
    var collectOn = !(window.JWCollect && !window.JWCollect.enabled());
    var user = window.JWAuth && window.JWAuth.user();
    var accountLine = user ? ((user.phone_masked || "") + " · 已登录") : "未登录 · 本机";
    var curThemeName = (window.JWMe && window.JWMe.themeName) ? window.JWMe.themeName() : "白昼";
    p.innerHTML =
      '<div class="s-head"><button type="button" class="s-back" data-set="back">‹</button><b>设置</b></div>' +
      '<div class="s-body">' +
      '<div class="s-group">' +
      '<button type="button" class="s-row s-link" data-set="account"><span>账号与安全</span><small>' + esc(accountLine) + "</small></button>" +
      '<button type="button" class="s-row s-link" data-set="sales"><span>销售中心</span><small>上传与管理房源</small></button>' +
      '<div class="s-row"><span>消息</span><small>一对一聊天 · 自动刷新</small></div>' +
      '<button type="button" class="s-row s-link" data-set="theme"><span>主题颜色</span><small id="sThemeName">' + curThemeName + '</small></button>' +
      '<button type="button" class="s-row s-link" data-set="guide"><span>新手引导</span><small>›</small></button>' +
      "</div>" +
      '<div class="s-group">' +
      '<div class="s-row"><span>隐私管理</span><small>只做市场调研</small></div>' +
      '<label class="s-row s-switch"><span>参与匿名数据统计</span><input type="checkbox" id="sCollect"></label>' +
      '<p class="s-note">只收城市、职业方向、行业、收入区间、目标房价等统计口径；调研表里不存手机号、姓名、微信、IP、设备号、精确位置。关掉后一次都不发。</p>' +
      '<button type="button" class="s-row s-link" data-set="collected"><span>已收集信息清单</span><small>›</small></button>' +
      "</div>" +
      '<div class="s-group">' +
      '<button type="button" class="s-row s-link" data-set="terms"><span>用户服务协议</span><small>›</small></button>' +
      '<button type="button" class="s-row s-link" data-set="privacy"><span>隐私政策</span><small>›</small></button>' +
      '<button type="button" class="s-row s-link" data-set="feedback"><span>建议与反馈</span><small>›</small></button>' +
      "</div>" +
      '<div class="s-group">' +
      '<button type="button" class="s-row s-link" data-set="about"><span>关于经纬置业</span><small>' + esc(ver) + "</small></button>" +
      '<button type="button" class="s-row s-link" data-set="clear"><span>清除本地数据</span><small>›</small></button>' +
      "</div>" +
      '<p class="s-ver">当前版本 ' + esc(ver) + "</p>" +
      "</div>";
    p.classList.add("on");

    var ct = document.getElementById("sCollect");
    if (ct) {
      ct.checked = collectOn;
      ct.onchange = function () {
        if (window.JWCollect) window.JWCollect.setEnabled(ct.checked);
        toast(ct.checked ? "已开启匿名数据" : "已关闭，不再发送任何数据");
      };
    }

    p.querySelectorAll("[data-set]").forEach(function (btn) {
      btn.onclick = function () {
        var act = btn.getAttribute("data-set");
        if (act === "back") { closeSettings(); return; }
        if (act === "account") { openAccount(); return; }
        if (act === "sales") { closeSettings(); if (window.JWSales) window.JWSales.open(); return; }
        if (act === "theme") { openThemePicker(); return; }
        if (act === "guide") { closeSettings(); if (window.JWOnboarding) window.JWOnboarding.open(); return; }
        if (act === "collected") {
          showModal("<h3>已收集的信息</h3><p class=\"m-sub\">仅当你完成一次推演、且未关闭匿名统计时，收集：</p>" +
            '<ul class="jw-list"><li>城市编码与城市能级</li><li>家庭人数 / 就业人数</li><li>职业方向、行业</li>' +
            "<li>收入区间、支出区间、存款区间（不存精确收入）</li><li>目标房价区间、套内面积</li>" +
            "<li>推荐租期 / 贷期 / 首付策略、风险姿态、是否有车、新房或二手房</li><li>可行方案数量、App 版本与平台</li></ul>" +
            '<p class="m-sub">不收集：姓名、手机号、微信、邮箱、IP、设备号、身份证、精确坐标、小区门牌。</p>' +
            '<p class="m-sub">登录用户的统计只关联内部数字 id（如 u12），不关联手机号或用户名。手机号只用于登录与账号安全，不进入调研表。</p>');
          return;
        }
        if (act === "terms") {
          showModal("<h3>用户服务协议（摘要）</h3><p class=\"m-sub\">本产品提供的是决策参考，不是投资建议，也不构成任何购房、贷款承诺。模型基于公开数据与你输入的参数计算，结果会随利率、收入、政策变化而失效。你应自行核实房源、价格与贷款条件，并独立做出决定。公共频道的发言请遵守法律与他人隐私。</p>");
          return;
        }
        if (act === "privacy") {
          showModal("<h3>隐私政策（摘要）</h3><p class=\"m-sub\">我们只收集用于市场调研的最小必要信息，并做区间化处理；不收集可直接识别你身份的信息。用户名是化名，请不要使用真实姓名。密码只存哈希。消息保存在服务器用于展示，不记录 IP 与设备号。匿名统计可随时关闭。</p>");
          return;
        }
        if (act === "feedback") {
          showModal("<h3>建议与反馈</h3><p class=\"m-sub\">把问题截图、手机型号、Android 版本和左下角版本号发给：<b>feedback@jingwei.app</b>（临时邮箱）。也可以在「消息 → 公共频道」里说。</p>");
          return;
        }
        if (act === "about") {
          showModal("<h3>关于经纬置业</h3><p class=\"m-sub\">" + esc(ver) + " · 一个把 30 年账摊开的决策工具。</p>" +
            '<p class="m-sub">四条底线：50% 小康线、70% 破产红线、0.9% 真实活期、2.5% 通胀。</p>' +
            '<p class="m-sub">数据：42 城基准、2890 个区县、332 个楼盘、852 个户型、1725 套二手房（2026 年 12 月采集，挂牌价）。</p>' +
            '<p class="m-sub">免责：决策参考，不是投资建议。模型只帮你把账算清楚，不替你签字。</p>');
          return;
        }
        if (act === "clear") {
          showModal("<h3>清除本地数据</h3><p class=\"m-sub\">会删除收藏、浏览历史、推演次数、本机资料和登录状态（账号本身不会被删）。确定吗？</p>" +
            '<div class="m-actions" style="margin-top:14px;"><button type="button" class="m-btn" id="jwClearYes">确定清除</button></div>');
          var y = document.getElementById("jwClearYes");
          if (y) y.onclick = function () {
            ["jw_favs", "jw_history", "jw_runs", "jw_profile", "jw_auth"].forEach(function (k) {
              try { localStorage.removeItem(k); } catch (_) { }
            });
            closeModal();
            renderMe();
            toast("已清除本地数据");
          };
          return;
        }
      };
    });
  }

  function openAccount() {
    var user = window.JWAuth && window.JWAuth.user();
    if (!user) {
      closeSettings();
      if (window.JWAuth) window.JWAuth.openLogin();
      return;
    }
    showModal("<h3>账号与安全</h3>" +
      '<p class="m-sub">当前账号：<b>' + esc(user.phone_masked || "") + "</b>（" + esc(user.nickname || "用户") + "）</p>" +
      '<p class="m-sub">手机号只用于登录与账号安全；对方只能看到你的昵称。</p>' +
      '<p class="m-sub">密码只以哈希形式保存，我们自己也不知道你的密码。设备之间的消息靠这个账号同步。</p>' +
      '<div class="m-actions" style="margin-top:14px;">' +
      '<button type="button" class="m-btn plain" id="jwChangePw">' + (user.has_password ? "修改密码" : "设置密码") + "</button>" +
      '<button type="button" class="m-btn plain" id="jwLogout">退出登录</button>' +
      '<button type="button" class="m-btn" id="jwDeleteAccount">注销账号</button>' +
      "</div>");
    var cp = document.getElementById("jwChangePw");
    if (cp) cp.onclick = function () { openChangePassword(); };
    var out = document.getElementById("jwLogout");
    if (out) out.onclick = function () {
      if (window.JWAuth) window.JWAuth.logout();
      closeModal();
      renderMe();
      toast("已退出登录");
    };
    var del = document.getElementById("jwDeleteAccount");
    if (del) del.onclick = function () {
      if (!window.JWAuth) return;
      window.JWAuth.deleteAccount().then(function (ok) {
        closeModal();
        renderMe();
        toast(ok ? "账号已注销" : "注销失败，稍后再试");
      });
    };
  }

  function openChangePassword() {
    showModal("<h3>修改密码</h3>" +
      '<p class="m-sub">改完密码不会强制退出；建议改完在别的设备上重新登录。</p>' +
      '<label class="jw-field">旧密码<input id="pwOld" type="password" autocomplete="current-password"></label>' +
      '<label class="jw-field">新密码<input id="pwNew" type="password" autocomplete="new-password" placeholder="至少 6 位"></label>' +
      '<label class="jw-field">再输一次<input id="pwNew2" type="password" autocomplete="new-password"></label>' +
      '<p class="auth-err" id="pwErr"></p>' +
      '<div class="m-actions" style="margin-top:14px;"><button type="button" class="m-btn" id="pwSave">保存新密码</button></div>');
    var btn = document.getElementById("pwSave");
    if (!btn) return;
    btn.onclick = function () {
      var a = document.getElementById("pwOld").value || "";
      var b = document.getElementById("pwNew").value || "";
      var c = document.getElementById("pwNew2").value || "";
      var err = document.getElementById("pwErr");
      if (!a || !b) { if (err) err.textContent = "旧密码和新密码都要填"; return; }
      if (b.length < 6) { if (err) err.textContent = "新密码至少 6 位"; return; }
      if (b !== c) { if (err) err.textContent = "两次输入的新密码不一样"; return; }
      if (!window.JWAuth) return;
      window.JWAuth.changePassword(a, b).then(function () {
        closeModal();
        toast("密码已更新");
      }).catch(function (e) {
        if (err) err.textContent = (e && e.message) || "改密码失败";
      });
    };
  }

  /* ---------------- 我的页面 ---------------- */
  function salesLine(user) {
    var st = (user && user.agent_status) || "";
    if (st === "active") return "经纪人 · 已认证";
    if (st === "pending") return "已经申请 · 审核中";
    if (st === "rejected") return "申请未通过";
    if (st === "suspended") return "已暂停";
    return "普通用户（买家）";
  }

  function renderMe() {
    var box = $("mMeBody");
    if (!box) return;
    var ha = window.HousingApp || {};
    var city = ha.currentCity || null;
    var res = ha.currentResult || null;
    var ver = ($("appBadge") && $("appBadge").textContent) || "V14.3.1";
    var prof = getProfile();
    var favs = readList("jw_favs");
    var his = readList("jw_history");
    var runs = Number(localStorage.getItem("jw_runs") || 0) || 0;
    var best = res && res.top_comprehensive && res.top_comprehensive[0];
    var user = window.JWAuth && window.JWAuth.user();
    var cs = CLOUD.summary || { view: his.length, fav: favs.length, sim: runs };

    var ar = $("anchorRentYear"), al = $("anchorLoanYear"), ad = $("anchorDownStrategy");
    var planned = (ar && ar.value !== "" && al && al.value !== "")
      ? ("租 " + ar.value + " 年 · 贷 " + al.value + " 年 · " + (ad ? ad.options[ad.selectedIndex].text : ""))
      : "";
    var typeLabel = best && best.house_type === "new" ? "新房（含维修基金）" : "二手房（含个税与中介费）";

    box.innerHTML =
      '<div class="m-prof">' +
      '<button type="button" class="m-avatar" data-edit="profile">' +
      (prof.avatarImg
        ? '<img src="' + prof.avatarImg + '" alt="头像">'
        : (user && user.avatar_at ? '<img src="' + avatarUrl(user.id, user.avatar_at) + '" alt="头像">'
          : esc(prof.avatar || "🏠"))) +
      "</button>" +
      '<div class="m-prof-main"><div class="m-prof-name">' + esc((user && user.nickname) || prof.name || "本地用户") + "</div>" +
      '<div class="m-prof-sub">' + esc(city ? city.name : "未选城市") + " · " + esc(ver) +
      (user ? " · " + esc(user.phone_masked || "") : " · 未登录") + "</div></div>" +
      '<button type="button" class="m-icon-btn" data-open-settings="1" aria-label="设置">⚙️</button>' +
      "</div>" +
      (user ? "" :
        '<button type="button" class="m-login-card" data-account="login">手机号登录 / 注册<small>换设备也能看到聊天与统计</small></button>') +

      '<div class="m-stats">' +
      '<button type="button" class="m-stat" data-stat="history"><b>' + cs.view + "</b><span>浏览</span></button>" +
      '<button type="button" class="m-stat" data-stat="favs"><b>' + cs.fav + "</b><span>收藏</span></button>" +
      '<button type="button" class="m-stat" data-stat="runs"><b>' + cs.sim + "</b><span>推演</span></button>" +
      '<button type="button" class="m-stat" data-stat="plans"><b>' + (best ? "1" : "0") + "</b><span>已出方案</span></button>" +
      "</div>" +

      '<div class="m-card"><h4>我的方案</h4>' +
      '<div class="m-row"><span class="t">上次推荐</span><span>' +
      (best ? "租 " + best.rent_year + " 年 · 贷 " + best.loan_year + " 年，家底 " + wan(best.net_worth_end_wan) + " 万" : "还没跑过推演") +
      "</span></div>" +
      '<div class="m-row"><span class="t">我的打算</span><span>' + (planned || "还没填") + "</span></div>" +
      '<div class="m-row"><span class="t">房屋类型</span><span>' + typeLabel + "</span></div>" +
      '<div class="m-actions"><button class="m-btn" data-mact="go-sim">继续推演</button>' +
      '<button class="m-btn plain" data-mact="go-anchor">' + (planned ? "改我的打算" : "填我的打算") + "</button></div></div>" +

      (user
        ? '<div class="m-card"><h4>账号</h4>' +
          '<div class="m-row"><span class="t">手机号</span><span>' + esc(user.phone_masked || "") + "</span></div>" +
          '<div class="m-actions"><button class="m-btn plain" data-account="logout">退出登录</button></div></div>'
        : "") +

      /* V12 销售入口：买家看到的是"想卖房"，销售看到的是"我的房源 + 上传" */
      '<div class="m-card"><h4>销售中心</h4>' +
      '<div class="m-row"><span class="t">身份</span><span>' + esc(salesLine(user)) + "</span></div>" +
      '<p class="m-note">想把房子挂到这里，自己上传小区、价格、照片就行；平台只审核，不替你定价。</p>' +
      '<div class="m-actions"><button class="m-btn' + (user && user.agent_status === "active" ? "" : " plain") +
      '" data-sales="open">' + (user && user.agent_status === "active" ? "进入销售中心" : "申请成为销售") + "</button></div></div>";

    box.querySelectorAll("[data-stat]").forEach(function (b) {
      b.onclick = function () { openStat(b.getAttribute("data-stat")); };
    });
    box.querySelectorAll("[data-open-settings]").forEach(function (b) {
      b.onclick = function () { openSettings(); };
    });
    box.querySelectorAll("[data-sales]").forEach(function (b) {
      b.onclick = function () {
        if (window.JWSales) window.JWSales.open();
        else toast("销售模块还没加载");
      };
    });
    box.querySelectorAll("[data-account]").forEach(function (b) {
      b.onclick = function () {
        var act = b.getAttribute("data-account");
        if (act === "login" && window.JWAuth) window.JWAuth.openLogin();
        if (act === "logout" && window.JWAuth) { window.JWAuth.logout(); toast("已退出登录"); }
      };
    });
    var av = box.querySelector("[data-edit='profile']");
    if (av) av.onclick = function () { openProfileEdit(); };
    // 云端角标：先显示本机数字，取回来再刷一次（只刷一次，不递归）
    if (authed() && (!CLOUD.summary || Date.now() - CLOUD.at > 15000) && !CLOUD.loading) {
      loadSummary().then(function (c) { if (c) renderMe(); });
    }
  }


  /* ---------------- 公开资料页 ---------------- */
  function openUserProfile(userId) {
    if (!userId) return;
    try { if (window.MApp && window.MApp.setArc) window.MApp.setArc(false); } catch (_) { }
    var page = document.getElementById("userProfilePage");
    if (!page) {
      page = document.createElement("div");
      page.id = "userProfilePage";
      page.className = "prof-page";
      page.innerHTML = '<div class="prof-head"><button type="button" class="s-back" id="profileBack">‹</button>' +
        "<b>个人资料</b></div><div class=\"prof-body\" id=\"profileBody\"></div>";
      document.body.appendChild(page);
      document.getElementById("profileBack").onclick = function () { page.classList.remove("on"); };
    }
    page.classList.add("on");
    var body = document.getElementById("profileBody");
    body.innerHTML = '<div class="rec-empty">正在读取资料…</div>';
    api("/api/users/" + encodeURIComponent(userId)).then(function (j) {
      var p = (j && j.profile) || {};
      var isSelf = !!p.is_self;
      var av = p.avatar_at
        ? '<img src="' + avatarUrl(p.id, p.avatar_at) + '" alt="">'
        : esc(String(p.nickname || "?").slice(0, 1));
      var since = p.created_at ? new Date(p.created_at) : null;
      body.innerHTML =
        '<div class="prof-hero">' +
        '<div class="prof-big-av">' + av + "</div>" +
        '<div class="prof-name">' + esc(p.nickname || "用户") + "</div>" +
        '<div class="prof-meta">' + esc(p.city || "未填城市") + " · " +
        (since && !isNaN(since.getTime()) ? since.getFullYear() + " 年加入" : "经纬用户") + "</div>" +
        (p.bio ? '<div class="prof-bio">' + esc(p.bio) + "</div>" : "") +
        "</div>" +
        '<div class="prof-actions">' +
        (isSelf
          ? '<button type="button" class="m-btn" id="profileEdit">编辑我的资料</button>'
          : '<button type="button" class="m-btn" id="profileChat">发消息</button>') +
        "</div>" +
        '<div class="m-card" style="margin-top:14px;"><h4>公开信息</h4>' +
        '<div class="m-row"><span class="t">手机号</span><span>' + esc(p.phone_masked || "未绑定") + "</span></div>" +
        '<div class="m-row"><span class="t">收藏</span><span>' + (p.fav_count || 0) + " 套</span></div>" +
        '<p class="m-note">只展示这些。手机号中间四位永远不显示，位置、浏览记录都不对外。</p></div>';
      var chatBtn = document.getElementById("profileChat");
      if (chatBtn) chatBtn.onclick = function () {
        chatBtn.disabled = true;
        api("/api/chats/open_user", { method: "POST", body: JSON.stringify({ user_id: Number(userId) }) })
          .then(function (r) {
            page.classList.remove("on");
            if (window.JWMsg && window.JWMsg.openChatById) {
              window.JWMsg.openChatById(r.chat.id, r.chat.peer);
            }
          }).catch(function (e) {
            chatBtn.disabled = false;
            toast((e && e.message) || "打不开对话");
          });
      };
      var editBtn = document.getElementById("profileEdit");
      if (editBtn) editBtn.onclick = function () { openProfileEdit(); };
    }).catch(function (e) {
      body.innerHTML = '<div class="rec-empty">' + esc((e && e.message) || "取不到资料") + "</div>";
    });
  }

  window.JWUI = JWUI;
  window.JWMe = {
    applyTheme: applyTheme,
    currentTheme: currentTheme,
    themeName: themeName,
    renderMe: renderMe,
    openSettings: openSettings,
    closeSettings: closeSettings,
    openProfileEdit: openProfileEdit,
    openStat: openStat,
    getProfile: getProfile,
    setProfile: setProfile,
    readList: readList,
    record: record,
    unrecord: unrecord,
    loadSummary: loadSummary,
    openUserProfile: openUserProfile,
    saveSim: saveSim,
    toast: toast
  };

  // 每次推演成功留一条记录（本机 + 云端各一份）
  document.addEventListener("jw:result", function (e) {
    try { saveSim(e.detail && e.detail.result, e.detail && e.detail.payload); } catch (_) { }
  });

  // 主题要在首屏就生效（别的模块不负责这件事）
  try { applyTheme(currentTheme(), true); } catch (_) { }
})();

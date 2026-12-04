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
    { key: "blue", name: "深空蓝", bg: "#0b1220", accent: "#38bdf8" },
    { key: "forest", name: "松林绿", bg: "#0b1512", accent: "#34d399" },
    { key: "sunset", name: "落日橙", bg: "#17100c", accent: "#fb923c" },
    { key: "ink", name: "石墨黑", bg: "#0a0a0b", accent: "#a3a3a3" },
    { key: "rose", name: "玫瑰紫", bg: "#150d12", accent: "#f472b6" }
  ];

  function currentTheme() {
    try { return localStorage.getItem("jw_theme") || "blue"; } catch (_) { return "blue"; }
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
    var avatars = ["🏠", "🐟", "🌊", "🐱", "🚗", "🍊"];
    var picked = p.avatar || "🏠";
    var imgData = p.avatarImg || "";
    var preview = function () {
      return imgData ? '<img src="' + imgData + '" alt="头像">' : esc(picked);
    };
    showModal('<h3>个人资料</h3>' +
      '<p class="m-sub">头像只保存在这台手机上，不上传服务器（账号昵称会同步到云端）。</p>' +
      '<div class="jw-avatar-edit">' +
      '<div class="jw-avatar-big" id="jwAvatarBig">' + preview() + "</div>" +
      '<div class="jw-avatar-actions">' +
      '<button type="button" class="m-btn" id="jwAvatarPick">📷 上传照片</button>' +
      (imgData ? '<button type="button" class="m-btn plain" id="jwAvatarDel">删除照片</button>' : "") +
      "</div></div>" +
      '<input type="file" id="jwAvatarFile" accept="image/*" style="display:none;">' +
      '<p class="m-sub" style="margin:6px 0 4px;">或者用下面的图标：</p>' +
      '<div class="jw-avatars">' + avatars.map(function (a) {
        return '<button type="button" class="' + (!imgData && a === picked ? "on" : "") +
          '" data-avatar="' + a + '">' + a + "</button>";
      }).join("") + "</div>" +
      '<label class="jw-field">昵称<input id="jwNick" maxlength="12" value="' + esc(p.name || "本地用户") + '"></label>' +
      '<div class="m-actions" style="margin-top:14px;"><button type="button" class="m-btn" id="jwSaveProfile">保存</button></div>');

    var repaint = function () {
      var big = document.getElementById("jwAvatarBig");
      if (big) big.innerHTML = preview();
      var del = document.getElementById("jwAvatarDel");
      if (del) del.style.display = imgData ? "" : "none";
      document.querySelectorAll("#jwModal [data-avatar]").forEach(function (b) {
        b.classList.toggle("on", !imgData && b.getAttribute("data-avatar") === picked);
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
        readSquareImage(f, 240, function (data) {
          if (!data) { toast("这张图读不出来，换一张试试"); return; }
          imgData = data;
          repaint();
          toast("图片已选好，点「保存」生效");
        });
      };
    }
    var delBtn = document.getElementById("jwAvatarDel");
    if (delBtn) delBtn.onclick = function () { imgData = ""; repaint(); };

    document.querySelectorAll("#jwModal [data-avatar]").forEach(function (b) {
      b.onclick = function () { picked = b.getAttribute("data-avatar"); imgData = ""; repaint(); };
    });
    document.getElementById("jwSaveProfile").onclick = function () {
      var name = (document.getElementById("jwNick").value || "").trim() || "本地用户";
      setProfile({ name: name, avatar: picked, avatarImg: imgData });
      closeModal();
      renderMe();
      // 登录状态下，昵称同步到云端（头像仍然只在本机）
      if (window.JWAuth && window.JWAuth.isLoggedIn()) window.JWAuth.updateNickname(name);
      toast("已保存");
    };
  }

  /* ---------------- 统计弹窗 ---------------- */
  function savedRows(items, emptyText) {
    if (!items || !items.length) return '<p class="m-sub">' + emptyText + "</p>";
    return items.map(function (it) {
      return '<div class="m-saved"><div class="m-saved-main"><b>' + esc(it.community) + "</b>" +
        "<span>" + wan(it.price_wan) + " 万 · " + wan(it.live_area_sqm || it.area_sqm, 0) + " ㎡" +
        (it.district_name ? " · " + esc(it.district_name) : "") + "</span></div>" +
        '<button type="button" class="m-saved-use" data-modal-use="' + esc(it.key) + '">看房源</button></div>';
    }).join("");
  }

  function bindModalUse() {
    document.querySelectorAll("#jwModal [data-modal-use]").forEach(function (btn) {
      btn.onclick = function () {
        var key = btn.getAttribute("data-modal-use");
        var it = readList("jw_favs").concat(readList("jw_history")).find(function (x) { return x.key === key; });
        if (!it) return;
        closeModal();
        if (window.__openListingCard) window.__openListingCard(it);
      };
    });
  }

  function openStat(kind) {
    var favs = readList("jw_favs"), his = readList("jw_history");
    var runs = Number(localStorage.getItem("jw_runs") || 0) || 0;
    var res = (window.HousingApp && window.HousingApp.currentResult) || null;
    var best = res && res.top_comprehensive && res.top_comprehensive[0];
    if (kind === "history") {
      showModal('<h3>浏览历史</h3>' + savedRows(his, "还没看过房源。去「房源」里点一套看看。"));
      bindModalUse();
    } else if (kind === "favs") {
      showModal('<h3>我的收藏</h3>' + savedRows(favs, "还没收藏。在房源详情里点「☆ 收藏」。"));
      bindModalUse();
    } else if (kind === "runs") {
      showModal('<h3>推演次数</h3><p class="m-sub">你一共推演了 <b style="color:#fbbf24">' + runs + "</b> 次。" +
        (best ? "上一次推荐：租 " + best.rent_year + " 年 · 贷 " + best.loan_year + " 年。" : "") + "</p>" +
        '<div class="m-actions" style="margin-top:14px;"><button type="button" class="m-btn" data-jwm-close>知道了</button></div>');
    } else if (kind === "plans") {
      showModal("<h3>已出方案</h3>" + (best
        ? '<p class="m-sub">当前有一份推演结果：租 ' + best.rent_year + " 年 · 贷 " + best.loan_year + " 年，30 年后家底 " + wan(best.net_worth_end_wan) + " 万。</p>"
        : '<p class="m-sub">还没有跑过推演。去「推演」填一次参数，这里就会有结果。</p>'));
    }
    document.querySelectorAll("#jwModal [data-jwm-close]").forEach(function (b) {
      b.onclick = closeModal;
    });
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
    var ver = ($("appBadge") && $("appBadge").textContent) || "V13.0.0";
    var collectOn = !(window.JWCollect && !window.JWCollect.enabled());
    var user = window.JWAuth && window.JWAuth.user();
    var accountLine = user ? ((user.phone_masked || "") + " · 已登录") : "未登录 · 本机";
    p.innerHTML =
      '<div class="s-head"><button type="button" class="s-back" data-set="back">‹</button><b>设置</b></div>' +
      '<div class="s-body">' +
      '<div class="s-group">' +
      '<button type="button" class="s-row s-link" data-set="account"><span>账号与安全</span><small>' + esc(accountLine) + "</small></button>" +
      '<button type="button" class="s-row s-link" data-set="sales"><span>销售中心</span><small>上传与管理房源</small></button>' +
      '<div class="s-row"><span>消息</span><small>一对一聊天 · 自动刷新</small></div>' +
      '<button type="button" class="s-row s-link" data-set="theme"><span>主题颜色</span><small id="sThemeName">深空蓝</small></button>' +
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
    var ver = ($("appBadge") && $("appBadge").textContent) || "V13.0.0";
    var prof = getProfile();
    var favs = readList("jw_favs");
    var his = readList("jw_history");
    var runs = Number(localStorage.getItem("jw_runs") || 0) || 0;
    var best = res && res.top_comprehensive && res.top_comprehensive[0];
    var user = window.JWAuth && window.JWAuth.user();

    var ar = $("anchorRentYear"), al = $("anchorLoanYear"), ad = $("anchorDownStrategy");
    var planned = (ar && ar.value !== "" && al && al.value !== "")
      ? ("租 " + ar.value + " 年 · 贷 " + al.value + " 年 · " + (ad ? ad.options[ad.selectedIndex].text : ""))
      : "";
    var typeLabel = best && best.house_type === "new" ? "新房（含维修基金）" : "二手房（含个税与中介费）";

    box.innerHTML =
      '<div class="m-prof">' +
      '<button type="button" class="m-avatar" data-edit="profile">' +
      (prof.avatarImg ? '<img src="' + prof.avatarImg + '" alt="头像">' : esc(prof.avatar || "🏠")) +
      "</button>" +
      '<div class="m-prof-main"><div class="m-prof-name">' + esc((user && user.nickname) || prof.name || "本地用户") + "</div>" +
      '<div class="m-prof-sub">' + esc(city ? city.name : "未选城市") + " · " + esc(ver) +
      (user ? " · " + esc(user.phone_masked || "") : " · 未登录") + "</div></div>" +
      '<button type="button" class="m-icon-btn" data-open-settings="1" aria-label="设置">⚙️</button>' +
      "</div>" +
      (user ? "" :
        '<button type="button" class="m-login-card" data-account="login">手机号登录 / 注册<small>换设备也能看到聊天与统计</small></button>') +

      '<div class="m-stats">' +
      '<button type="button" class="m-stat" data-stat="history"><b>' + his.length + "</b><span>浏览</span></button>" +
      '<button type="button" class="m-stat" data-stat="favs"><b>' + favs.length + "</b><span>收藏</span></button>" +
      '<button type="button" class="m-stat" data-stat="runs"><b>' + runs + "</b><span>推演</span></button>" +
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
  }

  window.JWUI = JWUI;
  window.JWMe = {
    applyTheme: applyTheme,
    currentTheme: currentTheme,
    renderMe: renderMe,
    openSettings: openSettings,
    closeSettings: closeSettings,
    openProfileEdit: openProfileEdit,
    openStat: openStat,
    getProfile: getProfile,
    setProfile: setProfile,
    readList: readList,
    toast: toast
  };

  // 主题要在首屏就生效（别的模块不负责这件事）
  try { applyTheme(currentTheme(), false); } catch (_) { }
})();

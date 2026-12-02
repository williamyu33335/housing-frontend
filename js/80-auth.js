/* ============================================================
   🔐 账号（V10.0，独立模块）
   ------------------------------------------------------------
   目标：把"网页套壳"变成"联网 App"的第一块地基。
     · 用户名 + 密码注册登录（密码只存 PBKDF2 哈希，服务端不知道明文）；
     · 会话 token 存本机，自动带上 Authorization；
     · 不收集手机号、邮箱、真实姓名；用户名只是化名。
   依赖：API_HOST（00-base）、JWUI（78-me）、showToast。
   ============================================================ */
(function () {
  "use strict";

  var KEY = "jw_auth";
  var state = load();
  var listeners = [];

  function load() {
    try {
      var v = JSON.parse(localStorage.getItem(KEY) || "null");
      if (v && v.token) return { token: v.token, user: v.user || null };
    } catch (_) { }
    return { token: "", user: null };
  }

  function persist() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (_) { }
  }

  function user() { return state.user; }
  function token() { return state.token; }
  function isLoggedIn() { return !!(state.token && state.user); }

  function onChange(fn) { if (typeof fn === "function") listeners.push(fn); }
  function notify() {
    listeners.forEach(function (fn) {
      try { fn(state.user); } catch (_) { }
    });
  }

  function toast(m) { try { window.showToast && window.showToast(m); } catch (_) { } }

  function api(path, opts) {
    opts = opts || {};
    var headers = Object.assign({ "Content-Type": "application/json" }, opts.headers || {});
    if (state.token) headers.Authorization = "Bearer " + state.token;
    var host = (window.API_HOST || "").replace(/\/$/, "");
    return fetch(host + path, Object.assign({}, opts, { headers: headers }))
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (json) {
          if (!res.ok) {
            var msg = (json && (json.detail || json.message)) || ("HTTP " + res.status);
            var err = new Error(typeof msg === "string" ? msg : JSON.stringify(msg));
            err.status = res.status;
            throw err;
          }
          return json;
        });
      });
  }

  function setState(tok, u) {
    state = { token: tok || "", user: u || null };
    persist();
    notify();
  }

  function register(username, password, nickname) {
    return api("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ username: username, password: password, nickname: nickname || "" })
    }).then(function (j) {
      setState(j.token, j.user);
      return j.user;
    });
  }

  function login(username, password) {
    return api("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username: username, password: password })
    }).then(function (j) {
      setState(j.token, j.user);
      return j.user;
    });
  }

  function logout() {
    var t = state.token;
    setState("", null);
    if (t) {
      api("/api/auth/logout", { method: "POST", body: "{}" }).catch(function () { });
    }
  }

  function refresh() {
    if (!state.token) return Promise.resolve(null);
    return api("/api/auth/me").then(function (j) {
      if (j && j.ok && j.user) {
        state.user = j.user;
        persist();
        notify();
        return j.user;
      }
      setState("", null);
      return null;
    }).catch(function () { return null; });
  }

  function updateNickname(name) {
    // 昵称只是展示名：本地立即生效，登录状态下同步到云端（PATCH /api/auth/profile）
    try {
      if (!state.user) return;
      state.user.nickname = name;
      persist();
      notify();
      api("/api/auth/profile", {
        method: "PATCH",
        body: JSON.stringify({ nickname: name })
      }).then(function (j) {
        if (j && j.user) { state.user = j.user; persist(); notify(); }
      }).catch(function () { });
    } catch (_) { }
  }

  function changePassword(oldPw, newPw) {
    return api("/api/auth/password", {
      method: "POST",
      body: JSON.stringify({ old_password: oldPw, new_password: newPw })
    });
  }

  function deleteAccount() {
    return api("/api/auth/account", { method: "DELETE" }).then(function () {
      setState("", null);
      return true;
    }).catch(function () { return false; });
  }

  /* ---------------- 登录 / 注册弹窗 ---------------- */
  function openLogin(mode) {
    var m = mode === "register" ? "register" : "login";
    var ui = window.JWUI;
    if (!ui) return;
    var html =
      '<h3>账号</h3>' +
      '<div class="auth-tabs">' +
      '<button type="button" data-auth-mode="login" class="on">登录</button>' +
      '<button type="button" data-auth-mode="register">注册</button>' +
      "</div>" +
      '<div class="auth-form">' +
      '<label class="jw-field">用户名<input id="authUser" autocomplete="username" placeholder="3~20 位字母、数字、下划线"></label>' +
      '<label class="jw-field">密码<input id="authPass" type="password" autocomplete="current-password" placeholder="至少 6 位"></label>' +
      '<label class="jw-field" id="authNickRow">昵称（展示用）<input id="authNick" maxlength="12" placeholder="可以不填"></label>' +
      '<p class="auth-note">不收集手机号、邮箱、真实姓名。用户名只是化名，请不要用真名。<br>密码只保存哈希，服务端也看不到明文。</p>' +
      '<p class="auth-err" id="authErr"></p>' +
      '<button type="button" class="m-btn" id="authSubmit">登录</button>' +
      '<p class="auth-switch" id="authSwitch">还没有账号？<b>去注册</b></p>' +
      "</div>";
    ui.show(html);

    var current = m;
    function paint() {
      var isReg = current === "register";
      document.querySelectorAll("#jwModal [data-auth-mode]").forEach(function (b) {
        b.classList.toggle("on", b.getAttribute("data-auth-mode") === current);
      });
      var nickRow = document.getElementById("authNickRow");
      if (nickRow) nickRow.style.display = isReg ? "" : "none";
      var sub = document.getElementById("authSubmit");
      if (sub) sub.textContent = isReg ? "注册并登录" : "登录";
      var sw = document.getElementById("authSwitch");
      if (sw) sw.innerHTML = isReg ? "已经有账号？<b>去登录</b>" : "还没有账号？<b>去注册</b>";
      var err = document.getElementById("authErr");
      if (err) err.textContent = "";
    }
    function fail(msg) {
      var err = document.getElementById("authErr");
      if (err) err.textContent = msg || "出了点问题，再试一次";
    }
    function submit() {
      var u = (document.getElementById("authUser").value || "").trim();
      var p = document.getElementById("authPass").value || "";
      var n = (document.getElementById("authNick").value || "").trim();
      if (!u || !p) { fail("用户名和密码都要填"); return; }
      var btn = document.getElementById("authSubmit");
      if (btn) { btn.disabled = true; btn.textContent = current === "register" ? "注册中…" : "登录中…"; }
      var p2 = current === "register" ? register(u, p, n) : login(u, p);
      p2.then(function () {
        ui.close();
        toast(current === "register" ? "注册成功，已登录" : "已登录");
        if (window.JWMe) window.JWMe.renderMe();
        if (window.JWMsg) window.JWMsg.onAuthChanged();
      }).catch(function (e) {
        fail(e && e.message ? e.message : "网络或服务不可用");
        if (btn) { btn.disabled = false; btn.textContent = current === "register" ? "注册并登录" : "登录"; }
      });
    }

    document.querySelectorAll("#jwModal [data-auth-mode]").forEach(function (b) {
      b.onclick = function () { current = b.getAttribute("data-auth-mode"); paint(); };
    });
    document.getElementById("authSubmit").onclick = submit;
    document.getElementById("authNick").addEventListener("keydown", function (e) {
      if (e.key === "Enter") submit();
    });
    document.getElementById("authSwitch").onclick = function () {
      current = current === "register" ? "login" : "register";
      paint();
    };
    paint();
  }

  window.JWAuth = {
    user: user,
    token: token,
    isLoggedIn: isLoggedIn,
    register: register,
    login: login,
    logout: logout,
    refresh: refresh,
    updateNickname: updateNickname,
    deleteAccount: deleteAccount,
    changePassword: changePassword,
    openLogin: openLogin,
    onChange: onChange,
    api: api
  };

  // 启动后静默校验 token：过期就 quietly 退出，不弹窗
  setTimeout(function () { if (state.token) refresh(); }, 1500);
})();

/* ============================================================
   🔐 账号：手机号 + 短信验证码（V11.0，独立模块）
   ------------------------------------------------------------
   为什么改成手机号：
     用户原话："必须得手机号登陆，与现在市场上主流 app 一致，保障账号安全，
     除非是同一设备登陆，不然都要手机验证码登陆。"
     · 账号 = 手机号；用户名/邮箱不再作为登录凭据；
     · 登录：手机号 + 验证码（也可以切"用密码登录"）；
     · 注册：手机号 + 验证码 +（可选）密码 + 昵称；
     · 同一台设备登录一次后 token 存在本机，下次直接进，不再反复要验证码；
       换设备/清缓存 → 重新验证码。
   隐私：手机号只用于登录与账号安全，不写进市场调研表；密码只存哈希。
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
    listeners.forEach(function (fn) { try { fn(state.user); } catch (_) { } });
  }
  function toast(m) { try { window.showToast && window.showToast(m); } catch (_) { } }
  function host() { return (window.API_HOST || "").replace(/\/$/, ""); }

  function api(path, opts) {
    opts = opts || {};
    var headers = Object.assign({ "Content-Type": "application/json" }, opts.headers || {});
    if (state.token) headers.Authorization = "Bearer " + state.token;
    var opt2 = Object.assign({}, opts, { headers: headers });
    try {
      if (!opt2.signal && window.AbortSignal && AbortSignal.timeout) opt2.signal = AbortSignal.timeout(20000);
    } catch (_) { }
    return fetch(host() + path, opt2)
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

  function sendCode(phone, scene) {
    return api("/api/auth/sms/send", {
      method: "POST",
      body: JSON.stringify({ phone: phone, scene: scene || "login" })
    });
  }

  function register(phone, code, password, nickname) {
    return api("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ phone: phone, code: code, password: password || "", nickname: nickname || "" })
    }).then(function (j) {
      setState(j.token, j.user);
      return j.user;
    });
  }

  function login(phone, payload) {
    return api("/api/auth/login", {
      method: "POST",
      body: JSON.stringify(Object.assign({ phone: phone }, payload || {}))
    }).then(function (j) {
      setState(j.token, j.user);
      return j.user;
    });
  }

  function logout() {
    var t = state.token;
    setState("", null);
    if (t) api("/api/auth/logout", { method: "POST", body: "{}" }).catch(function () { });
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
    var ui = window.JWUI;
    if (!ui) return;
    var current = mode === "register" ? "register" : "login";
    var loginBy = "code";          // code | password（登录时）
    var phoneCache = "";           // 切"用密码登录"时不能把刚填的手机号清掉

    function html() {
      var isReg = current === "register";
      var pwdLogin = current === "login" && loginBy === "password";
      var body =
        '<h3>手机号登录</h3>' +
        '<div class="auth-tabs">' +
        '<button type="button" data-auth-mode="login" class="' + (!isReg ? "on" : "") + '">登录</button>' +
        '<button type="button" data-auth-mode="register" class="' + (isReg ? "on" : "") + '">注册</button>' +
        "</div>" +
        '<div class="auth-form">' +
        '<label class="jw-field">手机号<input id="authPhone" inputmode="numeric" maxlength="11" autocomplete="tel" placeholder="11 位手机号" value="' +
        String(phoneCache).replace(/"/g, "&quot;") + '"></label>' +
        (pwdLogin
          ? '<label class="jw-field">密码<input id="authPass" type="password" autocomplete="current-password" placeholder="你的登录密码"></label>'
          : '<label class="jw-field">验证码' +
            '<span class="auth-code-row"><input id="authCode" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="6 位验证码">' +
            '<button type="button" class="auth-send" id="authSend">获取验证码</button></span></label>') +
        (isReg
          ? '<label class="jw-field">密码（可选）<input id="authPass" type="password" autocomplete="new-password" placeholder="不填就只用验证码登录"></label>' +
            '<label class="jw-field">昵称（可选）<input id="authNick" maxlength="12" placeholder="展示用，别用真名"></label>'
          : "") +
        '<p class="auth-note">手机号只用于登录与账号安全，不写进市场调研表。<br>' +
        "同一个账号在同一台设备登录一次后，下次不用再验证码；换设备或清缓存才会重新验证。</p>" +
        (isReg
          ? '<p class="auth-note" style="color:#fbbf24;">当前为内测阶段：注册需要邀请（短信通道尚未开通）。<br>' +
            "内测账号请回到「登录」，点下面的「用密码登录」。</p>"
          : "") +
        '<p class="auth-err" id="authErr"></p>' +
        '<button type="button" class="m-btn" id="authSubmit">' + (isReg ? "注册并登录" : (pwdLogin ? "登录" : "登录")) + "</button>" +
        (current === "login"
          ? '<p class="auth-switch" id="authSwitchBy">' + (pwdLogin ? "用验证码登录" : "用密码登录") + "</p>"
          : '<p class="auth-switch" id="authToLogin">已经有账号？<b>去登录</b></p>') +
        "</div>";
      ui.show(body);
      bind();
    }

    function bind() {
      var phoneInput = document.getElementById("authPhone");
      if (phoneInput) {
        phoneInput.addEventListener("input", function () { phoneCache = phoneInput.value || ""; });
      }
      document.querySelectorAll("#jwModal [data-auth-mode]").forEach(function (b) {
        b.onclick = function () {
          phoneCache = (document.getElementById("authPhone") || {}).value || phoneCache;
          current = b.getAttribute("data-auth-mode");
          html();
        };
      });
      var by = document.getElementById("authSwitchBy");
      if (by) by.onclick = function () {
        phoneCache = (document.getElementById("authPhone") || {}).value || phoneCache;
        loginBy = loginBy === "code" ? "password" : "code";
        html();
      };
      var tl = document.getElementById("authToLogin");
      if (tl) tl.onclick = function () {
        phoneCache = (document.getElementById("authPhone") || {}).value || phoneCache;
        current = "login";
        html();
      };
      var send = document.getElementById("authSend");
      if (send) send.onclick = doSend;
      var sub = document.getElementById("authSubmit");
      if (sub) sub.onclick = submit;
      var code = document.getElementById("authCode");
      if (code) code.addEventListener("keydown", function (e) { if (e.key === "Enter") submit(); });
      var pass = document.getElementById("authPass");
      if (pass) pass.addEventListener("keydown", function (e) { if (e.key === "Enter") submit(); });
    }

    function phoneVal() { return (document.getElementById("authPhone") || {}).value || ""; }
    function err(msg) {
      var e = document.getElementById("authErr");
      if (e) e.textContent = msg || "";
    }
    function validPhone(p) { return /^1[3-9]\d{9}$/.test(p); }

    var cd = 0, cdTimer = null;
    function tick() {
      var b = document.getElementById("authSend");
      if (!b) return;
      if (cd > 0) {
        b.disabled = true;
        b.textContent = cd + "s";
        cd--;
        cdTimer = setTimeout(tick, 1000);
      } else {
        b.disabled = false;
        b.textContent = "获取验证码";
      }
    }

    function doSend() {
      var p = phoneVal().trim();
      if (!validPhone(p)) { err("手机号格式不对（11 位大陆手机号）"); return; }
      var b = document.getElementById("authSend");
      if (b) { b.disabled = true; b.textContent = "发送中…"; }
      sendCode(p, current === "register" ? "register" : "login").then(function (j) {
        cd = 60;
        tick();
        if (j && j.dev_code) {
          var c = document.getElementById("authCode");
          if (c) c.value = j.dev_code;
          toast("测试环境验证码：" + j.dev_code);
        } else {
          toast("验证码已发送，5 分钟内有效");
        }
      }).catch(function (e) {
        err(e && e.message ? e.message : "验证码发送失败");
        if (b) { b.disabled = false; b.textContent = "获取验证码"; }
      });
    }

    function submit() {
      var p = phoneVal().trim();
      if (!validPhone(p)) { err("手机号格式不对（11 位大陆手机号）"); return; }
      var btn = document.getElementById("authSubmit");
      if (btn) { btn.disabled = true; btn.textContent = "处理中…"; }
      var pwd = (document.getElementById("authPass") || {}).value || "";
      var promise;
      if (current === "register") {
        var code = (document.getElementById("authCode") || {}).value || "";
        var nick = (document.getElementById("authNick") || {}).value || "";
        if (!code) { err("先填验证码"); if (btn) { btn.disabled = false; btn.textContent = "注册并登录"; } return; }
        promise = register(p, code.trim(), pwd, nick);
      } else if (loginBy === "password") {
        if (!pwd) { err("先填密码"); if (btn) { btn.disabled = false; btn.textContent = "登录"; } return; }
        promise = login(p, { password: pwd });
      } else {
        var c2 = (document.getElementById("authCode") || {}).value || "";
        if (!c2) { err("先填验证码"); if (btn) { btn.disabled = false; btn.textContent = "登录"; } return; }
        promise = login(p, { code: c2.trim() });
      }
      promise.then(function () {
        ui.close();
        toast(current === "register" ? "注册成功，已登录" : "已登录");
        if (window.JWMe) window.JWMe.renderMe();
        if (window.JWMsg) window.JWMsg.onAuthChanged();
      }).catch(function (e) {
        err(e && e.message ? e.message : "网络或服务不可用");
        if (btn) { btn.disabled = false; btn.textContent = current === "register" ? "注册并登录" : "登录"; }
      });
    }

    html();
  }

  window.JWAuth = {
    user: user, token: token, isLoggedIn: isLoggedIn,
    sendCode: sendCode, register: register, login: login, logout: logout,
    refresh: refresh, updateNickname: updateNickname,
    changePassword: changePassword, deleteAccount: deleteAccount,
    openLogin: openLogin, onChange: onChange, api: api
  };

  // 同一设备：启动后静默校验 token；失效就安静地退出，不弹窗
  setTimeout(function () { if (state.token) refresh(); }, 1500);
})();

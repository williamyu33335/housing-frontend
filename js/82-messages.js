/* ============================================================
   💬 消息（V10.0，独立模块）
   ------------------------------------------------------------
   从"本机四条假消息"升级成"真的能跨设备聊"：
     · 公共频道 / 南宁交流 / 第一套 三个频道；
     · 登录后发言，消息存服务器（db.py app_messages），换设备也能看到；
     · 未登录只能看，发言处显示登录入口；
     · 停留在消息页时每 8 秒自动拉一次增量（可在设置里关掉）。
   隐私：只存文本、昵称、时间；不记 IP、不记设备号。
   ============================================================ */
(function () {
  "use strict";

  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  };
  var toast = function (m) { try { window.showToast && window.showToast(m); } catch (_) { } };
  var CN = ["一", "二", "三", "四", "五", "六", "日"];

  var threads = [
    { thread: "general", label: "公共频道" },
    { thread: "nanning", label: "南宁交流" },
    { thread: "first-home", label: "人生第一套" }
  ];
  var current = "general";
  var items = [];
  var lastId = 0;
  var timer = null;
  var visible = false;
  var enabled = localStorage.getItem("jw_msg_poll") !== "0";

  function host() { return (window.API_HOST || "").replace(/\/$/, ""); }

  function timeText(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    var diff = (Date.now() - d.getTime()) / 1000;
    if (diff < 60) return "刚刚";
    if (diff < 3600) return Math.floor(diff / 60) + " 分钟前";
    if (diff < 86400) return Math.floor(diff / 3600) + " 小时前";
    return (d.getMonth() + 1) + "月" + d.getDate() + "日";
  }

  function fmtTime(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    return (d.getMonth() + 1) + "-" + d.getDate() + " " +
      String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  }

  function load(append) {
    var q = "/api/messages?thread=" + encodeURIComponent(current) +
      "&after_id=" + (append ? lastId : 0) + "&limit=60";
    return fetch(host() + q).then(function (r) { return r.json(); }).then(function (j) {
      if (!j || !j.ok) return;
      var list = j.items || [];
      if (!append) {
        items = list;
        lastId = list.length ? list[list.length - 1].id : 0;
      } else if (list.length) {
        items = items.concat(list);
        lastId = list[list.length - 1].id;
      }
      paintList();
      if (append && list.length && visible) scrollBottom();
    }).catch(function () { });
  }

  function paintList() {
    var box = $("msgList");
    if (!box) return;
    if (!items.length) {
      box.innerHTML = '<div class="msg-empty">这个频道还没有人说话。<br><span>说点具体的：哪座城市、预算多少、打算租几年贷几年。</span></div>';
      return;
    }
    var me = window.JWAuth && window.JWAuth.user();
    box.innerHTML = items.map(function (m) {
      var mine = me && m.user_id && Number(m.user_id) === Number(me.id);
      return '<div class="msg-row' + (mine ? " mine" : "") + '">' +
        '<div class="av">' + esc(String(m.from_name || "匿名").slice(0, 1)) + "</div>" +
        '<div class="bubble"><div class="meta"><b>' + esc(m.from_name || "匿名") + "</b><span>" +
        esc(timeText(m.created_at)) + "</span></div>" +
        '<div class="text">' + esc(m.text) + "</div></div></div>";
    }).join("");
  }

  function scrollBottom() {
    var box = $("msgList");
    if (box) box.scrollTop = box.scrollHeight;
  }

  function composer() {
    var u = window.JWAuth && window.JWAuth.user();
    if (!u) {
      return '<div class="msg-compose">' +
        '<button type="button" class="m-btn" id="msgLogin">登录后参与讨论</button>' +
        '<p class="msg-note">登录后才能发言；不登录也可以看大家怎么说。我们不用手机号注册。</p>' +
        "</div>";
    }
    return '<div class="msg-compose">' +
      '<textarea id="msgInput" maxlength="500" rows="2" placeholder="说点市场调研用得上的：职业方向、收入区间、想住哪个城市/片区、预算多少（不要发手机号与真实姓名）"></textarea>' +
      '<div class="row"><span id="msgCount">0/500</span>' +
      '<button type="button" class="m-btn" id="msgSend">发送</button></div>' +
      "</div>";
  }

  function bind() {
    document.querySelectorAll("#mMsgBody [data-msg-thread]").forEach(function (b) {
      b.onclick = function () {
        current = b.getAttribute("data-msg-thread");
        try { localStorage.setItem("jw_msg_thread", current); } catch (_) { }
        items = []; lastId = 0;
        render();
      };
    });
    var login = $("msgLogin");
    if (login) login.onclick = function () { if (window.JWAuth) window.JWAuth.openLogin(); };
    var send = $("msgSend");
    if (send) send.onclick = doSend;
    var input = $("msgInput");
    if (input) {
      input.addEventListener("input", function () {
        var n = $("msgCount");
        if (n) n.textContent = input.value.length + "/500";
      });
      input.addEventListener("keydown", function (e) {
        if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); doSend(); }
      });
    }
  }

  function doSend() {
    var input = $("msgInput");
    if (!input || !window.JWAuth || !window.JWAuth.isLoggedIn()) return;
    var text = (input.value || "").trim();
    if (!text) { toast("先说点什么"); return; }
    var btn = $("msgSend");
    if (btn) { btn.disabled = true; btn.textContent = "发送中…"; }
    window.JWAuth.api("/api/messages", {
      method: "POST",
      body: JSON.stringify({ thread: current, text: text })
    }).then(function (j) {
      if (j && j.message) {
        items.push(j.message);
        lastId = Math.max(lastId, j.message.id);
        paintList();
        scrollBottom();
      }
      input.value = "";
      var n = $("msgCount"); if (n) n.textContent = "0/500";
      if (btn) { btn.disabled = false; btn.textContent = "发送"; }
    }).catch(function (e) {
      toast(e && e.message ? e.message : "发不出去，检查网络或登录状态");
      if (btn) { btn.disabled = false; btn.textContent = "发送"; }
    });
  }

  function render() {
    var box = $("mMsgBody");
    if (!box) return;
    visible = true;
    var u = window.JWAuth && window.JWAuth.user();
    try { current = localStorage.getItem("jw_msg_thread") || current; } catch (_) { }
    if (!threads.some(function (t) { return t.thread === current; })) current = "general";

    box.innerHTML =
      '<div class="m-card msg-sys"><h4>系统通知</h4>' +
      '<div class="m-row"><span class="t">账号</span><span>' +
      (u ? "已登录 @" + esc(u.username) : "未登录（只能查看）") + "</span></div>" +
      '<div class="m-row"><span class="t">数据</span><span>公共频道按账号同步，换设备可见</span></div>' +
      '<div class="m-row"><span class="t">隐私</span><span>不记 IP / 设备号；请勿发手机号与真名</span></div>' +
      "</div>" +
      '<div class="msg-tabs">' + threads.map(function (t) {
        return '<button type="button" data-msg-thread="' + t.thread + '" class="' +
          (t.thread === current ? "on" : "") + '">' + esc(t.label) + "</button>";
      }).join("") + "</div>" +
      '<div class="msg-list" id="msgList"><div class="msg-empty">正在加载…</div></div>' +
      composer();

    bind();
    load(false);
    startPolling();
  }

  function startPolling() {
    stopPolling();
    if (!enabled) return;
    timer = setInterval(function () { if (visible) load(true); }, 8000);
  }
  function stopPolling() {
    if (timer) { clearInterval(timer); timer = null; }
  }
  function stop() {
    visible = false;
    stopPolling();
  }

  function setPolling(on) {
    enabled = !!on;
    try { localStorage.setItem("jw_msg_poll", enabled ? "1" : "0"); } catch (_) { }
    if (enabled && visible) startPolling(); else stopPolling();
  }

  function onAuthChanged() {
    if (visible) render();
  }

  window.JWMsg = {
    render: render,
    stop: stop,
    setPolling: setPolling,
    polling: function () { return enabled; },
    onAuthChanged: onAuthChanged
  };
})();

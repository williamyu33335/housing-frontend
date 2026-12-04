/* ============================================================
   💬 消息（V11.0，一对一聊天 + 系统通知）
   ------------------------------------------------------------
   用户原话："这个大厅功能直接删掉就好……都是跟 qq 微信一样只能群聊或者
   一对一聊天，就像安居客和贝壳里面的消息界面一样。"
   所以这一版：
     · 消息页 = 会话列表（系统通知 + 每个人的对话），和贝壳那页结构一致；
     · 点进对话 = 一对一聊天页（气泡、未读、自动刷新）；
     · "＋" 输入对方注册的手机号即可发起对话；
     · 系统通知单独一页（欢迎、隐私说明、平台消息）。
   隐私：只存文本与时间；不存 IP / 设备号；手机号只用于找人，不展示完整号码。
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
  var host = function () { return (window.API_HOST || "").replace(/\/$/, ""); };

  var chats = [];
  var unread = { total: 0, chats: 0, notices: 0 };
  var visible = false;
  var listTimer = null;
  var chatTimer = null;
  var currentChat = null;      // {id, peer}
  var chatItems = [];
  var chatLastId = 0;

  function timeText(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    var diff = (Date.now() - d.getTime()) / 1000;
    if (diff < 60) return "刚刚";
    if (diff < 3600) return Math.floor(diff / 60) + " 分钟前";
    if (diff < 86400) return Math.floor(diff / 3600) + " 小时前";
    if (diff < 86400 * 7) return Math.floor(diff / 86400) + " 天前";
    return (d.getMonth() + 1) + "月" + d.getDate() + "日";
  }
  function clock(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  }

  function authed() { return !!(window.JWAuth && window.JWAuth.isLoggedIn()); }

  function api(path, opts) {
    if (window.JWAuth && window.JWAuth.api) return window.JWAuth.api(path, opts);
    return Promise.reject(new Error("未登录"));
  }

  /* ---------------- 顶部红点 ---------------- */
  function paintBadge() {
    var dot = $("mMsgDot");
    var n = Number(unread.total || 0);
    if (!dot) return;
    if (n > 0) { dot.hidden = false; dot.textContent = n > 99 ? "99+" : String(n); }
    else { dot.hidden = true; dot.textContent = ""; }
  }

  function refreshUnread() {
    if (!authed()) { unread = { total: 0, chats: 0, notices: 0 }; paintBadge(); return Promise.resolve(); }
    return api("/api/chats/unread").then(function (j) {
      if (j && j.ok) {
        unread = { total: j.total || 0, chats: j.chats || 0, notices: j.notices || 0 };
        paintBadge();
      }
    }).catch(function () { });
  }

  /* ---------------- 会话列表 ---------------- */
  function loadChats() {
    if (!authed()) { chats = []; paint(); return; }
    api("/api/chats").then(function (j) {
      chats = (j && j.chats) || [];
      paint();
      refreshUnread();
    }).catch(function () { });
  }

  function avatarOf(name) {
    return '<span class="msg-av">' + esc(String(name || "?").slice(0, 1)) + "</span>";
  }

  function paint() {
    var box = $("mMsgBody");
    if (!box) return;
    var head = document.querySelector("#mScreenMsg .m-screen-head");
    if (head && !head.querySelector("#msgNewBtn")) {
      head.innerHTML = '消息<button type="button" class="msg-new" id="msgNewBtn" aria-label="发起聊天">＋</button>';
    }
    var u = window.JWAuth && window.JWAuth.user();
    if (!authed()) {
      box.innerHTML =
        '<div class="m-card"><h4>登录后开始聊天</h4>' +
        '<p class="m-sub">消息只用于一对一沟通和系统通知。登录后可以：</p>' +
        '<div class="m-row"><span class="t">找人</span><span>输入对方注册的手机号</span></div>' +
        '<div class="m-row"><span class="t">隐私</span><span>不存 IP / 设备号；不向对方展示完整手机号</span></div>' +
        '<div class="m-actions"><button type="button" class="m-btn" id="msgLogin">手机号登录</button></div></div>';
      var login = $("msgLogin");
      if (login) login.onclick = function () { window.JWAuth && window.JWAuth.openLogin(); };
      bindNewBtn();
      return;
    }

    var rows = "";
    // 系统通知固定第一行
    rows += '<button type="button" class="msg-conv" data-notice="1">' +
      '<span class="msg-av sys">🔔</span>' +
      '<span class="msg-conv-main"><b>系统通知</b><small>' +
      (unread.notices > 0 ? "有 " + unread.notices + " 条未读" : "欢迎、隐私与平台消息") + "</small></span>" +
      '<span class="msg-conv-side">' + (unread.notices > 0
        ? '<em class="msg-badge">' + unread.notices + "</em>" : "") + "</span></button>";

    chats.forEach(function (c, i) {
      rows += '<button type="button" class="msg-conv" data-chat="' + i + '">' +
        avatarOf(c.peer_nickname) +
        '<span class="msg-conv-main"><b>' + esc(c.peer_nickname || "用户") + "</b>" +
        '<small>' + (c.last_text ? esc(String(c.last_text).slice(0, 40)) : "开始聊天吧") + "</small></span>" +
        '<span class="msg-conv-side"><span class="t">' + esc(timeText(c.last_message_at || c.last_at)) + "</span>" +
        (c.unread > 0 ? '<em class="msg-badge">' + c.unread + "</em>" : "") + "</span></button>";
    });

    if (!chats.length) {
      rows += '<div class="msg-empty">还没有对话。<br><span>点右上角 ＋，输入对方注册的手机号就能开始。</span></div>';
    }

    box.innerHTML = rows;
    box.querySelectorAll("[data-notice]").forEach(function (b) { b.onclick = openNotices; });
    box.querySelectorAll("[data-chat]").forEach(function (b) {
      b.onclick = function () { openChat(chats[Number(b.getAttribute("data-chat"))]); };
    });
    bindNewBtn();
  }

  function bindNewBtn() {
    var b = $("msgNewBtn");
    if (b) b.onclick = openNewChat;
  }

  function openNewChat() {
    if (!authed()) { window.JWAuth && window.JWAuth.openLogin(); return; }
    var ui = window.JWUI;
    if (!ui) return;
    ui.show("<h3>发起聊天</h3><p class=\"m-sub\">输入对方注册时用的手机号。只有一个 <b>意向沟通</b>，不展示给其他人。</p>" +
      '<label class="jw-field">对方手机号<input id="newChatPhone" inputmode="numeric" maxlength="11" placeholder="11 位手机号"></label>' +
      '<p class="auth-err" id="newChatErr"></p>' +
      '<div class="m-actions" style="margin-top:14px;"><button type="button" class="m-btn" id="newChatGo">开始聊天</button></div>');
    var go = $("newChatGo");
    if (!go) return;
    go.onclick = function () {
      var p = ($("newChatPhone") || {}).value || "";
      var e = $("newChatErr");
      if (!/^1[3-9]\d{9}$/.test(p)) { if (e) e.textContent = "手机号格式不对"; return; }
      go.disabled = true;
      api("/api/chats/open", { method: "POST", body: JSON.stringify({ peer_phone: p }) })
        .then(function (j) {
          ui.close();
          loadChats();
          if (j && j.chat) openChat({ id: j.chat.id, peer_nickname: j.chat.peer.nickname,
                                      peer_id: j.chat.peer.id });
        })
        .catch(function (err) {
          if (e) e.textContent = (err && err.message) || "打不开对话";
          go.disabled = false;
        });
    };
  }

  /* ---------------- 聊天页 ---------------- */
  function ensureChatPage() {
    var page = $("chatPage");
    if (page) return page;
    page = document.createElement("div");
    page.id = "chatPage";
    page.className = "chat-page";
    page.innerHTML =
      '<div class="chat-head">' +
      '<button type="button" class="chat-back" id="chatBack">‹</button>' +
      '<div class="chat-title" id="chatTitle">聊天</div>' +
      '<span class="chat-sub" id="chatSub"></span>' +
      "</div>" +
      '<div class="chat-list" id="chatList"></div>' +
      '<div class="chat-compose">' +
      '<textarea id="chatInput" maxlength="500" rows="1" placeholder="问预算、片区、租几年…"></textarea>' +
      '<button type="button" class="chat-send" id="chatSend">发送</button>' +
      "</div>";
    document.body.appendChild(page);
    $("chatBack").onclick = closeChat;
    $("chatSend").onclick = sendChat;
    var input = $("chatInput");
    input.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendChat(); }
    });
    input.addEventListener("input", function () {
      input.style.height = "auto";
      input.style.height = Math.min(120, input.scrollHeight) + "px";
    });
    return page;
  }

  function openChat(chat) {
    if (!chat) return;
    currentChat = chat;
    chatItems = [];
    chatLastId = 0;
    var page = ensureChatPage();
    $("chatTitle").textContent = chat.peer_nickname || "聊天";
    $("chatSub").textContent = chat.peer_phone_masked || "";
    $("chatList").innerHTML = '<div class="msg-empty">正在加载…</div>';
    page.classList.add("on");
    document.body.classList.add("chat-open");
    api("/api/chats/" + chat.id + "/read", { method: "POST", body: "{}" }).catch(function () { });
    loadChatMessages(false);
    startChatPoll();
    setTimeout(function () { $("chatInput").focus(); }, 300);
  }

  /* 从别处（房源详情「联系经纪人」）直接开一个会话：
     chat_id 已经由后端建好，这里只负责把聊天页打开，并预填一句开场白。 */
  function openChatById(chatId, peer) {
    if (!chatId) return;
    if (!authed()) { window.JWAuth && window.JWAuth.openLogin(); return; }
    var chat = {
      id: Number(chatId),
      peer_nickname: (peer && peer.nickname) || "经纪人",
      peer_phone_masked: (peer && peer.company) || ""
    };
    openChat(chat);
    var input = $("chatInput");
    if (input && !input.value) {
      input.value = "你好，我想问一下这套房的情况。";
      input.style.height = "auto";
      input.style.height = Math.min(120, input.scrollHeight) + "px";
      setTimeout(function () { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }, 350);
    }
  }

  function closeChat() {
    var page = $("chatPage");
    if (page) page.classList.remove("on");
    document.body.classList.remove("chat-open");
    currentChat = null;
    stopChatPoll();
    loadChats();
    refreshUnread();
  }

  function loadChatMessages(append) {
    if (!currentChat) return;
    // 首屏还没回来时若轮询先到（Neon 慢的时候会发生），after_id 还是 0，
    // 直接 append 会把同一条消息画两遍。这种情况退回"整页重载"。
    if (append && (!chatLastId || !chatItems.length)) append = false;
    var after = append ? chatLastId : 0;
    api("/api/chats/" + currentChat.id + "/messages?after_id=" + after + "&limit=60")
      .then(function (j) {
        if (!j || !j.ok) return;
        var list = j.items || [];
        if (!append) { chatItems = list; chatLastId = list.length ? list[list.length - 1].id : 0; }
        else if (list.length) {
          chatItems = chatItems.concat(list);
          chatLastId = list[list.length - 1].id;
        }
        paintChat();
        if (!append) scrollChatBottom();
        else if (list.length) { scrollChatBottom(); markRead(); }
      }).catch(function () { });
  }

  function paintChat() {
    var box = $("chatList");
    if (!box) return;
    if (!chatItems.length) {
      box.innerHTML = '<div class="msg-empty">还没有消息。<br><span>先说说你看的是哪个城市、预算多少。</span></div>';
      return;
    }
    var me = window.JWAuth && window.JWAuth.user();
    box.innerHTML = chatItems.map(function (m) {
      var mine = me && Number(m.from_user) === Number(me.id);
      return '<div class="chat-row' + (mine ? " mine" : "") + (m._pending ? " pending" : "") + '">' +
        '<div class="chat-bubble"><div class="chat-meta">' +
        (mine ? "我" : esc(currentChat && currentChat.peer_nickname || "对方")) + " · " + esc(clock(m.created_at)) +
        "</div><div class=\"chat-text\">" + esc(m.text) + "</div></div></div>";
    }).join("");
  }

  function scrollChatBottom() {
    var box = $("chatList");
    if (box) box.scrollTop = box.scrollHeight;
  }

  function markRead() {
    if (!currentChat) return;
    api("/api/chats/" + currentChat.id + "/read", { method: "POST", body: "{}" })
      .then(function () { refreshUnread(); }).catch(function () { });
  }

  function sendChat() {
    if (!currentChat) return;
    var input = $("chatInput");
    var text = (input.value || "").trim();
    if (!text) return;
    var btn = $("chatSend");
    if (btn) btn.disabled = true;
    var me = window.JWAuth && window.JWAuth.user();
    // 乐观发送：先把自己的气泡画出来，网络慢也不会像"点了没反应"
    var tmp = {
      id: -Date.now(), conversation_id: currentChat.id,
      from_user: me ? Number(me.id) : 0, text: text,
      created_at: new Date().toISOString(), _pending: true
    };
    chatItems.push(tmp);
    paintChat();
    scrollChatBottom();
    input.value = "";
    input.style.height = "auto";
    api("/api/chats/" + currentChat.id + "/messages", {
      method: "POST", body: JSON.stringify({ text: text })
    }).then(function (j) {
      var i = chatItems.indexOf(tmp);
      if (j && j.message) {
        if (i >= 0) chatItems[i] = j.message; else chatItems.push(j.message);
        chatLastId = Math.max(chatLastId, j.message.id);
      } else if (i >= 0) {
        chatItems.splice(i, 1);
      }
      paintChat();
      scrollChatBottom();
      if (btn) btn.disabled = false;
    }).catch(function (e) {
      var i = chatItems.indexOf(tmp);
      if (i >= 0) chatItems.splice(i, 1);
      paintChat();
      if (!input.value) input.value = text;
      toast(e && e.message ? e.message : "发不出去，检查网络或登录状态");
      if (btn) btn.disabled = false;
    });
  }

  /* ---------------- 系统通知页 ---------------- */
  function openNotices() {
    if (!authed()) { window.JWAuth && window.JWAuth.openLogin(); return; }
    var page = $("noticePage");
    if (!page) {
      page = document.createElement("div");
      page.id = "noticePage";
      page.className = "chat-page";
      page.innerHTML =
        '<div class="chat-head"><button type="button" class="chat-back" id="noticeBack">‹</button>' +
        '<div class="chat-title">系统通知</div></div>' +
        '<div class="chat-list" id="noticeList"></div>';
      document.body.appendChild(page);
      $("noticeBack").onclick = function () { page.classList.remove("on"); loadChats(); };
    }
    page.classList.add("on");
    $("noticeList").innerHTML = '<div class="msg-empty">正在加载…</div>';
    api("/api/notifications").then(function (j) {
      var items = (j && j.items) || [];
      var box = $("noticeList");
      if (!items.length) { box.innerHTML = '<div class="msg-empty">暂时没有系统通知。</div>'; return; }
      box.innerHTML = items.map(function (n) {
        return '<div class="notice-item"><div class="notice-title">' + esc(n.title || "通知") +
          '<span>' + esc(timeText(n.created_at)) + "</span></div>" +
          '<div class="notice-body">' + esc(n.body || "") + "</div></div>";
      }).join("");
      api("/api/notifications/read", { method: "POST", body: "{}" })
        .then(function () { refreshUnread(); }).catch(function () { });
    }).catch(function () {
      var box = $("noticeList");
      if (box) box.innerHTML = '<div class="msg-empty">取不到通知，稍后再试。</div>';
    });
  }

  /* ---------------- 轮询 ---------------- */
  function startListPoll() {
    stopListPoll();
    if (!visible || !authed()) return;
    listTimer = setInterval(function () { if (visible && !currentChat) loadChats(); }, 10000);
  }
  function stopListPoll() { if (listTimer) { clearInterval(listTimer); listTimer = null; } }
  function startChatPoll() {
    stopChatPoll();
    chatTimer = setInterval(function () { if (currentChat) loadChatMessages(true); }, 4000);
  }
  function stopChatPoll() { if (chatTimer) { clearInterval(chatTimer); chatTimer = null; } }

  function render() {
    var box = $("mMsgBody");
    if (!box) return;
    visible = true;
    paint();
    loadChats();
    refreshUnread();
    startListPoll();
  }

  function stop() {
    visible = false;
    stopListPoll();
    stopChatPoll();
    var page = $("chatPage");
    if (page) page.classList.remove("on");
    document.body.classList.remove("chat-open");
    currentChat = null;
  }

  function onAuthChanged() {
    if (visible) { render(); } else { refreshUnread(); }
  }

  window.JWMsg = {
    render: render,
    stop: stop,
    onAuthChanged: onAuthChanged,
    refreshUnread: refreshUnread,
    openChatById: openChatById,
    polling: function () { return true; },
    setPolling: function () { }
  };

  // 启动时同步一次未读数（红点）
  setTimeout(function () { if (authed()) refreshUnread(); }, 2200);
})();

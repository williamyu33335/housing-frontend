/* ============================================================
   💬 消息 V14：会话列表 + 聊天页 + 群聊 + 图片/语音/房源卡片
   ------------------------------------------------------------
   V11 只打通了"文本通道"。V14 把它补成能用的 IM：
     · 列表里有头像、名字、最后一条消息、未读；
     · 聊天页支持文字 / 表情 / 图片 / 语音 / 房源卡片 / 系统消息；
     · 往上滚加载历史（before_id 分页），不再只有首屏 60 条；
     · 群聊：建群、群成员、群里每条消息带发送人头像和名字；
     · 点对方头像看公开资料，点"＋"可以找人聊，也可以建群。
   数据口径：手机号只用于找人，界面永远只显示脱敏号。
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
  var listTimer = null, chatTimer = null;
  var currentChat = null;
  var chatItems = [];
  var chatLastId = 0, chatFirstId = 0, chatHasMore = false, loadingOlder = false;
  var chatReads = {};          // 成员 id -> last_read_id
  var recorder = null, recordChunks = [], recordT0 = 0, recording = false, recordTimer = null;

  var EMOJIS = ["😀", "😄", "😅", "😂", "🙂", "😉", "😍", "😘", "😎", "🤔",
    "😐", "😢", "😭", "😤", "😡", "👍", "👎", "👏", "🙏", "💪",
    "🤝", "👌", "✌️", "🏠", "🏡", "🏢", "📈", "📉", "💰", "💸",
    "🔑", "🚇", "🚌", "🏫", "🏥", "🛒", "🌇", "🌃", "☀️", "🌧️"];

  /* ---------------- 基础 ---------------- */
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
  function me() { return (window.JWAuth && window.JWAuth.user()) || null; }
  function token() { return (window.JWAuth && window.JWAuth.token && window.JWAuth.token()) || ""; }
  function api(path, opts) {
    if (window.JWAuth && window.JWAuth.api) return window.JWAuth.api(path, opts);
    return Promise.reject(new Error("未登录"));
  }
  function avatarSrc(id, at) {
    return host() + "/api/users/" + encodeURIComponent(id) + "/avatar?v=" + encodeURIComponent(at || "0");
  }
  function avatarHtml(id, name, at, cls) {
    var initial = esc(String(name || "?").slice(0, 1));
    if (id && at) {
      return '<span class="msg-av img ' + (cls || "") + '"><img src="' + avatarSrc(id, at) + '" alt="" loading="lazy" onerror="this.parentNode.classList.remove(\'img\');this.remove()"></span>';
    }
    return '<span class="msg-av ' + (cls || "") + '">' + initial + "</span>";
  }
  function mediaUrl(id) {
    return host() + "/api/chat-media/" + encodeURIComponent(id) + "?t=" + encodeURIComponent(token());
  }
  function fmtWan(v) {
    var n = Number(v);
    if (!isFinite(n) || n <= 0) return "—";
    return (n >= 100 ? n.toFixed(0) : n.toFixed(1)) + " 万";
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

  /* ---------------- 会话列表（分页） ---------------- */
  var chatsHasMore = false, chatsLoading = false;

  function loadChats(opts) {
    opts = opts || {};
    var append = !!opts.append;
    if (!authed()) { chats = []; chatsHasMore = false; paint(); return; }
    if (chatsLoading) return;
    chatsLoading = true;
    var offset = append ? chats.length : 0;
    api("/api/chats?limit=30&offset=" + offset).then(function (j) {
      var items = (j && j.chats) || [];
      chats = append ? chats.concat(items) : items;
      chatsHasMore = !!(j && j.has_more);
      chatsLoading = false;
      paint();
      refreshUnread();
    }).catch(function () { chatsLoading = false; });
  }

  function paint() {
    var box = $("mMsgBody");
    if (!box) return;
    ensureHead();
    if (!authed()) {
      box.innerHTML =
        '<div class="m-card"><h4>登录后开始聊天</h4>' +
        '<p class="m-sub">消息只用于一对一沟通、群聊和系统通知。登录后可以：</p>' +
        '<div class="m-row"><span class="t">找人</span><span>输入对方注册的手机号</span></div>' +
        '<div class="m-row"><span class="t">建群</span><span>填几个手机号，一起聊</span></div>' +
        '<div class="m-row"><span class="t">隐私</span><span>不存 IP / 设备号；不向对方展示完整手机号</span></div>' +
        '<div class="m-actions"><button type="button" class="m-btn" id="msgLogin">手机号登录</button></div></div>';
      var login = $("msgLogin");
      if (login) login.onclick = function () { window.JWAuth && window.JWAuth.openLogin(); };
      bindNewBtn();
      return;
    }

    var rows =
      '<button type="button" class="msg-conv" data-notice="1">' +
      '<span class="msg-av sys">🔔</span>' +
      '<span class="msg-conv-main"><b>系统通知</b><small>' +
      (unread.notices > 0 ? "有 " + unread.notices + " 条未读" : "欢迎、隐私与平台消息") + "</small></span>" +
      '<span class="msg-conv-side">' + (unread.notices > 0 ? '<em class="msg-badge">' + unread.notices + "</em>" : "") + "</span></button>";

    chats.forEach(function (c, i) {
      var isGroup = c.kind === "group";
      var name = c.display_name || c.peer_nickname || "用户";
      var av = isGroup
        ? '<span class="msg-av group">' + (c.members && c.members.length > 2 ? "群" : "群") + "</span>"
        : avatarHtml(c.peer_id, name, c.peer_avatar_at);
      rows += '<button type="button" class="msg-conv" data-chat="' + i + '">' + av +
        '<span class="msg-conv-main"><b>' + esc(name) +
        (isGroup ? ' <em class="msg-tag">群</em>' : "") + "</b>" +
        '<small>' + (c.last_text ? esc(String(c.last_text).slice(0, 40)) : "开始聊天吧") + "</small></span>" +
        '<span class="msg-conv-side"><span class="t">' + esc(timeText(c.last_message_at || c.last_at)) + "</span>" +
        (c.unread > 0 ? '<em class="msg-badge">' + (c.unread > 99 ? "99+" : c.unread) + "</em>" : "") + "</span></button>";
    });

    if (!chats.length) {
      rows += '<div class="msg-empty">还没有对话。<br><span>点右上角 ＋，找人聊或者建个群。</span></div>';
    } else if (chatsHasMore) {
      rows += '<button type="button" class="msg-more" id="msgMore">加载更多会话</button>';
    }
    box.innerHTML = rows;
    box.querySelectorAll("[data-notice]").forEach(function (b) { b.onclick = openNotices; });
    box.querySelectorAll("[data-chat]").forEach(function (b) {
      b.onclick = function () { openChat(chats[Number(b.getAttribute("data-chat"))]); };
    });
    var more = $("msgMore");
    if (more) more.onclick = function () {
      more.disabled = true;
      more.textContent = "正在加载…";
      loadChats({ append: true });
    };
    bindNewBtn();
  }

  function ensureHead() {
    var head = document.querySelector("#mScreenMsg .m-screen-head");
    if (head && !head.querySelector("#msgNewBtn")) {
      head.innerHTML = '消息<button type="button" class="msg-new" id="msgNewBtn" aria-label="发起聊天">＋</button>';
    }
  }

  function bindNewBtn() {
    var b = $("msgNewBtn");
    if (b) b.onclick = openNewMenu;
  }

  /* ---------------- 独立页面（微信式：一层一层点进去） ---------------- */
  var flowPages = [];

  function pushPage(title, html, mount) {
    var page = document.createElement("div");
    page.className = "prof-page on";
    page.innerHTML = '<div class="prof-head"><button type="button" class="s-back msg-back">‹</button>' +
      "<b>" + esc(title) + "</b></div><div class=\"prof-body\">" + html + "</div>";
    document.body.appendChild(page);
    flowPages.push(page);
    page.querySelector(".msg-back").onclick = function () { popPage(page); };
    if (mount) mount(page);
    return page;
  }

  function popPage(page) {
    var i = flowPages.indexOf(page);
    if (i >= 0) flowPages.splice(i, 1);
    page.remove();
  }

  function closeAllPages() {
    flowPages.slice().forEach(function (p) { p.remove(); });
    flowPages = [];
  }

  function openNewMenu() {
    if (!authed()) { window.JWAuth && window.JWAuth.openLogin(); return; }
    pushPage("添加", '<div class="msg-menu">' +
      '<button type="button" class="msg-menu-item" id="mnuFind"><i>👤</i><b>找人聊</b><span>手机号、昵称、城市、简介都能搜</span></button>' +
      '<button type="button" class="msg-menu-item" id="mnuGroup"><i>👥</i><b>建群聊</b><span>把人搜出来，拉进同一个会话</span></button>' +
      '<button type="button" class="msg-menu-item" id="mnuJoin"><i>🔑</i><b>加入群聊</b><span>用群码或群名搜索，申请加入</span></button>' +
      "</div>", function (page) {
      page.querySelector("#mnuFind").onclick = openFindPage;
      page.querySelector("#mnuGroup").onclick = openCreateGroupPage;
      page.querySelector("#mnuJoin").onclick = openJoinGroupPage;
    });
  }

  /* 统一的人名搜索：输入 → 结果 → 点进名片 */
  function bindUserSearch(input, list, onPick, actionText) {
    var timer = null, seq = 0;
    var run = function () {
      var q = (input.value || "").trim();
      if (!q) { list.innerHTML = '<div class="usr-empty">输入手机号、昵称、城市或简介</div>'; return; }
      var my = ++seq;
      list.innerHTML = '<div class="usr-empty">正在搜…</div>';
      api("/api/users/search?q=" + encodeURIComponent(q)).then(function (j) {
        if (my !== seq) return;
        var items = (j && j.items) || [];
        if (!items.length) { list.innerHTML = '<div class="usr-empty">没搜到，换个词试试</div>'; return; }
        list.innerHTML = items.map(function (u, i) {
          var sub = [u.city, u.bio, u.phone_masked].filter(Boolean).join(" · ");
          return '<div class="usr-row">' + avatarHtml(u.id, u.nickname, u.avatar_at) +
            '<div class="usr-main"><b>' + esc(u.nickname || "用户") + "</b><span>" +
            esc(sub || "暂无资料") + "</span></div>" +
            '<button type="button" class="usr-act" data-user="' + i + '">' + (actionText || "查看") + "</button></div>";
        }).join("");
        list.querySelectorAll("[data-user]").forEach(function (b) {
          b.onclick = function () { onPick(items[Number(b.getAttribute("data-user"))], b); };
        });
      }).catch(function () {
        if (my === seq) list.innerHTML = '<div class="usr-empty">搜索失败，检查网络</div>';
      });
    };
    if (window.JWSearch) {
      window.JWSearch.bind(input, run, { delay: 260, blur: true });
    } else {
      input.oninput = function () { clearTimeout(timer); timer = setTimeout(run, 260); };
      input.onkeydown = function (e) {
        if (e.key === "Enter") { e.preventDefault(); clearTimeout(timer); run(); }
      };
    }
    run();
  }

  function openFindPage() {
    var page = pushPage("找人", '<input id="usrQ" class="grp-search" placeholder="手机号 / 昵称 / 城市 / 简介" autocomplete="off">' +
      '<div class="usr-list" id="usrList"></div>', function (page) {
      bindUserSearch(page.querySelector("#usrQ"), page.querySelector("#usrList"), function (u) {
        openUserCard(u);
      }, "查看");
    });
    setTimeout(function () { var i = page.querySelector("#usrQ"); if (i) i.focus(); }, 200);
  }

  function openUserCard(u) {
    pushPage("个人资料", '<div class="prof-hero">' +
      '<div class="prof-big-av">' + (u.avatar_at
        ? '<img src="' + avatarSrc(u.id, u.avatar_at) + '" alt="">'
        : esc(String(u.nickname || "?").slice(0, 1))) + "</div>" +
      '<div class="prof-name">' + esc(u.nickname || "用户") + "</div>" +
      '<div class="prof-meta">' + esc(u.city || "未填城市") + "</div>" +
      (u.bio ? '<div class="prof-bio">' + esc(u.bio) + "</div>" : "") +
      "</div>" +
      '<div class="prof-actions"><button type="button" class="m-btn" id="ucChat">发消息</button></div>' +
      '<p class="m-note">手机号只显示脱敏号：' + esc(u.phone_masked || "未绑定") + "。</p>", function (page) {
      page.querySelector("#ucChat").onclick = function () {
        page.querySelector("#ucChat").disabled = true;
        api("/api/chats/open_user", { method: "POST", body: JSON.stringify({ user_id: Number(u.id) }) })
          .then(function (r) {
            closeAllPages();
            loadChats();
            if (r && r.chat) {
              openChat({
                id: r.chat.id, kind: "direct", peer_id: r.chat.peer.id,
                display_name: r.chat.peer.nickname, peer_nickname: r.chat.peer.nickname,
                peer_phone_masked: r.chat.peer.phone_masked, peer_avatar_at: r.chat.peer.avatar_at
              });
            }
          }).catch(function (e) {
            page.querySelector("#ucChat").disabled = false;
            toast((e && e.message) || "打不开对话");
          });
      };
    });
  }

  function openCreateGroupPage() {
    var picked = [];
    var paint = function (page) {
      var box = page.querySelector("#grpPicked");
      box.innerHTML = picked.length
        ? picked.map(function (u) {
          return '<span class="grp-chip">' + esc(u.nickname || "成员") +
            '<button type="button" data-rm="' + u.id + '">✕</button></span>';
        }).join("")
        : '<span class="grp-chip-empty">还没选人（至少选 1 个）</span>';
      box.querySelectorAll("[data-rm]").forEach(function (b) {
        b.onclick = function () {
          var id = b.getAttribute("data-rm");
          picked = picked.filter(function (u) { return String(u.id) !== String(id); });
          paint(page);
        };
      });
    };
    var page = pushPage("建群聊",
      '<label class="jw-field">群名称（可不填）<input id="grpTitle" maxlength="20" placeholder="例如：周末看房团"></label>' +
      '<input id="grpQ" class="grp-search" placeholder="搜手机号 / 昵称 / 城市" autocomplete="off">' +
      '<div class="usr-list" id="grpResults"></div>' +
      '<div class="grp-picked" id="grpPicked"></div>' +
      '<p class="auth-err" id="grpErr"></p>' +
      '<div class="m-actions" style="margin-top:12px;"><button type="button" class="m-btn" id="grpGo">建群</button></div>',
      function (page) {
        paint(page);
        bindUserSearch(page.querySelector("#grpQ"), page.querySelector("#grpResults"), function (u, btn) {
          if (!picked.some(function (x) { return String(x.id) === String(u.id); })) {
            picked.push(u);
            paint(page);
          }
          if (btn) { btn.textContent = "已选"; btn.disabled = true; }
        }, "加上");
        page.querySelector("#grpGo").onclick = function () {
          var go = page.querySelector("#grpGo");
          var err = page.querySelector("#grpErr");
          if (!picked.length) { if (err) err.textContent = "至少选一个人"; return; }
          go.disabled = true;
          api("/api/chats/group", {
            method: "POST",
            body: JSON.stringify({
              title: (page.querySelector("#grpTitle") || {}).value || "",
              member_ids: picked.map(function (u) { return Number(u.id); })
            })
          }).then(function (j) {
            closeAllPages();
            loadChats();
            if (j && j.chat) {
              openChat({ id: j.chat.id, kind: "group", display_name: j.chat.display_name,
                         members: [], notice: "", code: j.chat.code });
            }
          }).catch(function (e) {
            go.disabled = true;
            if (err) err.textContent = (e && e.message) || "建群失败";
            go.disabled = false;
          });
        };
      });
    setTimeout(function () { var i = page.querySelector("#grpQ"); if (i) i.focus(); }, 200);
  }

  function openJoinGroupPage() {
    var page = pushPage("加入群聊",
      '<input id="joinQ" class="grp-search" placeholder="群码 / 群名" autocomplete="off">' +
      '<div class="usr-list" id="joinList"></div>', function (page) {
      var input = page.querySelector("#joinQ"), list = page.querySelector("#joinList");
      var timer = null, seq = 0;
      var run = function () {
        var q = (input.value || "").trim();
        if (!q) { list.innerHTML = '<div class="usr-empty">输入群码或群名</div>'; return; }
        var my = ++seq;
        list.innerHTML = '<div class="usr-empty">正在找…</div>';
        api("/api/groups/search?q=" + encodeURIComponent(q)).then(function (j) {
          if (my !== seq) return;
          var items = (j && j.items) || [];
          if (!items.length) { list.innerHTML = '<div class="usr-empty">没找到这个群</div>'; return; }
          list.innerHTML = items.map(function (g, i) {
            var act = g.joined ? "打开" : (g.pending ? "已申请" : "申请加入");
            return '<div class="usr-row"><span class="grp-avatar sm">群</span>' +
              '<div class="usr-main"><b>' + esc(g.title || "群聊") + '</b><span>群码 ' +
              esc(g.code || "—") + " · " + (g.member_count || 0) + " 人" +
              (g.joined ? " · 已在群里" : (g.pending ? " · 等待群主通过" : "")) + "</span></div>" +
              '<button type="button" class="usr-act" data-join="' + i + '"' + (g.pending ? " disabled" : "") + ">" + act + "</button></div>";
          }).join("");
          list.querySelectorAll("[data-join]").forEach(function (b) {
            b.onclick = function () {
              var g = items[Number(b.getAttribute("data-join"))];
              var go = function () {
                closeAllPages();
                loadChats();
                openChat({ id: g.id, kind: "group", display_name: g.title, members: [],
                           notice: g.notice || "", code: g.code });
              };
              if (g.joined) { go(); return; }
              b.disabled = true;
              api("/api/chats/" + g.id + "/apply", { method: "POST", body: "{}" })
                .then(function (r) {
                  if (r && r.joined) { toast("已经在群里"); go(); }
                  else { b.textContent = "已申请"; toast("已申请，等群主通过"); }
                })
                .catch(function (e) { b.disabled = false; toast((e && e.message) || "申请失败"); });
            };
          });
        }).catch(function () {
          if (my === seq) list.innerHTML = '<div class="usr-empty">搜索失败，检查网络</div>';
        });
      };
      if (window.JWSearch) {
        window.JWSearch.bind(input, run, { delay: 260, blur: true });
      } else {
        input.oninput = function () { clearTimeout(timer); timer = setTimeout(run, 260); };
        input.onkeydown = function (e) {
          if (e.key === "Enter") { e.preventDefault(); clearTimeout(timer); run(); }
        };
      }
      run();
      setTimeout(function () { input.focus(); }, 200);
    });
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
      '<button type="button" class="chat-peer" id="chatPeer">' +
      '<span class="chat-av" id="chatAv"></span>' +
      '<span class="chat-who"><b id="chatTitle">聊天</b><small id="chatSub"></small></span>' +
      "</button>" +
      "</div>" +
      '<div class="chat-notice" id="chatNotice" hidden></div>' +
      '<div class="chat-list" id="chatList"></div>' +
      '<div class="chat-emoji" id="chatEmoji" hidden></div>' +
      '<div class="chat-compose">' +
      '<div class="chat-tools">' +
      '<button type="button" class="chat-tool" id="chatImg" title="发图片">🖼</button>' +
      '<button type="button" class="chat-tool" id="chatEmojiBtn" title="表情">😊</button>' +
      '<button type="button" class="chat-tool" id="chatVoice" title="按住说话">🎙</button>' +
      '<button type="button" class="chat-tool" id="chatListing" title="分享房源">🏠</button>' +
      "</div>" +
      '<div class="chat-inputrow">' +
      '<textarea id="chatInput" maxlength="500" rows="1" placeholder="问预算、片区、租几年…"></textarea>' +
      '<button type="button" class="chat-send" id="chatSend">发送</button>' +
      "</div></div>" +
      '<input type="file" id="chatFile" accept="image/*" style="display:none;">';
    document.body.appendChild(page);
    $("chatBack").onclick = closeChat;
    $("chatPeer").onclick = function () {
      if (!currentChat) return;
      if (currentChat.kind === "group") { showGroupInfo(); return; }
      if (currentChat.peer_id) openProfile(currentChat.peer_id);
    };
    $("chatSend").onclick = sendText;
    $("chatImg").onclick = function () { $("chatFile").click(); };
    $("chatFile").onchange = onPickImage;
    $("chatEmojiBtn").onclick = toggleEmoji;
    $("chatVoice").onclick = toggleVoice;
    $("chatListing").onclick = function () { pickListingToShare(); };
    buildEmoji();
    var input = $("chatInput");
    input.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendText(); }
    });
    input.addEventListener("input", function () {
      input.style.height = "auto";
      input.style.height = Math.min(120, input.scrollHeight) + "px";
    });
    $("chatList").addEventListener("scroll", function () {
      if (this.scrollTop < 36) loadOlder();
    }, { passive: true });
    return page;
  }

  function buildEmoji() {
    var box = $("chatEmoji");
    if (!box || box.dataset.ready) return;
    box.dataset.ready = "1";
    box.innerHTML = EMOJIS.map(function (e) {
      return '<button type="button" data-emoji="' + e + '">' + e + "</button>";
    }).join("");
    box.querySelectorAll("[data-emoji]").forEach(function (b) {
      b.onclick = function () {
        var input = $("chatInput");
        input.value = (input.value || "") + b.getAttribute("data-emoji");
        input.focus();
      };
    });
  }

  function toggleEmoji() {
    var box = $("chatEmoji");
    if (!box) return;
    box.hidden = !box.hidden;
  }

  function openChat(chat) {
    if (!chat) return;
    try { if (window.MApp && window.MApp.setArc) window.MApp.setArc(false); } catch (_) { }
    currentChat = chat;
    chatItems = [];
    chatReads = {};
    chatLastId = 0; chatFirstId = 0; chatHasMore = true; loadingOlder = false;
    var page = ensureChatPage();
    var isGroup = chat.kind === "group";
    $("chatTitle").textContent = chat.display_name || chat.peer_nickname || "聊天";
    $("chatSub").textContent = isGroup
      ? ((chat.members && chat.members.length) ? chat.members.length + " 人" : "群聊")
      : (chat.peer_phone_masked || "");
    var av = $("chatAv");
    av.innerHTML = isGroup
      ? '<span class="msg-av group">群</span>'
      : avatarHtml(chat.peer_id, chat.display_name || chat.peer_nickname, chat.peer_avatar_at);
    $("chatList").innerHTML = '<div class="msg-empty">正在加载…</div>';
    page.classList.add("on");
    document.body.classList.add("chat-open");
    var emojiBox = $("chatEmoji");
    if (emojiBox) emojiBox.hidden = true;
    api("/api/chats/" + chat.id + "/read", { method: "POST", body: "{}" }).catch(function () { });
    loadMessages("latest");
    loadReads();
    renderNotice(chat.notice || "");
    if (chat.kind === "group") refreshGroupMeta();
    startChatPoll();
    setTimeout(function () { $("chatInput").focus(); }, 300);
  }

  function openChatById(chatId, peer) {
    if (!chatId) return;
    if (!authed()) { window.JWAuth && window.JWAuth.openLogin(); return; }
    openChat({
      id: Number(chatId), kind: "direct",
      peer_id: (peer && peer.id) || 0,
      display_name: (peer && peer.nickname) || "经纪人",
      peer_nickname: (peer && peer.nickname) || "经纪人",
      peer_phone_masked: (peer && peer.company) || ""
    });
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
    if (recording) stopVoice();
    loadChats();
    refreshUnread();
  }

  function loadMessages(mode) {
    if (!currentChat) return;
    if (mode === "older") {
      if (!chatHasMore || loadingOlder || !chatFirstId) return;
      loadingOlder = true;
      api("/api/chats/" + currentChat.id + "/messages?before_id=" + chatFirstId + "&limit=30")
        .then(function (j) {
          var list = (j && j.items) || [];
          if (list.length) {
            chatItems = list.concat(chatItems);
            chatFirstId = list[0].id;
          }
          if (list.length < 30) chatHasMore = false;
          loadingOlder = false;
          paintChat(true);
        }).catch(function () { loadingOlder = false; });
      return;
    }
    // 首屏还没回来时轮询不能拉全量，否则同一批消息会画两遍（P-19 的老坑）
    if (mode === "poll" && !chatLastId) return;
    var after = mode === "poll" ? chatLastId : 0;
    api("/api/chats/" + currentChat.id + "/messages?after_id=" + after + "&limit=50")
      .then(function (j) {
        if (!j || !j.ok) return;
        var list = j.items || [];
        if (mode === "poll") {
          if (!list.length) return;
          var seen = {};
          chatItems.forEach(function (m) { if (Number(m.id) > 0) seen[Number(m.id)] = 1; });
          list = list.filter(function (m) { return !seen[Number(m.id)]; });
          if (!list.length) return;
          chatItems = chatItems.concat(list);
        } else {
          chatItems = list;
        }
        var real = chatItems.filter(function (m) { return Number(m.id) > 0; });
        if (real.length) {
          chatLastId = Math.max.apply(null, real.map(function (m) { return Number(m.id); }));
          chatFirstId = Math.min.apply(null, real.map(function (m) { return Number(m.id); }));
        }
        if (mode === "latest" && list.length < 50) chatHasMore = false;
        paintChat(false);
        if (mode !== "older") scrollChatBottom();
        if (mode === "poll") { markRead(); loadReads(); }
      }).catch(function () { });
  }

  function loadReads() {
    if (!currentChat) return;
    api("/api/chats/" + currentChat.id + "/reads").then(function (j) {
      var map = {};
      (j.members || []).forEach(function (m) { map[m.id] = Number(m.last_read_id) || 0; });
      chatReads = map;
      paintChat(true);
    }).catch(function () { });
  }

  function refreshGroupMeta() {
    if (!currentChat || currentChat.kind !== "group") return;
    api("/api/chats/" + currentChat.id + "/info").then(function (j) {
      if (!j || !j.chat) return;
      currentChat.members = j.chat.members || [];
      currentChat.notice = j.chat.notice || "";
      if (j.chat.title) {
        currentChat.display_name = j.chat.title;
        if ($("chatTitle")) $("chatTitle").textContent = j.chat.title;
      }
      renderNotice(currentChat.notice);
    }).catch(function () { });
  }

  function renderNotice(text) {
    var box = $("chatNotice");
    if (!box) return;
    if (!text) { box.hidden = true; box.innerHTML = ""; return; }
    box.hidden = false;
    box.innerHTML = '<b>群公告</b><span>' + esc(text) + "</span>";
  }

  function loadOlder() { loadMessages("older"); }

  function renderMessage(m, groupMode) {
    var mine = me() && Number(m.from_user) === Number(me().id);
    var kind = m.kind || "text";
    if (kind === "system") {
      return '<div class="chat-sys">' + esc(m.text || "") + "</div>";
    }
    if (kind === "recalled") {
      return '<div class="chat-sys">' + (mine ? "你撤回了一条消息" : "对方撤回了一条消息") + "</div>";
    }
    var body = "";
    if (kind === "image" && m.media_id) {
      body = '<a class="chat-img" href="' + mediaUrl(m.media_id) + '" target="_blank" rel="noopener">' +
        '<img src="' + mediaUrl(m.media_id) + '" alt="图片" loading="lazy"></a>';
    } else if (kind === "voice" && m.media_id) {
      var dur = (m.payload && m.payload.duration_ms) || 0;
      body = '<button type="button" class="chat-voice" data-src="' + mediaUrl(m.media_id) + '">' +
        '<span class="cv-ic">▶</span><span class="cv-txt">语音' +
        (dur ? " " + Math.round(dur / 1000) + '"' : "") + "</span>" +
        '<span class="cv-bar"><i></i></span></button>';
    } else if (kind === "listing" && m.payload) {
      var p = m.payload || {};
      body = '<button type="button" class="chat-lcard" data-lid="' + esc(p.lid || p.key || "") + '">' +
        '<b>' + esc(p.title || "房源") + "</b>" +
        '<span class="chat-lcard-price">' + fmtWan(p.price_wan) + " · " +
        (p.area ? esc(p.area) + "㎡" : "面积未知") + (p.district ? " · " + esc(p.district) : "") + "</span>" +
        '<span class="chat-lcard-go">查看房源 ›</span></button>';
    } else {
      body = '<div class="chat-text">' + esc(m.text || "") + "</div>";
    }
    var av = mine ? "" : avatarHtml(m.from_user, m.from_nickname, m.from_avatar_at, "sm");
    var name = (!mine && groupMode) ? '<div class="chat-name">' + esc(m.from_nickname || "对方") + "</div>" : "";
    var plain = (kind === "image" || kind === "voice" || kind === "listing") ? " media" : "";
    var mid = (Number(m.id) > 0) ? ' data-mid="' + m.id + '"' : "";
    return '<div class="chat-row' + (mine ? " mine" : "") + plain + (m._pending ? " pending" : "") + '">' +
      av +
      '<div class="chat-bubble"' + mid + '>' + name +
      '<div class="chat-meta">' + (mine ? "我 · " : "") + esc(clock(m.created_at)) + esc(readLabel(m, mine, groupMode)) + "</div>" +
      body + "</div></div>";
  }

  function readLabel(m, mine, groupMode) {
    if (!mine || !(Number(m.id) > 0) || m._pending) return "";
    var meId = me() ? Number(me().id) : 0;
    var others = Object.keys(chatReads).filter(function (k) { return Number(k) !== meId; });
    if (!others.length) return "";
    var read = others.filter(function (k) { return Number(chatReads[k]) >= Number(m.id); }).length;
    if (!groupMode) return read >= others.length ? " · 已读" : " · 未读";
    if (!read) return " · 未读";
    return read >= others.length ? " · 全部已读" : " · " + read + " 人已读";
  }

  function paintChat(keepScroll) {
    var box = $("chatList");
    if (!box) return;
    // 同一条消息可能被"乐观插入"和"轮询/发送回包"各放一次，这里按 id 去重
    var seenIds = {}, clean = [];
    chatItems.forEach(function (m) {
      var id = Number(m.id);
      if (id > 0) {
        if (seenIds[id]) return;
        seenIds[id] = 1;
      }
      clean.push(m);
    });
    chatItems = clean;
    var groupMode = currentChat && currentChat.kind === "group";
    if (!chatItems.length) {
      box.innerHTML = '<div class="msg-empty">还没有消息。<br><span>先说说你看的是哪个城市、预算多少。</span></div>';
      return;
    }
    var oldH = box.scrollHeight, oldTop = box.scrollTop;
    box.innerHTML = chatItems.map(function (m) { return renderMessage(m, groupMode); }).join("");
    bindChatActions(box);
    if (keepScroll) box.scrollTop = box.scrollHeight - oldH + oldTop;
  }

  /* ---------- 图片查看器：应用内打开，不跳浏览器 ---------- */
  function ensureImageViewer() {
    var v = document.getElementById("imgViewer");
    if (v) return v;
    v = document.createElement("div");
    v.id = "imgViewer";
    v.innerHTML = '<button type="button" class="iv-close" id="ivClose">✕</button>' +
      '<img id="ivImg" alt="图片">';
    document.body.appendChild(v);
    $("ivClose").onclick = function () { v.classList.remove("on"); };
    v.onclick = function (e) { if (e.target === v) v.classList.remove("on"); };
    return v;
  }

  window.JWOpenImage = openImageViewer;

  function openImageViewer(src) {
    if (!src) return;
    var v = ensureImageViewer();
    $("ivImg").src = src;
    v.classList.add("on");
  }

  function bindChatActions(box) {
    box.querySelectorAll(".chat-voice").forEach(function (b) {
      if (b.dataset.bound) return;
      b.dataset.bound = "1";
      b.onclick = function () { playVoice(b); };
    });
    box.querySelectorAll(".chat-lcard").forEach(function (b) {
      if (b.dataset.bound) return;
      b.dataset.bound = "1";
      b.onclick = function () { openListing(b.getAttribute("data-lid")); };
    });
    box.querySelectorAll("a.chat-img").forEach(function (a) {
      if (a.dataset.ivBound) return;
      a.dataset.ivBound = "1";
      a.addEventListener("click", function (e) {
        e.preventDefault();
        openImageViewer(a.getAttribute("href"));
      });
    });
    // 长按自己的气泡 = 撤回（两分钟内，服务端判定）
    box.querySelectorAll(".chat-row.mine .chat-bubble[data-mid]").forEach(function (b) {
      if (b.dataset.recallBound) return;
      b.dataset.recallBound = "1";
      var timer = null;
      var arm = function () {
        if (timer) clearTimeout(timer);
        timer = setTimeout(function () { timer = null; askRecall(b); }, 550);
      };
      var disarm = function () { if (timer) { clearTimeout(timer); timer = null; } };
      b.addEventListener("touchstart", arm, { passive: true });
      b.addEventListener("touchend", disarm);
      b.addEventListener("touchmove", disarm);
      b.addEventListener("contextmenu", function (e) { e.preventDefault(); askRecall(b); });
    });
  }

  function askRecall(bubble) {
    var mid = bubble.getAttribute("data-mid");
    if (!mid || !window.JWUI) return;
    window.JWUI.show("<h3>撤回这条消息？</h3><p class=\"m-sub\">两分钟内可以撤回；撤回后对方会看到“对方撤回了一条消息”。</p>" +
      '<div class="m-actions" style="margin-top:14px;">' +
      '<button type="button" class="m-btn" id="recallYes">撤回</button>' +
      '<button type="button" class="m-btn plain" id="recallNo">算了</button></div>');
    var yes = $("recallYes"), no = $("recallNo");
    if (no) no.onclick = function () { window.JWUI.close(); };
    if (!yes) return;
    yes.onclick = function () {
      yes.disabled = true;
      api("/api/chats/" + currentChat.id + "/messages/" + mid, { method: "DELETE" })
        .then(function () {
          for (var i = 0; i < chatItems.length; i++) {
            if (String(chatItems[i].id) === String(mid)) {
              chatItems[i].kind = "recalled";
              chatItems[i].text = "";
              chatItems[i].media_id = null;
              chatItems[i].payload = null;
              break;
            }
          }
          window.JWUI.close();
          paintChat(false);
        })
        .catch(function (e) {
          yes.disabled = false;
          toast((e && e.message) || "撤回失败");
        });
    };
  }

  function playVoice(btn) {
    try {
      var bar = btn.querySelector(".cv-bar i");
      var setBar = function (p) { if (bar) bar.style.width = Math.max(0, Math.min(1, p)) * 100 + "%"; };
      var a = btn.querySelector("audio");
      if (!a) {
        a = document.createElement("audio");
        a.preload = "auto";
        a.setAttribute("playsinline", "");
        btn.appendChild(a);
      }
      if (a.dataset.ready === "1") {
        if (a.paused) {
          a.play().then(function () { btn.classList.add("playing"); }).catch(function () { });
        } else {
          a.pause();
          btn.classList.remove("playing");
        }
        return;
      }
      var fail = function () {
        btn.classList.remove("playing");
        toast("这段语音在这台手机上放不了（旧版 WebM），可以让对方用新版重发一条");
      };
      a.addEventListener("timeupdate", function () {
        if (a.duration && isFinite(a.duration)) setBar(a.currentTime / a.duration);
      });
      a.onended = function () { btn.classList.remove("playing"); setBar(0); };
      a.onerror = fail;
      a.src = btn.getAttribute("data-src");
      a.dataset.ready = "1";
      btn.classList.add("playing");
      a.play().catch(fail);
    } catch (_) { }
  }

  function openListing(lid) {
    if (!lid) return;
    if (/^\d+$/.test(String(lid)) && window.JWL) {
      window.JWL.detail(lid).then(function (item) {
        if (item && window.__openListingCard) window.__openListingCard(item);
        else toast("这套房不在了");
      }).catch(function () { toast("取不到这套房"); });
      return;
    }
    toast("这条是旧格式的房源卡片，去「房源」里搜一下");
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

  function pushLocal(msg) {
    chatItems.push(msg);
    chatLastId = Math.max(chatLastId, Number(msg.id) || 0);
    paintChat(false);
    scrollChatBottom();
  }

  function sendText() {
    if (!currentChat) return;
    var input = $("chatInput");
    var text = (input.value || "").trim();
    if (!text) return;
    var tmp = {
      id: -Date.now(), conversation_id: currentChat.id,
      from_user: me() ? Number(me().id) : 0, text: text, kind: "text",
      created_at: new Date().toISOString(), _pending: true
    };
    pushLocal(tmp);
    input.value = "";
    input.style.height = "auto";
    $("chatEmoji").hidden = true;
    api("/api/chats/" + currentChat.id + "/messages", {
      method: "POST", body: JSON.stringify({ text: text, kind: "text" })
    }).then(function (j) {
      var i = chatItems.indexOf(tmp);
      if (j && j.message) {
        if (i >= 0) chatItems[i] = j.message;
        chatLastId = Math.max(chatLastId, Number(j.message.id) || 0);
      } else if (i >= 0) chatItems.splice(i, 1);
      paintChat(false);
      scrollChatBottom();
    }).catch(function (e) {
      var i = chatItems.indexOf(tmp);
      if (i >= 0) chatItems.splice(i, 1);
      paintChat(false);
      if (!input.value) input.value = text;
      toast(e && e.message ? e.message : "发不出去，检查网络或登录状态");
    });
  }

  function sendKind(kind, mediaId, payload, text, tmpExtra) {
    if (!currentChat) return Promise.resolve();
    var tmp = {
      id: -Date.now(), conversation_id: currentChat.id,
      from_user: me() ? Number(me().id) : 0, kind: kind,
      text: text || "", payload: payload || null, media_id: mediaId || null,
      created_at: new Date().toISOString(), _pending: true
    };
    Object.keys(tmpExtra || {}).forEach(function (k) { tmp[k] = tmpExtra[k]; });
    pushLocal(tmp);
    return api("/api/chats/" + currentChat.id + "/messages", {
      method: "POST",
      body: JSON.stringify({ kind: kind, media_id: mediaId, payload: payload, text: text || "" })
    }).then(function (j) {
      var i = chatItems.indexOf(tmp);
      if (j && j.message) {
        if (i >= 0) chatItems[i] = j.message;
        chatLastId = Math.max(chatLastId, Number(j.message.id) || 0);
      } else if (i >= 0) chatItems.splice(i, 1);
      paintChat(false);
      scrollChatBottom();
    }).catch(function (e) {
      var i = chatItems.indexOf(tmp);
      if (i >= 0) chatItems.splice(i, 1);
      paintChat(false);
      toast(e && e.message ? e.message : "发不出去");
    });
  }

  /* ---------- 图片 ---------- */
  function onPickImage() {
    var file = $("chatFile");
    var f = file && file.files && file.files[0];
    if (!f) return;
    if (f.type && f.type.indexOf("image/") !== 0) { toast("请选一张图片"); return; }
    compressImage(f, 1280, 0.82, function (dataUrl) {
      if (!dataUrl) { toast("这张图读不出来"); return; }
      toast("正在发送图片…");
      api("/api/chats/" + currentChat.id + "/media", {
        method: "POST", body: JSON.stringify({ kind: "image", data: dataUrl })
      }).then(function (j) {
        if (j && j.media) sendKind("image", j.media.id, null, "[图片]");
      }).catch(function (e) { toast((e && e.message) || "图片上传失败"); });
    });
    file.value = "";
  }

  function compressImage(file, maxSide, quality, cb) {
    var fr = new FileReader();
    fr.onload = function () {
      var img = new Image();
      img.onload = function () {
        try {
          var s = Math.min(1, maxSide / Math.max(img.width, img.height));
          var cv = document.createElement("canvas");
          cv.width = Math.round(img.width * s);
          cv.height = Math.round(img.height * s);
          cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
          cb(cv.toDataURL("image/jpeg", quality));
        } catch (_) { cb(null); }
      };
      img.onerror = function () { cb(null); };
      img.src = fr.result;
    };
    fr.onerror = function () { cb(null); };
    fr.readAsDataURL(file);
  }

  /* ---------- 语音 ---------- */
  function toggleVoice() {
    if (recording) { stopVoice(true); return; }
    if (!navigator.mediaDevices || !window.MediaRecorder) { toast("这台设备不支持录音"); return; }
    navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
      recordChunks = [];
      var mime = "";
      try {
        mime = ["audio/mp4", "audio/mp4;codecs=mp4a.40.2", "audio/webm;codecs=opus", "audio/webm"].filter(function (m) {
          return MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m);
        })[0] || "";
      } catch (_) { }
      recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      recorder.ondataavailable = function (e) { if (e.data && e.data.size) recordChunks.push(e.data); };
      recorder.onstop = function () {
        try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (_) { }
        var dur = Date.now() - recordT0;
        recording = false;
        if (recordTimer) { clearInterval(recordTimer); recordTimer = null; }
        var btn = $("chatVoice");
        if (btn) { btn.classList.remove("rec"); btn.textContent = "🎙"; btn.title = "按住说话"; }
        if (dur < 500) { toast("说话太短了"); return; }
        var blob = new Blob(recordChunks, { type: recorder.mimeType || "audio/webm" });
        var fr = new FileReader();
        fr.onload = function () {
          toast("正在发送语音…");
          api("/api/chats/" + currentChat.id + "/media", {
            method: "POST",
            body: JSON.stringify({ kind: "voice", data: String(fr.result), mime: String(blob.type || "audio/webm").split(";")[0], duration_ms: dur })
          }).then(function (j) {
            if (j && j.media) {
              sendKind("voice", j.media.id, { duration_ms: dur }, "[语音]");
            }
          }).catch(function (e) { toast((e && e.message) || "语音上传失败"); });
        };
        fr.readAsDataURL(blob);
      };
      recordT0 = Date.now();
      recorder.start();
      recording = true;
      var btn = $("chatVoice");
      if (btn) { btn.classList.add("rec"); btn.textContent = "⏹"; }
      if (recordTimer) clearInterval(recordTimer);
      recordTimer = setInterval(function () {
        if (!recording) return;
        var sec = Math.round((Date.now() - recordT0) / 1000);
        var b = $("chatVoice");
        if (b) b.title = "录音中 " + sec + " 秒，再点一次停止";
        if (sec >= 120) { toast("到 2 分钟了，自动停止"); stopVoice(); }
      }, 1000);
      toast("正在录音，再点一次停止");
    }).catch(function () { toast("没有麦克风权限"); });
  }

  function stopVoice() {
    try { if (recorder && recorder.state !== "inactive") recorder.stop(); } catch (_) { }
  }

  /* ---------- 房源卡片 ---------- */
  function listingPayload(item) {
    return {
      lid: item.id || item.listing_id || null,
      title: item.community || item.title || "房源",
      price_wan: item.price_wan,
      area: item.live_area_sqm || item.area_sqm,
      district: item.district_name || "",
      house_type: item.house_type || "used"
    };
  }

  function pickListingToShare(item) {
    if (!authed()) { window.JWAuth && window.JWAuth.openLogin(); return; }
    var ui = window.JWUI;
    if (!ui) return;
    if (!item) {
      ui.show("<h3>分享房源</h3><p class=\"m-sub\">去「房源」里打开一套房，点「分享 → 发给聊天」就能发到这里。</p>");
      return;
    }
    var list = chats.length
      ? chats.map(function (c, i) {
        return '<button type="button" class="msg-pick" data-pick="' + i + '">' +
          '<span class="msg-conv-main"><b>' + esc(c.display_name || c.peer_nickname) + "</b>" +
          "<small>" + (c.kind === "group" ? "群聊" : "一对一") + "</small></span></button>";
      }).join("")
      : '<p class="m-sub">还没有会话。先找人聊，或者建个群。</p>';
    ui.show("<h3>把房源发给谁</h3>" +
      '<div class="chat-lcard static"><b>' + esc(item.community || item.title || "房源") + "</b>" +
      '<span class="chat-lcard-price">' + fmtWan(item.price_wan) + " · " +
      esc(item.live_area_sqm || item.area_sqm || "—") + "㎡</span></div>" +
      '<div class="msg-picks">' + list + "</div>");
    document.querySelectorAll("#jwModal [data-pick]").forEach(function (b) {
      b.onclick = function () {
        var c = chats[Number(b.getAttribute("data-pick"))];
        ui.close();
        api("/api/chats/" + c.id + "/messages", {
          method: "POST",
          body: JSON.stringify({ kind: "listing", payload: listingPayload(item) })
        }).then(function () {
          toast("已发给 " + (c.display_name || c.peer_nickname));
        }).catch(function (e) { toast((e && e.message) || "发送失败"); });
      };
    });
  }

  /* ---------- 资料 ---------- */
  function openProfile(userId) {
    if (window.JWMe && window.JWMe.openUserProfile) {
      window.JWMe.openUserProfile(userId);
      return;
    }
    toast("资料页还没加载好");
  }

  /* ---------- 群资料：改名 / 加人 / 移除 / 退群 ---------- */
  function ensureGroupPage() {
    var page = document.getElementById("groupPage");
    if (page) return page;
    page = document.createElement("div");
    page.id = "groupPage";
    page.className = "prof-page";
    page.innerHTML = '<div class="prof-head"><button type="button" class="s-back" id="grpBack">‹</button>' +
      "<b>群聊信息</b></div><div class=\"prof-body\" id=\"grpBody\"></div>";
    document.body.appendChild(page);
    $("grpBack").onclick = function () {
      page.classList.remove("on");
      loadChats();
    };
    return page;
  }

  function openGroupInfo() {
    if (!currentChat || currentChat.kind !== "group") return;
    try { if (window.MApp && window.MApp.setArc) window.MApp.setArc(false); } catch (_) { }
    ensureGroupPage().classList.add("on");
    renderGroupInfo(null);
    loadGroupInfo();
  }

  function loadGroupInfo() {
    if (!currentChat) return;
    api("/api/chats/" + currentChat.id + "/info").then(function (j) {
      if (j && j.chat) {
        currentChat.members = j.chat.members || [];
        currentChat.display_name = j.chat.title || currentChat.display_name;
        if ($("chatTitle")) $("chatTitle").textContent = currentChat.display_name;
        if ($("chatSub")) $("chatSub").textContent = (j.chat.members || []).length + " 人";
        renderGroupInfo(j.chat);
      }
    }).catch(function () { renderGroupInfo(null); });
  }

  function renderGroupInfo(info) {
    var body = $("grpBody");
    if (!body) return;
    if (!info) { body.innerHTML = '<div class="rec-empty">正在读取群资料…</div>'; return; }
    var mine = me();
    var isOwner = info.my_role === "owner";
    var noticeBlock = '<div class="grp-notice">' +
      '<div class="grp-notice-head">群公告</div>' +
      (isOwner
        ? '<textarea id="grpNotice" rows="2" maxlength="200" placeholder="例如：周六九点青秀万达门口集合">' +
          esc(info.notice || "") + "</textarea>" +
          '<button type="button" class="m-btn plain grp-save" id="grpSaveNotice">保存公告</button>'
        : (info.notice ? '<div class="grp-notice-text">' + esc(info.notice) + "</div>" : '<div class="grp-notice-text empty">群主还没写公告</div>')) +
      "</div>";
    var head = '<div class="grp-hero">' +
      '<div class="grp-avatar">群</div>' +
      (isOwner
        ? '<label class="grp-title-line">群名称<input id="grpTitleInput" maxlength="20" value="' + esc(info.title || "") + '"></label>' +
          '<button type="button" class="m-btn plain grp-save" id="grpSaveTitle">保存群名</button>'
        : '<div class="grp-title">' + esc(info.title || "群聊") + "</div>") +
      '<div class="grp-sub">' + (info.members || []).length + " 位成员" +
      (isOwner ? " · 你是群主" : "") + "</div>" +
      (info.code ? '<div class="grp-sub">群码 <span class="grp-code">' + esc(info.code) + '</span><button type="button" class="usr-act grp-copy" id="grpCopyCode">复制</button></div>' : "") +
      "</div>";
    var rows = (info.members || []).map(function (m) {
      var canRemove = isOwner && Number(m.id) !== Number(mine && mine.id);
      return '<div class="grp-member">' +
        avatarHtml(m.id, m.nickname, m.avatar_at) +
        '<div class="grp-member-main"><b>' + esc(m.nickname || "成员") +
        (Number(m.id) === Number(mine && mine.id) ? "（我）" : "") + "</b>" +
        "<span>" + (m.role === "owner" ? "群主" : "成员") + "</span></div>" +
        (canRemove ? '<button type="button" class="grp-remove" data-remove="' + m.id + '">移除</button>' : "") +
        "</div>";
    }).join("");
    var reqBtn = isOwner
      ? '<button type="button" class="grp-requests" id="grpReqBtn">入群申请 <em id="grpReqCount">·</em></button>'
      : "";
    body.innerHTML = head + noticeBlock + reqBtn +
      ((info.members || []).length > 6
        ? '<input id="grpSearch" class="grp-search" placeholder="搜索群成员" autocomplete="off">'
        : "") +
      '<div class="grp-list" id="grpList">' + rows + "</div>" +
      '<div class="grp-actions">' +
      '<button type="button" class="m-btn plain" id="grpAdd">＋ 拉人进群</button>' +
      '<button type="button" class="m-btn plain danger" id="grpLeave">退出群聊</button>' +
      "</div>";

    var save = $("grpSaveTitle");
    if (save) save.onclick = function () {
      var t = ($("grpTitleInput") || {}).value || "";
      if (!t.trim()) { toast("群名不能为空"); return; }
      save.disabled = true;
      api("/api/chats/" + currentChat.id, { method: "PATCH", body: JSON.stringify({ title: t.trim() }) })
        .then(function () { toast("群名已更新"); loadGroupInfo(); })
        .catch(function (e) { save.disabled = false; toast((e && e.message) || "改不了群名"); });
    };
    document.querySelectorAll("#grpBody [data-remove]").forEach(function (b) {
      b.onclick = function () {
        var uid = b.getAttribute("data-remove");
        if (!window.confirm("把这个成员移出群聊？")) return;
        api("/api/chats/" + currentChat.id + "/members/" + uid, { method: "DELETE" })
          .then(function () { toast("已移出"); loadGroupInfo(); })
          .catch(function (e) { toast((e && e.message) || "移除失败"); });
      };
    });
    var copyCode = $("grpCopyCode");
    if (copyCode) copyCode.onclick = function () {
      var code = info.code || "";
      try {
        navigator.clipboard.writeText(code).then(function () { toast("群码已复制"); })
          .catch(function () { toast("群码：" + code); });
      } catch (_) { toast("群码：" + code); }
    };
    var saveNotice = $("grpSaveNotice");
    if (saveNotice) saveNotice.onclick = function () {
      var txt = ($("grpNotice") || {}).value || "";
      saveNotice.disabled = true;
      api("/api/chats/" + currentChat.id + "/notice", {
        method: "PATCH", body: JSON.stringify({ notice: txt.trim() })
      }).then(function () {
        toast("公告已更新");
        loadGroupInfo();
      }).catch(function (e) { saveNotice.disabled = false; toast((e && e.message) || "保存失败"); });
    };
    var search = $("grpSearch");
    if (search) {
      var runGrpFilter = function () {
        var kw = (search.value || "").trim().toLowerCase();
        document.querySelectorAll("#grpList .grp-member").forEach(function (row) {
          var hit = !kw || (row.textContent || "").toLowerCase().indexOf(kw) >= 0;
          row.style.display = hit ? "" : "none";
        });
      };
      if (window.JWSearch) window.JWSearch.bind(search, runGrpFilter, { delay: 0 });
      else search.oninput = runGrpFilter;
    }
    var reqBtn2 = $("grpReqBtn");
    if (reqBtn2) reqBtn2.onclick = openJoinRequests;
    if (isOwner) {
      api("/api/chats/" + currentChat.id + "/requests").then(function (j) {
        var n = (j.items || []).length;
        var el = $("grpReqCount");
        if (el) el.textContent = n ? String(n) : "0";
      }).catch(function () { });
    }
    var addBtn = $("grpAdd");
    if (addBtn) addBtn.onclick = openAddMembers;
    var leaveBtn = $("grpLeave");
    if (leaveBtn) leaveBtn.onclick = function () {
      if (!window.confirm("退出这个群聊？")) return;
      api("/api/chats/" + currentChat.id + "/leave", { method: "POST", body: "{}" })
        .then(function () {
          var page = document.getElementById("groupPage");
          if (page) page.classList.remove("on");
          closeChat();
          toast("已退出群聊");
        })
        .catch(function (e) { toast((e && e.message) || "退群失败"); });
    };
  }

  function openJoinRequests() {
    var page = pushPage("入群申请", '<div class="usr-list" id="reqList"></div>', function (page) {
      var list = page.querySelector("#reqList");
      var load = function () {
        list.innerHTML = '<div class="usr-empty">正在读取…</div>';
        api("/api/chats/" + currentChat.id + "/requests").then(function (j) {
          var items = (j && j.items) || [];
          if (!items.length) { list.innerHTML = '<div class="usr-empty">暂时没有待审的申请</div>'; return; }
          list.innerHTML = items.map(function (u, i) {
            return '<div class="usr-row">' + avatarHtml(u.user_id, u.nickname, u.avatar_at) +
              '<div class="usr-main"><b>' + esc(u.nickname) + '</b><span>' +
              esc([u.city, u.bio].filter(Boolean).join(" · ") || "申请加入") + "</span></div>" +
              '<button type="button" class="usr-act" data-yes="' + i + '">通过</button>' +
              '<button type="button" class="usr-act danger" data-no="' + i + '">拒绝</button></div>';
          }).join("");
          var act = function (u, ok, btn) {
            btn.disabled = true;
            api("/api/chats/" + currentChat.id + "/requests/" + u.id, {
              method: "POST", body: JSON.stringify({ approve: ok })
            }).then(function () {
              toast(ok ? "已通过" : "已拒绝");
              load();
              loadGroupInfo();
            }).catch(function (e) { btn.disabled = false; toast((e && e.message) || "操作失败"); });
          };
          list.querySelectorAll("[data-yes]").forEach(function (b) {
            b.onclick = function () { act(items[Number(b.getAttribute("data-yes"))], true, b); };
          });
          list.querySelectorAll("[data-no]").forEach(function (b) {
            b.onclick = function () { act(items[Number(b.getAttribute("data-no"))], false, b); };
          });
        }).catch(function () { list.innerHTML = '<div class="usr-empty">读取失败</div>'; });
      };
      load();
    });
    return page;
  }

  function openAddMembers() {
    var peers = chats.filter(function (c) { return c.kind === "direct" && c.peer_id; })
      .map(function (c) {
        return '<div class="usr-row">' + avatarHtml(c.peer_id, c.display_name, c.peer_avatar_at) +
          '<div class="usr-main"><b>' + esc(c.display_name || "用户") + "</b><span>会话里的联系人</span></div>" +
          '<button type="button" class="usr-act" data-add="' + c.peer_id + '">拉进群</button></div>';
      }).join("");
    var page = pushPage("拉人进群",
      '<input id="addQ" class="grp-search" placeholder="搜手机号 / 昵称 / 城市" autocomplete="off">' +
      '<div class="usr-list" id="addResults"></div>' +
      (peers ? '<p class="m-sub" style="margin:12px 0 6px;">或从已有会话里选：</p><div class="usr-list">' + peers + "</div>" : "") +
      '<p class="auth-err" id="addErr"></p>', function (page) {
      var add = function (uid, btn) {
        return api("/api/chats/" + currentChat.id + "/members", {
          method: "POST", body: JSON.stringify({ member_ids: [Number(uid)] })
        }).then(function () {
          closeAllPages();
          toast("已拉进群");
          loadGroupInfo();
        }).catch(function (e) {
          if (btn) btn.disabled = false;
          var err = page.querySelector("#addErr");
          if (err) err.textContent = (e && e.message) || "拉人失败";
        });
      };
      bindUserSearch(page.querySelector("#addQ"), page.querySelector("#addResults"), function (u, btn) {
        if (btn) btn.disabled = true;
        add(u.id, btn);
      }, "拉进群");
      page.querySelectorAll("[data-add]").forEach(function (b) {
        b.onclick = function () { b.disabled = true; add(b.getAttribute("data-add"), b); };
      });
    });
    setTimeout(function () { var i = page.querySelector("#addQ"); if (i) i.focus(); }, 200);
  }

  function showGroupInfo() { openGroupInfo(); }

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
          "<span>" + esc(timeText(n.created_at)) + "</span></div>" +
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
    chatTimer = setInterval(function () { if (currentChat) loadMessages("poll"); }, 4000);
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
    closeAllPages();
    var page = $("chatPage");
    if (page) page.classList.remove("on");
    document.body.classList.remove("chat-open");
    currentChat = null;
  }

  function onAuthChanged() {
    if (visible) render(); else refreshUnread();
  }

  window.JWMsg = {
    render: render,
    stop: stop,
    onAuthChanged: onAuthChanged,
    refreshUnread: refreshUnread,
    openChatById: openChatById,
    shareListing: pickListingToShare,
    openProfile: openProfile,
    polling: function () { return true; },
    setPolling: function () { }
  };

  setTimeout(function () { if (authed()) refreshUnread(); }, 2200);
})();

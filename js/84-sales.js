/* ============================================================
   🧑‍💼 销售中心（V12.0，独立模块）
   ------------------------------------------------------------
   产品判断（队长原话）：
     "以后不可能说什么数据都让我们收集……谁想要在这里卖房，
      自己上传图片、上传信息就好了。"

   所以这里的流程是：买家 → 申请成为销售 → 平台审核 → 上传房源与照片
   → 提交审核 → 平台批准 → 买家能搜到、能联系。平台不替销售编数据，
   也不替他改价格；照片统一在服务端重新压缩、去 EXIF。

   依赖：JWAuth（登录/接口）、JWUI（弹窗）、MApp（预览房源）、JWL（照片地址）。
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
  var api = function (path, opts) { return window.JWAuth.api(path, opts); };

  var DISTRICTS = ["青秀区", "西乡塘区", "江南区", "兴宁区", "良庆区", "邕宁区", "武鸣区", "横州市", "宾阳县"];
  var STATUS = {
    pending: { t: "待审核", cls: "wait" },
    active: { t: "在售", cls: "ok" },
    rejected: { t: "已驳回", cls: "bad" },
    hidden: { t: "已下架", cls: "gray" },
    sold: { t: "已售", cls: "gray" }
  };

  var state = {
    agent: null, role: "user", isAdmin: false,
    items: [], quota: 30, tab: "list",
    editing: null, photos: [], busy: false, adminNote: {}
  };

  function login() { return !!(window.JWAuth && window.JWAuth.isLoggedIn()); }

  function ensurePage() {
    var page = $("jwSales");
    if (page) return page;
    page = document.createElement("div");
    page.id = "jwSales";
    page.className = "sales-page";
    page.innerHTML =
      '<div class="sp-head"><button type="button" class="s-back" id="spBack">‹</button>' +
      '<div class="sp-title">销售中心</div><button type="button" class="sp-x" id="spClose">✕</button></div>' +
      '<div class="sp-body" id="spBody"></div>';
    document.body.appendChild(page);
    $("spBack").onclick = close;
    $("spClose").onclick = close;
    page.addEventListener("click", function (e) { if (e.target === page) close(); });
    return page;
  }

  function open(tab) {
    if (!login()) { window.JWAuth.openLogin(); return; }
    state.tab = tab || "list";
    var page = ensurePage();
    page.classList.add("on");
    document.body.classList.add("sales-open");
    $("spBody").innerHTML = '<div class="sp-empty">正在读取销售资料…</div>';
    api("/api/agents/me").then(function (j) {
      state.agent = j.agent || null;
      state.role = j.role || "user";
      state.isAdmin = !!j.is_admin;
      if (!state.agent) {
        // 平台管理员可能自己不是经纪人：给他审核入口，别让他去填销售资料
        if (state.isAdmin) { state.tab = "review"; paintHome(); return; }
        paintApply();
        return;
      }
      if (state.agent.status !== "active") { paintPending(); return; }
      loadListings();
    }).catch(function (e) { paintError(e); });
  }

  function close() {
    var page = $("jwSales");
    if (page) page.classList.remove("on");
    document.body.classList.remove("sales-open");
    if (window.JWMe) window.JWMe.renderMe();
  }

  function paintError(e) {
    $("spBody").innerHTML = '<div class="sp-empty">读取失败：' + esc(e && e.message || "网络或后端没通") +
      '<div class="sp-actions"><button type="button" class="sp-btn" id="spRetry">重试</button></div></div>';
    var r = $("spRetry");
    if (r) r.onclick = function () { open(state.tab); };
  }

  /* ---------------- 申请成为销售 ---------------- */
  function paintApply() {
    var a = state.agent || {};
    var picked = {};
    (a.service_areas || []).forEach(function (d) { picked[d] = true; });
    $("spBody").innerHTML =
      '<div class="sp-note">想把房子挂到经纬置业，先填一份销售资料。' +
      "平台只审核真实性，不替定价格、不收佣金给平台自己。</div>" +
      '<div class="sp-form">' +
      field("spName", "对外称呼 *", "例如：阿杰 / 青秀小李", a.display_name) +
      field("spReal", "真实姓名（只给审核看）", "审核通过后不对外展示", a.real_name) +
      field("spCompany", "经纪机构 / 门店", "个人房东可以留空", a.company) +
      field("spLicense", "经纪执业证号 / 机构备案号", "个人房东可以留空", a.license_no) +
      field("spPhone", "对外联系电话", "留空则只走 App 内聊天", a.contact_phone) +
      '<label class="sp-field"><span>主要做哪些区（可多选）</span><div class="sp-chips" id="spAreas">' +
      DISTRICTS.map(function (d) {
        return '<button type="button" class="sp-chip' + (picked[d] ? " on" : "") +
          '" data-area="' + d + '">' + d + "</button>";
      }).join("") +
      "</div></label>" +
      '<label class="sp-field"><span>一句话介绍</span><textarea id="spBio" rows="2" maxlength="200" placeholder="做了几年、熟悉哪个片区、怎么联系你">' +
      esc(a.bio || "") + "</textarea></label>" +
      '<p class="sp-err" id="spErr"></p>' +
      '<button type="button" class="sp-btn primary" id="spApply">' + (a.status ? "保存资料" : "提交申请") + "</button>" +
      '<p class="sp-fine">提交后由平台审核（通常当天）。审核通过前不能上传房源。</p>' +
      "</div>";

    $("spAreas").querySelectorAll("[data-area]").forEach(function (b) {
      b.onclick = function () {
        var d = b.getAttribute("data-area");
        picked[d] = !picked[d];
        b.classList.toggle("on", !!picked[d]);
      };
    });

    $("spApply").onclick = function () {
      var name = ($("spName").value || "").trim();
      if (!name) { $("spErr").textContent = "先填一个对外称呼"; return; }
      var areas = Object.keys(picked).filter(function (k) { return picked[k]; });
      var btn = $("spApply");
      btn.disabled = true;
      btn.textContent = "提交中…";
      api("/api/agents/apply", {
        method: "POST",
        body: JSON.stringify({
          display_name: name,
          real_name: ($("spReal").value || "").trim(),
          company: ($("spCompany").value || "").trim(),
          license_no: ($("spLicense").value || "").trim(),
          city_code: "450100",
          service_areas: areas,
          bio: ($("spBio").value || "").trim(),
          contact_phone: ($("spPhone").value || "").trim()
        })
      }).then(function () {
        toast("申请已提交，等平台审核");
        open("status");
      }).catch(function (e) {
        $("spErr").textContent = e && e.message || "提交失败";
        btn.disabled = false;
        btn.textContent = "提交申请";
      });
    };
  }

  function field(id, label, hint, value) {
    return '<label class="sp-field"><span>' + esc(label) + "</span>" +
      '<input id="' + id + '" value="' + esc(value || "") + '" placeholder="' + esc(hint || "") + '"></label>';
  }

  /* ---------------- 待审核 / 被驳回 ---------------- */
  function paintPending() {
    var a = state.agent || {};
    var rejected = a.status === "rejected";
    $("spBody").innerHTML =
      '<div class="sp-status ' + (rejected ? "bad" : "wait") + '">' +
      '<b>' + (rejected ? "申请未通过" : "资料审核中") + "</b>" +
      "<p>" + (rejected
        ? "平台备注：" + esc(a.review_note || "资料不完整或无法核实，请修改后重新提交。")
        : "审核通过后就能上传房源。现在可以先改资料。") + "</p></div>" +
      '<div class="sp-card"><h4>我的销售资料</h4>' +
      kv("对外称呼", a.display_name) + kv("真实姓名", a.real_name) + kv("机构", a.company || "个人房源") +
      kv("执业证号", a.license_no || "—") + kv("服务区域", (a.service_areas || []).join("、") || "—") +
      kv("介绍", a.bio || "—") +
      '<div class="sp-actions"><button type="button" class="sp-btn" id="spEditAgent">修改资料</button>' +
      '<button type="button" class="sp-btn primary" id="spReapply">' + (rejected ? "重新提交" : "刷新状态") + "</button></div></div>";

    $("spEditAgent").onclick = function () { paintApply(); };
    $("spReapply").onclick = function () { open("status"); };
  }

  function kv(k, v) {
    return '<div class="sp-kv"><span>' + esc(k) + "</span><b>" + esc(v == null || v === "" ? "—" : v) + "</b></div>";
  }

  /* ---------------- 销售主页：我的房源 ---------------- */
  function loadListings() {
    api("/api/sales/listings").then(function (j) {
      state.items = j.items || [];
      state.quota = j.quota || 30;
      paintHome();
    }).catch(function (e) { paintError(e); });
  }

  function tabs() {
    var t = [];
    if (state.agent) {
      t.push({ k: "list", t: "我的房源" }, { k: "new", t: "上传房源" }, { k: "profile", t: "资料" });
    }
    if (state.isAdmin) t.push({ k: "review", t: "审核" });
    if (!t.length) t.push({ k: "apply", t: "申请成为销售" });
    return '<div class="sp-tabs">' + t.map(function (x) {
      return '<button type="button" class="sp-tab' + (state.tab === x.k ? " on" : "") +
        '" data-sp-tab="' + x.k + '">' + x.t + "</button>";
    }).join("") + "</div>";
  }

  function paintHome() {
    var body = $("spBody");
    body.innerHTML = tabs() + '<div id="spPane"></div>';
    body.querySelectorAll("[data-sp-tab]").forEach(function (b) {
      b.onclick = function () {
        state.tab = b.getAttribute("data-sp-tab");
        if (state.tab === "list") loadListings();
        else if (state.tab === "new") paintForm(null);
        else if (state.tab === "profile") paintProfile();
        else if (state.tab === "apply") paintApply();
        else if (state.tab === "review") paintReview();
      };
    });
    if (state.tab === "new") paintForm(null);
    else if (state.tab === "profile") paintProfile();
    else if (state.tab === "apply") paintApply();
    else if (state.tab === "review") paintReview();
    else paintListPane();
  }

  function paintListPane() {
    var pane = $("spPane");
    if (!pane) return;
    var active = state.items.filter(function (x) { return x.status === "active"; }).length;
    var head = '<div class="sp-summary"><b>' + active + "</b> 套在售 · 上限 " + state.quota +
      " 套 · <span>共 " + state.items.length + " 套（含待审/驳回/下架）</span></div>";
    if (!state.items.length) {
      pane.innerHTML = head + '<div class="sp-empty">还没有房源。点「上传房源」，把小区、总价、面积和照片填上。</div>' +
        '<div class="sp-actions"><button type="button" class="sp-btn primary" id="spGoNew">上传第一套</button></div>';
      var g = $("spGoNew");
      if (g) g.onclick = function () { state.tab = "new"; paintHome(); };
      return;
    }
    pane.innerHTML = head + '<div class="sp-list">' + state.items.map(function (x) {
      var st = STATUS[x.status] || { t: x.status, cls: "gray" };
      return '<div class="sp-item" data-sid="' + x.id + '">' +
        '<div class="sp-item-top"><b>' + esc(x.community) + "</b>" +
        '<span class="sp-badge ' + st.cls + '">' + st.t + "</span></div>" +
        '<div class="sp-item-sub">' + Math.round((x.total_price || 0) / 10000) + " 万 · " +
        (x.area_sqm || "—") + " ㎡ · " + (x.bedrooms || "—") + " 室 · " + esc(x.district_text || "—") +
        (x.block ? " · " + esc(x.block) : "") + "</div>" +
        '<div class="sp-item-foot"><span>照片 ' + (x.photo_count || 0) + " 张</span>" +
        '<span class="sp-item-acts">' +
        '<button type="button" class="sp-link" data-sp-edit="' + x.id + '">编辑</button>' +
        ((x.status === "rejected" || x.status === "hidden")
          ? '<button type="button" class="sp-link" data-sp-submit="' + x.id + '">重新提交</button>' : "") +
        '<button type="button" class="sp-link danger" data-sp-del="' + x.id + '">删除</button>' +
        "</span></div></div>";
    }).join("") + "</div>";

    pane.querySelectorAll("[data-sp-edit]").forEach(function (b) {
      b.onclick = function () { editItem(Number(b.getAttribute("data-sp-edit"))); };
    });
    pane.querySelectorAll("[data-sp-submit]").forEach(function (b) {
      b.onclick = function () { submitListing(Number(b.getAttribute("data-sp-submit"))); };
    });
    pane.querySelectorAll("[data-sp-del]").forEach(function (b) {
      b.onclick = function () { delListing(Number(b.getAttribute("data-sp-del"))); };
    });
  }

  function editItem(id) {
    var item = state.items.filter(function (x) { return Number(x.id) === id; })[0];
    if (!item) return;
    state.tab = "new";
    paintHome();
    paintForm(item);
    // 照片不在列表接口里，单独取一次（待审的房源公开详情接口不给）
    api("/api/sales/listings/" + id).then(function (j) {
      if (j && j.item) {
        var withPhotos = Object.assign({}, j.item);
        state.items = state.items.map(function (x) {
          return Number(x.id) === Number(id) ? Object.assign({}, x, { photos: withPhotos.photos }) : x;
        });
        paintForm(withPhotos);
      }
    }).catch(function () { });
  }

  function submitListing(id) {
    api("/api/sales/listings/" + id + "/submit", { method: "POST", body: "{}" })
      .then(function () { toast("已提交审核"); loadListings(); })
      .catch(function (e) { toast(e && e.message || "提交失败"); });
  }

  function delListing(id) {
    askConfirm("确定删除这套房源？照片也会一起删掉，不能恢复。", function () {
      api("/api/sales/listings/" + id, { method: "DELETE" })
        .then(function () { toast("已删除"); loadListings(); })
        .catch(function (e) { toast(e && e.message || "删除失败"); });
    });
  }

  /* 确认框：Android WebView 里 window.confirm 不可靠，统一用 App 自己的弹窗 */
  function askConfirm(text, onYes) {
    if (!window.JWUI || !window.JWUI.show) {
      if (window.confirm(text)) onYes();
      return;
    }
    window.JWUI.show('<h3>确认一下</h3><p class="m-sub">' + esc(text) + "</p>" +
      '<div class="m-actions" style="margin-top:14px;">' +
      '<button type="button" class="m-btn plain" id="spNo">再想想</button>' +
      '<button type="button" class="m-btn" id="spYes">确定</button></div>');
    var y = $("spYes");
    if (y) y.onclick = function () { window.JWUI.close(); onYes(); };
    var n = $("spNo");
    if (n) n.onclick = function () { window.JWUI.close(); };
  }

  /* ---------------- 上传 / 编辑房源 ---------------- */
  function paintForm(item) {
    state.editing = item ? item.id : null;
    var v = item || {};
    var pane = $("spPane");
    if (!pane) return;
    pane.innerHTML =
      '<div class="sp-form">' +
      '<div class="sp-sec">基本信息</div>' +
      field("fCommunity", "小区名称 *", "例如：万科城(南区)", v.community || "") +
      field("fTitle", "标题（可留空）", "例如：南北通透三房，满五年", v.title || "") +
      '<label class="sp-field"><span>城区</span><select id="fDistrict">' +
      DISTRICTS.map(function (d) {
        return '<option value="' + d + '"' + (v.district_text === d ? " selected" : "") + ">" + d + "</option>";
      }).join("") + "</select></label>" +
      field("fBlock", "板块", "例如：凤岭北", v.block || "") +
      '<div class="sp-grid">' +
      field("fPrice", "总价（万）*", "88", v.total_price ? (v.total_price / 10000) : "") +
      field("fArea", "建筑面积（㎡）*", "88", v.area_sqm || "") +
      field("fRooms", "几室", "3", v.bedrooms == null ? "" : v.bedrooms) +
      field("fLiving", "几厅", "2", v.living_rooms == null ? "" : v.living_rooms) +
      field("fBath", "几卫", "1", v.bathrooms == null ? "" : v.bathrooms) +
      field("fFloor", "楼层", "中层 / 6/18", v.floor || "") +
      field("fTotalFloor", "总楼层", "18", v.total_floors == null ? "" : v.total_floors) +
      field("fOrientation", "朝向", "南 / 南北", v.orientation || "") +
      field("fBuilt", "建成年份", "2018", v.built_year == null ? "" : v.built_year) +
      "</div>" +
      '<div class="sp-sec">更多信息（都可留空）</div>' +
      field("fTags", "标签，用逗号隔开", "近地铁,满五年,精装", (v.tags || []).join(",")) +
      '<label class="sp-field"><span>房源说明</span><textarea id="fDesc" rows="3" maxlength="900" placeholder="为什么卖、装修情况、看房时间。别写「学区房」这类不能承诺的话。">' + esc(v.description || "") + "</textarea></label>" +
      '<div class="sp-sec">坐标（可选）</div>' +
      '<div class="sp-grid">' + field("fLat", "纬度", "22.8289", v.lat || "") + field("fLng", "经度", "108.4117", v.lng || "") + "</div>" +
      '<p class="sp-fine">不知道坐标就别填——不填我们会按板块位置标"区位中心近似"，不会硬造一个点。</p>' +
      '<p class="sp-err" id="spFormErr"></p>' +
      '<div class="sp-actions"><button type="button" class="sp-btn primary" id="spSave">' +
      (item ? "保存修改" : "保存并上传照片") + "</button>" +
      (item ? '<button type="button" class="sp-btn" id="spCancel">取消</button>' : "") + "</div>" +
      "</div>" + (item ? photosPane(item) : "");

    $("spSave").onclick = saveForm;
    var c = $("spCancel");
    if (c) c.onclick = function () { state.tab = "list"; paintHome(); };
    if (item) bindPhotos(item);
  }

  function numOrNull(id) {
    var el = $(id);
    if (!el) return null;
    var v = String(el.value || "").trim();
    if (!v) return null;
    var n = Number(v);
    return isFinite(n) ? n : null;
  }

  function saveForm() {
    var err = $("spFormErr");
    if (err) err.textContent = "";
    var body = {
      community: ($("fCommunity").value || "").trim(),
      title: ($("fTitle").value || "").trim(),
      description: ($("fDesc").value || "").trim(),
      district_text: $("fDistrict").value || "",
      block: ($("fBlock").value || "").trim(),
      total_price_wan: numOrNull("fPrice") || 0,
      area_sqm: numOrNull("fArea") || 0,
      bedrooms: numOrNull("fRooms"),
      living_rooms: numOrNull("fLiving"),
      bathrooms: numOrNull("fBath"),
      orientation: ($("fOrientation").value || "").trim(),
      floor: ($("fFloor").value || "").trim(),
      total_floors: numOrNull("fTotalFloor"),
      built_year: numOrNull("fBuilt"),
      tags: ($("fTags").value || "").split(/[,，]/).map(function (t) { return t.trim(); }).filter(Boolean),
      lat: numOrNull("fLat"),
      lng: numOrNull("fLng")
    };
    if (!body.community) { err.textContent = "小区名称必填"; return; }
    if (!(body.total_price_wan > 0)) { err.textContent = "总价要大于 0（单位：万元）"; return; }
    if (!(body.area_sqm > 0)) { err.textContent = "建筑面积要大于 0"; return; }
    if (body.total_price_wan / body.area_sqm > 30) { err.textContent = "单价超过 30 万/㎡，检查一下总价是不是写错了单位"; return; }
    if ((body.lat == null) !== (body.lng == null)) { err.textContent = "经纬度要成对填，或者都不填"; return; }
    var btn = $("spSave");
    btn.disabled = true;
    btn.textContent = "保存中…";
    var req = state.editing
      ? api("/api/sales/listings/" + state.editing, { method: "PATCH", body: JSON.stringify(body) })
      : api("/api/sales/listings", { method: "POST", body: JSON.stringify(body) });
    req.then(function (j) {
      toast(state.editing ? "已保存，等待重新审核" : "已保存，请上传照片后提交审核");
      state.editing = j.item.id;
      state.items = state.items.map(function (x) { return Number(x.id) === Number(j.item.id) ? j.item : x; });
      state.tab = "new";
      paintHome();
      var fresh = state.items.filter(function (x) { return Number(x.id) === Number(state.editing); })[0];
      paintForm(fresh || j.item);
    }).catch(function (e) {
      if (err) err.textContent = e && e.message || "保存失败";
      btn.disabled = false;
      btn.textContent = "保存";
    });
  }

  function photosPane(item) {
    var photos = item.photos || [];
    return '<div class="sp-sec">房源照片（最多 8 张）</div>' +
      '<div class="sp-photos" id="spPhotos">' +
      photos.map(function (p) {
        return '<div class="sp-photo"><img src="' + window.JWL.photoUrl(p.id) + '" alt="照片">' +
          '<button type="button" class="sp-photo-x" data-sp-photo-del="' + p.id + '">✕</button></div>';
      }).join("") +
      '<label class="sp-photo add"><input type="file" id="spPhotoFile" accept="image/*" multiple hidden>＋</label>' +
      "</div>" +
      '<div class="sp-actions"><button type="button" class="sp-btn primary" id="spSubmit">提交审核</button>' +
      '<button type="button" class="sp-btn" id="spPreview">买家视角预览</button></div>' +
      '<p class="sp-fine">照片会在服务端重新压成 JPEG、去掉手机里的定位信息；单张上限 8MB。</p>';
  }

  function bindPhotos(item) {
    var file = $("spPhotoFile");
    if (file) {
      file.onchange = function () {
        var files = Array.prototype.slice.call(file.files || []);
        if (!files.length) return;
        uploadAll(item, files);
      };
    }
    var sub = $("spSubmit");
    if (sub) sub.onclick = function () {
      api("/api/sales/listings/" + item.id + "/submit", { method: "POST", body: "{}" })
        .then(function () { toast("已提交审核，一般当天处理"); state.tab = "list"; loadListings(); })
        .catch(function (e) { toast(e && e.message || "提交失败"); });
    };
    var pv = $("spPreview");
    if (pv) pv.onclick = function () {
      if (!window.MApp || !window.MApp.openListing) { toast("预览要先回到房源页"); return; }
      window.MApp.openListing(Object.assign({}, item, {
        price_wan: (Number(item.total_price) || 0) / 10000,
        district_name: item.district_text, house_type: "used", source_kind: "agent"
      }));
    };
    document.querySelectorAll("[data-sp-photo-del]").forEach(function (b) {
      b.onclick = function () {
        var pid = b.getAttribute("data-sp-photo-del");
        api("/api/sales/photos/" + pid, { method: "DELETE" }).then(function () {
          var box = b.parentNode;
          if (box) box.remove();
        }).catch(function (e) { toast(e && e.message || "删不掉"); });
      };
    });
  }

  function readAsDataUrl(file) {
    return new Promise(function (resolve) {
      var img = new Image();
      var url = URL.createObjectURL(file);
      img.onload = function () {
        var max = 1280;
        var s = Math.min(1, max / Math.max(img.width, img.height));
        var c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(img.width * s));
        c.height = Math.max(1, Math.round(img.height * s));
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        try { resolve(c.toDataURL("image/jpeg", 0.82)); } catch (_) { resolve(null); }
      };
      img.onerror = function () { URL.revokeObjectURL(url); resolve(null); };
      img.src = url;
    });
  }

  function uploadAll(item, files) {
    var i = 0;
    var add = document.querySelector(".sp-photo.add");
    function step() {
      if (i >= files.length) {
        if (add) add.textContent = "＋";
        toast("照片传完了，记得点「提交审核」");
        refreshPhotoCount(item.id);
        return;
      }
      var f = files[i++];
      if (add) add.textContent = "…";
      readAsDataUrl(f).then(function (url) {
        if (!url) throw new Error("这张图打不开");
        return api("/api/sales/listings/" + item.id + "/photos", {
          method: "POST", body: JSON.stringify({ image: url })
        });
      }).then(function (j) {
        var grid = $("spPhotos");
        if (grid && j && j.photo) {
          var div = document.createElement("div");
          div.className = "sp-photo";
          div.innerHTML = '<img src="' + window.JWL.photoUrl(j.photo.id) + '" alt="照片">' +
            '<button type="button" class="sp-photo-x" data-sp-photo-del="' + j.photo.id + '">✕</button>';
          grid.insertBefore(div, grid.querySelector(".sp-photo.add"));
          var x = div.querySelector("[data-sp-photo-del]");
          if (x) x.onclick = function () {
            api("/api/sales/photos/" + j.photo.id, { method: "DELETE" }).then(function () { div.remove(); });
          };
        }
        step();
      }).catch(function (e) {
        toast("第 " + i + " 张失败：" + (e && e.message || "网络"));
        step();
      });
    }
    step();
  }

  function refreshPhotoCount(id) {
    api("/api/sales/listings/" + id).then(function (j) {
      if (!j || !j.item) return;
      state.items = state.items.map(function (x) {
        return Number(x.id) === Number(id) ? Object.assign({}, x, { photo_count: (j.item.photos || []).length }) : x;
      });
    }).catch(function () { });
  }

  /* ---------------- 资料 ---------------- */
  function paintProfile() {
    var a = state.agent || {};
    var pane = $("spPane");
    if (!pane) return;
    pane.innerHTML = '<div class="sp-card"><h4>销售资料</h4>' +
      kv("对外称呼", a.display_name) + kv("真实姓名", a.real_name) + kv("机构", a.company || "个人房源") +
      kv("执业证号", a.license_no || "—") + kv("服务区域", (a.service_areas || []).join("、") || "—") +
      kv("联系号码", a.contact_phone || "只走 App 内聊天") + kv("介绍", a.bio || "—") +
      '<div class="sp-actions"><button type="button" class="sp-btn" id="spEditProfile">修改资料</button></div></div>' +
      '<p class="sp-fine">真实姓名与执业证号只用于审核，不会展示给买家；买家看到的是对外称呼与机构。</p>';
    $("spEditProfile").onclick = function () { paintApply(); };
  }

  /* ---------------- 平台审核（仅管理员） ---------------- */
  function paintReview() {
    var pane = $("spPane");
    if (!pane) return;
    pane.innerHTML = '<div class="sp-empty">正在读取待审核…</div>';
    Promise.all([
      api("/api/admin/summary").catch(function () { return {}; }),
      api("/api/admin/listings?status=pending").catch(function (e) { return { error: e.message }; }),
      api("/api/admin/agents?status=pending").catch(function (e) { return { error: e.message }; })
    ]).then(function (res) {
      var summary = res[0] || {};
      var listings = (res[1] && res[1].items) || [];
      var agents = (res[2] && res[2].items) || [];
      pane.innerHTML =
        '<div class="sp-summary"><b>' + (summary.pending_listings || 0) + "</b> 套待审 · <b>" +
        (summary.pending_agents || 0) + "</b> 个销售待审 · 共 " + (summary.active_listings || 0) + " 套在售</div>" +
        '<div class="sp-sec">待审房源</div>' +
        (listings.length ? listings.map(function (x) {
          var thumb = (x.photo_count && x.cover_photo_id)
            ? '<img class="sp-thumb" loading="lazy" src="' + window.JWL.photoUrl(x.cover_photo_id) + '" alt="房源照片">'
            : '<span class="sp-thumb empty">无图</span>';
          return '<div class="sp-item"><div class="sp-item-top">' + thumb +
            "<b>" + esc(x.community) + "</b>" +
            '<span class="sp-badge wait">待审</span></div>' +
            '<div class="sp-item-sub">' + Math.round((x.total_price || 0) / 10000) + " 万 · " + (x.area_sqm || "—") +
            " ㎡ · " + esc(x.district_text || "—") + " · 销售 " + esc(x.agent_name || "—") +
            " · 照片 " + (x.photo_count || 0) + " 张</div>" +
            '<div class="sp-item-foot"><span>#' + x.id + "</span><span class=\"sp-item-acts\">" +
            '<button type="button" class="sp-link" data-ok-listing="' + x.id + '">通过</button>' +
            '<button type="button" class="sp-link danger" data-no-listing="' + x.id + '">驳回</button>' +
            "</span></div></div>";
        }).join("") : '<div class="sp-empty">没有待审房源。</div>') +
        '<div class="sp-sec">待审销售</div>' +
        (agents.length ? agents.map(function (a) {
          return '<div class="sp-item"><div class="sp-item-top"><b>' + esc(a.display_name) + "</b>" +
            '<span class="sp-badge wait">待审</span></div>' +
            '<div class="sp-item-sub">' + esc(a.real_name || "未填真名") + " · " + esc(a.company || "个人") +
            " · " + esc(a.phone_masked || "") + "</div>" +
            '<div class="sp-item-foot"><span>申请 #' + a.user_id + '</span><span class="sp-item-acts">' +
            '<button type="button" class="sp-link" data-ok-agent="' + a.user_id + '">通过</button>' +
            '<button type="button" class="sp-link danger" data-no-agent="' + a.user_id + '">驳回</button>' +
            "</span></div></div>";
        }).join("") : '<div class="sp-empty">没有待审销售。</div>');

      pane.querySelectorAll("[data-ok-listing]").forEach(function (b) {
        b.onclick = function () { reviewListing(Number(b.getAttribute("data-ok-listing")), "approve"); };
      });
      pane.querySelectorAll("[data-no-listing]").forEach(function (b) {
        b.onclick = function () { reviewListing(Number(b.getAttribute("data-no-listing")), "reject"); };
      });
      pane.querySelectorAll("[data-ok-agent]").forEach(function (b) {
        b.onclick = function () { reviewAgent(Number(b.getAttribute("data-ok-agent")), "approve"); };
      });
      pane.querySelectorAll("[data-no-agent]").forEach(function (b) {
        b.onclick = function () { reviewAgent(Number(b.getAttribute("data-no-agent")), "reject"); };
      });
    }).catch(function (e) { paintError(e); });
  }

  function reviewListing(id, action) {
    var note = action === "reject" ? "资料不完整或与描述不符，请补充照片/修正价格后重新提交" : "";
    api("/api/admin/listings/" + id + "/review", {
      method: "POST", body: JSON.stringify({ action: action, note: note })
    }).then(function () { toast(action === "approve" ? "已通过" : "已驳回"); paintReview(); })
      .catch(function (e) { toast(e && e.message || "操作失败"); });
  }

  function reviewAgent(uid, action) {
    var note = action === "reject" ? "资料无法核实，请补充执业证或机构信息" : "";
    api("/api/admin/agents/" + uid + "/review", {
      method: "POST", body: JSON.stringify({ action: action, note: note })
    }).then(function () { toast(action === "approve" ? "已通过" : "已驳回"); paintReview(); })
      .catch(function (e) { toast(e && e.message || "操作失败"); });
  }

  window.JWSales = { open: open, close: close };
})();

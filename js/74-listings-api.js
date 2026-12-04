/* ============================================================
   🏠 房源接口（V12.0，独立模块）
   ------------------------------------------------------------
   为什么单独一个文件：
     · V11 之前"拉 500 套再本地筛"写在 92-mobile 的 renderList 里，
       筛选、排序、分页、聚合四件事缠在一起，谁改都可能碰坏另外三件；
     · 现在服务端只认条件，这里只做三件事：拼查询串、发请求、存"当前这一页"。

   约定：
     · 分页是 20 条一页，滚动到底自动加载下一页（桌面/手机都一样）；
     · 每次换条件都从 offset=0 重新拉，不做"本地补差集"——那会跟服务端脱节；
     · 接口失败要抛错，让 92-mobile 如实显示"连不上"，不显示空列表冒充没有房。
   ============================================================ */
(function () {
  "use strict";

  var PAGE = 20;
  var state = {
    items: [],
    total: 0,
    offset: 0,
    hasMore: false,
    loading: false,
    seq: 0,
    facets: { districts: [], blocks: [] },
    query: null
  };
  var detailCache = {};

  function host() { return (window.API_HOST || "").replace(/\/$/, ""); }

  function encoder(params) {
    var pairs = [];
    Object.keys(params || {}).forEach(function (k) {
      var v = params[k];
      if (v === undefined || v === null || v === "") return;
      pairs.push(encodeURIComponent(k) + "=" + encodeURIComponent(v));
    });
    return pairs.join("&");
  }

  function request(path, timeout) {
    var opt = {};
    try {
      if (window.AbortSignal && AbortSignal.timeout) opt.signal = AbortSignal.timeout(timeout || 8000);
    } catch (_) { }
    return fetch(host() + path, opt).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (json) {
        if (!res.ok || json.ok === false) {
          var msg = (json && (json.message || json.detail)) || ("HTTP " + res.status);
          var err = new Error(typeof msg === "string" ? msg : "房源接口返回异常");
          err.status = res.status;
          err.payload = json;
          throw err;
        }
        return json;
      });
    });
  }

  /* 把筛选模型翻译成接口参数；search 只负责补分页与城市 */
  function search(lf, cityCode, offset) {
    var params = window.JWFilter ? window.JWFilter.toQuery(lf || {}) : {};
    params.city_code = cityCode || "450100";
    params.offset = offset || 0;
    params.limit = PAGE;
    // 聚合单独取：首屏列表只查一次，不等区域/板块聚合（Neon 一次往返 1 秒起）
    params.with_facets = 0;
    var path = "/api/listings/search?" + encoder(params);
    return request(path, 15000).then(function (json) {
      return json;
    });
  }

  /* 区域/板块聚合：首屏画完之后在后台取，用户点开筛选面板时正好可用 */
  function refreshFacets(lf, cityCode) {
    var params = window.JWFilter ? window.JWFilter.toQuery(lf || {}) : {};
    delete params.sort;
    params.city_code = cityCode || "450100";
    return request("/api/listings/facets?" + encoder(params), 12000).then(function (json) {
      if (json && json.facets) state.facets = json.facets;
      return state.facets;
    }).catch(function () { return state.facets; });
  }

  /* 拉第一页（换条件）/ 拉下一页（append），返回同一个 Promise 形态 */
  function load(lf, cityCode, append) {
    var mySeq = ++state.seq;
    state.loading = true;
    var offset = append ? state.items.length : 0;
    return search(lf, cityCode, offset).then(function (json) {
      if (mySeq !== state.seq) return null;       // 用户又改了条件，这次结果作废
      var items = json.items || [];
      state.items = append ? state.items.concat(items) : items;
      state.total = Number(json.total) || state.items.length;
      state.offset = state.items.length;
      state.hasMore = !!json.has_more;
      state.facets = json.facets || { districts: [], blocks: [] };
      state.query = { lf: lf, cityCode: cityCode };
      state.loading = false;
      if (!append) {
        // 不 await：列表先出来，聚合慢慢补
        refreshFacets(lf, cityCode);
      }
      return {
        items: state.items, total: state.total, hasMore: state.hasMore,
        facets: state.facets, pageItems: items, appended: !!append
      };
    }).catch(function (err) {
      if (mySeq === state.seq) state.loading = false;
      throw err;
    });
  }

  function more() {
    if (state.loading || !state.hasMore || !state.query) return Promise.resolve(null);
    return load(state.query.lf, state.query.cityCode, true);
  }

  function detail(id) {
    var key = String(id);
    if (detailCache[key]) return Promise.resolve(detailCache[key]);
    return request("/api/listings/" + encodeURIComponent(key), 9000).then(function (json) {
      detailCache[key] = json.item || null;
      return json.item;
    });
  }

  function photoUrl(photoId) { return host() + "/api/photos/" + encodeURIComponent(photoId); }

  function districtFacets() {
    var out = {};
    (state.facets.districts || []).forEach(function (d) { out[d.name] = d; });
    return out;
  }

  function blockFacets() {
    var out = {};
    (state.facets.blocks || []).forEach(function (b) { out[b.name] = b; });
    return out;
  }

  function reset() {
    state.items = [];
    state.total = 0;
    state.offset = 0;
    state.hasMore = false;
    state.facets = { districts: [], blocks: [] };
    state.query = null;
    state.seq += 1;
    detailCache = {};
  }

  window.JWL = {
    PAGE: PAGE,
    state: state,
    search: search,
    load: load,
    more: more,
    detail: detail,
    photoUrl: photoUrl,
    refreshFacets: refreshFacets,
    districtFacets: districtFacets,
    blockFacets: blockFacets,
    reset: reset,
    isReady: function () { return state.items.length > 0 || state.total > 0; }
  };
})();

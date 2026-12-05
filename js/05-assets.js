/* ============================================================
   🖼️ 资产地址（V15）
   ------------------------------------------------------------
   代码和图片分家：
     · 图片、大 JSON、APK 放对象存储 / CDN，不进 Git；
     · 前端只管拼 URL，开发时还能落回本地目录。
   三种优先级：
     1) localStorage.jw_asset_base（真机/浏览器调试，随时改，立即生效）
     2) window.JW_ASSET_BASE（构建时注入，比如 EdgeOne 环境变量）
     3) 空字符串 → 用本地相对路径 esf_images/
   ============================================================ */
(function () {
  "use strict";

  function base() {
    var b = "";
    try { b = localStorage.getItem("jw_asset_base") || ""; } catch (_) { }
    if (!b) b = window.JW_ASSET_BASE || "";
    return String(b).trim().replace(/\/+$/, "");
  }

  window.JWAssets = {
    base: base,
    // 二手房实拍图：CDN 上是 /esf/{esf_id}.jpg，本地是 esf_images/{esf_id}.jpg
    esf: function (esfId) {
      if (!esfId) return "";
      var b = base();
      return b ? b + "/esf/" + esfId + ".jpg" : "esf_images/" + esfId + ".jpg";
    },
    // 楼盘图（以后有图时用 /project/{id}.jpg）
    project: function (projectId) {
      if (!projectId) return "";
      var b = base();
      return b ? b + "/project/" + projectId + ".jpg" : "projects/" + projectId + ".jpg";
    },
    // 调试：控制台里 JWAssets.setBase("https://cdn.xxx.com") 立刻切换
    setBase: function (url) {
      try {
        if (url) localStorage.setItem("jw_asset_base", String(url).trim());
        else localStorage.removeItem("jw_asset_base");
      } catch (_) { }
      return base();
    }
  };
})();

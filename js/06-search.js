/* ============================================================
   🔎 统一搜索绑定（V18.1）
   ------------------------------------------------------------
   所有搜索框走同一套事件，避免再出现"回车不搜、删字才搜"：
     · input：防抖后执行
     · Enter：立即执行（并可选收起键盘）
     · 原生 search 事件（输入法"搜索"键 / 清除按钮）：立即执行
     · change：立即执行（某些输入法只发 change）
   用法：
     JWSearch.bind(inputEl, function () { ... }, { delay: 220, blur: true });
   ============================================================ */
(function () {
  "use strict";

  function bind(input, run, opts) {
    if (!input || typeof run !== "function") return null;
    opts = opts || {};
    var delay = opts.delay == null ? 220 : Math.max(0, Number(opts.delay) || 0);
    var timer = null;

    function fire(immediate) {
      if (immediate) {
        clearTimeout(timer);
        timer = null;
      }
      try { run(); } catch (e) { /* 单个搜索失败不影响其他 */ }
    }

    input.addEventListener("input", function () {
      clearTimeout(timer);
      if (delay <= 0) { fire(false); return; }
      timer = setTimeout(function () { fire(false); }, delay);
    });

    input.addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.keyCode === 13) {
        e.preventDefault();
        fire(true);
        if (opts.blur) { try { input.blur(); } catch (_) { } }
      }
    });

    input.addEventListener("search", function () { fire(true); });
    input.addEventListener("change", function () { fire(true); });
    return input;
  }

  window.JWSearch = { bind: bind };
})();

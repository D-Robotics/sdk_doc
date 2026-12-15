// X5 芯片用户手册 —— 站内自定义事件埋点
// 事件：search / nav-click / cross-product / outbound / search-miss
//
// 站点特征（决定了下方【适配】处的取值）：
//   * Sphinx + 定制 Read the Docs 主题（horizon_theme），整页跳转，不是 SPA
//   * 搜索是 Pagefind，结果页是 search.html（英文 en/search.html）
//   * 页面最深 6 层，静态资源相对路径从 "_static/" 到 "../../../../_static/" 都有
//
// 【重要】本文件是唯一维护源。产物里各 _static/umami-events.js 由
// tools/inject_umami.py 复制过去，不要直接改产物里的副本（重跑注入会被覆盖）。
(function () {
  "use strict";

  var INTERNAL_DOMAIN = "developer.d-robotics.cc";

  function track(name, data) {
    if (typeof window.umami !== "undefined" && typeof window.umami.track === "function") {
      window.umami.track(name, data);
    }
  }

  // 【适配】产品前缀表（跨产品跳转判断用）。
  // path = deploy.sh 的第一个参数 DOC_NAME，不带域名、不带首尾斜杠。
  // 注意：只列一项时 cross-product 永远不会触发（来源和目标被判为同一产品）。
  // 要统计跨产品跳转，把同级产品线补进来，例如：
  //   { key: "accessories_audio_kit_doc", path: "accessories_audio_kit_doc" }
  var PRODUCTS = [
    { key: "x5_doc", path: "x5_doc" }
  ];

  function productOf(pathname) {
    var pn = pathname || "";
    if (pn !== "/" && pn.charAt(pn.length - 1) !== "/") pn += "/";
    for (var i = 0; i < PRODUCTS.length; i++) {
      var prefix = "/" + PRODUCTS[i].path + "/";
      if (pn === prefix || pn.indexOf(prefix) === 0) return PRODUCTS[i];
    }
    return null;
  }

  function productOfHref(href) {
    return productOf(href.replace(/^https?:\/\/[^/]+/i, ""));
  }

  function outboundHost(href) {
    if (!/^https?:\/\//i.test(href)) return null;
    var host;
    try { host = new URL(href).hostname; } catch (err) { return null; }
    if (!host) return null;
    if (host === INTERNAL_DOMAIN || host.endsWith("." + INTERNAL_DOMAIN)) return null;
    return host;
  }

  // 1) search：搜索框输入，debounce 后上报稳态词。
  function bindSearch(inputSelector, scope) {
    var timer = null;
    document.addEventListener("input", function (e) {
      var el = e.target;
      if (!el || !el.matches || !el.matches(inputSelector)) return;
      clearTimeout(timer);
      timer = setTimeout(function () {
        var q = (el.value || "").trim();
        if (!q) return;
        var data = { query: q };
        if (scope) data.scope = scope;
        track("search", data);
      }, 800);
    }, true);
  }

  // 【适配】本站有两个搜索入口，用 scope 区分，便于在报表里分开看：
  //   pagefind = search.html 页面内的 Pagefind UI 输入框（真正驱动搜索）
  //   sidebar  = 侧边栏 #rtd-search-form 的 q 输入框
  //              （实测 action="#" 且无 JS 处理器，仅在 search.html 上提交有效；
  //               在其它页面输入不会真的搜索，用 scope 标记出来后可按需过滤）
  bindSearch(".pagefind-ui__search-input", "pagefind");
  bindSearch('#rtd-search-form input[name="q"]', "sidebar");

  // 2) 点击委托：cross-product 优先，其次 outbound，再 nav-click
  document.addEventListener("click", function (e) {
    var a = e.target && e.target.closest ? e.target.closest("a") : null;
    if (!a) return;
    var href = a.getAttribute("href") || "";

    var cur = productOf(location.pathname);
    var tgt = productOfHref(href);
    if (cur && tgt && cur.key !== tgt.key) {
      track("cross-product", { from: cur.key, to: tgt.key, url: href });
      return;
    }

    var host = outboundHost(href);
    if (host) {
      track("outbound", { url: href, domain: host });
    }

    // 【适配】本站导航容器（定制 RTD 主题）：
    //   .wy-nav-side = 左侧整块侧边栏（含 .wy-side-nav-search 与 wy-menu-vertical）
    //   .wy-nav-top  = 移动端顶部导航条
    if (a.closest(".wy-nav-side, .wy-nav-top")) {
      track("nav-click", { url: href, label: (a.textContent || "").trim().slice(0, 50) });
    }
  });

  // 3) search-miss：搜索无结果。
  function bindSearchMiss() {
    if (typeof MutationObserver === "undefined") return;
    var lastQuery = null;
    var timer = null;

    function textIn(root, texts) {
      if (!root) return "";
      var nodes = root.querySelectorAll("span, p, div");
      for (var i = 0; i < nodes.length; i++) {
        var t = (nodes[i].textContent || "").trim();
        for (var j = 0; j < texts.length; j++) {
          if (t === texts[j]) return t;
        }
      }
      return "";
    }

    // 【适配】无结果文案取自 _static/js/pagefind-init.js 的 I18N.zero_results：
    //   zh: 没有找到匹配结果      en: No matching results found
    var MISS_TEXTS = ["没有找到匹配结果", "No matching results found"];

    // 【适配】搜索页路径：search.html（英文在 en/search.html），由 PagefindUI
    // 异步渲染进 #pagefind-search-page，无结果时 .pagefind-ui__message 显示上面两条文案之一。
    function onSearchPage() {
      return /search\.html?$/.test(location.pathname);
    }

    function currentQuery() {
      try {
        var q = (new URLSearchParams(location.search).get("q") || "").trim();
        if (q) return q;
      } catch (err) { /* 老浏览器无 URLSearchParams，走下面的回退 */ }
      // 【适配】直接在搜索页输入框里输入时 URL 上没有 ?q=，回退读输入框当前值，
      // 否则「输入框直接搜索且无结果」这种情况会漏报。
      var input = document.querySelector(".pagefind-ui__search-input");
      return input && input.value ? input.value.trim() : "";
    }

    function missText() {
      if (!onSearchPage()) return "";
      var root = document.getElementById("pagefind-search-page") || document;
      return textIn(root, MISS_TEXTS);
    }

    function flush() {
      if (missText()) {
        var q = currentQuery();
        if (q && q !== lastQuery) {
          lastQuery = q;
          track("search-miss", { query: q, surface: "page" });
        }
      } else {
        lastQuery = null;
      }
    }

    var observer = new MutationObserver(function () {
      clearTimeout(timer);
      timer = setTimeout(flush, 300);
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }
  bindSearchMiss();
})();

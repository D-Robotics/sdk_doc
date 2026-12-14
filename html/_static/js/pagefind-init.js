/* global PagefindUI */
(function () {
  var AUTO_LOAD_MORE_MAX = 500;

  var IS_EN = window.location.pathname.indexOf("/en/") !== -1;

  var I18N = IS_EN
    ? {
        placeholder: "Search docs",
        clear_search: "Clear",
        load_more: "Load more",
        search_label: "Search",
        zero_results: "No matching results found",
        many_results: "[COUNT] results",
        one_result: "1 result",
      }
    : {
        placeholder: "搜索文档",
        clear_search: "清空",
        load_more: "加载更多",
        search_label: "搜索",
        zero_results: "没有找到匹配结果",
        many_results: "[COUNT] 条结果",
        one_result: "1 条结果",
      };

  function cleanupLegacySidebarSearch() {
    var navSearch = document.querySelector(".wy-side-nav-search");
    if (!navSearch) {
      return;
    }
    var legacy = navSearch.querySelector("#pagefind-search");
    if (legacy) {
      legacy.remove();
    }
  }

  function applyInitialQuery(root) {
    var params = new URLSearchParams(window.location.search);
    var q = params.get("q");
    if (!q) {
      return;
    }

    var input = root.querySelector(".pagefind-ui__search-input");
    if (!input) {
      return;
    }
    input.value = q;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }

  function getCurrentQuery() {
    var params = new URLSearchParams(window.location.search);
    var q = (params.get("q") || "").trim();
    if (q) {
      return q;
    }
    var input = document.querySelector("#pagefind-search-page .pagefind-ui__search-input");
    return input ? input.value.trim() : "";
  }

  /**
   * 正文高亮、?pagefind-highlight=：去掉用户输入的外层引号
   */
  function getHighlightTerm() {
    var q = getCurrentQuery();
    if (q.length >= 2) {
      if (q.charAt(0) === '"' && q.charAt(q.length - 1) === '"') {
        return q.slice(1, -1).trim();
      }
      if (q.charAt(0) === "'" && q.charAt(q.length - 1) === "'") {
        return q.slice(1, -1).trim();
      }
    }
    return q;
  }

  function containsCJK(s) {
    return /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/.test(s);
  }

  function isPureCjkAndSpace(s) {
    return /^[\u3400-\u9FFF\s]+$/.test(s);
  }

  /**
   * Intl.Segmenter：无空格连续串 → 词间空格（需浏览器支持）
   * @see https://pagefind.app/docs/multilingual/#specialized-languages
   */
  function icuSegmentToSpaced(compact) {
    if (typeof Intl === "undefined" || typeof Intl.Segmenter !== "function") {
      return null;
    }
    if (!compact || !containsCJK(compact)) {
      return null;
    }
    var locales = ["zh-CN", "zh-Hans-CN", "zh-Hant-TW", "zh"];
    for (var i = 0; i < locales.length; i++) {
      try {
        var seg = new Intl.Segmenter(locales[i], { granularity: "word" });
        var words = [];
        for (var m of seg.segment(compact)) {
          if (m.isWordLike) {
            words.push(m.segment);
          }
        }
        if (words.length <= 1) {
          return null;
        }
        return words.join(" ").trim();
      } catch (e) {
        /* try next locale */
      }
    }
    return null;
  }

  /** ICU 合成一词时：偶数长度纯汉字按二字组分词 */
  function bisectEvenCjkBigrams(compact) {
    if (!/^[\u3400-\u9FFF]{4,}$/.test(compact)) {
      return null;
    }
    if (compact.length % 2 !== 0) {
      return null;
    }
    var parts = [];
    for (var j = 0; j < compact.length; j += 2) {
      parts.push(compact.slice(j, j + 2));
    }
    return parts.join(" ");
  }

  /** 奇数长度 3～9 纯汉字：逐字加空格，便于 Pagefind 多词检索 */
  function cjkCharSpaced(compact) {
    if (!/^[\u3400-\u9FFF]{3,9}$/.test(compact)) {
      return null;
    }
    if (compact.length % 2 === 0) {
      return null;
    }
    return compact.split("").join(" ");
  }

  /**
   * 对任意查询里的「连续中文片段」逐段分词。
   * 例如：Lane 拼接模式 -> Lane 拼接 模式
   */
  function normalizeChineseSpans(text) {
    if (!containsCJK(text)) {
      return text;
    }
    var normalized = text.replace(/[\u3400-\u9FFF]+/g, function (span) {
      if (window.PAGEFIND_TERM_DICT && window.PAGEFIND_TERM_DICT[span]) {
        return window.PAGEFIND_TERM_DICT[span];
      }
      return (
        icuSegmentToSpaced(span) ||
        bisectEvenCjkBigrams(span) ||
        cjkCharSpaced(span) ||
        span
      );
    });
    return normalized.replace(/\s+/g, " ").trim();
  }

  /**
   * 含中文查询：先规整中文片段。
   * - 用户手动加空格：尊重原输入（只做空白规范化）
   * - 用户手动加引号：尊重原输入
   * - 自动分词结果：不加引号，走 Pagefind AND 逻辑（配合构建时分词后的索引）
   */
  function buildChinesePagefindQuery(t) {
    if (!containsCJK(t)) {
      return null;
    }
    t = t.trim();
    var compact = t.replace(/\s+/g, "");
    if (!compact) {
      return null;
    }
    if (/\s/.test(t)) {
      return t.replace(/\s+/g, " ").trim();
    }
    return normalizeChineseSpans(t);
  }

  /**
   * snake_case：索引按词切分，下划线改空格，无引号多词 AND（与高亮用的原文分离）
   */
  function processTermForPagefind(term) {
    var t = term.trim();
    if (!t) {
      return t;
    }
    if (t.length >= 2 && t.charAt(0) === '"' && t.charAt(t.length - 1) === '"') {
      return t;
    }
    if (t.length >= 2 && t.charAt(0) === "'" && t.charAt(t.length - 1) === "'") {
      var innerQ = t.slice(1, -1).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
      return '"' + innerQ + '"';
    }
    if (/^[a-zA-Z0-9_]+$/.test(t) && t.indexOf("_") !== -1) {
      return t.replace(/_+/g, " ").replace(/\s+/g, " ").trim();
    }
    var cn = buildChinesePagefindQuery(t);
    if (cn) {
      return cn;
    }
    return t;
  }

  function normalizeHighlightHref(href, term) {
    if (!href || !term) {
      return href;
    }
    var hashIdx = href.indexOf("#");
    var pathAndQuery = hashIdx >= 0 ? href.slice(0, hashIdx) : href;
    var hash = hashIdx >= 0 ? href.slice(hashIdx) : "";
    var qIdx = pathAndQuery.indexOf("?");
    var path = qIdx >= 0 ? pathAndQuery.slice(0, qIdx) : pathAndQuery;
    var existing = qIdx >= 0 ? pathAndQuery.slice(qIdx + 1) : "";
    var params = new URLSearchParams(existing);
    params.delete("pagefind-highlight");
    params.append("pagefind-highlight", term);
    var qs = params.toString();
    return path + (qs ? "?" + qs : "") + hash;
  }

  function decorateResultLinks(root, term) {
    if (!term) {
      return;
    }
    var links = root.querySelectorAll("a.pagefind-ui__result-link[href]");
    for (var i = 0; i < links.length; i++) {
      var a = links[i];
      var href = a.getAttribute("href");
      if (!href || href === "#" || href.indexOf("javascript:") === 0) {
        continue;
      }
      var next;
      if (/^https?:\/\//i.test(href)) {
        try {
          var u = new URL(href);
          u.searchParams.delete("pagefind-highlight");
          u.searchParams.append("pagefind-highlight", term);
          next = u.toString();
        } catch (e) {
          next = href;
        }
      } else {
        next = normalizeHighlightHref(href, term);
      }
      if (next !== href) {
        a.setAttribute("href", next);
      }
    }
  }

  function clickLoadMoreUntilDone(root) {
    var n = 0;
    function step() {
      if (n >= AUTO_LOAD_MORE_MAX) {
        return;
      }
      n += 1;
      var btn = root.querySelector("button.pagefind-ui__button");
      if (!btn || btn.disabled || btn.offsetParent === null) {
        return;
      }
      btn.click();
      window.requestAnimationFrame(step);
    }
    window.requestAnimationFrame(step);
  }

  function resetAllResultVisibility(container) {
    var items = container.querySelectorAll("li.pagefind-ui__result");
    for (var i = 0; i < items.length; i++) {
      items[i].style.display = "";
    }
  }

  function extractAsciiTokens(query) {
    var matches = query.match(/[A-Za-z0-9_]+/g);
    if (!matches) {
      return [];
    }
    var out = [];
    for (var i = 0; i < matches.length; i++) {
      if (matches[i].length >= 2) {
        out.push(matches[i].toLowerCase());
      }
    }
    return out;
  }

  function syncVisibleResultCount(container, visible) {
    var messages = container.querySelectorAll(".pagefind-ui__message");
    for (var j = messages.length - 1; j >= 0; j--) {
      var m = messages[j];
      var txt = m.textContent || "";
      if (!/条结果|results?/.test(txt) && !/^\s*\d+\s/.test(txt)) {
        continue;
      }
      if (visible <= 0) {
        m.textContent = I18N.zero_results;
      } else if (visible === 1) {
        m.textContent = I18N.one_result;
      } else {
        m.textContent = I18N.many_results.replace("[COUNT]", visible);
      }
      break;
    }
  }

  /**
   * 仅中英混合查询启用：如果有至少一条结果同时包含所有英文 token，
   * 则隐藏缺失英文 token 的噪声条目。
   */
  function filterByAsciiTokens(container) {
    var query = getCurrentQuery();
    if (!containsCJK(query)) {
      return;
    }
    var asciiTokens = extractAsciiTokens(query);
    if (!asciiTokens.length) {
      return;
    }

    var items = container.querySelectorAll("li.pagefind-ui__result");
    if (!items.length) {
      return;
    }

    function hasAllAscii(text) {
      for (var k = 0; k < asciiTokens.length; k++) {
        if (text.indexOf(asciiTokens[k]) === -1) {
          return false;
        }
      }
      return true;
    }

    var anyHasAll = false;
    for (var i = 0; i < items.length; i++) {
      var txt = (items[i].textContent || "").toLowerCase();
      if (hasAllAscii(txt)) {
        anyHasAll = true;
        break;
      }
    }
    if (!anyHasAll) {
      return;
    }

    var visible = 0;
    for (var j = 0; j < items.length; j++) {
      var li = items[j];
      var text = (li.textContent || "").toLowerCase();
      var keep = hasAllAscii(text);
      li.style.display = keep ? "" : "none";
      if (keep) {
        visible += 1;
      }
    }
    syncVisibleResultCount(container, visible);
  }


  function resolveImageUrl(url, imagePath) {
    if (!imagePath || imagePath.indexOf("://") !== -1 || imagePath.charAt(0) === "/") {
      return imagePath;
    }
    var base = url.split("#")[0].split("?")[0];
    var dir = base.substring(0, base.lastIndexOf("/") + 1);
    var parts = (dir + imagePath).split("/");
    var resolved = [];
    for (var i = 0; i < parts.length; i++) {
      if (parts[i] === "..") {
        resolved.pop();
      } else if (parts[i] !== "" && parts[i] !== ".") {
        resolved.push(parts[i]);
      }
    }
    return "/" + resolved.join("/");
  }

  function processPagefindResult(result) {
    try {
      var mainUrl = (result.meta && result.meta.url) || result.url || "";
      if (result.meta && result.meta.image) {
        result.meta.image = resolveImageUrl(mainUrl, result.meta.image);
      }
      var subs = result.sub_results;
      if (subs && subs.length > 0) {
        var subUrl = subs[0].url || "";
        if (subUrl.indexOf("#") !== -1) {
          var mainBase = mainUrl.split("#")[0];
          var subBase = subUrl.split("#")[0];
          if (!mainBase || subBase === mainBase) {
            if (result.meta) {
              result.meta.url = subUrl;
            }
            result.url = subUrl;
          }
        }
      }
    } catch (e) {
      /* ignore */
    }
    return result;
  }

  function initSearchPage() {
    cleanupLegacySidebarSearch();

    if (IS_EN) {
      var sidebarInput = document.querySelector("#rtd-search-form input[name='q']");
      if (sidebarInput) {
        sidebarInput.setAttribute("placeholder", "Search docs");
      }
    }

    if (!/search\.html?$/.test(window.location.pathname)) {
      return;
    }
    if (!window.PagefindUI) {
      return;
    }
    var container = document.getElementById("pagefind-search-page");
    if (!container) {
      return;
    }

    new PagefindUI({
      element: "#pagefind-search-page",
      showSubResults: true,
      resetStyles: false,
      excerptLength: 48,
      pageSize: 9999,
      processResult: processPagefindResult,
      processTerm: processTermForPagefind,
      pagefind_options: {
        ranking: {
          termSimilarity: 1.2,
        },
      },
      translations: {
        placeholder: I18N.placeholder,
        clear_search: I18N.clear_search,
        load_more: I18N.load_more,
        search_label: I18N.search_label,
        zero_results: I18N.zero_results,
        many_results: I18N.many_results,
        one_result: I18N.one_result,
      },
    });

    function syncLinksAndLoadMore() {
      decorateResultLinks(container, getHighlightTerm());
      clickLoadMoreUntilDone(container);
      window.requestAnimationFrame(function () {
        resetAllResultVisibility(container);
        filterByAsciiTokens(container);
      });
    }

    window.setTimeout(function () {
      applyInitialQuery(container);
      syncLinksAndLoadMore();
    }, 80);

    var debounceTimer = null;
    var observer = new MutationObserver(function () {
      if (debounceTimer) {
        window.clearTimeout(debounceTimer);
      }
      debounceTimer = window.setTimeout(syncLinksAndLoadMore, 50);
    });
    observer.observe(container, { childList: true, subtree: true });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initSearchPage);
  } else {
    initSearchPage();
  }
})();

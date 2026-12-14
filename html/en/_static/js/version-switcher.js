(function () {
	'use strict';

	// 从 URL 中定位"版本段"：用正则匹配某个 slug 作为一个完整路径段（前后是 / 或字符串边界）。
	// 支持两种结构：
	//   本地:  /latest/index.html、/2.0.0/linux_development/index.html (slug 为路径中一段)
	//   生产:  /sdk_release/user_manual/latest/show (slug 是 /user_manual/ 后的段)
	// 返回 {slug, before, after}：跳转时用 before + target + after 只替换 slug 段，保留其余结构。
	function parsePath(pathname, versions) {
		var slugs = versions.map(function (v) { return v.slug; });
		for (var i = 0; i < slugs.length; i++) {
			var re = new RegExp('(^|/)(' + slugs[i] + ')(/|$)');
			var m = pathname.match(re);
			if (m) {
				var before = pathname.slice(0, m.index + m[1].length);  // 含 slug 前的分隔符
				var after = pathname.slice(m.index + m[1].length + m[2].length);  // slug 后的部分(含后分隔符)
				return { slug: slugs[i], before: before, after: after };
			}
		}
		return { slug: null, before: '', after: '' };
	}

	function buildVersionSelect(versions) {
		var sel = document.getElementById('version-select');
		if (!sel) return;
		// 先清空 select（清除模板可能残留的占位 <option value="">版本</option>），避免占位项混入下拉
		while (sel.firstChild) sel.removeChild(sel.firstChild);
		var cur = parsePath(window.location.pathname, versions).slug;
		versions.forEach(function (v) {
			var opt = document.createElement('option');
			opt.value = v.slug;
			// 统一显示英文标题：优先 title_en，缺省回退 title
			opt.textContent = v.title_en || v.title;
			if (v.slug === cur) opt.selected = true;
			sel.appendChild(opt);
		});
	}

	// 复位下拉选中项回当前 URL 的真实版本（当 alert 不跳转时避免"下拉显示别的版本但页面未变"的状态不一致）
	function resetSelectToCurrent(versions) {
		var sel = document.getElementById('version-select');
		if (!sel) return;
		var cur = parsePath(window.location.pathname, versions).slug;
		if (!cur) return;
		sel.value = cur;
	}

	function targetUrl(target) {
		var info = parsePath(window.location.pathname, window.X5_VERSIONS);
		if (info.slug === null) return null;  // URL 里没找到任何版本段
		// 只替换 slug 段，其余（前缀 / 子路径 / en/）原样保留 —— 本地与生产都适用
		return window.location.origin + info.before + target + info.after;
	}

	function homeUrl(target) {
		var info = parsePath(window.location.pathname, window.X5_VERSIONS);
		if (info.slug === null) return null;
		var pathname = window.location.pathname;
		var before = info.before;
		// 保留原首页后缀：生产 /user_manual/.../show 结构目标用 /show；
		// 本地 <slug>/index.html 或 <slug>/en/index.html 则用 index.html；EN 用 /en/index.html。
		var lang = pathname.indexOf('/en/') !== -1 ? '/en' : '';
		if (/\/user_manual\/[^\/]+\/show$/.test(pathname)) {
			return window.location.origin + before + target + '/show';
		}
		if (lang) return window.location.origin + before + target + lang + '/index.html';
		return window.location.origin + before + target + '/index.html';
	}

	function navigateFirst(target) {
		var primary = targetUrl(target);
		var fallback = homeUrl(target);
		// HEAD 探测（H2）：若目标版本缺该子页，回退到目标版本首页
		if (primary === null) return;
		fetch(primary, { method: 'HEAD' })
			.then(function (res) {
				if (res.ok) {
					window.location.href = primary;
				} else if (fallback) {
					// primary 404：先探测目标版本首页（homeUrl，含当前语言段）。
					// fallback 200 → 目标版本有该语言段但缺子页 → 回退首页（正常）。
					// fallback 404 → 目标版本无该语言段（如历史单语版本无英文）→ 英文提示，不跳转（保持当前页）。
					fetch(fallback, { method: 'HEAD' })
						.then(function (r) {
							if (r.ok) {
								window.location.href = fallback;
							} else {
								// 目标版本无该语言段（如历史单语版本无英文）：提示 + 复位下拉回当前真实版本（不跳转）
								alert("This version has no English documentation.");
								resetSelectToCurrent(window.X5_VERSIONS);
							}
						})
						.catch(function () {
							window.location.href = fallback;
						});
				} else {
					window.location.href = primary;
				}
			})
			.catch(function () {
				window.location.href = fallback || primary;
			});
	}

	function onVersionSwitch() {
		var target = this.value;
		if (!target) return;
		navigateFirst(target);
	}

	// 让侧边栏的 display_version (rtd theme 的 <div class="version">) 显示当前 slug 对应的 title，
	// 而不是构建时注入的 version 号 —— 这样切到某版本，侧边栏版本号跟随变化。
	function updateVersionBadge(versions) {
		var cur = parsePath(window.location.pathname, versions).slug;
		if (cur === null) return;
		var title = '';
		for (var i = 0; i < versions.length; i++) {
			if (versions[i].slug === cur) { title = versions[i].title_en || versions[i].title; break; }
		}
		if (title) {
			var badge = document.querySelector('.version');
			if (badge) badge.textContent = title;
		}
	}

	function init() {
		if (typeof window.X5_VERSIONS === 'undefined' || !window.X5_VERSIONS.length) {
			return;  // 数据尚未注入（Django/预览脚本会在 </body> 前注入），等待注入后再初始化，不一上来就隐藏
		}
		buildVersionSelect(window.X5_VERSIONS);
		updateVersionBadge(window.X5_VERSIONS);
		var sel = document.getElementById('version-select');
		if (sel) sel.addEventListener('change', onVersionSwitch);
	}

	var initDone = false;

	// 等待 window.X5_VERSIONS 注入后再初始化。
	// 用 MutationObserver + 轮询 双保险：一旦数据出现就 init，杜绝时序竞态导致的空下拉。
	function doInit() {
		if (initDone) return;
		if (typeof window.X5_VERSIONS === 'undefined' || !window.X5_VERSIONS.length) return;
		init();
		initDone = true;
	}

	function boot() {
		if (initDone) return;
		doInit();
		if (initDone) return;
		// 数据未注入：MutationObserver 监听 body 变化
		if (typeof MutationObserver !== 'undefined' && document.body) {
			var mo = new MutationObserver(function () {
				doInit();
				if (initDone) mo.disconnect();
			});
			mo.observe(document.body, { childList: true, subtree: true });
		}
		// 兜底：轮询等 window.X5_VERSIONS（不依赖 DOM 结构，最可靠）。
		// 单版本编译（make live）由 multi_version 信号在模板层不渲染骨架，轮到超时仍无数据则无需填充（仅停止轮询）。
		var tries = 0;
		var timer = setInterval(function () {
			doInit();
			if (initDone || ++tries > 50) clearInterval(timer);
		}, 100);
	}

	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', boot);
	} else {
		boot();
	}
})();

(function () {
	'use strict';

	var LANG_KEY = 'x5_doc_lang';
	var POS_KEY = 'x5_float_top';
	var HIDE_DELAY = 300;
	var DRAG_THRESHOLD = 5;

	function getCurrentLang() {
		return window.location.pathname.indexOf('/en/') !== -1 ? 'en' : 'zh';
	}

	function getTargetUrl(targetLang) {
		var btnId = targetLang === 'en' ? 'lang-en' : 'lang-zh';
		var btn = document.getElementById(btnId);
		if (btn && btn.dataset.targetUrl) return btn.dataset.targetUrl;

		var ball = document.getElementById('lang-float-ball');
		if (ball && ball.dataset.targetUrl) return ball.dataset.targetUrl;

		return null;
	}

	function getHomeUrl(targetLang) {
		var btnId = targetLang === 'en' ? 'lang-en' : 'lang-zh';
		var btn = document.getElementById(btnId);
		if (btn && btn.dataset.homeUrl) return btn.dataset.homeUrl;

		var ball = document.getElementById('lang-float-ball');
		if (ball && ball.dataset.homeUrl) return ball.dataset.homeUrl;

		return null;
	}

	// 从当前 URL 定位版本段（与 version-switcher.js 的 parsePath 一致），
	// 用于在带版本段的 URL 下切换语言时保留版本段、只改语言段。
	function parsePath(pathname) {
		var slugs = (typeof window.X5_VERSIONS !== 'undefined' && window.X5_VERSIONS)
			? window.X5_VERSIONS.map(function (v) { return v.slug; }) : [];
		for (var i = 0; i < slugs.length; i++) {
			var re = new RegExp('(^|/)(' + slugs[i] + ')(/|$)');
			var m = pathname.match(re);
			if (m) {
				var before = pathname.slice(0, m.index + m[1].length);
				var after = pathname.slice(m.index + m[1].length + m[2].length);
				return { slug: slugs[i], before: before, after: after };
			}
		}
		return { slug: null, before: '', after: '' };
	}

	// 构造带版本段的语言切换目标 URL：保留版本段，只切语言段（/en/）。
	// 无版本段时返回 null，让 navigateTo 回退到原 data-url 逻辑。
	function switchLangUrl(targetLang) {
		var info = parsePath(window.location.pathname);
		if (info.slug === null) return null;
		var after = info.after;
		var sub = after.replace(/^\/en\//, '').replace(/^\//, '');
		var origin = window.location.origin;
		if (targetLang === 'en') {
			var enSuffix = sub === '' ? '/en/index.html' : '/en/' + sub;
			return origin + info.before + info.slug + enSuffix;
		} else {
			var zhSuffix = sub === '' ? '/index.html' : '/' + sub;
			return origin + info.before + info.slug + zhSuffix;
		}
	}

	function navigateTo(targetLang) {
		var url = switchLangUrl(targetLang) || getTargetUrl(targetLang);
		if (!url) return;

		if (window.location.protocol === 'file:') {
			localStorage.setItem(LANG_KEY, targetLang);
			window.location.href = url;
			return;
		}

		fetch(url, { method: 'HEAD' })
			.then(function (response) {
				if (response.ok) {
					localStorage.setItem(LANG_KEY, targetLang);
					window.location.href = url;
				} else if (targetLang === 'en') {
					// EN 目标 404：先探测目标版本英文首页（enHome），区分两种 404 ——
					// enHome 200 → 版本有英文但当前子页缺翻译 → 回退英文首页（正常，与 version-switcher 两段式对齐）；
					// enHome 404 → 版本无英文（历史单语版本如 V1.1.x）→ 英文提示，中止跳转，留在当前页。
					var enHome = getHomeUrl('en');
					if (enHome) {
						fetch(enHome, { method: 'HEAD' })
							.then(function (r) {
								if (r.ok) {
									window.location.href = enHome;
								} else {
									alert("This version has no English documentation.");
								}
							})
							.catch(function () {
								alert("This version has no English documentation.");
							});
					} else {
						alert("This version has no English documentation.");
					}
				} else {
					var home = getHomeUrl(targetLang);
					window.location.href = home || url;
				}
			})
			.catch(function () {
				window.location.href = url;
			});
	}

	// --- 顶部语言切换按钮 ---
	function initTopButtons() {
		var currentLang = getCurrentLang();
		var zhBtn = document.getElementById('lang-zh');
		var enBtn = document.getElementById('lang-en');
		if (!zhBtn || !enBtn) return;

		if (currentLang === 'zh') {
			zhBtn.classList.add('active');
		} else {
			enBtn.classList.add('active');
		}

		zhBtn.addEventListener('click', function (e) {
			e.preventDefault();
			navigateTo('zh');
		});
		enBtn.addEventListener('click', function (e) {
			e.preventDefault();
			navigateTo('en');
		});
	}

	// --- 悬浮语言切换球 ---
	function initFloatBall() {
		var ball = document.getElementById('lang-float-ball');
		if (!ball) return;

		var currentLang = getCurrentLang();

		var hideTimer = null;
		var isDragging = false;
		var hasMoved = false;
		var startY = 0;
		var startTop = 0;
		var activePointerId = null;

		var savedTop = localStorage.getItem(POS_KEY);
		if (savedTop !== null) {
			var topVal = parseInt(savedTop, 10);
			if (topVal >= 0 && topVal <= window.innerHeight - 48) {
				ball.style.top = topVal + 'px';
			}
		}

		function show() {
			ball.classList.add('visible');
			clearTimeout(hideTimer);
		}

		function scheduleHide() {
			clearTimeout(hideTimer);
			hideTimer = setTimeout(function () {
				ball.classList.remove('visible');
			}, HIDE_DELAY);
		}

		ball.addEventListener('mouseenter', function () {
			if (!isDragging) show();
		});
		ball.addEventListener('mouseleave', function () {
			if (!isDragging) scheduleHide();
		});

		ball.addEventListener('pointerdown', function (e) {
			e.preventDefault();
			isDragging = false;
			hasMoved = false;
			startY = e.clientY;
			startTop = ball.getBoundingClientRect().top;
			activePointerId = e.pointerId;
			ball.setPointerCapture(e.pointerId);
			show();
		});

		ball.addEventListener('pointermove', function (e) {
			if (e.pointerId !== activePointerId) return;

			var dy = e.clientY - startY;
			if (!hasMoved && Math.abs(dy) > DRAG_THRESHOLD) {
				hasMoved = true;
				isDragging = true;
				ball.classList.add('dragging');
			}

			if (isDragging) {
				var newTop = startTop + dy;
				newTop = Math.max(0,
					Math.min(window.innerHeight - 48, newTop));
				ball.style.top = newTop + 'px';
			}
		});

		ball.addEventListener('pointerup', function (e) {
			if (e.pointerId !== activePointerId) return;

			ball.classList.remove('dragging');

			if (isDragging) {
				localStorage.setItem(POS_KEY, ball.style.top);
				isDragging = false;
				scheduleHide();
			} else {
				var targetLang = currentLang === 'zh' ? 'en' : 'zh';
				navigateTo(targetLang);
			}

			activePointerId = null;
		});

		ball.addEventListener('pointercancel', function () {
			ball.classList.remove('dragging');
			isDragging = false;
			activePointerId = null;
			scheduleHide();
		});
	}

	function init() {
		initTopButtons();
		initFloatBall();
	}

	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', init);
	} else {
		init();
	}
})();

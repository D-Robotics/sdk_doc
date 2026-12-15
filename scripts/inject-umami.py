#!/usr/bin/env python3
"""给 X5 手册 HTML 页面注入 umami 统计脚本。

用法:
    inject-umami.py <html_root>

做三件事（可重复执行，已注入的页面会跳过）：
1. 把 scripts/umami-events.js 复制到 <html_root>/_static/ 和 <html_root>/en/_static/
2. 在每个 *.html 的 </head> 前插入统计脚本引用
3. 按页面所在目录计算 _static/umami-events.js 的相对路径
"""

import os
import shutil
import sys
from pathlib import Path

WEBSITE_SCRIPT = (
    '<script defer src="https://cloud.umami.is/script.js" '
    'data-website-id="b0c771b8-947e-4fa4-8880-606ecab89c36"></script>'
)
ASSET_VERSION = "f3d46281"
MARKER_START = "<!-- umami-analytics:start -->"
MARKER_END = "<!-- umami-analytics:end -->"


def build_block(prefix: str) -> str:
    return (
        f"{MARKER_START}\n"
        f"{WEBSITE_SCRIPT}\n"
        f'<script defer src="{prefix}umami-events.js?v={ASSET_VERSION}"></script>\n'
        f"{MARKER_END}\n"
    )


def main() -> int:
    if len(sys.argv) != 2:
        print(f"用法: {sys.argv[0]} <html_root>", file=sys.stderr)
        return 1

    html_root = Path(sys.argv[1]).resolve()
    if not (html_root / "index.html").is_file():
        print(f"错误: 未找到 {html_root / 'index.html'}", file=sys.stderr)
        return 1

    asset_source = Path(__file__).resolve().parent / "umami-events.js"
    if not asset_source.is_file():
        print(f"错误: 未找到 {asset_source}", file=sys.stderr)
        return 1

    static_dirs = []
    for candidate in (html_root / "_static", html_root / "en" / "_static"):
        if candidate.is_dir():
            shutil.copyfile(asset_source, candidate / "umami-events.js")
            static_dirs.append(candidate)
    if not static_dirs:
        print("错误: 未找到 _static 目录", file=sys.stderr)
        return 1

    injected = 0
    skipped = 0
    missing_head = []

    for page in sorted(html_root.rglob("*.html")):
        rel = page.relative_to(html_root)
        if rel.parts and rel.parts[0] == "en":
            static_dir = html_root / "en" / "_static"
        else:
            static_dir = html_root / "_static"
        if not static_dir.is_dir():
            static_dir = html_root / "_static"

        content = page.read_text(encoding="utf-8")
        if MARKER_START in content:
            skipped += 1
            continue
        if "</head>" not in content:
            missing_head.append(str(rel))
            continue

        rel_static = os.path.relpath(static_dir, page.parent).replace(os.sep, "/")
        prefix = "" if rel_static == "." else rel_static + "/"
        block = build_block(prefix)
        content = content.replace("</head>", block + "</head>", 1)
        page.write_text(content, encoding="utf-8")
        injected += 1

    print(f"umami: 注入 {injected} 个页面，跳过 {skipped} 个已注入页面")
    if missing_head:
        print(
            "错误: 以下页面没有 </head>，未注入: " + ", ".join(missing_head[:10]),
            file=sys.stderr,
        )
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())

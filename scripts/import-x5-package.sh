#!/usr/bin/env bash
# 用新的 X5 SDK 手册交付包替换仓库中的 html/。
#
# 用法:
#   scripts/import-x5-package.sh <x5_sdk_doc_vX.Y.Z.tar.gz>
#
# 归档约定: 顶层为 html/（版本包）或 latest/（latest 包），其中 index.html 为站点入口。
# 归档中的文件不会被直接执行；只解压、复制、以及按需读取单个成员。
set -euo pipefail

TARBALL="${1:-}"
if [[ -z "$TARBALL" || ! -f "$TARBALL" ]]; then
  echo "用法: $0 <x5_sdk_doc_vX.Y.Z.tar.gz>" >&2
  exit 1
fi
TARBALL="$(cd "$(dirname "$TARBALL")" && pwd)/$(basename "$TARBALL")"
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "==> 检查归档安全性"
if tar -tzf "$TARBALL" | grep -qE '^/|(^|/)\.\.(/|$)'; then
  echo "错误: 归档包含绝对路径或上级目录引用" >&2
  exit 1
fi
if tar -tvzf "$TARBALL" | awk '$1 ~ /^[lh]/' | grep -q .; then
  echo "错误: 归档包含符号链接或硬链接" >&2
  exit 1
fi

echo "==> 解压到临时目录"
tar -xzf "$TARBALL" -C "$TMP"

SRC_DIR=""
for candidate in html latest; do
  if [[ -f "$TMP/$candidate/index.html" ]]; then
    SRC_DIR="$candidate"
    break
  fi
done
if [[ -z "$SRC_DIR" ]]; then
  echo "错误: 归档内未找到 html/index.html 或 latest/index.html" >&2
  exit 1
fi

# 找出仅大小写不同的文件。macOS 默认文件系统大小写不敏感，解压时只会
# 留下其中一个；这类文件把非保留版本放进 casefix/，由 CI 在 Linux 上还原。
tar -tzf "$TARBALL" | grep -v '/$' | sed "s|^${SRC_DIR}/||" > "$TMP/members.txt"
python3 -I - "$TMP/members.txt" "$TMP/collisions.txt" <<'PY'
import collections
import sys

members_file, output_file = sys.argv[1], sys.argv[2]
paths = [line.rstrip("\n") for line in open(members_file, encoding="utf-8") if line.strip()]

groups = collections.defaultdict(list)
for path in paths:
    groups[path.casefold()].append(path)

pairs = []
for names in groups.values():
    if len(names) < 2:
        continue
    names = sorted(names)
    if len(names) > 2:
        print(
            "错误: 以下文件仅大小写不同且超过 2 个，macOS 无法存放: %s" % names,
            file=sys.stderr,
        )
        sys.exit(1)
    pairs.append((names[0], names[1]))

with open(output_file, "w", encoding="utf-8") as handle:
    for canonical, variant in sorted(pairs):
        handle.write("%s\t%s\n" % (canonical, variant))
PY

echo "==> 替换 html/ 并重建 casefix/"
rm -rf "$REPO_ROOT/html" "$REPO_ROOT/casefix"
mv "$TMP/$SRC_DIR" "$REPO_ROOT/html"
mkdir -p "$REPO_ROOT/casefix"

while IFS=$'\t' read -r canonical variant; do
  [[ -z "$canonical" ]] && continue
  echo "    大小写冲突: html/$canonical  +  casefix/$variant"
  mkdir -p "$REPO_ROOT/casefix/$(dirname "$variant")"
  tar -xOzf "$TARBALL" "$SRC_DIR/$variant" > "$REPO_ROOT/casefix/$variant"
  tar -xOzf "$TARBALL" "$SRC_DIR/$canonical" > "$REPO_ROOT/html/$canonical"
done < "$TMP/collisions.txt"

# 构建缓存不提交、不上传
rm -rf "$REPO_ROOT/html/.doctrees"
rm -f "$REPO_ROOT/html/.buildinfo.bak"
find "$REPO_ROOT/html" -name '.DS_Store' -delete 2>/dev/null || true

echo "==> 注入 umami 统计脚本"
python3 "$REPO_ROOT/scripts/inject-umami.py" "$REPO_ROOT/html"

echo "==> 完成"
echo "    html/    文件数: $(find "$REPO_ROOT/html" -type f | wc -l | tr -d ' ')"
echo "    casefix/ 文件数: $(find "$REPO_ROOT/casefix" -type f | wc -l | tr -d ' ')"
echo "下一步:"
echo "    git add -A"
echo "    git commit -m 'docs(x5): update chip manual to <version>'"
echo "    git push"

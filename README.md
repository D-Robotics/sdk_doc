# X5 SDK 芯片手册（静态站点）

本仓库保存 X5 SDK 芯片手册的构建产物（`html/`），通过 GitHub Actions 同步到阿里云 OSS，
再由 Nginx 反向代理对外提供。更新手册只需要替换 `html/` 并 push 到 `main`，无需本地登录 OSS。

## 部署目标

| 项目 | 值 |
| --- | --- |
| OSS 路径 | `oss://cn-rdk-front-prod/sdk_doc/versions/latest/` |
| Endpoint | `https://d-robotics.cc` |
| Region | `cn-beijing` |
| 触发方式 | push 到 `main`，或 Actions 页面手动 Run workflow |

## 目录说明

| 路径 | 说明 |
| --- | --- |
| `html/` | 站点根目录，`html/index.html` 为入口 |
| `casefix/` | macOS 无法存放的大小写冲突文件，CI 上传前还原到 `html/` |
| `scripts/import-x5-package.sh` | 用新的 `tar.gz` 交付包更新 `html/` |
| `scripts/inject-umami.py` | 给 `html/` 所有页面注入 umami 统计脚本（导入脚本和 workflow 会自动执行） |
| `scripts/umami-events.js` | 站内自定义事件埋点脚本源文件 |
| `.github/workflows/deploy-oss.yml` | 同步 OSS 的 workflow |

## 首次建仓

1. 在 GitHub 新建**空仓库** `sdk_doc`，不要勾选 README、.gitignore 或 LICENSE。
2. 在仓库 `Settings -> Secrets and variables -> Actions` 添加两个 secret
   （若组织已有同名组织级 secret，确认已授权给本仓库即可）：

   - `OSS_ACCESS_KEY_ID`
   - `OSS_ACCESS_KEY_SECRET`

3. 在本机仓库目录执行（首次约 566MB，推送时间取决于网络）：

   ```bash
   cd /Users/d-robotics/D-Robotics/D-Robotics-docs/sdk_doc
   git remote add origin https://github.com/<owner>/sdk_doc.git
   git push -u origin main
   ```

4. 配置 runner。workflow 默认使用 `self-hosted`；如果新仓库没有可用的 self-hosted runner，
   在 `Settings -> Secrets and variables -> Actions -> Variables` 新建：

   - Name: `RUNNER_LABEL`
   - Value: `ubuntu-latest`

   设置后 workflow 会自动改用 GitHub 托管 runner，无需改代码。

5. 打开 Actions 页面手动触发一次 `Deploy X5 chip manual to OSS`，确认 OSS 路径可访问。

## 更新手册

1. 拿到新的交付包，例如 `x5_sdk_doc_latest_1215.tar.gz`（顶层目录为 `latest/` 或 `html/` 均可）。
2. 用导入脚本替换 `html/`（脚本会做路径安全检查、重建 `casefix/`、清理构建缓存）：

   ```bash
   cd /Users/d-robotics/D-Robotics/D-Robotics-docs/sdk_doc
   scripts/import-x5-package.sh ~/Downloads/x5_sdk_doc_latest_1215.tar.gz
   ```

3. 提交并推送：

   ```bash
   git add -A
   git commit -m "docs(x5): update chip manual to vX.Y.Z"
   git push
   ```

4. push 后 workflow 自动上传；也可以在 Actions 页面选择
   `Deploy X5 chip manual to OSS -> Run workflow` 手动执行。

## 注意事项

- **大小写冲突**：包内 `_images/Software_architecture_diagram.png` 与
  `_images/software_architecture_diagram.png`（以及 `en/_images/` 下同名文件）只有大小写不同，
  且内容不同、分别被不同页面引用。macOS 默认文件系统无法同时存放，因此小写版本保存在
  `casefix/`，workflow 在 Linux runner 上执行 `cp -R casefix/. html/` 还原。
  不要在 macOS 本地执行这条 `cp` 命令，否则会覆盖大写版本。导入脚本会自动处理。
- **构建缓存**：`html/.doctrees/` 与 `html/.buildinfo.bak` 是 Sphinx 构建缓存，已在
  `.gitignore` 中排除，不提交也不上传。
- **旧文件清理**：workflow 使用 `ossutil cp --update`，只新增/覆盖，不会删除 OSS 上已经
  不存在的旧文件。如果需要完全镜像，请手动执行 `ossutil sync html/ oss://cn-rdk-front-prod/sdk_doc/versions/latest/ --delete`，
  执行前务必确认本地 `html/` 完整。
- **文件大小**：GitHub 单文件上限 100MB，当前包内最大文件约 8MB，满足要求。
- **umami 统计**：上游交付包不含 umami 注入。`scripts/inject-umami.py` 会把
  `scripts/umami-events.js` 复制到 `html/_static/` 和 `html/en/_static/`，并在每个 HTML 的
  `</head>` 前插入 `cloud.umami.is/script.js` 与 `_static/umami-events.js` 引用（按页面深度自动
  计算相对路径）。导入脚本和 workflow 都会自动执行，重复执行不会重复注入。
- **只上传站点内容**：workflow 只同步 `html/` 目录，README、workflow、脚本不会出现在 OSS 上。

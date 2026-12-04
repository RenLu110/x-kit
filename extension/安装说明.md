# X Kit

> 2.4.0 本地版：关注列表筛选新增「取关候选」，标出我关注、对方没回关、没写备注，并且发帖很少或很久没发新帖的账号。取关由你自己点 X 原生按钮，插件不会代点，只统计 24 小时内的取关数并在接近 50 个时提醒放慢。只筛选本次已浏览账号，不自动翻页、批量访问或操作账号。该实现不代表 X 的官方批准或零风险承诺；X 对未经许可抓取和自动化的限制仍需注意。

**好内容直接导出，稍后再看就用 X 书签。**

X Kit 是一个本地优先的 Chrome / Edge 扩展，保留五个可独立开关的工具。2.1.0 移除了独立素材库，避免和 X 原生书签重复。

## 五项功能

| 模块 | 用途 | 范围 |
| --- | --- | --- |
| 内容导出 | 单帖或选中的已加载内容，预览 Markdown、下载或复制正文与来源 | 不保证线程或文章完整；图片保留来源链接 |
| 粉丝数显示 | 在用户名旁显示粉丝数 | 来自页面已有响应，不主动查询 |
| 关注列表筛选 | 认证、简介语言、粉丝区间、关注关系、关键词、本地备注和取关候选；下拉选择，可组合筛选 | 默认收起；仅本次已浏览账号，不是完整名单；取关只能手动点 |
| 账号备注 | 记住这个人是谁、为什么关注 | 本地按用户名保存，改名后需手动迁移 |
| 信息流降噪 | 关键词、账号规则和白名单；折叠后可展开 | 只改变本机显示，不拉黑或取关 |

每项都有独立滑动开关，也支持全开、全关。内容导出位于开关列表首位。X Kit 不会读取、同步或修改原生 X 书签。

## 安装与更新

1. 下载代码并解压。Chrome 打开 `chrome://extensions`，Edge 打开 `edge://extensions`。
2. 开启开发者模式，加载直接包含 `manifest.json` 的 `extension` 文件夹。安装 ZIP 解压后可直接选择其根目录。
3. 回到 X 刷新页面，在工具栏 X Kit 小窗选择功能。

要求 Chrome 114+ 或兼容的 Edge，无需 Node.js、API Key 或另一个账号。更新文件后，先重新加载扩展，再刷新 X 页面。小窗会核对实际页面脚本版本。

原生弹窗使用明确的 380px 文档宽度，避免依赖弹窗自身尚未确定的视口尺寸。

## 使用

- 看到值得保留的帖子，点击帖子下方「导出」。可以先看 Markdown 预览，再下载或复制。
- 导出线程前，展开正文并滚动加载。点击「导出已加载内容」，勾选需要的帖子；详情页默认选择当前作者，回复可另行勾选。
- 暂时不需要导出的帖子，照常使用 X 原生书签。
- 关注列表顶部默认只显示一行收起的「筛选账号」。点击展开后，可选择搜索全部字段、昵称/账号或简介，使用「1万以上」「10万以上」快捷条件，或输入自定义粉丝区间，再按粉丝数排序。继续滚动原列表可以增加范围，不会自动展开面板；切换名单时重新收起。
- 清理关注列表：打开自己的「正在关注」，把「取关候选」选成「全部候选」，然后从头往下滚。原列表里符合条件的人会出现红色标签，其他人变淡。你自己点「正在关注」取关；插件统计 24 小时内取关了几个，接近 50 个时提醒放慢，15 分钟内取关 15 个时提醒先歇一会儿。
  - 候选＝我关注、对方明确没回关、没写备注，并且发帖少于 10 条或连续 21 天没发新帖。写了备注的人不会进候选。
  - 「很久没发新帖」靠前后两次记录对比：第一次滚完名单时记下每个人的发帖数，21 天后再滚一遍，发帖数没涨的才算。第一次只能先筛出发帖很少的人。
- 点击用户名旁「＋备注」记录关注理由。小窗里的「账号备注与降噪设置」可管理备注和规则。
- 降噪规则每行一条，按字面匹配；白名单优先。空规则不会折叠任何内容。

## 从旧版升级

素材库的开关、加入按钮、检索页面和新增/编辑收藏能力均已移除。旧版 `libraryEnabled` 设置不会重新启用它。

**旧收藏不会被自动删除。** 只有检测到旧数据时，设置页底部才显示折叠的「旧版收藏备份」，供导出 JSON 或 Markdown。它不是继续使用素材库的入口。新用户不会看到此区域。

备注导入支持新版备注备份，也能从旧版备份中恢复备注；其中的帖子不再导入。请保留原备份文件。卸载扩展会清除本地数据，请先备份。

## 隐私与边界

没有后台服务器、统计埋点或数据上传，只请求 `storage` API 权限，页面脚本范围仅为 x.com / twitter.com。备注最多 3,000 条，本地数据写入受约 8 MB 上限保护。既有旧收藏只保留用于备份。

取关候选用到的活跃度记录只存本机：你关注的账号的用户名、发帖数和看到的日期，最多 8,000 个，一年没再看到的自动删除；另存最近 7 天的手动取关时间，用于提醒节奏。面板里可以两步确认后清空。

粉丝缓存最多 4,000 个账号，30 分钟到期。列表收录在刷新或切换列表时清空。X 改版可能影响字段和页面识别；缺少数据时不补成0。文章识别依赖页面结构，不能把当前已加载内容称作完整抓取。

[隐私说明](PRIVACY.md) · [更新记录](CHANGELOG.md) · [贡献指南](CONTRIBUTING.md)

## 开发

```sh
npm ci --ignore-scripts
npm test
```

安装目录已经构建好。修改 `src/` 后运行 `node build.cjs`。测试覆盖五个开关的32种配置、名单筛选、备注、导出、降噪和旧数据保护。浏览器示例运行 `node preview/serve.cjs`，打开 `http://127.0.0.1:8791/preview/toolkit.html`；示例使用虚构数据，不等于原生扩展验收。

代码采用 [MIT License](LICENSE)，与 X Corp 无关联。

---

## English

**Export what matters. Use X bookmarks for the rest.**

X Kit offers five independently switchable tools: content export, follower-count badges, loaded-list filtering, account notes, and reversible noise filtering. Version 2.1 removes the separate clipping library and its save controls. Native X bookmarks are neither read nor modified.

Load the checked-in `extension/` folder through Chrome/Edge's extension developer mode. Requires Chrome 114+. No build tools, API key or signup are needed for installation. Reload the extension and refresh X after updating.

Exports include selected loaded text and source URLs; they do not claim a complete thread or article. Follower filters only cover accounts rendered during the current visit. Notes and rules stay in local extension storage. There is no backend or telemetry.

Legacy saved posts are preserved, with a recovery-only JSON/Markdown export section shown only when old data exists. New note backups omit posts; importing an older backup restores notes only and never restores the removed collection feature. Back up before uninstalling.

Development: Node.js 22+, `npm ci --ignore-scripts`, then `npm test`. MIT licensed; not affiliated with X Corp.

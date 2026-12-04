# Privacy / 隐私说明

X Kit has no backend, analytics, telemetry, API key, remote model or remote executable code. It is independent of X Corp.

## Local data

- Handles and follower counts from existing X responses: bounded page memory, 4,000 records, 30-minute expiry. When list filtering is enabled on a following/follower page, selected account fields (verification, original biography, estimated biography language, following/followed-by booleans) share this bounded memory. They are not uploaded or persistently stored.
- Displayed list names, biographies and membership: bounded page memory for the current visit.
- Account notes, five switches and noise rules: `chrome.storage.local` in the current browser profile.
- Cleanup assistance (since 2.4): for accounts you follow, seen on a list page with filtering enabled, the handle, post count and first/last seen dates are kept in `chrome.storage.local` to tell whether someone has posted since. Up to 8,000 accounts; entries unseen for a year are removed. A 7-day log of handles and times of unfollows you performed by hand is kept for pacing reminders. Both can be cleared from the filter panel.
- Previously saved posts from older releases: preserved unchanged for recovery export only. Version 2.1 does not save new posts, edit these records or delete them automatically.

X Kit does not read or modify native X bookmarks. It does not follow, unfollow, block, like, send messages or publish. Noise filtering only folds local page elements. Exports are generated on-device when you request them; image links can make ordinary CDN requests later when rendered by your reader.

Only the `storage` API permission is requested. Content scripts are limited to x.com and twitter.com. Turning off features preserves notes and rules. Turning off both follower display and filtering stops response parsing until re-enabled.

The extension does not create list API requests, automate scrolling/pagination or bypass limits. Local processing is a technical description, not a guarantee of compliance or endorsement by X. X's terms expressly restrict unauthorized scraping; whether this passive enhancement is covered is not settled by this project.

Note backups are schema 2 JSON. Schema 1 imports restore only notes and report ignored legacy posts. Imports add new records and skip existing keys. Existing legacy data can be exported intact from the recovery section. Removing the extension deletes local storage; back up first. Notes are limited to 3,000 records; total local writes are limited to approximately 8 MB including legacy records.

## 中文

没有后台服务器、统计埋点或数据上传。现在只主动保存账号备注、五个功能开关、降噪规则，以及取关候选用到的活跃度记录（你关注的人的用户名、发帖数和日期，外加最近 7 天的手动取关时间，可在面板清空）；插件不会替你关注、取关或点任何按钮；帖子可直接导出，不再保存到独立素材库。X 原生书签不读取、不同步、不修改。

旧版本已保存的收藏不自动删除，只提供备份导出。导入旧备份仅恢复备注，不导入帖子。关闭功能保留已存设置和备注，卸载前请先备份。页面已加载内容、列表覆盖范围和粉丝数都不是完整、实时的全量数据。

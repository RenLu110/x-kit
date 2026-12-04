# Changelog

## 2.4.0 — follow-list cleanup assistance (local)

- Add a seventh list filter, "取关候选": accounts the viewer follows, with an explicit no-follow-back, no local note, and either fewer than 10 posts or no post-count increase across 21+ days of local snapshots.
- Read post counts and default-avatar flags from the same passive list responses, only on list routes with filtering enabled.
- Store a local activity snapshot (handle, post count, first/last seen dates) for followed accounts; cap 8,000 accounts, prune after a year unseen, two-click clear in the panel.
- Mark matching native rows with a tag and dim the rest while the cleanup filter is active. Nothing is hidden or clicked.
- Detect the user's own unfollow clicks on list rows and show a rolling 24-hour count with warnings near 50/day and at 15 within 15 minutes.
- No API requests, automated scrolling, profile visits or account actions were added. 45 automated tests pass.

## 2.3.0 — six-dimension dropdown filters (local)

- Replace inline choice pills with six compact native dropdowns; keep the panel collapsed on entry and show selected conditions in its summary.
- Add exclusive follower bands and conditional custom-range / note-search fields.
- Connect verification, original biography/language and viewer relationships to the existing passive response path, using fields inspected in a normal live X Following response. Capture these fields only on list routes with filtering enabled. Keep unknown states distinct from negative facts.
- Prefer the original biography over translated DOM text. Language is an estimate; support mixed/unknown text and avoid classifying Japanese/Korean script as Chinese.
- Use current native follow controls as local relationship evidence; do not click or automate them.
- Do not add API requests, automated scrolling/pagination, bulk profile access, or account actions. This is not X approval or a zero-risk guarantee.
- Verify combined filters in a synthetic Chrome preview and automated tests. New installed-version acceptance still requires an extension reload. No GitHub or X publication in this change.

## 2.2.0 (local list-filter redesign)

- Start following/follower filters collapsed, including after switching lists. Preserve the user's toggle during same-page updates and remounts.
- Add search scope: all fields, name/handle, or biography.
- Add one-click follower thresholds (10,000+ and 100,000+); show numeric inputs only for custom ranges.
- Use X-like neutral surfaces, thin borders and pill controls, following the actual page's light, dark or dim background.
- Keep coverage and active-result counts visible in the compact collapsed row.
- Fix a route-transition race where already-replaced rows could be mistaken for the previous list.
- 33 automated tests pass, including collapse behavior, presets, field scopes and theme changes.

## 2.1.0 (local development)

- Remove the separate clipping library, save/edit controls and sixth switch.
- Prioritize direct content export; keep native X bookmarks unchanged.
- Settings now contain account notes and noise rules only.
- Preserve legacy saved posts with a recovery-only JSON/Markdown export section.
- Import note backups without restoring the removed collection feature.
- Cover 32 combinations of the five remaining switches and legacy-data preservation.

## 2.0.2 (local popup hotfix)

- Fix the native popup width collapsing into a narrow column: both `html` and `body` now have an intrinsic 380px width/min-width, independent of `vw`/`vh`.
- Keep action labels horizontal and prevent horizontal overflow inside the controls area.
- Add a regression contract for intrinsic popup sizing. Browser layout checks at 120px and 380px initial viewports both keep the document at 380×590px with all six controls present.
- Correct the earlier UI verification claim: an iframe preview did not validate Chrome's native action-popup auto-sizing. Native popup confirmation is tracked separately.

## 2.0.1 (local audit fixes)

- Mount post actions below X's native interaction row instead of beside its flex-row article.
- Preserve the saved content snapshot when editing categories, tags and notes.
- Allow repeat saves in the same dialog; add pending state and unsaved-change protection.
- Open noise rules directly, support tab deep links and keyboard navigation.
- Preview Markdown, avoid duplicate article/post exports, and default to the current author on a post detail page.
- Keep popup footer controls visible in a 590px layout; add active-feature count.
- Paginate the local library, separate empty/search states and retain per-view search terms.
- Add five regression tests; 29 automated tests pass. See `docs/USER-AUDIT-2026-10-09.md` for live-testing boundaries.

## 2.0.0

- Rename the project to X Kit.
- Add six independent accessible sliding switches, plus enable-all/disable-all.
- Add local saved posts with categories, tags, notes, search, Markdown export and JSON backup/merge import.
- Add account annotations, stored locally by handle.
- Add exports of selected loaded posts and detected loaded article text, with source URLs and explicit partial-coverage notices.
- Add literal keyword/account noise rules with allowlists, folding and one-click reveal.
- Add a version handshake between the popup and the actual content script, and a reload button.
- Preserve existing follower-display and list-filter behavior.

## 1.1.0

- Add loaded-list filtering by keyword and follower range, count sorting and per-list isolation.

## 1.0.1

- Bundle each content-script entry independently to fix shared-helper startup failures.

## 1.0.0

- Initial follower-count badges.

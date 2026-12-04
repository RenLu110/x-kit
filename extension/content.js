(() => {
  "use strict";
  const C = /* Shared pure logic; no network, DOM, or storage access. */
(() => {
  'use strict';
  const CHANNEL = 'renlu-x-followers-v1';
  const LIMIT = 4000;
  const TTL = 30 * 60 * 1000;
  const handle = value => typeof value === 'string' && /^[a-zA-Z0-9_]{1,15}$/.test(value)
    ? value.toLowerCase() : null;
  const count = value => Number.isSafeInteger(value) && value >= 0;
  const DAY = 24 * 60 * 60 * 1000;
  // Cleanup assistance only labels accounts; the user performs every unfollow by hand.
  const CLEANUP = Object.freeze({fewPosts: 10, quietDays: 21, dailyLimit: 50, burstLimit: 15, burstMinutes: 15});
  function bioLanguage(text, hint = '') {
    const plain = String(text || '').normalize('NFKC').replace(/https?:\/\/\S+|@[a-zA-Z0-9_]+/g, '');
    const han = (plain.match(/\p{Script=Han}/gu) || []).length;
    const letters = (plain.match(/\p{Letter}/gu) || []).length;
    if (!letters || letters < 4) return 'unknown';
    if (/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(plain) || /^(ja|ko)(-|$)/i.test(hint)) return 'non-zh';
    if (!han) return 'non-zh';
    const ratio = han / letters;
    if (ratio >= 0.65 || (/^zh(-|$)/i.test(hint) && ratio >= 0.4)) return 'zh';
    return ratio >= 0.2 ? 'mixed' : 'non-zh';
  }
  function sanitizeRecord(raw) {
    const name = handle(raw?.handle);
    if (!name) return null;
    const record = {handle:name};
    if (count(raw.count)) record.count = raw.count;
    if (['blue','gold','grey','none'].includes(raw.verification)) record.verification = raw.verification;
    if (typeof raw.following === 'boolean') record.following = raw.following;
    if (typeof raw.followedBy === 'boolean') record.followedBy = raw.followedBy;
    if (typeof raw.originalBio === 'string') {
      record.originalBio = raw.originalBio.slice(0, 2000);
      record.bioLanguage = ['zh','non-zh','mixed','unknown'].includes(raw.bioLanguage) ? raw.bioLanguage : bioLanguage(record.originalBio);
    }
    if (count(raw.posts)) record.posts = raw.posts;
    if (typeof raw.defaultAvatar === 'boolean') record.defaultAvatar = raw.defaultAvatar;
    return Object.keys(record).length > 1 ? record : null;
  }
  function postsCount(node) {
    return [node.legacy?.statuses_count, node.statuses_count, node.tweet_counts?.tweets, node.public_metrics?.tweet_count].find(count);
  }
  function defaultAvatar(node) {
    const flag = node.legacy?.default_profile_image ?? node.default_profile_image;
    if (typeof flag === 'boolean') return flag;
    const url = node.avatar?.image_url ?? node.legacy?.profile_image_url_https ?? node.profile_image_url;
    return typeof url === 'string' ? /\/default_profile_images\//.test(url) : undefined;
  }
  function profileFields(node) {
    const result = {};
    const type = node.verification?.verified_type ?? node.verified_type ?? node.legacy?.verified_type;
    const blue = node.is_blue_verified;
    const verified = node.verification?.verified ?? node.verified ?? node.legacy?.verified;
    if (/^(business|gold)$/i.test(type || '')) result.verification = 'gold';
    else if (/^(government|grey|gray)$/i.test(type || '')) result.verification = 'grey';
    else if (blue === true) result.verification = 'blue';
    else if (blue === false && verified === false && (!type || type === 'None')) result.verification = 'none';
    const bio = node.profile_bio?.description ?? node.legacy?.description ?? node.description;
    if (typeof bio === 'string') {
      result.originalBio = bio.slice(0, 2000);
      result.bioLanguage = bioLanguage(result.originalBio, node.profile_description_language);
    }
    const perspectives = node.relationship_perspectives || node.legacy || node;
    if (typeof perspectives.following === 'boolean') result.following = perspectives.following;
    if (typeof perspectives.followed_by === 'boolean') result.followedBy = perspectives.followed_by;
    const posts = postsCount(node);
    if (count(posts)) result.posts = posts;
    const avatar = defaultAvatar(node);
    if (typeof avatar === 'boolean') result.defaultAvatar = avatar;
    return result;
  }
  // Activity entry: b = post count at baseline, s = when that baseline was first seen,
  // p = latest count, t = latest time seen. No increase from s to t means no new posts in between.
  function activityEntry(raw) {
    if (!raw || typeof raw !== 'object' || !count(raw.b) || !count(raw.p) || !Number.isFinite(raw.s) || !Number.isFinite(raw.t) || raw.s > raw.t) return null;
    return {b: raw.b, s: raw.s, p: raw.p, t: raw.t};
  }
  function observeActivity(previous, posts, at = Date.now()) {
    const entry = activityEntry(previous);
    if (!count(posts) || !Number.isFinite(at)) return entry;
    if (!entry || posts > entry.b) return {b: posts, s: at, p: posts, t: at};
    return {...entry, p: posts, t: Math.max(entry.t, at)};
  }
  function quietDays(raw) {
    const entry = activityEntry(raw);
    return entry ? Math.floor((entry.t - entry.s) / DAY) : 0;
  }
  function cleanupInfo(user) {
    const eligible = user.following === true && user.followedBy === false && !String(user.note || '').trim();
    const reasons = [];
    if (count(user.posts) && user.posts < CLEANUP.fewPosts) reasons.push({type: 'few-posts', text: '发帖 ' + user.posts + ' 条'});
    const days = quietDays(user.activity);
    if (days >= CLEANUP.quietDays) reasons.push({type: 'quiet', text: days + ' 天没发新帖'});
    const hints = [];
    if (typeof user.originalBio === 'string' && !user.originalBio.trim()) hints.push('无简介');
    if (user.defaultAvatar === true) hints.push('默认头像');
    return {eligible, candidate: eligible && reasons.length > 0, reasons, hints, quietDays: days};
  }
  function unfollowCounts(log, at = Date.now()) {
    const times = (Array.isArray(log) ? log : []).map(item => item?.t).filter(Number.isFinite);
    return {
      day: times.filter(t => t > at - DAY && t <= at + 5000).length,
      burst: times.filter(t => t > at - CLEANUP.burstMinutes * 60000 && t <= at + 5000).length,
    };
  }
  function extract(root, {profiles = true} = {}) {
    const result = new Map();
    const seen = new WeakSet();
    const stack = [root];
    let visited = 0;
    while (stack.length && visited++ < 100000) {
      const node = stack.pop();
      if (!node || typeof node !== 'object' || seen.has(node)) continue;
      seen.add(node);
      const name = handle(node.core?.screen_name) || handle(node.legacy?.screen_name) || handle(node.screen_name);
      const value = [node.relationship_counts?.followers, node.legacy?.followers_count, node.followers_count, node.public_metrics?.followers_count].find(count);
      if (name) {
        const record = sanitizeRecord({handle:name, count:value, ...(profiles ? profileFields(node) : {})});
        if (record) result.set(name, {...record, ...result.get(name)});
      }
      for (const value of Object.values(node)) if (value && typeof value === 'object') stack.push(value);
    }
    return [...result.values()];
  }
  function format(value, mode = 'compact') {
    if (!count(value)) return '';
    if (mode === 'exact' || value < 10000) return value.toLocaleString('en-US');
    const unit = value >= 100000000 ? 100000000 : 10000;
    return (Math.floor(value / unit * 10) / 10).toLocaleString('en-US', {maximumFractionDigits: 1}) + (unit === 10000 ? '万' : '亿');
  }
  function fromHref(href, base = 'https://x.com') {
    try {
      const url = new URL(href, base);
      if (!['x.com', 'www.x.com', 'twitter.com', 'www.twitter.com'].includes(url.hostname)) return null;
      const match = url.pathname.match(/^\/([a-zA-Z0-9_]{1,15})\/?$/);
      return match ? handle(match[1]) : null;
    } catch { return null; }
  }
  function isApi(url, base) {
    try {
      const u = new URL(url, base);
      return /^(?:www\.|api\.)?(?:x\.com|twitter\.com)$/.test(u.hostname) &&
        /^\/(?:i\/api\/)?(?:graphql|1\.1|2)\//.test(u.pathname);
    } catch { return false; }
  }
  function listRoute(path) {
    const match = path.match(/^\/([a-zA-Z0-9_]{1,15})\/(following|followers|verified_followers)\/?$/);
    return match ? '/' + match[1].toLowerCase() + '/' + match[2] : null;
  }
  function bound(text) {
    const cleaned = String(text).trim().toLowerCase().replaceAll(',', '');
    if (!cleaned) return null;
    const match = cleaned.match(/^(\d+(?:\.\d+)?)\s*(万|亿|k|m)?$/);
    if (!match) return NaN;
    const value = Number(match[1]) * ({'万':10000,'亿':100000000,k:1000,m:1000000}[match[2]] || 1);
    return count(value) ? value : NaN;
  }
  function filterUsers(users, options) {
    const min = bound(options.min || '');
    const max = bound(options.max || '');
    if (Number.isNaN(min) || Number.isNaN(max)) return {error:'粉丝数请输入非负整数，也支持 1万、10k。', users:[]};
    if (min !== null && max !== null && min > max) return {error:'最低粉丝数不能大于最高粉丝数。', users:[]};
    const normalize = s => String(s || '').normalize('NFKC').toLowerCase();
    const terms = normalize(options.query).trim().split(/\s+/).filter(Boolean);
    const filtered = users.filter(user => {
      const fields = options.scope === 'identity' ? [user.name, user.handle] : options.scope === 'bio' ? [user.bio] : [user.name, user.handle, user.bio];
      const text = normalize(fields.join(' '));
      if (!terms.every(term => text.includes(term))) return false;
      // These fields come from an explicitly supplied data provider, never guessed
      // from a missing badge, translated biography, or absent relationship label.
      const verification = ['blue', 'gold', 'grey', 'none'].includes(user.verification) ? user.verification : 'unknown';
      const language = ['zh', 'non-zh', 'mixed'].includes(user.bioLanguage) ? user.bioLanguage : 'unknown';
      if (options.verification && options.verification !== 'all' && options.verification !== verification) return false;
      if (options.language && options.language !== 'all' && options.language !== language) return false;
      const relationship = options.relationship || 'all';
      if (relationship === 'following' && user.following !== true) return false;
      if (relationship === 'not-following' && user.following !== false) return false;
      if (relationship === 'follows-me' && user.followedBy !== true) return false;
      // Only an explicit false from X counts; a missing "follows you" label is not proof.
      if (relationship === 'not-follows-me' && user.followedBy !== false) return false;
      if (relationship === 'mutual' && !(user.following === true && user.followedBy === true)) return false;
      if (relationship === 'unknown' && typeof user.following === 'boolean' && typeof user.followedBy === 'boolean') return false;
      const note = normalize(user.note).trim();
      if (options.notes === 'yes' && !note) return false;
      if (options.notes === 'no' && note) return false;
      if (options.notes === 'search' && !normalize(options.noteQuery).trim().split(/\s+/).filter(Boolean).every(term => note.includes(term))) return false;
      if (options.notes === 'search' && !note) return false;
      const cleanup = options.cleanup || 'all';
      if (cleanup !== 'all') {
        const info = cleanupInfo(user);
        if (!info.candidate) return false;
        if (cleanup !== 'candidates' && !info.reasons.some(reason => reason.type === cleanup)) return false;
      }
      if (!count(user.count)) return min === null && max === null || !!options.includeUnknown;
      return (min === null || user.count >= min) && (max === null || user.count <= max);
    });
    if (options.sort === 'desc' || options.sort === 'asc') filtered.sort((a,b) => {
      if (!count(a.count)) return count(b.count) ? 1 : 0;
      if (!count(b.count)) return -1;
      return options.sort === 'desc' ? b.count-a.count : a.count-b.count;
    });
    return {error:null,users:filtered};
  }
  const api = Object.freeze({CHANNEL, LIMIT, TTL, DAY, CLEANUP, handle, count, extract, format, fromHref, isApi, listRoute, bound, filterUsers, bioLanguage, sanitizeRecord, activityEntry, observeActivity, quietDays, cleanupInfo, unfollowCounts});
  return api;
})();

  const M = createModel();
  const cache = new Map();
  let settings = { ...M.defaults };
  const noteMap = new Map();
  let timer;
  let lastAt = 0;
  const selector = "a[href]";
  const activity = createActivityStore({
    C,
    storage: chrome.storage?.local?.set ? chrome.storage.local : null,
    onChange: () => schedule(),
  });
  const listFilter = createListFilter({
    C,
    cache,
    schedule,
    noteMap,
    getProfile: (handle) => cache.get(handle),
    activity,
  });
  const postTools = createPostTools({
    M,
    getSettings: () => settings,
    noteMap,
    schedule,
  });
  function validRecord(r) {
    return (
      r &&
      C.handle(r.handle) &&
      C.sanitizeRecord(r) &&
      Number.isFinite(r.at) &&
      r.at <= Date.now() + 5000 &&
      Date.now() - r.at < C.TTL
    );
  }
  window.addEventListener("message", (event) => {
    if (
      event.source !== window ||
      event.origin !== location.origin ||
      event.data?.channel !== C.CHANNEL ||
      event.data.type !== "records" ||
      !Array.isArray(event.data.records)
    )
      return;
    for (const r of event.data.records.slice(0, 250)) {
      if (!validRecord(r)) continue;
      const name = C.handle(r.handle);
      if ((cache.get(name)?.at || 0) > r.at) continue;
      const previous = cache.get(name);
      cache.delete(name);
      cache.set(name, {
        ...(previous && Date.now() - previous.at < C.TTL ? previous : {}),
        ...C.sanitizeRecord(r),
        at: r.at,
      });
      lastAt = Math.max(lastAt, r.at);
    }
    while (cache.size > C.LIMIT) cache.delete(cache.keys().next().value);
    schedule();
  });
  // The MAIN script may already have received early responses. Ask for its bounded buffer.
  window.postMessage({ channel: C.CHANNEL, type: "ready" }, location.origin);
  function labelFor(anchor) {
    const name = C.fromHref(anchor.getAttribute("href"), location.href);
    if (
      !name ||
      anchor.closest(
        '.xkit-ui,.xfb-filter, [data-testid="tweetText"], [contenteditable="true"], nav, header',
      )
    )
      return null;
    const spans = [...anchor.querySelectorAll("span")];
    const label = spans.find(
      (span) =>
        !span.classList.contains("xfb-badge") &&
        span.children.length === 0 &&
        span.textContent.trim().toLowerCase() === "@" + name,
    );
    return label ? { name, label } : null;
  }
  function render() {
    timer = null;
    const now = Date.now();
    for (const [key, r] of cache) if (now - r.at >= C.TTL) cache.delete(key);
    if (document.documentElement)
      document.documentElement.dataset.xkitVersion = M.version;
    listFilter.update(settings.filterEnabled);
    postTools.update();
    for (const badge of document.querySelectorAll(".xfb-badge")) {
      const anchor = badge.closest("a");
      const target = anchor && labelFor(anchor);
      if (
        !settings.enabled ||
        !target ||
        target.name !== badge.dataset.xfbHandle ||
        !C.count(cache.get(target.name)?.count)
      )
        badge.remove();
    }
    if (!settings.enabled) return;
    for (const anchor of document.querySelectorAll(selector)) {
      const target = labelFor(anchor);
      if (!target) continue;
      const record = cache.get(target.name);
      if (!record || !C.count(record.count)) continue;
      let badge = anchor.querySelector(".xfb-badge");
      if (!badge) {
        badge = document.createElement("span");
        badge.className = "xfb-badge";
        badge.dataset.xfbHandle = target.name;
        target.label.after(badge);
      }
      const text = "粉丝 " + C.format(record.count, settings.format);
      const title =
        "@" +
        target.name +
        " · " +
        C.format(record.count, "exact") +
        " 位粉丝\n来自本页 X 响应 · " +
        new Date(record.at).toLocaleTimeString("zh-CN");
      if (badge.textContent !== text) badge.textContent = text;
      if (badge.title !== title) badge.title = title;
    }
  }
  function schedule() {
    if (!timer) timer = setTimeout(render, 120);
  }
  const ownUi = ".xkit-ui,.xfb-filter,.xfb-badge,.xfb-cleanup-tag";
  const observer = new MutationObserver((changes) => {
    if (
      changes.some((m) => {
        if (m.target.nodeType === 1 && m.target.closest(ownUi)) return false;
        if (m.target.parentElement?.closest(ownUi)) return false;
        if (
          m.type === "childList" &&
          [...m.addedNodes, ...m.removedNodes].every(
            (n) =>
              n.nodeType === 1 &&
              (n.classList.contains("xfb-badge") ||
                n.classList.contains("xfb-cleanup-tag")),
          )
        )
          return false;
        return true;
      })
    )
      schedule();
  });
  observer.observe(document, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ["href", "aria-selected", "aria-labelledby"],
  });
  function hookConfig() {
    window.postMessage(
      {
        channel: C.CHANNEL,
        type: "config",
        enabled: settings.enabled || settings.filterEnabled,
        profiles: settings.filterEnabled,
      },
      location.origin,
    );
  }
  chrome.storage.local
    .get(null)
    .then((value) => {
      settings = M.prefs(value);
      for (const [key, item] of Object.entries(value || {})) {
        if (key.startsWith("note:")) noteMap.set(key.slice(5), item);
      }
      hookConfig();
      schedule();
    })
    .catch(() => schedule());
  activity.load();
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    for (const [key, change] of Object.entries(changes)) {
      if (key === activity.KEY) {
        activity.external(change.newValue);
        continue;
      }
      if (Object.hasOwn(M.defaults, key))
        settings = M.prefs({
          ...settings,
          [key]: change.newValue ?? M.defaults[key],
        });
      if (key.startsWith("note:"))
        change.newValue
          ? noteMap.set(key.slice(5), change.newValue)
          : noteMap.delete(key.slice(5));
    }
    hookConfig();
    schedule();
  });
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (message?.type === "xfb-status") {
      respond({
        version: M.version,
        users: cache.size,
        badges: document.querySelectorAll(".xfb-badge").length,
        lastAt,
        enabled: settings.enabled,
      });
    }
  });
  // Expire stale labels even on an otherwise idle page.
  setInterval(schedule, 60000);
  schedule();
  function createListFilter({
  C,
  cache,
  schedule,
  noteMap = new Map(),
  getProfile = null,
  activity = null,
}) {
  const members = new Map();
  let marks = null,
    clearArmed = false;
  let route = null,
    panel = null,
    primary = null,
    lastSection = null;
  let lastSectionSignature = "";
  let departedSection = null,
    departedSignature = "",
    signature = "",
    limit = 50,
    capped = false;
  let expanded = false,
    customRange = false,
    themeObserver = null;
  let options = {
    query: "",
    scope: "all",
    min: "",
    max: "",
    sort: "original",
    includeUnknown: false,
    verification: "all",
    language: "all",
    relationship: "all",
    notes: "all",
    noteQuery: "",
    cleanup: "all",
  };
  const UI = `
    <details class="xfb-disclosure"><summary>
      <span class="xfb-summary-main"><svg class="xfb-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4"/></svg><strong>筛选账号</strong><span class="xfb-filter-summary"></span></span>
      <span class="xfb-summary-action"><span class="xfb-toggle-label">展开</span><svg class="xfb-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg></span>
    </summary>
      <div class="xfb-filter-body">
        <label class="xfb-search"><svg class="xfb-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/></svg><input class="xfb-query" aria-label="关键词" name="xkit-keyword" type="search" autocomplete="off" placeholder="搜索昵称、账号或简介…" maxlength="120"></label>
        <div class="xfb-select-grid">
          <label>认证状态<select class="xfb-verification"><option value="all">不限</option><option value="blue">蓝 V</option><option value="gold">金 V</option><option value="grey">灰 V</option><option value="none">未认证</option><option value="unknown">暂无法判断</option></select></label>
          <label>简介语言<select class="xfb-language"><option value="all">不限</option><option value="zh">中文为主</option><option value="non-zh">非中文为主</option><option value="mixed">中外文混合</option><option value="unknown">暂无法判断</option></select></label>
          <label>粉丝数量<select class="xfb-range-select"><option value="all">不限</option><option value="under1k">1 千以下</option><option value="1k-10k">1 千至不足 1 万</option><option value="10k-100k">1 万至不足 10 万</option><option value="100k">10 万以上</option><option value="custom">自定义范围</option></select></label>
          <label>关注关系<select class="xfb-relationship"><option value="all">不限</option><option value="following">我已关注</option><option value="not-following">我未关注</option><option value="follows-me">关注了我</option><option value="not-follows-me">没关注我</option><option value="mutual">互相关注</option><option value="unknown">信息不完整</option></select></label>
          <label>我的备注<select class="xfb-notes"><option value="all">不限</option><option value="yes">有备注</option><option value="no">无备注</option><option value="search">搜索备注内容</option></select></label>
          <label>关键词范围<select class="xfb-scope"><option value="all">昵称、账号及简介</option><option value="identity">昵称 / 账号</option><option value="bio">仅简介</option></select></label>
          <label>取关候选<select class="xfb-cleanup"><option value="all">不限</option><option value="candidates">全部候选</option><option value="few-posts">发帖很少</option><option value="quiet">长时间没发新帖</option></select></label>
        </div>
        <div class="xfb-cleanup-status" hidden>
          <p class="xfb-cleanup-warning" role="alert" hidden></p>
          <p class="xfb-cleanup-text"></p>
          <button class="xfb-cleanup-clear" type="button">清空活跃度记录</button>
        </div>
        <label class="xfb-note-search" hidden>备注关键词<input class="xfb-note-query" type="text" autocomplete="off" maxlength="120" placeholder="例如：值得长期阅读…"></label>
        <p class="xfb-source-status" hidden>认证、简介语言和关注关系暂未接入授权数据源。</p>
        <fieldset class="xfb-range"><legend class="xfb-sr-only">自定义粉丝数量</legend><div class="xfb-custom-range" hidden>
          <label>最低粉丝数<input class="xfb-min" name="xkit-min" type="text" autocomplete="off" inputmode="decimal" placeholder="例如 1万" maxlength="20" aria-describedby="xfb-range-error"></label><span class="xfb-range-dash" aria-hidden="true">—</span><label>最高粉丝数<input class="xfb-max" name="xkit-max" type="text" autocomplete="off" inputmode="decimal" placeholder="不限" maxlength="20" aria-describedby="xfb-range-error"></label>
        </div><label class="xfb-unknown-label" hidden><input class="xfb-unknown" type="checkbox" name="xkit-unknown">保留粉丝数未知的账号</label><p class="xfb-range-error" id="xfb-range-error" hidden></p></fieldset>
        <div class="xfb-filter-actions">
          <label class="xfb-sort-label">排序<select class="xfb-sort" name="xkit-sort"><option value="original">浏览顺序</option><option value="desc">粉丝从多到少</option><option value="asc">粉丝从少到多</option></select></label>
          <button class="xfb-reset" type="button">重置</button>
        </div>
        <p class="xfb-filter-help">仅筛选已浏览账号，多个条件需同时满足。语言按简介原文估计，信息不足时归为未知。</p>
        <div class="xfb-results-heading"><strong>筛选结果</strong><span class="xfb-filter-status" role="status" aria-live="polite"></span></div>
        <div class="xfb-filter-results" aria-label="筛选结果"></div>
        <button class="xfb-more" type="button" hidden>再显示 50 个结果</button>
      </div>
    </details>`;
  function cleanText(element) {
    if (!element) return "";
    const clone = element.cloneNode(true);
    clone
      .querySelectorAll(
        '.xfb-badge, .xfb-cleanup-tag, button, script, style, [hidden], [aria-hidden="true"]',
      )
      .forEach((e) => e.remove());
    clone.querySelectorAll("[style]").forEach((e) => {
      if (e.style.display === "none") e.remove();
    });
    clone.querySelectorAll("img[alt]").forEach((e) => e.replaceWith(e.alt));
    return clone.textContent.trim();
  }
  function readCell(cell) {
    const links = [...cell.querySelectorAll("a[href]")];
    const account = links.find((link) => {
      const name = C.fromHref(link.getAttribute("href"), location.href);
      return (
        name &&
        [...link.querySelectorAll("span")].some(
          (span) =>
            !span.children.length &&
            span.textContent.trim().toLowerCase() === "@" + name,
        )
      );
    });
    if (!account) return null;
    const handle = C.fromHref(account.getAttribute("href"), location.href);
    const nameLink = links.find(
      (link) =>
        link !== account &&
        C.fromHref(link.getAttribute("href"), location.href) === handle &&
        link.textContent.trim() &&
        !link.textContent.trim().startsWith("@"),
    );
    // X UserCell has an avatar column and a content column: header, then biography.
    const column = cell.firstElementChild?.lastElementChild;
    const bio =
      column && column.contains(account)
        ? [...column.children].slice(1).map(cleanText).filter(Boolean).join(" ")
        : "";
    const following = cell.querySelector('button[data-testid$="-unfollow"]')
      ? true
      : cell.querySelector('button[data-testid$="-follow"]')
        ? false
        : undefined;
    return {
      handle,
      name: (cleanText(nameLink) || handle).slice(0, 200),
      bio: bio.slice(0, 2000),
      ...(typeof following === "boolean" ? { following } : {}),
      ...(cell.querySelector('[data-testid="userFollowIndicator"]')
        ? { followedBy: true }
        : {}),
    };
  }
  function sectionSignature(section) {
    return section
      ? (section.getAttribute("aria-labelledby") || "") +
          "|" +
          [...section.querySelectorAll('[data-testid="UserCell"]')]
            .map(
              (cell) =>
                cell.querySelector("a[href]")?.getAttribute("href") || "",
            )
            .join("|")
      : "";
  }
  function resetRoute(next) {
    departedSection = lastSection;
    departedSignature = lastSectionSignature;
    route = next;
    members.clear();
    capped = false;
    signature = "";
    limit = 50;
    expanded = false;
    customRange = false;
    options = {
      query: "",
      scope: "all",
      min: "",
      max: "",
      sort: "original",
      includeUnknown: false,
      verification: "all",
      language: "all",
      relationship: "all",
      notes: "all",
      noteQuery: "",
      cleanup: "all",
    };
    marks = null;
    clearArmed = false;
    clearMarks();
    panel?.remove();
    panel = null;
    primary = null;
    lastSection = null;
    lastSectionSignature = "";
  }
  function syncTheme() {
    if (!panel) return;
    let channels = null;
    for (const element of [primary, document.body, document.documentElement]) {
      if (!element) continue;
      const color = getComputedStyle(element).backgroundColor;
      const parts = color.match(/[\d.]+/g)?.map(Number);
      if (parts?.length >= 3 && !(parts.length === 4 && parts[3] === 0)) {
        channels = parts;
        break;
      }
    }
    const dark = channels
      ? channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722 < 128
      : !!window.matchMedia?.("(prefers-color-scheme: dark)").matches;
    const theme = !dark
      ? "light"
      : channels && channels[2] > channels[0] + 5
        ? "dim"
        : "dark";
    if (panel.dataset.theme !== theme) panel.dataset.theme = theme;
  }
  function syncControls(error = C.filterUsers([], options).error) {
    if (!panel) return;
    const min = C.bound(options.min),
      max = C.bound(options.max);
    const preset = customRange
      ? "custom"
      : min === 10000 && max === 99999
        ? "10k-100k"
        : min === 100000 && max === null
          ? "100k"
          : min === 1000 && max === 9999
            ? "1k-10k"
            : min === null && max === 999
              ? "under1k"
              : min === null && max === null
                ? "all"
                : "custom";
    panel.querySelector(".xfb-range-select").value = preset;
    for (const key of [
      "scope",
      "verification",
      "language",
      "relationship",
      "notes",
      "cleanup",
    ])
      panel.querySelector(".xfb-" + key).value = options[key];
    panel.querySelector(".xfb-note-search").hidden = options.notes !== "search";
    for (const key of ["verification", "language", "relationship"]) {
      const control = panel.querySelector(".xfb-" + key);
      control.disabled = !getProfile;
      control.title = getProfile ? "" : "尚未接入授权数据源";
    }
    panel.querySelector(".xfb-source-status").hidden = !!getProfile;
    panel.querySelector(".xfb-custom-range").hidden = preset !== "custom";
    panel.querySelector(".xfb-unknown-label").hidden =
      !options.min.trim() && !options.max.trim();
    panel.querySelector(".xfb-query").placeholder =
      options.scope === "bio"
        ? "搜索简介中的关键词…"
        : options.scope === "identity"
          ? "搜索昵称或 @账号…"
          : "搜索昵称、账号或简介…";
    const errorNode = panel.querySelector(".xfb-range-error");
    errorNode.textContent = error || "";
    errorNode.hidden = !error;
    panel
      .querySelectorAll(".xfb-min,.xfb-max")
      .forEach((input) => input.setAttribute("aria-invalid", String(!!error)));
    panel.querySelector(".xfb-toggle-label").textContent = expanded
      ? "收起"
      : "展开";
  }
  function mount(section) {
    if (panel?.isConnected) return;
    panel = document.createElement("aside");
    panel.className = "xfb-filter";
    panel.setAttribute("aria-label", "关注列表筛选");
    panel.innerHTML = UI;
    const disclosure = panel.querySelector(".xfb-disclosure");
    disclosure.open = expanded;
    disclosure.addEventListener("toggle", () => {
      if (
        !disclosure.isConnected ||
        panel?.querySelector(".xfb-disclosure") !== disclosure
      )
        return;
      expanded = disclosure.open;
      syncControls();
    });
    panel.querySelector(".xfb-query").value = options.query;
    panel.querySelector(".xfb-min").value = options.min;
    panel.querySelector(".xfb-max").value = options.max;
    panel.querySelector(".xfb-sort").value = options.sort;
    panel.querySelector(".xfb-unknown").checked = options.includeUnknown;
    panel.querySelector(".xfb-note-query").value = options.noteQuery;
    syncControls();
    const change = (event) => {
      if (event?.target?.matches(".xfb-min,.xfb-max")) customRange = true;
      options = {
        query: panel.querySelector(".xfb-query").value,
        scope: panel.querySelector(".xfb-scope").value,
        min: panel.querySelector(".xfb-min").value,
        max: panel.querySelector(".xfb-max").value,
        sort: panel.querySelector(".xfb-sort").value,
        includeUnknown: panel.querySelector(".xfb-unknown").checked,
        verification: panel.querySelector(".xfb-verification").value,
        language: panel.querySelector(".xfb-language").value,
        relationship: panel.querySelector(".xfb-relationship").value,
        notes: panel.querySelector(".xfb-notes").value,
        noteQuery: panel.querySelector(".xfb-note-query").value,
        cleanup: panel.querySelector(".xfb-cleanup").value,
      };
      limit = 50;
      draw();
    };
    const handleChange = (event) => {
      if (event.target.matches(".xfb-range-select")) {
        const preset = event.target.value;
        customRange = preset === "custom";
        if (!customRange) {
          const ranges = {
            all: ["", ""],
            under1k: ["", "999"],
            "1k-10k": ["1000", "9999"],
            "10k-100k": ["10000", "99999"],
            "100k": ["100000", ""],
          };
          [
            panel.querySelector(".xfb-min").value,
            panel.querySelector(".xfb-max").value,
          ] = ranges[preset] || ranges.all;
        }
      }
      change(event);
    };
    panel.addEventListener("input", handleChange);
    panel.addEventListener("change", handleChange);
    panel.querySelector(".xfb-reset").addEventListener("click", () => {
      panel.querySelectorAll("input").forEach((input) => {
        if (input.type === "checkbox") input.checked = false;
        else input.value = "";
      });
      panel.querySelector(".xfb-sort").value = "original";
      for (const key of [
        "scope",
        "verification",
        "language",
        "relationship",
        "notes",
        "cleanup",
      ])
        panel.querySelector(".xfb-" + key).value = "all";
      customRange = false;
      change();
    });
    panel.querySelector(".xfb-cleanup-clear").addEventListener("click", () => {
      if (!activity) return;
      if (!clearArmed) {
        clearArmed = true;
        signature = "";
        draw();
        return;
      }
      clearArmed = false;
      activity.clear();
      signature = "";
      draw();
    });
    panel.querySelector(".xfb-more").addEventListener("click", () => {
      limit += 50;
      draw();
    });
    section.before(panel);
    if (!themeObserver) {
      themeObserver = new MutationObserver(() => {
        syncTheme();
      });
      for (const element of [document.documentElement, document.body])
        if (element)
          themeObserver.observe(element, {
            attributes: true,
            attributeFilter: ["class", "style"],
          });
    }
    syncTheme();
    syncControls();
    signature = "";
  }
  function draw() {
    if (!panel) return;
    const now = Date.now();
    const users = [...members.values()].map((user) => {
      const profile = getProfile?.(user.handle) || {};
      const merged = {
        ...profile,
        ...user,
        bio:
          typeof profile.originalBio === "string"
            ? profile.originalBio
            : user.bio,
        count: cache.get(user.handle)?.count,
        note: noteMap.get(user.handle)?.text || "",
      };
      // Snapshot post counts only for accounts the viewer follows.
      if (activity && merged.following === true && C.count(merged.posts))
        activity.observe(user.handle, merged.posts, now);
      merged.activity = activity?.get(user.handle) || null;
      return merged;
    });
    const result = C.filterUsers(users, options);
    syncControls(result.error);
    const cleanupActive = options.cleanup !== "all";
    marks = cleanupActive
      ? new Map(
          result.users.map((user) => {
            const info = C.cleanupInfo(user);
            return [
              user.handle,
              ["取关候选", ...info.reasons.map((r) => r.text), ...info.hints].join(
                " · ",
              ),
            ];
          }),
        )
      : null;
    markRows();
    const counts = activity?.counts(now) || { day: 0, burst: 0 };
    const stats = activity?.stats() || { accounts: 0, started: null };
    const unknown = users.filter((user) => !C.count(user.count)).length;
    const visible = result.users.slice(0, limit);
    const nextSignature = JSON.stringify([
      result.error,
      options,
      users.length,
      unknown,
      result.users.length,
      visible,
      limit,
      capped,
      counts,
      stats,
      clearArmed,
      Math.floor(now / C.DAY),
    ]);
    if (nextSignature === signature) return;
    signature = nextSignature;
    drawCleanupStatus(counts, stats, now);
    const active =
      !!options.query.trim() ||
      !!options.min.trim() ||
      !!options.max.trim() ||
      ["verification", "language", "relationship", "notes", "cleanup"].some(
        (key) => options[key] !== "all",
      ) ||
      options.sort !== "original";
    panel.dataset.active = String(active);
    const selected = [
      "verification",
      "language",
      "relationship",
      "notes",
      "cleanup",
    ]
      .filter((key) => options[key] !== "all")
      .map(
        (key) =>
          panel.querySelector(".xfb-" + key).selectedOptions[0].textContent,
      );
    if (options.min || options.max)
      selected.push(
        panel.querySelector(".xfb-range-select").selectedOptions[0].textContent,
      );
    if (options.query.trim()) selected.push(options.query.trim());
    const summary = panel.querySelector(".xfb-filter-summary");
    summary.textContent =
      (result.error
        ? "条件有误"
        : active
          ? `${result.users.length} 个匹配` +
            (selected.length ? " · " + selected.join(" · ") : "")
          : `${members.size} 个已浏览`) +
      (counts.day
        ? ` · 24 小时内取关 ${counts.day}/${C.CLEANUP.dailyLimit}`
        : "");
    summary.title = summary.textContent;
    const status = panel.querySelector(".xfb-filter-status");
    status.textContent =
      result.error ||
      `匹配 ${result.users.length} · 已浏览 ${members.size}` +
        (unknown ? ` · 粉丝数未知 ${unknown}` : "") +
        (capped ? " · 已达 4,000 个上限" : "");
    status.classList.toggle("xfb-filter-error", !!result.error);
    const area = panel.querySelector(".xfb-filter-results");
    const fragment = document.createDocumentFragment();
    for (const user of visible) {
      const card = document.createElement("div");
      card.className = "xfb-result";
      const line = document.createElement("div");
      line.className = "xfb-result-line";
      const link = document.createElement("a");
      link.href = "https://x.com/" + user.handle;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = user.name;
      link.title = "打开 @" + user.handle + " 的主页（新标签页）";
      const number = document.createElement("span");
      number.className = "xfb-result-count";
      number.textContent = C.count(user.count)
        ? "粉丝 " + C.format(user.count)
        : "粉丝数未知";
      number.title = C.count(user.count)
        ? C.format(user.count, "exact") + " 位粉丝"
        : "页面尚未返回粉丝数";
      line.append(link, number);
      const handle = document.createElement("div");
      handle.className = "xfb-result-handle";
      handle.textContent = "@" + user.handle;
      const bio = document.createElement("p");
      bio.textContent = user.bio || "未显示简介";
      card.append(line, handle, bio);
      const metadata = [
        { blue: "蓝 V", gold: "金 V", grey: "灰 V", none: "未认证" }[
          user.verification
        ],
        { zh: "中文简介", "non-zh": "非中文简介", mixed: "混合语言简介" }[
          user.bioLanguage
        ],
        user.following === true && user.followedBy === true
          ? "互相关注"
          : user.following === true && user.followedBy === false
            ? "我已关注 · 没关注我"
            : user.following === true
            ? "我已关注"
            : user.followedBy === true
              ? "关注了我"
              : user.following === false
                ? "我未关注"
                : "",
      ].filter(Boolean);
      if (metadata.length) {
        const meta = document.createElement("div");
        meta.className = "xfb-result-meta";
        meta.textContent = metadata.join(" · ");
        meta.title = "认证与关系来自已加载数据；简介语言为估计值。";
        handle.after(meta);
      }
      if (cleanupActive && marks?.has(user.handle)) {
        const reason = document.createElement("div");
        reason.className = "xfb-result-cleanup";
        reason.textContent = marks.get(user.handle);
        reason.title = "请在原列表里自己点「正在关注」取关，插件不会代点。";
        card.append(reason);
      }
      if (user.note) {
        const note = document.createElement("p");
        note.className = "xfb-result-note";
        note.textContent = "备注 · " + user.note;
        card.append(note);
      }
      fragment.append(card);
    }
    if (!visible.length) {
      const empty = document.createElement("p");
      empty.className = "xfb-filter-empty";
      empty.textContent = result.error
        ? "请调整筛选条件。"
        : members.size && cleanupActive
          ? "已浏览账号里暂时没有候选。候选要同时满足：我关注、对方没回关、没写备注，并且发帖很少或很久没发新帖。"
          : members.size
          ? "当前收录范围内没有匹配账号。可放宽条件，或向下浏览原列表。"
          : "等待原列表显示账号。";
      fragment.append(empty);
    }
    area.replaceChildren(fragment);
    const more = panel.querySelector(".xfb-more");
    more.hidden = result.users.length <= limit;
    more.textContent = `再显示 50 个结果（当前 ${visible.length} / ${result.users.length}）`;
  }
  function dateLabel(time) {
    const date = new Date(time);
    return date.getMonth() + 1 + " 月 " + date.getDate() + " 日";
  }
  function drawCleanupStatus(counts, stats, now) {
    const box = panel.querySelector(".xfb-cleanup-status");
    const limitCount = C.CLEANUP.dailyLimit;
    box.hidden = !activity || (options.cleanup === "all" && !counts.day);
    if (box.hidden) return;
    const lines = [
      `候选＝我关注、对方没回关、没写备注，并且发帖少于 ${C.CLEANUP.fewPosts} 条或连续 ${C.CLEANUP.quietDays} 天没发新帖。`,
    ];
    if (stats.accounts && Number.isFinite(stats.started)) {
      const ready = stats.started + C.CLEANUP.quietDays * C.DAY;
      lines.push(
        `活跃度记录：${stats.accounts} 个账号，从 ${dateLabel(stats.started)}开始。` +
          (now < ready
            ? `满 ${C.CLEANUP.quietDays} 天（${dateLabel(ready)}）后把关注列表从头滚一遍，才能看出谁没发新帖。`
            : "每次从头滚一遍关注列表，记录就会更新。"),
      );
    } else
      lines.push(
        "活跃度记录还是空的。把关注列表从头滚到尾一遍，就会开始记录每个人的发帖数（只存在本机）。",
      );
    lines.push(
      `24 小时内已取关 ${counts.day} / ${limitCount}。取关请自己点原列表里的「正在关注」按钮，插件不会代点。`,
    );
    box.querySelector(".xfb-cleanup-text").textContent = lines.join("\n");
    const warning = box.querySelector(".xfb-cleanup-warning");
    warning.textContent =
      counts.day >= limitCount
        ? `24 小时内已经取关 ${counts.day} 个，到上限了，今天先停。`
        : counts.burst >= C.CLEANUP.burstLimit
          ? `${C.CLEANUP.burstMinutes} 分钟内取关了 ${counts.burst} 个，先歇一会儿再继续。`
          : counts.day >= limitCount - 10
            ? `快到 ${limitCount} 个了，放慢节奏。`
            : "";
    warning.hidden = !warning.textContent;
    const clear = box.querySelector(".xfb-cleanup-clear");
    clear.hidden = !stats.accounts && !clearArmed;
    clear.textContent = clearArmed
      ? "再点一次确认清空"
      : "清空活跃度记录";
  }
  function clearMarks() {
    for (const tag of document.querySelectorAll(".xfb-cleanup-tag"))
      tag.remove();
    for (const cell of document.querySelectorAll(
      ".xfb-cleanup-hit,.xfb-cleanup-dim",
    ))
      cell.classList.remove("xfb-cleanup-hit", "xfb-cleanup-dim");
  }
  // Highlight matching rows in X's own list so the user can unfollow them by hand.
  function markRows() {
    if (!marks || !lastSection?.isConnected) {
      if (document.querySelector(".xfb-cleanup-tag,.xfb-cleanup-hit,.xfb-cleanup-dim"))
        clearMarks();
      return;
    }
    for (const cell of lastSection.querySelectorAll('[data-testid="UserCell"]')) {
      const user = readCell(cell);
      const label = user && marks.get(user.handle);
      let tag = cell.querySelector(".xfb-cleanup-tag");
      cell.classList.toggle("xfb-cleanup-hit", !!label);
      cell.classList.toggle("xfb-cleanup-dim", !!user && !label);
      if (!label) {
        tag?.remove();
        continue;
      }
      if (!tag) {
        tag = document.createElement("span");
        tag.className = "xfb-cleanup-tag";
        const column = cell.firstElementChild?.lastElementChild || cell;
        column.append(tag);
      }
      if (tag.textContent !== label) tag.textContent = label;
    }
  }
  function update(enabled = true) {
    if (!enabled) {
      if (route || panel) resetRoute(null);
      return;
    }
    const next = C.listRoute(location.pathname);
    if (next !== route) resetRoute(next);
    if (!route) return;
    primary = document.querySelector('[data-testid="primaryColumn"]');
    if (!primary) return;
    const tab = primary.querySelector('[role="tab"][aria-selected="true"]');
    if (
      !tab ||
      C.listRoute(
        new URL(tab.getAttribute("href") || "", location.href).pathname,
      ) !== route
    )
      return;
    const section = [
      ...primary.querySelectorAll('section[role="region"]'),
    ].find((s) => s.querySelector('[data-testid="UserCell"]'));
    if (!section) {
      draw();
      return;
    }
    // During client-side navigation, old rows can briefly survive under the new URL.
    if (
      section === departedSection &&
      sectionSignature(section) === departedSignature
    )
      return;
    departedSection = null;
    lastSection = section;
    lastSectionSignature = sectionSignature(section);
    mount(section);
    syncTheme();
    for (const cell of section.querySelectorAll('[data-testid="UserCell"]')) {
      const user = readCell(cell);
      if (!user) continue;
      if (!members.has(user.handle) && members.size >= C.LIMIT) {
        capped = true;
        continue;
      }
      // The user's own click turned "Following" back into "Follow": count it for pacing.
      if (
        activity &&
        members.get(user.handle)?.following === true &&
        user.following === false
      )
        activity.recordUnfollow(user.handle);
      members.set(user.handle, user);
    }
    draw();
    markRows();
  }
  window.addEventListener("popstate", schedule);
  setInterval(() => {
    if (C.listRoute(location.pathname) !== route) schedule();
  }, 1000);
  return { update };
}

  // Local-only activity snapshots for accounts the viewer follows. Stores handle, post count
// and dates; nothing else from the profile. Also keeps a rolling log of unfollows the
// user performed by hand, so the panel can suggest a slower pace.
function createActivityStore({ C, storage = null, onChange = () => {} }) {
  const KEY = "cleanup:v1";
  const MAX_ACCOUNTS = 8000;
  const KEEP_ACCOUNT_DAYS = 365;
  const KEEP_LOG_DAYS = 7;
  const HOUR = 60 * 60 * 1000;
  let state = empty();
  let dirty = false,
    timer = null,
    version = 0;
  function empty() {
    return { started: null, accounts: {}, unfollows: [] };
  }
  function normalize(raw) {
    const out = empty();
    if (!raw || typeof raw !== "object") return out;
    if (Number.isFinite(raw.started)) out.started = raw.started;
    if (raw.accounts && typeof raw.accounts === "object")
      for (const [key, value] of Object.entries(raw.accounts)) {
        const name = C.handle(key);
        const entry = C.activityEntry(value);
        if (name && entry) out.accounts[name] = entry;
      }
    if (Array.isArray(raw.unfollows))
      out.unfollows = raw.unfollows
        .filter((item) => C.handle(item?.h) && Number.isFinite(item?.t))
        .map((item) => ({ h: C.handle(item.h), t: item.t }));
    return out;
  }
  function merge(a, b) {
    const accounts = { ...a.accounts };
    for (const [name, entry] of Object.entries(b.accounts))
      if (!accounts[name] || accounts[name].t < entry.t) accounts[name] = entry;
    const seen = new Set();
    const unfollows = [];
    for (const item of [...a.unfollows, ...b.unfollows]) {
      const key = item.h + ":" + item.t;
      if (seen.has(key)) continue;
      seen.add(key);
      unfollows.push(item);
    }
    const starts = [a.started, b.started].filter(Number.isFinite);
    return {
      started: starts.length ? Math.min(...starts) : null,
      accounts,
      unfollows,
    };
  }
  function prune(value, at = Date.now()) {
    const unfollows = value.unfollows
      .filter((item) => item.t > at - KEEP_LOG_DAYS * C.DAY)
      .sort((x, y) => x.t - y.t)
      .slice(-2000);
    let entries = Object.entries(value.accounts).filter(
      ([, entry]) => entry.t > at - KEEP_ACCOUNT_DAYS * C.DAY,
    );
    if (entries.length > MAX_ACCOUNTS)
      entries = entries.sort((x, y) => y[1].t - x[1].t).slice(0, MAX_ACCOUNTS);
    return {
      started: entries.length ? value.started : null,
      accounts: Object.fromEntries(entries),
      unfollows,
    };
  }
  function changed() {
    version++;
    dirty = true;
    if (!timer) timer = setTimeout(flush, 1500);
    onChange();
  }
  function flush() {
    timer = null;
    if (!dirty || !storage) return;
    dirty = false;
    Promise.resolve()
      .then(() => storage.get(KEY))
      .then((stored) => {
        const current = normalize(
          stored && typeof stored === "object" ? stored[KEY] : null,
        );
        state = prune(merge(current, state));
        return storage.set({ [KEY]: state });
      })
      .catch(() => {
        /* Keep the in-memory copy; the next change retries. */
      });
  }
  function load() {
    if (!storage) return Promise.resolve();
    return Promise.resolve()
      .then(() => storage.get(KEY))
      .then((stored) => {
        state = prune(
          merge(
            normalize(stored && typeof stored === "object" ? stored[KEY] : null),
            state,
          ),
        );
        version++;
        onChange();
      })
      .catch(() => {});
  }
  // Another tab wrote or cleared the record.
  function external(value) {
    state =
      value === undefined ? empty() : prune(merge(normalize(value), state));
    version++;
    onChange();
  }
  function observe(handle, posts, at = Date.now()) {
    const name = C.handle(handle);
    if (!name || !C.count(posts)) return;
    const previous = state.accounts[name];
    const next = C.observeActivity(previous, posts, at);
    if (
      previous &&
      previous.b === next.b &&
      previous.s === next.s &&
      previous.p === next.p &&
      next.t - previous.t < HOUR
    )
      return;
    state.accounts[name] = next;
    if (!Number.isFinite(state.started)) state.started = at;
    changed();
  }
  function recordUnfollow(handle, at = Date.now()) {
    const name = C.handle(handle);
    if (!name) return;
    state.unfollows.push({ h: name, t: at });
    changed();
  }
  function clear() {
    state = empty();
    dirty = false;
    version++;
    onChange();
    if (storage)
      Promise.resolve()
        .then(() => storage.remove(KEY))
        .catch(() => {});
  }
  return {
    KEY,
    load,
    external,
    observe,
    recordUnfollow,
    clear,
    get: (handle) => state.accounts[C.handle(handle)] || null,
    counts: (at = Date.now()) => C.unfollowCounts(state.unfollows, at),
    stats: () => ({
      accounts: Object.keys(state.accounts).length,
      started: state.started,
    }),
    version: () => version,
  };
}

  function createModel() {
  const version = "2.4.0";
  const defaults = {
    enabled: true,
    filterEnabled: true,
    notesEnabled: true,
    exportEnabled: true,
    noiseEnabled: true,
    format: "compact",
    noiseKeywords: "",
    noiseAccounts: "",
    noiseAllow: "",
  };
  const features = [
    ["exportEnabled", "内容导出", "好内容直接带来源导出，不再重复收藏"],
    ["enabled", "粉丝数显示", "在账号旁显示粉丝数"],
    ["filterEnabled", "关注列表筛选", "关键词、粉丝区间和排序"],
    ["notesEnabled", "账号备注", "记住是谁，以及为什么关注"],
    ["noiseEnabled", "信息流降噪", "按关键词和账号折叠，可随时展开"],
  ];
  const text = (value, max = 2000) =>
    typeof value === "string" ? value.slice(0, max) : "";
  const handle = (value) =>
    typeof value === "string" && /^[\w]{1,15}$/.test(value)
      ? value.toLowerCase()
      : null;
  function prefs(raw = {}) {
    raw = raw || {};
    const result = { ...defaults };
    for (const [key, value] of Object.entries(defaults))
      if (typeof raw[key] === typeof value)
        result[key] =
          typeof value === "string" ? raw[key].slice(0, 6000) : raw[key];
    result.format = result.format === "exact" ? "exact" : "compact";
    return result;
  }
  function postUrl(input) {
    try {
      const u = new URL(input);
      if (
        u.protocol !== "https:" ||
        !["x.com", "twitter.com", "www.x.com", "www.twitter.com"].includes(
          u.hostname,
        )
      )
        return null;
      const m =
        u.pathname.match(/^\/([\w]{1,15})\/status\/(\d+)\/?$/) ||
        u.pathname.match(/^\/i\/article\/(\d+)\/?$/);
      if (!m) return null;
      const id = m.length === 3 ? m[2] : "article-" + m[1];
      return { id, url: "https://x.com" + u.pathname.replace(/\/$/, "") };
    } catch {
      return null;
    }
  }
  function normalizePost(raw) {
    const parsed = postUrl(raw?.url);
    if (!parsed) throw new Error("无效的 X 内容链接");
    const tags = [
      ...new Set(
        (Array.isArray(raw.tags)
          ? raw.tags
          : String(raw.tags || "").split(/[,，\n]/)
        )
          .map((x) => text(x, 40).trim())
          .filter(Boolean),
      ),
    ].slice(0, 20);
    const images = (Array.isArray(raw.images) ? raw.images : [])
      .filter((v) => {
        try {
          const u = new URL(v);
          return u.protocol === "https:" && u.hostname === "pbs.twimg.com";
        } catch {
          return false;
        }
      })
      .slice(0, 12);
    return {
      id: parsed.id,
      url: parsed.url,
      author: text(raw.author, 200),
      handle: handle(raw.handle) || "",
      title: text(raw.title, 300),
      text: text(raw.text, 100000),
      quoted: text(raw.quoted, 20000),
      date: text(raw.date, 60),
      kind: raw.kind === "article" ? "article" : "post",
      images,
      tags,
      category: text(raw.category, 50),
      note: text(raw.note, 5000),
      partial: raw.partial !== false,
      savedAt: Number.isFinite(raw.savedAt) ? raw.savedAt : Date.now(),
      updatedAt: Date.now(),
    };
  }
  function normalizeNote(raw) {
    const h = handle(raw?.handle);
    if (!h) throw new Error("无效用户名");
    return { handle: h, text: text(raw.text, 5000), updatedAt: Date.now() };
  }
  const mdText = (value) =>
    String(value || "").replace(/([\\`*_{}\[\]<>])/g, "\\$1");
  function markdown(posts) {
    return (
      "# X Kit 导出\n\n> 仅包含用户选择的、当前页面已加载或已保存的内容；不保证线程或文章完整。图片保留来源链接，视频请回原帖查看。\n\n" +
      posts
        .map((p) =>
          [
            "## " + mdText(p.title || p.author || "X 帖子"),
            `来源：${p.url}\n作者：${mdText(p.author)} ${p.handle ? "(@" + p.handle + ")" : ""}\n发布时间：${mdText(p.date || "页面未提供")}`,
            p.kind === "article" ? "类型：文章（已加载正文）" : "类型：帖子",
            p.partial
              ? "范围：页面快照，可能包含截断或未加载内容。"
              : "范围：当前已加载内容。",
            p.text,
            p.quoted ? "### 页面内引用内容\n\n" + p.quoted : "",
            (p.images || [])
              .map((url, i) => `![图片 ${i + 1}](${url})`)
              .join("\n"),
            p.category ? "用途：" + mdText(p.category) : "",
            p.tags?.length ? "标签：" + p.tags.map(mdText).join("、") : "",
            p.note ? "### 我的备注\n\n" + p.note : "",
          ]
            .filter(Boolean)
            .join("\n\n"),
        )
        .join("\n\n---\n\n") +
      "\n"
    );
  }
  function ruleLines(value) {
    return String(value || "")
      .split("\n")
      .map((x) => x.trim().toLowerCase())
      .filter(Boolean)
      .slice(0, 100);
  }
  function noiseMatch(post, settings) {
    const h = String(post.handle || "").toLowerCase();
    if (
      ruleLines(settings.noiseAllow)
        .map((x) => x.replace(/^@/, ""))
        .includes(h)
    )
      return "";
    if (
      ruleLines(settings.noiseAccounts)
        .map((x) => x.replace(/^@/, ""))
        .includes(h)
    )
      return "账号规则：@" + h;
    const body = [post.text, post.author, post.quoted]
      .join(" ")
      .normalize("NFKC")
      .toLowerCase();
    const word = ruleLines(settings.noiseKeywords).find((w) =>
      body.includes(w.normalize("NFKC")),
    );
    return word ? "关键词：" + word : "";
  }
  function validateBackup(raw) {
    if (
      raw?.app !== "x-kit" ||
      ![1, 2].includes(raw.schema) ||
      !Array.isArray(raw.notes) ||
      raw.notes.length > 3000 ||
      (raw.schema === 1 &&
        (!Array.isArray(raw.posts) || raw.posts.length > 1500))
    )
      throw new Error("备注备份格式不正确或数量超出限制");
    return {
      notes: raw.notes.map(normalizeNote),
      ignoredPosts: raw.schema === 1 ? raw.posts.length : 0,
    };
  }
  return {
    version,
    defaults,
    features,
    prefs,
    text,
    handle,
    postUrl,
    normalizePost,
    normalizeNote,
    markdown,
    noiseMatch,
    validateBackup,
  };
}

  function createPostTools({ M, getSettings, noteMap, schedule }) {
  let dialog = null,
    bar = null;
  let returnFocus = null;
  const revealed = new WeakMap();
  function message(value) {
    return chrome.runtime.sendMessage(value).then((r) => {
      if (!r?.ok) throw new Error(r?.error || "操作失败，请重新加载插件");
      return r;
    });
  }
  function textOf(el) {
    if (!el) return "";
    const clone = el.cloneNode(true);
    clone.querySelectorAll(".xkit-ui,script,style").forEach((n) => n.remove());
    clone.querySelectorAll("img[alt]").forEach((n) => n.replaceWith(n.alt));
    clone.querySelectorAll("br").forEach((n) => n.replaceWith("\n"));
    return clone.textContent.trim();
  }
  function readPost(node) {
    const time = node.querySelector("time");
    const link = time?.closest("a[href]");
    const parsed = M.postUrl(link?.href || "");
    if (!parsed) return null;
    const nameBox = node.querySelector('[data-testid="User-Name"]');
    const authorLinks = [...(nameBox?.querySelectorAll("a[href]") || [])];
    const match = new URL(parsed.url).pathname.match(/^\/(\w+)\/status/);
    const handle = match?.[1] || "";
    const author =
      textOf(
        authorLinks.find(
          (a) => a.textContent.trim() && !a.textContent.trim().startsWith("@"),
        ),
      ) || handle;
    const texts = [...node.querySelectorAll('[data-testid="tweetText"]')].map(
      textOf,
    );
    const images = [
      ...node.querySelectorAll('[data-testid="tweetPhoto"] img'),
    ].map((img) => img.src);
    return M.normalizePost({
      url: parsed.url,
      handle,
      author,
      text: texts[0] || "",
      quoted: texts.slice(1).join("\n\n"),
      date: time?.getAttribute("datetime") || "",
      images,
      partial: true,
    });
  }
  function readArticle() {
    const root = document.querySelector(
      '[data-testid="twitterArticleReadView"], [data-testid="longformRichTextComponent"]',
    );
    const parsed = M.postUrl(location.href);
    if (!root || !parsed) return null;
    const heading = root.querySelector("h1,h2");
    return M.normalizePost({
      url: parsed.url,
      kind: "article",
      title: textOf(heading) || document.title,
      text: root.innerText || textOf(root),
      partial: true,
    });
  }
  function posts() {
    return [...document.querySelectorAll('main [data-testid="tweet"]')]
      .map(readPost)
      .filter(Boolean)
      .filter((p, i, a) => a.findIndex((v) => v.id === p.id) === i);
  }
  function download(content, name, type = "text/markdown;charset=utf-8") {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  function close(force = false) {
    if (
      !force &&
      dialog?.dataset.dirty === "true" &&
      !confirm("还有未保存的改动，确认关闭？")
    )
      return false;
    dialog?.remove();
    dialog = null;
    if (returnFocus?.isConnected) returnFocus.focus();
    return true;
  }
  function box(title) {
    if (!close()) return null;
    returnFocus = document.activeElement;
    dialog = document.createElement("dialog");
    dialog.className = "xkit-ui xkit-dialog";
    const h = document.createElement("h2");
    h.id = "xkit-dialog-title";
    dialog.setAttribute("aria-labelledby", h.id);
    h.textContent = title;
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.textContent = "关闭";
    cancel.className = "xkit-close";
    cancel.onclick = () => close();
    dialog.append(h, cancel);
    document.body.append(dialog);
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      close();
    });
    dialog.showModal?.();
    if (!dialog.open) dialog.setAttribute("open", "");
    return dialog;
  }
  function field(parent, label, value = "", multiline = false) {
    const wrap = document.createElement("label");
    wrap.textContent = label;
    const input = document.createElement(multiline ? "textarea" : "input");
    input.value = value;
    input.name = label;
    input.autocomplete = "off";
    input.maxLength = multiline ? 5000 : 400;
    wrap.append(input);
    parent.append(wrap);
    return input;
  }
  function status(parent) {
    const p = document.createElement("p");
    p.setAttribute("role", "status");
    parent.append(p);
    return p;
  }
  function button(parent, title, fn) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = title;
    b.onclick = fn;
    parent.append(b);
    return b;
  }
  function editNote(handle) {
    if (!getSettings().notesEnabled) return;
    const d = box("@" + handle + " 的备注");
    if (!d) return;
    d.dataset.module = "notesEnabled";
    const input = field(
      d,
      "仅本地保存，账号改名后需手动迁移",
      noteMap.get(handle)?.text || "",
      true,
    );
    const result = status(d);
    const save = button(d, "保存备注", async () => {
      save.disabled = true;
      save.textContent = "保存中…";
      input.disabled = true;
      try {
        await message({
          type: "xkit-save-note",
          note: { handle, text: input.value },
        });
        result.textContent = "备注已保存";
        d.dataset.dirty = "false";
      } catch (e) {
        result.textContent = e.message;
      } finally {
        save.disabled = false;
        save.textContent = "保存备注";
        input.disabled = false;
      }
    });
    input.addEventListener("input", () => {
      d.dataset.dirty = "true";
      result.textContent = "有未保存的改动";
    });
    input.focus();
  }
  function exportSelection(single) {
    if (!getSettings().exportEnabled) return;
    let list = single ? [single] : posts();
    const article = readArticle();
    if (!single && article) list.unshift(article);
    list = list.filter(
      (p, i, a) => a.findIndex((item) => item.id === p.id) === i,
    );
    const d = box("导出已加载内容");
    if (!d) return;
    d.dataset.module = "exportEnabled";
    const info = document.createElement("p");
    info.textContent =
      "先展开正文并滚动加载，再选择要导出的内容。仅包含当前已加载部分；帖子详情页默认选择当前作者，回复可另行勾选。";
    d.append(info);
    const checks = [];
    for (const p of list) {
      const label = document.createElement("label");
      label.className = "xkit-export-choice";
      const input = document.createElement("input");
      input.type = "checkbox";
      const owner = location.pathname
        .match(/^\/(\w+)\/status\//)?.[1]
        ?.toLowerCase();
      input.checked =
        !!single || !owner || p.kind === "article" || p.handle === owner;
      label.append(
        input,
        document.createTextNode(
          (p.author || p.title || "文章") + "：" + p.text.slice(0, 100),
        ),
      );
      d.append(label);
      checks.push([input, p]);
    }
    const result = status(d);
    const previewBox = document.createElement("details");
    previewBox.className = "xkit-export-preview";
    const summary = document.createElement("summary");
    summary.textContent = "预览将导出的 Markdown";
    const preview = document.createElement("textarea");
    preview.readOnly = true;
    preview.setAttribute("aria-label", "Markdown 导出预览");
    preview.name = "markdown-preview";
    previewBox.append(summary, preview);
    d.append(previewBox);
    const selectedPosts = () =>
      checks.filter(([c]) => c.checked).map(([, p]) => p);
    const refreshPreview = () => {
      const selected = selectedPosts();
      preview.value = selected.length ? M.markdown(selected) : "";
      result.textContent = list.length
        ? `已选择 ${selected.length} / 已加载 ${list.length} 条`
        : "当前未识别到正文，请先在 X 打开帖子并加载内容。";
    };
    checks.forEach(([input]) =>
      input.addEventListener("change", refreshPreview),
    );
    refreshPreview();
    const choices = document.createElement("div");
    choices.className = "xkit-export-buttons";
    d.append(choices);
    button(choices, "全选", () => {
      checks.forEach(([c]) => (c.checked = true));
      refreshPreview();
    });
    button(choices, "取消全选", () => {
      checks.forEach(([c]) => (c.checked = false));
      refreshPreview();
    });
    button(d, "下载 Markdown", () => {
      if (!getSettings().exportEnabled) return;
      const selected = checks.filter(([c]) => c.checked).map(([, p]) => p);
      if (!selected.length) {
        result.textContent = "请至少选择一条内容";
        return;
      }
      download(M.markdown(selected), "x-kit-" + Date.now() + ".md");
      result.textContent =
        "已生成文件并请求浏览器下载；若未出现文件，可展开预览复制内容。";
    });
    button(d, "复制正文与来源", async () => {
      try {
        if (!getSettings().exportEnabled) return;
        const selected = checks.filter(([c]) => c.checked).map(([, p]) => p);
        if (!selected.length) throw new Error("请先选择内容");
        await navigator.clipboard.writeText(M.markdown(selected));
        result.textContent = "已复制";
      } catch (e) {
        result.textContent = "复制失败，可改用下载 Markdown。";
      }
    });
  }
  function update() {
    const s = getSettings();
    if (dialog && dialog.dataset.module && !s[dialog.dataset.module])
      close(true);
    document.querySelectorAll(".xkit-note-button").forEach((b) => {
      const a = b.closest("a");
      const m = a && new URL(a.href).pathname.match(/^\/(\w+)\/?$/);
      if (!s.notesEnabled || m?.[1]?.toLowerCase() !== b.dataset.handle)
        b.remove();
    });
    if (s.notesEnabled)
      for (const link of document.querySelectorAll("main a[href]")) {
        if (link.closest('.xkit-ui,.xfb-filter,[data-testid="tweetText"]'))
          continue;
        let h;
        try {
          h = M.handle(new URL(link.href).pathname.match(/^\/(\w+)\/?$/)?.[1]);
        } catch {
          continue;
        }
        if (!h) continue;
        const span = [...link.querySelectorAll("span")].find(
          (e) =>
            !e.children.length &&
            e.textContent.trim().toLowerCase() === "@" + h,
        );
        if (!span) continue;
        let b = link.querySelector(".xkit-note-button");
        if (!b) {
          b = document.createElement("button");
          b.type = "button";
          b.className = "xkit-ui xkit-note-button";
          b.dataset.handle = h;
          b.onclick = (e) => {
            e.preventDefault();
            e.stopPropagation();
            editNote(h);
          };
          span.after(b);
        }
        const value = noteMap.get(h)?.text || "";
        const label = value ? "✎ " + value.slice(0, 12) : "＋备注";
        if (b.textContent !== label) b.textContent = label;
        b.title = value || "添加 @" + h + " 的本地备注";
      }
    for (const node of document.querySelectorAll(
      'main [data-testid="tweet"]',
    )) {
      const p = readPost(node);
      if (!p) continue;
      let tools = node.querySelector(".xkit-post-actions");
      if (tools && tools.dataset.id !== p.id) {
        tools.remove();
        tools = null;
        revealed.delete(node);
      }
      if (!s.exportEnabled) {
        tools?.remove();
      } else {
        if (!tools) {
          tools = document.createElement("div");
          tools.className = "xkit-ui xkit-post-actions";
          tools.dataset.id = p.id;
          const nativeActions = node
            .querySelector('[data-testid="reply"]')
            ?.closest('[role="group"]');
          if (nativeActions && nativeActions.parentElement !== node)
            nativeActions.after(tools);
          else
            (
              node.querySelector('[data-testid="tweetText"]')?.parentElement ||
              node
            ).append(tools);
        }
        const marker = String(s.exportEnabled);
        if (tools.dataset.state !== marker) {
          tools.replaceChildren();
          tools.dataset.state = marker;
          if (s.exportEnabled)
            button(tools, "导出", (e) => {
              e.stopPropagation();
              exportSelection(readPost(node));
            });
        }
      }
      const reason = s.noiseEnabled ? M.noiseMatch(p, s) : "";
      const ruleKey = p.id + "|" + reason;
      if (!reason || revealed.get(node) === ruleKey) {
        node.classList.remove("xkit-folded");
        node.querySelector(".xkit-noise-notice")?.remove();
      } else {
        node.classList.add("xkit-folded");
        let notice = node.querySelector(".xkit-noise-notice");
        if (!notice) {
          notice = document.createElement("div");
          notice.className = "xkit-ui xkit-noise-notice";
          node.prepend(notice);
        }
        if (notice.dataset.reason !== ruleKey) {
          notice.dataset.reason = ruleKey;
          notice.replaceChildren();
          const t = document.createElement("span");
          t.textContent = "已折叠 · " + reason;
          notice.append(t);
          button(notice, "本次展开", (e) => {
            e.stopPropagation();
            revealed.set(node, ruleKey);
            schedule();
          });
        }
      }
    }
    // Clean up folded nodes when turned off, even if a recycled row no longer parses.
    if (!s.noiseEnabled)
      document.querySelectorAll(".xkit-folded").forEach((node) => {
        node.classList.remove("xkit-folded");
        node.querySelector(".xkit-noise-notice")?.remove();
      });
    const needsBar = s.exportEnabled || s.noiseEnabled;
    if (!needsBar) {
      bar?.remove();
      bar = null;
    } else if (document.body) {
      if (!bar?.isConnected) {
        bar = document.createElement("div");
        bar.className = "xkit-ui xkit-pagebar";
        bar.setAttribute("aria-label", "X Kit 工具");
        document.body.append(bar);
      }
      const key = [s.exportEnabled, s.noiseEnabled, !!readArticle()].join("|");
      if (bar.dataset.state !== key) {
        bar.dataset.state = key;
        bar.replaceChildren();
        if (s.exportEnabled)
          button(bar, "导出已加载内容", () => exportSelection());
        if (s.noiseEnabled)
          button(bar, "降噪规则", () =>
            message({ type: "xkit-open-settings", view: "rules" }).catch(
              () => {},
            ),
          );
      }
    }
  }
  return { update, readPost, readArticle, close };
}

})();

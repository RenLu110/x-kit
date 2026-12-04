(() => {
  "use strict";
  if (window.__XFB_HOOK_V1__) return;
  window.__XFB_HOOK_V1__ = true;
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

  const cache = new Map();
  const pending = new Map();
  let timer;
  let enabled = true;
  let profiles = false;
  function flush() {
    timer = null;
    if (!pending.size) return;
    const records = [...pending.values()];
    pending.clear();
    for (let i = 0; i < records.length; i += 250) {
      window.postMessage(
        {
          channel: C.CHANNEL,
          type: "records",
          records: records.slice(i, i + 250),
        },
        location.origin,
      );
    }
  }
  function ingest(data) {
    if (!enabled) return;
    const now = Date.now();
    const readProfiles =
      profiles && !!C.listRoute(new URL(location.href).pathname);
    for (const user of C.extract(data, { profiles: readProfiles })) {
      const previous = cache.get(user.handle);
      const record = {
        ...(previous && now - previous.at < C.TTL ? previous : {}),
        ...user,
        at: now,
      };
      cache.delete(user.handle);
      cache.set(user.handle, record);
      pending.set(user.handle, record);
    }
    while (cache.size > C.LIMIT) cache.delete(cache.keys().next().value);
    while (pending.size > C.LIMIT) pending.delete(pending.keys().next().value);
    if (pending.size && !timer) timer = setTimeout(flush, 60);
  }
  window.addEventListener("message", (event) => {
    if (
      event.source !== window ||
      event.origin !== location.origin ||
      event.data?.channel !== C.CHANNEL
    )
      return;
    if (event.data.type === "config") {
      enabled = event.data.enabled === true;
      profiles = event.data.profiles === true;
      if (!enabled) {
        cache.clear();
        pending.clear();
      } else if (!profiles) {
        for (const collection of [cache, pending])
          for (const [key, record] of collection) {
            if (C.count(record.count))
              collection.set(key, {
                handle: record.handle,
                count: record.count,
                at: record.at,
              });
            else collection.delete(key);
          }
      }
      return;
    }
    if (event.data.type !== "ready") return;
    for (const [key, record] of cache) {
      if (Date.now() - record.at < C.TTL) pending.set(key, record);
      else cache.delete(key);
    }
    if (!timer) timer = setTimeout(flush, 60);
  });
  const originalFetch = window.fetch;
  window.fetch = function (...args) {
    const promise = Reflect.apply(originalFetch, this, args);
    try {
      const input = args[0];
      const url =
        typeof input === "string" ? input : input?.url || String(input);
      if (enabled && C.isApi(url, location.href)) {
        promise
          .then((response) => {
            if (!response.ok) return;
            if (
              Number(response.headers.get("content-length")) >
              8 * 1024 * 1024
            )
              return;
            return response
              .clone()
              .text()
              .then((text) => {
                if (text.length <= 8 * 1024 * 1024) ingest(JSON.parse(text));
              });
          })
          .catch(() => {});
      }
    } catch {
      /* Never change the page's request outcome. */
    }
    return promise;
  };
  const originalOpen = XMLHttpRequest.prototype.open;
  const urls = new WeakMap();
  const attached = new WeakSet();
  XMLHttpRequest.prototype.open = function (...args) {
    const result = Reflect.apply(originalOpen, this, args);
    urls.set(this, String(args[1]));
    if (!attached.has(this)) {
      attached.add(this);
      this.addEventListener("load", () => {
        try {
          if (
            !enabled ||
            this.status < 200 ||
            this.status >= 300 ||
            !C.isApi(this.responseURL || urls.get(this), location.href)
          )
            return;
          if (this.responseType === "json") ingest(this.response);
          else if (
            (!this.responseType || this.responseType === "text") &&
            this.responseText.length <= 8 * 1024 * 1024
          ) {
            ingest(JSON.parse(this.responseText));
          }
        } catch {
          /* Non-JSON and failed responses are ignored. */
        }
      });
    }
    return result;
  };
})();

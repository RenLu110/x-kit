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

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");
const C = require("../extension/core.js");
const pause = () => new Promise((resolve) => setTimeout(resolve, 190));
function cell(handle, name, bio) {
  return `<div role="button" data-testid="UserCell"><div><div><a aria-hidden="true" href="https://x.com/${handle}"></a></div><div><div><a href="https://x.com/${handle}"><span>${name}</span></a><a href="https://x.com/${handle}"><span>@${handle}</span></a><button data-testid="1-unfollow">正在关注</button></div><div dir="auto">${bio}</div></div></div></div>`;
}
function setup(
  route = "/owner/following",
  rows = cell("alice", "Alice", "AI 产品研究") +
    cell("bob", "Bob", "设计工具") +
    cell("carol", "Carol", "AI 内容创作"),
  stored = {},
) {
  const dom = new JSDOM(
    `<main><div data-testid="primaryColumn"><a role="tab" aria-selected="true" href="${route}">正在关注</a><section role="region" aria-labelledby="list1">${rows}</section></div><aside>${cell("sidebar", "推荐账号", "AI")}</aside></main>`,
    { url: "https://x.com" + route, runScripts: "outside-only" },
  );
  let storageChanged;
  const store = structuredClone(stored);
  dom.window.chrome = {
    storage: {
      local: {
        get: async (key) =>
          key == null
            ? structuredClone(store)
            : typeof key === "string"
              ? key in store
                ? { [key]: structuredClone(store[key]) }
                : {}
              : key,
        set: async (entries) => Object.assign(store, structuredClone(entries)),
        remove: async (key) => {
          delete store[key];
        },
      },
      onChanged: {
        addListener: (fn) => {
          storageChanged = fn;
        },
      },
    },
    runtime: { onMessage: { addListener: () => {} } },
  };
  dom.window.eval(
    fs.readFileSync(path.join(__dirname, "../extension/content.js"), "utf8"),
  );
  const doc = dom.window.document;
  function send(records) {
    dom.window.dispatchEvent(
      new dom.window.MessageEvent("message", {
        source: dom.window,
        origin: "https://x.com",
        data: {
          channel: C.CHANNEL,
          type: "records",
          records: records.map((r) =>
            Array.isArray(r)
              ? { handle: r[0], count: r[1], at: Date.now() }
              : { at: Date.now(), ...r },
          ),
        },
      }),
    );
  }
  function input(selector, value) {
    const el = doc.querySelector(selector);
    if (el.type === "checkbox") el.checked = value;
    else el.value = value;
    el.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  }
  return {
    dom,
    doc,
    store,
    send,
    input,
    note: (handle, text) =>
      storageChanged(
        {
          ["note:" + handle]: { newValue: text ? { handle, text } : undefined },
        },
        "local",
      ),
    names: () =>
      [...doc.querySelectorAll(".xfb-result-handle")].map((e) => e.textContent),
  };
}
test("bounds support units, reject invalid input and use inclusive comparisons", () => {
  assert.equal(C.bound("1.2万"), 12000);
  assert.equal(C.bound("10k"), 10000);
  assert.equal(C.bound("1,500"), 1500);
  assert.equal(C.bound(""), null);
  for (const input of ["-1", "1.3", "abc", "Infinity", "2w"])
    assert.ok(Number.isNaN(C.bound(input)));
  const rows = [
    { handle: "a", count: 1000 },
    { handle: "b", count: 10000 },
    { handle: "c" },
  ];
  assert.deepEqual(
    C.filterUsers(rows, { min: "1000", max: "1万" }).users,
    rows.slice(0, 2),
  );
  assert.equal(
    C.filterUsers(rows, { min: "2万", max: "1万" }).error,
    "最低粉丝数不能大于最高粉丝数。",
  );
});
test("only lists get a panel, primary-column membership excludes sidebar recommendations", async () => {
  const s = setup();
  const home = setup("/home");
  try {
    await pause();
    assert.equal(s.doc.querySelectorAll(".xfb-filter").length, 1);
    assert.match(
      s.doc.querySelector(".xfb-filter-status").textContent,
      /已浏览 3/,
    );
    assert.ok(!s.names().includes("@sidebar"));
    assert.equal(home.doc.querySelector(".xfb-filter"), null);
  } finally {
    s.dom.window.close();
    home.dom.window.close();
  }
});
test("keyword + count bounds + unknown toggle + sort + clear work without hiding native rows", async () => {
  const s = setup();
  try {
    s.send([
      ["alice", 12000],
      ["bob", 0],
    ]);
    await pause();
    assert.deepEqual(s.names(), ["@alice", "@bob", "@carol"]);
    s.input(".xfb-query", "AI");
    assert.deepEqual(s.names(), ["@alice", "@carol"]);
    s.input(".xfb-min", "1万");
    assert.deepEqual(s.names(), ["@alice"]);
    s.input(".xfb-unknown", true);
    assert.deepEqual(s.names(), ["@alice", "@carol"]);
    s.input(".xfb-max", "100");
    assert.match(
      s.doc.querySelector(".xfb-filter-status").textContent,
      /最低粉丝数不能大于/,
    );
    s.doc.querySelector(".xfb-reset").click();
    assert.equal(s.names().length, 3);
    s.input(".xfb-sort", "asc");
    assert.deepEqual(s.names(), ["@bob", "@alice", "@carol"]);
    s.input(".xfb-sort", "desc");
    assert.deepEqual(s.names(), ["@alice", "@bob", "@carol"]);
    s.input(".xfb-query", "ＡＬＩＣＥ 产品");
    assert.deepEqual(s.names(), ["@alice"]);
    assert.equal(
      s.doc.querySelectorAll('section [data-testid="UserCell"]').length,
      3,
    );
    assert.ok(
      [...s.doc.querySelectorAll('section [data-testid="UserCell"]')].every(
        (el) => !el.hidden && !el.style.display,
      ),
    );
  } finally {
    s.dom.window.close();
  }
});
test("retains visited accounts after virtualization, accepts late counts, and never executes biography HTML", async () => {
  const s = setup();
  try {
    await pause();
    s.input(".xfb-min", "1000");
    assert.equal(s.names().length, 0);
    s.doc.querySelector('section [data-testid="UserCell"]').remove();
    s.send([["alice", 12000]]);
    await pause();
    assert.deepEqual(s.names(), ["@alice"]);
    s.doc
      .querySelector("section")
      .insertAdjacentHTML(
        "beforeend",
        cell("dave", "Dave", "&lt;img src=x onerror=alert(1)&gt; AI"),
      );
    s.send([["dave", 1500]]);
    await pause();
    assert.deepEqual(s.names(), ["@alice", "@dave"]);
    assert.equal(s.doc.querySelector(".xfb-filter-results img"), null);
    assert.match(
      s.doc.querySelector(".xfb-filter-results").textContent,
      /<img src=x onerror=alert\(1\)>/,
    );
  } finally {
    s.dom.window.close();
  }
});
test("route switches discard old membership and avoid capturing lingering previous-page rows", async () => {
  const s = setup();
  try {
    await pause();
    s.dom.window.history.pushState({}, "", "/other/followers");
    s.doc.querySelector('[role="tab"]').href = "/other/followers";
    s.dom.window.dispatchEvent(new s.dom.window.PopStateEvent("popstate"));
    await pause();
    assert.equal(s.doc.querySelector(".xfb-filter"), null);
    s.doc.querySelector("section").setAttribute("aria-labelledby", "list2");
    s.doc.querySelector("section").innerHTML = cell(
      "new_user",
      "New",
      "另一个列表",
    );
    await pause();
    assert.deepEqual(s.names(), ["@new_user"]);
    s.dom.window.history.pushState({}, "", "/home");
    s.dom.window.dispatchEvent(new s.dom.window.PopStateEvent("popstate"));
    await pause();
    assert.equal(s.doc.querySelector(".xfb-filter"), null);
  } finally {
    s.dom.window.close();
  }
});
test("progressive results show matching totals accurately beyond 50 accounts", async () => {
  const s = setup(
    "/owner/following",
    Array.from({ length: 65 }, (_, i) =>
      cell("user" + i, "User " + i, "AI"),
    ).join(""),
  );
  try {
    await pause();
    assert.equal(s.names().length, 50);
    assert.match(
      s.doc.querySelector(".xfb-filter-status").textContent,
      /匹配 65/,
    );
    assert.equal(s.doc.querySelector(".xfb-more").hidden, false);
    s.doc.querySelector(".xfb-more").click();
    assert.equal(s.names().length, 65);
    assert.equal(s.doc.querySelector(".xfb-more").hidden, true);
  } finally {
    s.dom.window.close();
  }
});

test("list filters start collapsed, preserve the user's toggle across remounts, and reset on navigation", async () => {
  const s = setup();
  try {
    await pause();
    let details = s.doc.querySelector(".xfb-disclosure");
    assert.equal(details.open, false);
    s.send([["alice", 12000]]);
    await pause();
    assert.equal(details.open, false);
    details.open = true;
    await pause();
    s.doc.querySelector(".xfb-filter").remove();
    await pause();
    details = s.doc.querySelector(".xfb-disclosure");
    assert.equal(details.open, true);
    details.open = false;
    await pause();
    s.send([["bob", 30]]);
    await pause();
    assert.equal(details.open, false);
    details.open = true;
    await pause();
    s.dom.window.history.pushState({}, "", "/another/followers");
    s.doc.querySelector('[role="tab"]').href = "/another/followers";
    s.doc.querySelector("section").setAttribute("aria-labelledby", "new-list");
    s.doc.querySelector("section").innerHTML = cell("dave", "Dave", "开发者");
    s.dom.window.dispatchEvent(new s.dom.window.PopStateEvent("popstate"));
    await pause();
    assert.equal(s.doc.querySelector(".xfb-disclosure").open, false);
  } finally {
    s.dom.window.close();
  }
});
test("identity and biography scopes search only the selected fields", () => {
  const users = [
    { handle: "ai_ming", name: "小明", bio: "独立开发", count: 10000 },
    { handle: "li", name: "小李", bio: "AI 研究", count: 20000 },
  ];
  assert.equal(C.filterUsers(users, { query: "AI" }).users.length, 2);
  assert.deepEqual(
    C.filterUsers(users, { query: "AI", scope: "identity" }).users.map(
      (u) => u.handle,
    ),
    ["ai_ming"],
  );
  assert.deepEqual(
    C.filterUsers(users, { query: "AI", scope: "bio" }).users.map(
      (u) => u.handle,
    ),
    ["li"],
  );
});
test("follower presets, custom ranges and reset stay consistent with the matching results", async () => {
  const s = setup();
  try {
    s.send([
      ["alice", 12000],
      ["bob", 150000],
    ]);
    await pause();
    s.doc.querySelector(".xfb-disclosure").open = true;
    await pause();
    s.input(".xfb-range-select", "10k-100k");
    assert.deepEqual(s.names(), ["@alice"]);
    assert.equal(s.doc.querySelector(".xfb-custom-range").hidden, true);
    assert.equal(s.doc.querySelector(".xfb-unknown-label").hidden, false);
    s.input(".xfb-range-select", "100k");
    assert.deepEqual(s.names(), ["@bob"]);
    s.input(".xfb-range-select", "custom");
    assert.equal(s.doc.querySelector(".xfb-custom-range").hidden, false);

    s.input(".xfb-min", "1万");
    s.input(".xfb-max", "2万");
    assert.deepEqual(s.names(), ["@alice"]);
    s.input(".xfb-scope", "bio");
    s.input(".xfb-query", "产品");
    assert.deepEqual(s.names(), ["@alice"]);
    s.doc.querySelector(".xfb-reset").click();
    assert.equal(s.names().length, 3);
    assert.equal(s.doc.querySelector(".xfb-scope").value, "all");
    assert.equal(s.doc.querySelector(".xfb-range-select").value, "all");
    assert.equal(s.doc.querySelector(".xfb-custom-range").hidden, true);
  } finally {
    s.dom.window.close();
  }
});

test("six dimensions combine without treating missing metadata as negative facts", () => {
  const users = [
    {
      handle: "a",
      bio: "AI 产品",
      count: 10000,
      verification: "blue",
      bioLanguage: "zh",
      following: false,
      followedBy: true,
      note: "长期阅读",
    },
    {
      handle: "b",
      bio: "AI tools",
      count: 9999,
      verification: "none",
      bioLanguage: "non-zh",
      following: true,
      followedBy: true,
    },
    { handle: "c", bio: "AI", count: 100000 },
    {
      handle: "d",
      bio: "AI",
      count: 0,
      verification: "gold",
      bioLanguage: "mixed",
      following: true,
      followedBy: false,
      note: "客户",
    },
  ];
  const names = (options) =>
    C.filterUsers(users, options).users.map((u) => u.handle);
  assert.deepEqual(
    names({
      query: "AI",
      scope: "bio",
      min: "1万",
      max: "99999",
      verification: "blue",
      language: "zh",
      relationship: "not-following",
      notes: "search",
      noteQuery: "长期",
    }),
    ["a"],
  );
  assert.deepEqual(names({ verification: "none" }), ["b"]);
  assert.deepEqual(names({ verification: "unknown" }), ["c"]);
  assert.deepEqual(names({ relationship: "mutual" }), ["b"]);
  assert.deepEqual(names({ relationship: "follows-me" }), ["a", "b"]);
  // "c" has no relationship data, so it is not presumed to be a non-follower.
  assert.deepEqual(names({ relationship: "not-follows-me" }), ["d"]);
  assert.deepEqual(names({ relationship: "unknown" }), ["c"]);
  assert.deepEqual(names({ language: "unknown" }), ["c"]);
  assert.deepEqual(names({ language: "mixed" }), ["d"]);
  assert.deepEqual(names({ notes: "no" }), ["b", "c"]);
  assert.deepEqual(names({ notes: "yes" }), ["a", "d"]);
  assert.deepEqual(names({ max: "999" }), ["d"]);
});

test("metadata selectors stay usable and missing information is filterable as unknown", async () => {
  const s = setup();
  try {
    await pause();
    for (const key of ["verification", "language", "relationship"])
      assert.equal(s.doc.querySelector(".xfb-" + key).disabled, false);
    assert.equal(s.doc.querySelector(".xfb-source-status").hidden, true);
    s.input(".xfb-verification", "unknown");
    assert.equal(s.names().length, 3);
    assert.equal(s.doc.querySelector(".xfb-note-search").hidden, true);
    s.input(".xfb-notes", "search");
    assert.equal(s.doc.querySelector(".xfb-note-search").hidden, false);
    s.doc.querySelector(".xfb-reset").click();
    assert.equal(s.doc.querySelector(".xfb-note-search").hidden, true);
    assert.equal(s.doc.querySelectorAll(".xfb-select-grid select").length, 7);
    assert.equal(s.doc.querySelectorAll("[data-range],[data-scope]").length, 0);
  } finally {
    s.dom.window.close();
  }
});

test("real content bridge drives six filters, preserves original bio, and reacts to notes and manual relationship changes", async () => {
  const s = setup();
  try {
    s.send([
      {
        handle: "alice",
        count: 12000,
        verification: "blue",
        originalBio: "AI 产品研究",
        bioLanguage: "zh",
        following: true,
        followedBy: true,
      },
      {
        handle: "carol",
        verification: "gold",
        originalBio: "English biography",
        bioLanguage: "non-zh",
      },
    ]);
    await pause();
    s.note("alice", "重点联系");
    await pause();
    s.input(".xfb-verification", "blue");
    s.input(".xfb-language", "zh");
    s.input(".xfb-relationship", "mutual");
    s.input(".xfb-range-select", "10k-100k");
    s.input(".xfb-query", "AI");
    s.input(".xfb-notes", "search");
    s.input(".xfb-note-query", "重点");
    assert.deepEqual(s.names(), ["@alice"]);
    s.note("alice", "");
    await pause();
    assert.deepEqual(s.names(), []);
    s.doc.querySelector(".xfb-reset").click();
    s.input(".xfb-language", "non-zh");
    assert.deepEqual(s.names(), ["@carol"]);
    assert.match(
      s.doc.querySelector(".xfb-filter-results").textContent,
      /English biography/,
    );
    assert.equal(
      s.doc.querySelector('a[href="https://x.com/carol"] .xfb-badge'),
      null,
    );
    s.doc.querySelector(".xfb-reset").click();
    s.doc
      .querySelector('section button[data-testid="1-unfollow"]')
      .setAttribute("data-testid", "1-follow");
    s.doc.querySelector('section button[data-testid="1-follow"]').textContent =
      "关注";
    await pause();
    s.input(".xfb-relationship", "not-following");
    assert.deepEqual(s.names(), ["@alice"]);
  } finally {
    s.dom.window.close();
  }
});
test("filter colors follow the page background instead of forcing the OS color scheme", async () => {
  const s = setup();
  try {
    await pause();
    s.doc.body.style.backgroundColor = "rgb(0, 0, 0)";
    await pause();
    assert.equal(s.doc.querySelector(".xfb-filter").dataset.theme, "dark");
    s.doc.body.style.backgroundColor = "rgb(21,32,43)";
    await pause();
    assert.equal(s.doc.querySelector(".xfb-filter").dataset.theme, "dim");
    s.doc.body.style.backgroundColor = "white";
    await pause();
    assert.equal(s.doc.querySelector(".xfb-filter").dataset.theme, "light");
  } finally {
    s.dom.window.close();
  }
});

test("cleanup filter marks candidates in the native list, counts manual unfollows and never clicks anything", async () => {
  const s = setup();
  try {
    const clicks = [];
    s.doc.addEventListener("click", (e) => clicks.push(e.target), true);
    s.send([
      { handle: "alice", count: 900, following: true, followedBy: false, posts: 3, originalBio: "" },
      { handle: "bob", count: 900, following: true, followedBy: false, posts: 800 },
      { handle: "carol", count: 900, following: true, followedBy: true, posts: 0 },
    ]);
    await pause();
    s.input(".xfb-cleanup", "candidates");
    assert.deepEqual(s.names(), ["@alice"]);
    const cells = [...s.doc.querySelectorAll('section [data-testid="UserCell"]')];
    assert.ok(cells[0].classList.contains("xfb-cleanup-hit"));
    assert.match(cells[0].querySelector(".xfb-cleanup-tag").textContent, /取关候选 · 发帖 3 条 · 无简介/);
    assert.ok(cells[1].classList.contains("xfb-cleanup-dim"));
    assert.ok(cells[2].classList.contains("xfb-cleanup-dim"));
    assert.ok(cells.every((el) => !el.hidden && !el.style.display));
    // The tag must not leak into the biography the filter reads back.
    await pause();
    assert.doesNotMatch(s.doc.querySelector(".xfb-filter-results").textContent, /取关候选 · 取关候选/);
    assert.equal(s.doc.querySelector(".xfb-cleanup-status").hidden, false);
    assert.match(s.doc.querySelector(".xfb-cleanup-text").textContent, /24 小时内已取关 0 \/ 50/);
    // Simulate the user's own click on X: the row switches to a follow button.
    const button = cells[0].querySelector('button[data-testid="1-unfollow"]');
    button.setAttribute("data-testid", "1-follow");
    button.textContent = "关注";
    await pause();
    assert.deepEqual(s.names(), []);
    assert.equal(cells[0].querySelector(".xfb-cleanup-tag"), null);
    assert.match(s.doc.querySelector(".xfb-cleanup-text").textContent, /24 小时内已取关 1 \/ 50/);
    assert.match(s.doc.querySelector(".xfb-filter-summary").textContent, /24 小时内取关 1\/50/);
    assert.equal(clicks.filter((el) => el.closest?.("section")).length, 0);
    await new Promise((resolve) => setTimeout(resolve, 1700));
    const saved = s.store["cleanup:v1"];
    assert.deepEqual(saved.unfollows.map((u) => u.h), ["alice"]);
    assert.deepEqual(Object.keys(saved.accounts).sort(), ["alice", "bob", "carol"]);
    assert.deepEqual(Object.keys(saved.accounts.bob).sort(), ["b", "p", "s", "t"]);
    s.input(".xfb-cleanup", "all");
    assert.equal(s.doc.querySelectorAll(".xfb-cleanup-hit,.xfb-cleanup-dim,.xfb-cleanup-tag").length, 0);
  } finally {
    s.dom.window.close();
  }
});

test("stored snapshots reveal quiet accounts, pacing warns at the daily limit, and clearing needs two clicks", async () => {
  const now = Date.now();
  const stored = {
    "cleanup:v1": {
      started: now - 30 * 86400000,
      accounts: { bob: { b: 800, s: now - 30 * 86400000, p: 800, t: now - 29 * 86400000 } },
      unfollows: Array.from({ length: 50 }, (_, i) => ({ h: "old" + i, t: now - (i + 20) * 60000 })),
    },
  };
  const s = setup(undefined, undefined, stored);
  try {
    s.send([{ handle: "bob", count: 900, following: true, followedBy: false, posts: 800 }]);
    await pause();
    s.input(".xfb-cleanup", "quiet");
    assert.deepEqual(s.names(), ["@bob"]);
    assert.match(s.doc.querySelector(".xfb-filter-results").textContent, /30 天没发新帖/);
    const warning = s.doc.querySelector(".xfb-cleanup-warning");
    assert.equal(warning.hidden, false);
    assert.match(warning.textContent, /到上限了，今天先停/);
    const clear = s.doc.querySelector(".xfb-cleanup-clear");
    clear.click();
    assert.equal(clear.textContent, "再点一次确认清空");
    assert.ok(s.store["cleanup:v1"]);
    clear.click();
    await pause();
    assert.equal(s.store["cleanup:v1"], undefined);
    assert.deepEqual(s.names(), []);
  } finally {
    s.dom.window.close();
  }
});

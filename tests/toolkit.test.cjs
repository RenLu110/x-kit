const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
const { JSDOM } = require("jsdom");
const M = require("../src/model.js")();
const C = require("../extension/core.js");
const read = (name) =>
  fs.readFileSync(path.join(__dirname, "../extension", name), "utf8");
const pause = (ms = 190) => new Promise((r) => setTimeout(r, ms));
function storage(seed = {}) {
  const data = { ...seed },
    listeners = [];
  return {
    data,
    listeners,
    api: {
      get: async (keys) =>
        keys === null
          ? { ...data }
          : Object.fromEntries(
              Object.keys(keys || {}).map((k) => [k, data[k] ?? keys[k]]),
            ),
      set: async (entries) => {
        const changes = {};
        for (const [k, v] of Object.entries(entries)) {
          changes[k] = { oldValue: data[k], newValue: v };
          data[k] = v;
        }
        listeners.forEach((l) => l(changes, "local"));
      },
      remove: async (key) => {
        const old = data[key];
        delete data[key];
        listeners.forEach((l) => l({ [key]: { oldValue: old } }, "local"));
      },
    },
  };
}
function background(store, created = []) {
  let listener;
  const chrome = {
    runtime: {
      id: "test",
      getURL: (p) => "chrome-extension://test/" + p,
      onMessage: { addListener: (f) => (listener = f) },
    },
    storage: { local: store.api },
    tabs: {
      create: async (options) => {
        created.push(options);
      },
    },
  };
  vm.runInNewContext(read("background.js"), {
    chrome,
    URL,
    TextEncoder,
    console,
  });
  return (message) =>
    new Promise((resolve) => listener(message, { id: "test" }, resolve));
}
const post = {
  url: "https://x.com/alice/status/123",
  author: "Alice",
  handle: "alice",
  text: "AI 产品案例",
  tags: ["AI"],
  category: "案例",
  note: "值得复用",
};
test("all 32 feature combinations preserve independent choices; legacy enabled migrates", () => {
  for (let mask = 0; mask < 32; mask++) {
    const raw = Object.fromEntries(
      M.features.map(([k], i) => [k, !!(mask & (1 << i))]),
    );
    const p = M.prefs(raw);
    for (const [k] of M.features) assert.equal(p[k], raw[k]);
  }
  assert.equal(M.prefs({ enabled: false }).enabled, false);
  assert.equal(M.prefs({ enabled: false }).filterEnabled, true);
});
test("retired collection cannot save or delete posts, while notes and backups still work", async () => {
  const legacy = M.normalizePost(post);
  const store = storage({ "post:123": legacy, libraryEnabled: true });
  const send = background(store);
  assert.equal(
    (
      await send({
        type: "xkit-save-post",
        post: { ...post, text: "overwrite" },
      })
    ).ok,
    false,
  );
  assert.equal(
    (await send({ type: "xkit-delete", key: "post:123" })).ok,
    false,
  );
  await Promise.all([
    send({
      type: "xkit-save-note",
      note: { handle: "alice", text: "AI 产品" },
    }),
    send({ type: "xkit-save-note", note: { handle: "bob", text: "设计" } }),
  ]);
  assert.equal(JSON.stringify(store.data["post:123"]), JSON.stringify(legacy));
  await store.api.set({ notesEnabled: false });
  assert.equal(
    (
      await send({
        type: "xkit-save-note",
        note: { handle: "alice", text: "overwrite" },
      })
    ).ok,
    false,
  );
  const backup = {
    app: "x-kit",
    schema: 2,
    notes: [store.data["note:alice"], store.data["note:bob"]],
  };
  const restored = storage(),
    restore = background(restored);
  assert.equal((await restore({ type: "xkit-import", backup })).added, 2);
  assert.equal((await restore({ type: "xkit-import", backup })).skipped, 2);
  const result = await restore({
    type: "xkit-import",
    backup: {
      app: "x-kit",
      schema: 1,
      posts: [legacy],
      notes: [{ handle: "carol", text: "旧版备注" }],
    },
  });
  assert.equal(result.added, 1);
  assert.equal(result.ignoredPosts, 1);
  assert.ok(!Object.keys(restored.data).some((k) => k.startsWith("post:")));
  assert.equal(
    (
      await restore({
        type: "xkit-import",
        backup: { app: "x-kit", schema: 2, notes: [{ handle: "bad handle" }] },
      })
    ).ok,
    false,
  );
});
test("direct export retains source, Unicode, quotes and legacy metadata", () => {
  const p = M.normalizePost({
    ...post,
    text: "中文正文\n第二段",
    quoted: "引用内容",
    images: ["https://pbs.twimg.com/media/test.jpg", "javascript:bad"],
    tags: "AI，产品",
  });
  assert.equal(p.images.length, 1);
  const md = M.markdown([p]);
  for (const term of [
    "https://x.com/alice/status/123",
    "中文正文",
    "引用内容",
    "不保证线程或文章完整",
    "值得复用",
  ])
    assert.ok(md.includes(term));
  assert.throws(() =>
    M.normalizePost({ url: "https://evil.test/alice/status/123" }),
  );
  assert.throws(() => M.validateBackup({ app: "other" }));
});
test("noise rules are literal, reversible and allowlist wins", () => {
  assert.equal(M.noiseMatch(post, { noiseKeywords: "产品" }), "关键词：产品");
  assert.equal(M.noiseMatch(post, { noiseKeywords: ".*" }), "");
  assert.equal(
    M.noiseMatch(post, {
      noiseKeywords: "产品",
      noiseAccounts: "alice",
      noiseAllow: "@Alice",
    }),
    "",
  );
});
function setupContent(seed = {}, markup = null, url = "https://x.com/home") {
  const store = storage(seed);
  const send = background(store);
  const html =
    markup ||
    `<main><article data-testid="tweet"><div data-testid="User-Name"><a href="/alice"><span>Alice</span></a><a href="/alice/status/123"><time datetime="2026-10-09T00:00:00Z">今天</time></a><a href="/alice"><span>@alice</span></a></div><div data-testid="tweetText">AI 产品案例</div></article></main>`;
  const dom = new JSDOM(html, {
    url,
    runScripts: "outside-only",
  });
  dom.window.chrome = {
    storage: {
      local: store.api,
      onChanged: { addListener: (fn) => store.listeners.push(fn) },
    },
    runtime: { onMessage: { addListener: () => {} }, sendMessage: send },
  };
  dom.window.eval(read("content.js"));
  return { dom, doc: dom.window.document, store, send };
}
test("content modules turn off independently, no duplicate controls, and noise restores on disable", async () => {
  const s = setupContent();
  try {
    s.dom.window.dispatchEvent(
      new s.dom.window.MessageEvent("message", {
        source: s.dom.window,
        origin: "https://x.com",
        data: {
          channel: C.CHANNEL,
          type: "records",
          records: [{ handle: "alice", count: 12000, at: Date.now() }],
        },
      }),
    );
    await pause();
    assert.equal(s.doc.querySelectorAll(".xfb-badge").length, 1);
    assert.equal(s.doc.querySelectorAll(".xkit-note-button").length, 1);
    assert.equal(s.doc.querySelectorAll(".xkit-post-actions button").length, 1);
    await s.store.api.set({ enabled: false, notesEnabled: false });
    await pause();
    assert.equal(
      s.doc.querySelectorAll(".xfb-badge,.xkit-note-button").length,
      0,
    );
    assert.equal(s.doc.querySelectorAll(".xkit-post-actions button").length, 1);
    await s.store.api.set({ libraryEnabled: false });
    await pause();
    assert.equal(s.doc.querySelectorAll(".xkit-post-actions button").length, 1);
    assert.equal(
      s.doc.querySelector(".xkit-post-actions button").textContent,
      "导出",
    );
    await s.store.api.set({ noiseKeywords: "产品" });
    await pause();
    assert.equal(s.doc.querySelectorAll(".xkit-folded").length, 1);
    s.doc.querySelector(".xkit-noise-notice button").click();
    await pause();
    assert.equal(s.doc.querySelectorAll(".xkit-folded").length, 0);
    await s.store.api.set({ noiseKeywords: "AI" });
    await pause();
    assert.equal(s.doc.querySelectorAll(".xkit-folded").length, 1);
    await s.store.api.set(
      Object.fromEntries(M.features.map(([k]) => [k, false])),
    );
    await pause();
    assert.equal(
      s.doc.querySelectorAll(
        ".xkit-pagebar,.xkit-post-actions,.xkit-note-button,.xkit-folded,.xfb-badge,.xfb-filter",
      ).length,
      0,
    );
  } finally {
    s.dom.window.close();
  }
});
test("new pages have no collection entry, legacy flags cannot revive it, and account notes remain editable", async () => {
  const legacy = M.normalizePost(post),
    s = setupContent({ "post:123": legacy, libraryEnabled: true });
  try {
    await pause();
    assert.equal(M.features.length, 5);
    assert.ok(!Object.hasOwn(M.defaults, "libraryEnabled"));
    assert.ok(
      !Object.hasOwn(M.prefs({ libraryEnabled: true }), "libraryEnabled"),
    );
    assert.ok(!/素材库|已收藏|收藏文章/.test(s.doc.body.textContent));
    assert.equal(s.doc.querySelectorAll(".xkit-post-actions button").length, 1);
    s.doc.querySelector(".xkit-note-button").click();
    s.doc.querySelector(".xkit-dialog textarea").value = "仍可正常记人";
    [...s.doc.querySelectorAll(".xkit-dialog button")]
      .find((b) => b.textContent === "保存备注")
      .click();
    await pause();
    assert.equal(s.store.data["note:alice"].text, "仍可正常记人");
    assert.equal(
      JSON.stringify(s.store.data["post:123"]),
      JSON.stringify(legacy),
    );
  } finally {
    s.dom.window.close();
  }
});
test("post tools mount after native actions inside the content column, never beside a flex-row article", async () => {
  const s = setupContent(
    {},
    '<main><article style="display:flex;flex-direction:row" data-testid="tweet"><div class="avatar"></div><div class="body"><a href="/alice/status/123"><time>今天</time></a><div data-testid="tweetText">正文</div><div class="actions-wrap" style="display:flex;flex-direction:column"><div role="group"><button data-testid="reply">回复</button><button data-testid="bookmark">X 原生书签</button></div></div></div></article></main>',
  );
  try {
    await pause();
    const actions = s.doc.querySelector(".xkit-post-actions");
    assert.equal(actions.parentElement.className, "actions-wrap");
    assert.equal(actions.previousElementSibling.getAttribute("role"), "group");
    assert.notEqual(actions.parentElement, s.doc.querySelector("article"));
    const bookmark = s.doc.querySelector('[data-testid="bookmark"]');
    assert.equal(bookmark.parentElement.getAttribute("role"), "group");
    let bookmarksClicked = 0;
    bookmark.addEventListener("click", () => bookmarksClicked++);
    bookmark.click();
    assert.equal(bookmarksClicked, 1);
  } finally {
    s.dom.window.close();
  }
});
test("export defaults to the current author, previews the payload, and deduplicates article snapshots", async () => {
  const markup =
    '<main><article data-testid="tweet"><a href="/alice/status/123"><time>今天</time></a><div data-testid="tweetText">帖子预览</div><div data-testid="twitterArticleReadView"><h1>文章</h1><p>已加载的文章正文</p></div></article><article data-testid="tweet"><a href="/bob/status/456"><time>今天</time></a><div data-testid="tweetText">别人的回复</div></article></main>';
  const s = setupContent({}, markup, "https://x.com/alice/status/123");
  try {
    await pause();
    [...s.doc.querySelectorAll(".xkit-pagebar button")]
      .find((b) => b.textContent === "导出已加载内容")
      .click();
    const checks = [...s.doc.querySelectorAll(".xkit-export-choice input")];
    assert.equal(checks.length, 2);
    assert.equal(checks.filter((c) => c.checked).length, 1);
    const preview = s.doc.querySelector(".xkit-export-preview textarea");
    assert.ok(preview.value.includes("已加载的文章正文"));
    assert.ok(!preview.value.includes("别人的回复"));
    [...s.doc.querySelectorAll(".xkit-export-buttons button")]
      .find((b) => b.textContent === "全选")
      .click();
    assert.ok(preview.value.includes("别人的回复"));
  } finally {
    s.dom.window.close();
  }
});
test("noise-rule entry opens the rules tab rather than the clipping list", async () => {
  const urls = [];
  const send = background(storage(), urls);
  await send({ type: "xkit-open-library", view: "rules" });
  assert.equal(urls[0].url, "chrome-extension://test/library.html#rules");
  await send({ type: "xkit-open-library", view: "untrusted" });
  assert.equal(urls[1].url, "chrome-extension://test/library.html#notes");
});
test("settings contain only notes and rules, paginate notes and expose old data only for recovery", async () => {
  const seed = { "post:123": M.normalizePost(post) };
  for (let i = 0; i < 55; i++)
    seed["note:user" + i] = { handle: "user" + i, text: "备注 " + i };
  const store = storage(seed);
  const dom = new JSDOM(read("library.html"), {
    url: "https://example.test/library.html#rules",
    runScripts: "outside-only",
  });
  dom.window.chrome = {
    storage: {
      local: store.api,
      onChanged: { addListener: (f) => store.listeners.push(f) },
    },
    runtime: { sendMessage: background(store) },
  };
  try {
    dom.window.eval(read("library.js"));
    await pause();
    const d = dom.window.document;
    assert.equal(d.querySelector("#rules-view").hidden, false);
    assert.equal(d.querySelectorAll('[role="tab"]').length, 2);
    assert.equal(d.querySelector("#posts-view"), null);
    assert.equal(d.querySelector("#legacy-recovery").hidden, false);
    assert.equal(d.querySelector("#legacy-count").textContent, "1");
    d.querySelector('[data-view="notes"]').click();
    assert.equal(d.querySelectorAll("#notes article").length, 50);
    d.querySelector("#show-more").click();
    assert.equal(d.querySelectorAll("#notes article").length, 55);
    d.querySelector("#query").value = "无匹配";
    d.querySelector("#query").dispatchEvent(new dom.window.Event("input"));
    assert.equal(d.querySelectorAll("#notes article").length, 0);
    d.querySelector('[data-view="notes"]').dispatchEvent(
      new dom.window.KeyboardEvent("keydown", {
        key: "ArrowRight",
        bubbles: true,
      }),
    );
    assert.equal(d.querySelector("#rules-view").hidden, false);
    assert.equal(dom.window.location.hash, "#rules");
    await store.api.remove("post:123");
    await pause();
    assert.equal(d.querySelector("#legacy-recovery").hidden, true);
  } finally {
    dom.window.close();
  }
});

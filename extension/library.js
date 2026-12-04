(() => {
  const M = createModel();
  const $ = (s) => document.querySelector(s);
  let state = {},
    view = location.hash === "#rules" ? "rules" : "notes",
    pageLimit = 50,
    rulesDirty = false,
    downloadUrl = null;
  const values = (prefix) =>
    Object.entries(state)
      .filter(([key]) => key.startsWith(prefix))
      .map(([, value]) => value);
  function report(text) {
    $("#status").textContent = text;
  }
  async function send(message) {
    const result = await chrome.runtime.sendMessage(message);
    if (!result?.ok) throw new Error(result?.error || "操作失败");
    return result;
  }
  function download(data, name, type) {
    if (downloadUrl) URL.revokeObjectURL(downloadUrl);
    downloadUrl = URL.createObjectURL(new Blob([data], { type }));
    const link = document.createElement("a");
    link.href = downloadUrl;
    link.download = name;
    link.textContent = name;
    report("已生成文件，若未自动下载可点击： ");
    $("#status").append(link);
    link.click();
  }
  function button(parent, label, action, disabled = false) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.disabled = disabled;
    b.onclick = action;
    parent.append(b);
    return b;
  }
  function edit(note) {
    const dialog = $("#editor");
    dialog.replaceChildren();
    dialog.dataset.dirty = "false";
    const title = document.createElement("h2");
    title.id = "editor-title";
    title.textContent = "@" + note.handle + " 的备注";
    dialog.setAttribute("aria-labelledby", title.id);
    dialog.append(title);
    const label = document.createElement("label");
    label.textContent = "账号备注";
    const input = document.createElement("textarea");
    input.name = "note";
    input.autocomplete = "off";
    input.maxLength = 5000;
    input.value = note.text || "";
    input.oninput = () => (dialog.dataset.dirty = "true");
    label.append(input);
    dialog.append(label);
    const status = document.createElement("p");
    status.setAttribute("role", "status");
    dialog.append(status);
    button(dialog, "取消", () => {
      if (
        dialog.dataset.dirty !== "true" ||
        confirm("还有未保存的改动，确认关闭？")
      )
        dialog.close();
    });
    const save = button(dialog, "保存备注", async () => {
      save.disabled = true;
      save.textContent = "保存中…";
      input.disabled = true;
      try {
        await send({
          type: "xkit-save-note",
          note: { handle: note.handle, text: input.value },
        });
        dialog.dataset.dirty = "false";
        dialog.close();
        await load();
        report("备注已保存");
      } catch (error) {
        status.textContent = error.message;
      } finally {
        save.disabled = false;
        save.textContent = "保存备注";
        input.disabled = false;
      }
    });
    dialog.showModal();
    input.focus();
  }
  function render() {
    const prefs = M.prefs(state),
      notes = values("note:"),
      legacy = values("post:");
    $("#total").textContent = notes.length + " 条账号备注";
    document.querySelectorAll("[data-view]").forEach((tab) => {
      const active = tab.dataset.view === view;
      tab.setAttribute("aria-selected", String(active));
      tab.tabIndex = active ? 0 : -1;
    });
    $("#notes-view").hidden = view !== "notes";
    $("#rules-view").hidden = view !== "rules";
    $("#module-state").textContent =
      view === "notes" && !prefs.notesEnabled
        ? "账号备注开关已关闭，已有备注仍保留。"
        : view === "rules" && !prefs.noiseEnabled
          ? "降噪开关已关闭，规则保留但暂不生效。"
          : "";
    $("#legacy-recovery").hidden = legacy.length === 0;
    $("#legacy-count").textContent = String(legacy.length);
    if (view === "rules") return;
    const terms = $("#query")
      .value.normalize("NFKC")
      .toLowerCase()
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    const matches = notes.filter((note) =>
      terms.every((term) =>
        (note.handle + " " + note.text)
          .normalize("NFKC")
          .toLowerCase()
          .includes(term),
      ),
    );
    const area = $("#notes");
    area.replaceChildren();
    $("#result-count").textContent =
      "匹配 " +
      matches.length +
      " 条 · 已显示 " +
      Math.min(pageLimit, matches.length) +
      " 条";
    $("#show-more").hidden = matches.length <= pageLimit;
    if (!matches.length) {
      const empty = document.createElement("p");
      empty.className = "empty";
      empty.textContent = notes.length
        ? "没有匹配备注，换个关键词试试。"
        : "还没有账号备注。去 X 点击用户名旁的「＋备注」。";
      area.append(empty);
    }
    for (const note of matches.slice(0, pageLimit)) {
      const card = document.createElement("article");
      const heading = document.createElement("a");
      heading.href = "https://x.com/" + note.handle;
      heading.target = "_blank";
      heading.rel = "noopener noreferrer";
      heading.textContent = "@" + note.handle;
      const text = document.createElement("p");
      text.textContent = note.text;
      const actions = document.createElement("div");
      actions.className = "actions";
      button(actions, "编辑备注", () => edit(note), !prefs.notesEnabled);
      button(actions, "删除备注", async () => {
        if (!confirm("删除这条本地账号备注？不会修改 X 账号。")) return;
        try {
          await send({ type: "xkit-delete", key: "note:" + note.handle });
          await load();
          report("备注已删除");
        } catch (error) {
          report(error.message);
        }
      });
      card.append(heading, text, actions);
      area.append(card);
    }
  }
  async function load() {
    state = (await chrome.storage.local.get(null)) || {};
    if (!rulesDirty) {
      const p = M.prefs(state);
      $("#keywords").value = p.noiseKeywords;
      $("#accounts").value = p.noiseAccounts;
      $("#allow").value = p.noiseAllow;
    }
    render();
  }
  function activate(next) {
    view = next === "rules" ? "rules" : "notes";
    pageLimit = 50;
    history.replaceState(null, "", "#" + view);
    render();
  }
  for (const tab of document.querySelectorAll("[data-view]")) {
    tab.onclick = () => activate(tab.dataset.view);
    tab.onkeydown = (event) => {
      const tabs = [...document.querySelectorAll("[data-view]")];
      let index = tabs.indexOf(tab);
      if (event.key === "ArrowRight" || event.key === "ArrowLeft")
        index = 1 - index;
      else if (event.key === "Home") index = 0;
      else if (event.key === "End") index = 1;
      else return;
      event.preventDefault();
      activate(tabs[index].dataset.view);
      tabs[index].focus();
    };
  }
  window.addEventListener("hashchange", () => activate(location.hash.slice(1)));
  $("#query").oninput = () => {
    pageLimit = 50;
    render();
  };
  $("#show-more").onclick = () => {
    pageLimit += 50;
    render();
  };
  $("#backup").onclick = () =>
    download(
      JSON.stringify(
        {
          app: "x-kit",
          schema: 2,
          createdAt: new Date().toISOString(),
          notes: values("note:"),
        },
        null,
        2,
      ),
      "x-kit-notes-" + Date.now() + ".json",
      "application/json",
    );
  $("#legacy-json").onclick = () =>
    download(
      JSON.stringify(
        {
          app: "x-kit",
          schema: 1,
          createdAt: new Date().toISOString(),
          posts: values("post:"),
          notes: values("note:"),
        },
        null,
        2,
      ),
      "x-kit-legacy-backup-" + Date.now() + ".json",
      "application/json",
    );
  $("#legacy-md").onclick = () =>
    download(
      M.markdown(values("post:")),
      "x-kit-legacy-posts.md",
      "text/markdown;charset=utf-8",
    );
  $("#import").onchange = async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    try {
      if (file.size > 9 * 1024 * 1024) throw new Error("备份超过 9 MB");
      const backup = JSON.parse(await file.text());
      M.validateBackup(backup);
      const result = await send({ type: "xkit-import", backup });
      await load();
      report(
        "已导入 " +
          result.added +
          " 条备注，跳过重复 " +
          result.skipped +
          " 条。" +
          (result.ignoredPosts ? "旧版收藏不再导入，请保留原备份文件。" : ""),
      );
    } catch (error) {
      report("导入失败：" + error.message);
    } finally {
      event.target.value = "";
    }
  };
  ["#keywords", "#accounts", "#allow"].forEach(
    (selector) =>
      ($(selector).oninput = () => {
        rulesDirty = true;
        report("规则有未保存的改动，点击“保存规则”后生效。");
      }),
  );
  $("#save-rules").onclick = async () => {
    const save = $("#save-rules");
    save.disabled = true;
    save.textContent = "保存中…";
    try {
      await chrome.storage.local.set({
        noiseKeywords: $("#keywords").value.slice(0, 6000),
        noiseAccounts: $("#accounts").value.slice(0, 6000),
        noiseAllow: $("#allow").value.slice(0, 6000),
      });
      rulesDirty = false;
      await load();
      report(
        !M.prefs(state).noiseEnabled
          ? "规则已保存，开启降噪开关后生效。"
          : !$("#keywords").value.trim() && !$("#accounts").value.trim()
            ? "规则已保存；当前没有折叠规则。"
            : "规则已保存，X 页面会立即生效。",
      );
    } catch (error) {
      report(error.message);
    } finally {
      save.disabled = false;
      save.textContent = "保存规则";
    }
  };
  $("#editor").addEventListener("cancel", (event) => {
    if (
      $("#editor").dataset.dirty === "true" &&
      !confirm("还有未保存的改动，确认关闭？")
    )
      event.preventDefault();
  });
  window.addEventListener("beforeunload", (event) => {
    if (
      rulesDirty ||
      ($("#editor").open && $("#editor").dataset.dirty === "true")
    ) {
      event.preventDefault();
      event.returnValue = "";
    }
  });
  chrome.storage.onChanged.addListener(() =>
    load().catch((error) => report(error.message)),
  );
  load().catch((error) => report(error.message));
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

})();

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
  /* MODEL_FACTORY */
})();

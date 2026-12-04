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

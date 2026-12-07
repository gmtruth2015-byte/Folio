import { openOutline, pinTableHeaders } from "./navigation.js";
import { documentFind } from "./find.js";
import { installContextMenu } from "./context-menu.js";
import { t, onLanguage, language, bindChrome } from "./i18n.js";
import "./style.css";
import { initLayout, stats } from "./layout.js";
import { FileTree, parentOf, normalize } from "./tree.js";
import { commandKeys, picker } from "./commands.js";
import { Tabs } from "./tabs.js";
import { listen } from "@tauri-apps/api/event";
import { settings } from "./settings.js";
import { splitProperties } from "./markdown.js";
import { invoke } from "@tauri-apps/api/core";
import { DOMParser as SchemaParser } from "@tiptap/pm/model";
import { EditorState } from "@tiptap/pm/state";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { icon } from "./icons.js";
import { mountEditor, blank, sample, escapeHtml } from "./editor.js";

for (const select of document.querySelectorAll("select[data-options]")) {
  for (const opt of document.getElementById(select.dataset.options).options)
    select.add(opt.cloneNode(true));
}
const $ = (selector) => document.querySelector(selector);
for (const el of document.querySelectorAll("[data-icon]"))
  el.outerHTML = icon(el.dataset.icon);
bindChrome(document.body);
if (!navigator.platform.toLowerCase().includes("mac"))
  document.querySelector("kbd").textContent = "Ctrl K";
let current = null,
  filterFavorites = false,
  listEpoch = 0,
  switchEpoch = 0,
  timer;
let folders = [],
  rows = [],
  pending = new Map(),
  saving = Promise.resolve();
const draftKey = (id) => "folio.draft." + id;
let statusKey = "Открытие…";
const status = (text) => {
  statusKey = text;
  $("#status").textContent = t(text);
};
function report(err) {
  $("#error").dataset.message = String(err);
  $("#error").textContent = t(String(err));
  $("#error").hidden = false;
  status("Требуется внимание");
}
function action(fn) {
  return (...args) =>
    Promise.resolve()
      .then(() => fn(...args))
      .catch(report);
}
let vault,
  baseText = "",
  liveText = "",
  prefix = "",
  sourceMode = false,
  syncing = false;
settings();
const editor = mountEditor(() => {
  if (!current) return;
  liveText = prefix + editor.getMarkdown();
  stage();
});
const find = documentFind(editor, () => !!current);
const updateHeaders = pinTableHeaders(editor);
function mode(raw) {
  if (raw !== sourceMode) find.replace.reset();
  updateHeaders();
  sourceMode = raw;
  $("#source").hidden = !raw;
  $("#editor").hidden = raw;
  $("#toolbar").hidden = raw;
  $("#sourceToggle").textContent = raw ? t("Визуально") : "Markdown";
  $("#sourceToggle").setAttribute("aria-pressed", String(raw));
  find.refresh(true);
}
function renderMarkdown(raw, forceSource) {
  find.replace.reset();
  const parts = splitProperties(raw);
  prefix = parts.prefix;
  $("#source").value = raw;
  loadContent(parts.body.trim() ? editor.markdown.parse(parts.body) : blank);
  mode(
    forceSource ??
      /!?(?:\[\[|!\[)|^\s*- \[[ xX]\]|^> \[!|^\[\^|%%|^```(?:dataview|mermaid)/m.test(
        parts.body,
      ),
  );
  liveText = raw;
}
$("#sourceToggle").onclick = action(() => {
  if (!current) return;
  if (sourceMode) renderMarkdown(liveText, false);
  else {
    $("#source").value = liveText;
    mode(true);
  }
});
$("#source").oninput = () => {
  liveText = $("#source").value;
  stage();
};

async function updateCloud() {
  const id = current;
  const field = $("#cloudState");
  if (!id) {
    field.textContent = "";
    return;
  }
  const value = await invoke("cloud_status", { id });
  if (id !== current) return;
  field.textContent =
    [
      "",
      t("iCloud · в очереди"),
      t("iCloud · отправка…"),
      t("iCloud · загружено"),
      t("iCloud · ошибка отправки"),
    ][value] || "";
  field.classList.toggle("cloud-error", value === 4);
  field.title =
    value === 4
      ? t(
          "Файл сохранён в папке. Проверьте сеть и учётную запись в настройках iCloud Drive.",
        )
      : t("Статус файла по данным macOS");
}
function countWords() {
  const plain = sourceMode ? liveText : editor.getText();
  $("#words").textContent = stats(plain);
  return plain;
}
function stage() {
  if (!current) return;
  const title = $("#title").value;
  const doc = {
    id: current,
    title,
    content: liveText,
    base: baseText,
    root: vault.root,
    plain: countWords(),
  };
  pending.set(current, doc);
  try {
    localStorage.setItem(draftKey(current), JSON.stringify(doc));
  } catch {
    /* The file save below remains active. */
  }
  $("#crumb").textContent = title || t("Без названия");
  const label = $(".note.selected span");
  if (label) label.textContent = $("#crumb").textContent;
  status("Сохранение…");
  clearTimeout(timer);
  timer = setTimeout(action(flush), 350);
}
function flush() {
  clearTimeout(timer);
  saving = saving
    .catch(() => {})
    .then(async () => {
      for (const [id, doc] of [...pending]) {
        const saved = await invoke("save_note", doc);
        tabs.names.set(id, saved.title);
        tabs.draw();
        if (id === current) {
          baseText = doc.content;
          if ($("#title").value === doc.title) {
            $("#title").value = saved.title;
            $("#crumb").textContent = saved.title;
          }
        }
        const newer = pending.get(id);
        if (newer && newer !== doc) {
          newer.base = doc.content;
          localStorage.setItem(draftKey(id), JSON.stringify(newer));
        }
        if (saved.conflict) {
          $("#notice").dataset.conflict = saved.title;
          $("#notice").textContent =
            t("Файл изменился снаружи. Ваши правки сохранены отдельно: ") +
            saved.title +
            ".md";
          $("#notice").hidden = false;
        }
        if (saved.title !== doc.title || saved.conflict) await refresh();
        if (pending.get(id) === doc) {
          pending.delete(id);
          localStorage.removeItem(draftKey(id));
        }
      }
      if (!pending.size) {
        status("Сохранено в папке");
        action(updateCloud)();
        $("#error").hidden = true;
      }
    });
  return saving;
}
const tabs = new Tabs(action(visit), action(closeTab));
const tree = new FileTree({
  open: action(openDoc),
  move: action(moveNote),
  organize: (row) => showMove(row),
});
initLayout(countWords);
function drawList() {
  const visible = rows.filter((r) => !filterFavorites || r.favorite);
  $("#count").textContent = visible.length;
  tree.render(
    $("#notes"),
    folders,
    visible,
    current,
    filterFavorites || !!$("#query").value,
  );
}
async function refresh() {
  const epoch = ++listEpoch;
  const result = await invoke("entries", { query: $("#query").value });
  if (epoch !== listEpoch) return;
  rows = result.notes;
  folders = result.folders.map(normalize);
  if (!folders.includes(tree.selected)) tree.selected = "";
  for (const row of rows) tabs.names.set(row.id, row.title);
  drawList();
}
function folderOptions(select, selected) {
  select.replaceChildren(new Option(t("Корень хранилища"), ""));
  for (const path of [...folders].sort((a, b) => a.localeCompare(b, language)))
    select.add(new Option(path, path));
  select.value = selected;
}
function folderDialog() {
  const d = $("#folderForm");
  folderOptions($("#parentFolder"), tree.selected);
  $("#folderName").value = "";
  d.querySelector("p").textContent = "";
  d.showModal();
  $("#folderName").focus();
}
function showMove(row) {
  const d = $("#moveForm");
  d.dataset.id = row.id;
  folderOptions($("#moveFolder"), parentOf(row.relative));
  d.querySelector("p").textContent = "";
  d.showModal();
}
async function moveNote(id, path) {
  await flush();
  await invoke("move_note", { id, folder: path });
  tree.select(path);
  await refresh();
}
for (const [id, fn] of [
  [
    "folderForm",
    async () => {
      const name = $("#folderName").value.trim(),
        parent = $("#parentFolder").value;
      await invoke("new_folder", { parent, name });
      tree.select([parent, name].filter(Boolean).join("/"));
      $("#query").value = "";
      selectFilter(false);
      await refresh();
    },
  ],
  [
    "moveForm",
    () => moveNote(Number($("#moveForm").dataset.id), $("#moveFolder").value),
  ],
]) {
  const d = document.getElementById(id);
  d.querySelector("form").onsubmit = async (e) => {
    e.preventDefault();
    try {
      await fn();
      d.close();
    } catch (err) {
      d.querySelector("p").textContent = t(String(err));
    }
  };
}
$("#newFolder").onclick = folderDialog;
for (const b of document.querySelectorAll("[data-dismiss]"))
  b.onclick = () => b.closest("dialog").close();
function stash() {
  if (current)
    tabs.views.set(current, {
      text: liveText,
      state: editor.state,
      source: sourceMode,
      scroll: $("#scroll").scrollTop,
      caret: $("#source").selectionStart,
    });
}
async function visit(id) {
  if (id > 0) return openDoc(id);
  ++switchEpoch;
  await flush();
  stash();
  empty();
  if (id < 0) tabs.select(id);
  drawList();
}
async function closeTab(id = tabs.active) {
  if (id === undefined) return;
  await flush();
  const active = tabs.active === id;
  tabs.remove(id);
  if (active) {
    current = null;
    await visit(tabs.active);
  }
}
async function blankTab() {
  ++switchEpoch;
  await flush();
  stash();
  empty();
  tabs.blank();
  drawList();
  $("#pickDoc").focus();
}
async function quickOpen() {
  const { notes } = await invoke("entries", { query: "" });
  picker(
    t("Открыть документ"),
    notes.map((r) => ({
      name: r.relative || r.title,
      run: action(() => openDoc(r.id)),
    })),
  );
}
$("#outlineButton").onclick = () => openOutline(editor);
$("#addTab").onclick = action(blankTab);
$("#pickDoc").onclick = action(quickOpen);
$("#blankDoc").onclick = action(() => newDoc());
function loadContent(content) {
  editor.commands.setContent(content, {
    emitUpdate: false,
    errorOnInvalidContent: typeof content !== "string",
  });
  // Each document gets an independent undo stack.
  const state = editor.state;
  editor.view.updateState(
    EditorState.create({
      doc: state.doc,
      plugins: state.plugins,
      schema: state.schema,
    }),
  );
  editor.commands.setTextSelection(1);
}
async function openDoc(id) {
  const turn = ++switchEpoch;
  await flush();
  const [title, content] = await invoke("read_note", { id });
  if (turn !== switchEpoch) return;
  stash();
  const latest = pending.get(id);
  baseText = content;
  const remembered = tabs.views.get(id);
  const raw = latest?.content ?? content;
  renderMarkdown(raw, remembered?.source);
  if (remembered?.text === raw && !remembered.source)
    editor.view.updateState(remembered.state);
  if (remembered?.source)
    $("#source").setSelectionRange(remembered.caret, remembered.caret);
  for (const id of ["star", "history", "sourceToggle", "export"])
    document.getElementById(id).disabled = false;
  $("#docActions").hidden = false;
  $("footer").hidden = false;
  $("article").hidden = false;
  $("#startPage").hidden = true;
  $("#toolbar").hidden = sourceMode;
  tabs.select(id, latest?.title ?? title);
  editor.setEditable(true, false);
  $("#title").disabled = false;
  $("#source").disabled = false;
  current = id;
  $("#outlineButton").disabled = $("#findButton").disabled = false;
  find.refresh(true);
  action(updateCloud)();
  $("#title").value = latest?.title ?? title;
  $("#crumb").textContent = $("#title").value || t("Без названия");
  localStorage.setItem("folio.current", id);
  $("#scroll").scrollTop = remembered?.scroll || 0;
  countWords();
  await refresh();
  if (turn !== switchEpoch) return;
  const row =
    rows.find((r) => r.id === id) ??
    (await invoke("entries", { query: "" })).notes.find((r) => r.id === id);
  tree.select(parentOf(row?.relative));
  drawList();
  $("#star").classList.toggle("on", !!row?.favorite);
  $("#star").setAttribute("aria-pressed", String(!!row?.favorite));
}
function selectFilter(value) {
  filterFavorites = value;
  $("#all").classList.toggle("active", !value);
  $("#stars").classList.toggle("active", value);
  drawList();
}
async function newDoc(title = "", content = blank, plain = "") {
  await flush();
  const id = await invoke("create_note", {
    title: title || (language === "en" ? t("Без названия") : ""),
    content:
      typeof content === "string"
        ? content
        : editor.markdown.serialize(content),
    plain,
    folder: tree.selected,
  });
  $("#query").value = "";
  selectFilter(false);
  await openDoc(id);
  $("#title").focus();
}
$("#new").onclick = action(() => newDoc());
$("#title").oninput = stage;
$("#title").onkeydown = (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    editor.commands.focus("start");
  }
};
$("#all").onclick = () => selectFilter(false);
$("#stars").onclick = () => selectFilter(true);
$("#query").oninput = action(async () => {
  await flush();
  await refresh();
});

$("#star").onclick = action(async () => {
  const id = current;
  const value = !$("#star").classList.contains("on");
  await invoke("favorite", { id, value });
  if (id === current) {
    $("#star").classList.toggle("on", value);
    $("#star").setAttribute("aria-pressed", String(value));
  }
  await refresh();
});
$("#export").onclick = action(async () => {
  if (!current) return;
  if (sourceMode)
    loadContent(editor.markdown.parse(splitProperties(liveText).body));
  const title = $("#title").value || t("Без названия");
  const html =
    '<!doctype html><html lang="ru"><meta charset="utf-8"><title>' +
    escapeHtml(title) +
    "</title><style>body{max-width:52em;margin:3em auto;padding:0 2em;font:18px/1.6 Georgia,serif}table{border-collapse:collapse;table-layout:fixed;width:100%}td,th{border:1px solid #999;padding:.5em;vertical-align:top;overflow-wrap:anywhere}td p,th p{margin:0}th{background:#edf1e9;text-align:left}</style><h1>" +
    escapeHtml(title) +
    "</h1>" +
    editor.getHTML() +
    "</html>";
  await flush();
  if (await invoke("export_html", { title, html }))
    status("Документ экспортирован");
});
$("#import").onclick = () => $("#file").click();
$("#file").onchange = action(async () => {
  const file = $("#file").files[0];
  if (!file) return;
  $("#file").value = "";
  const raw = await file.text();
  let title = file.name.replace(/\.[^.]+$/, "");
  if (/\.md$/i.test(file.name)) {
    await newDoc(title, raw, raw);
    return;
  }
  const html = /\.html?$/i.test(file.name)
    ? raw
    : raw
        .split(/\r?\n/)
        .map((line) => "<p>" + escapeHtml(line) + "</p>")
        .join("");
  const source = new DOMParser().parseFromString(html, "text/html");
  if (source.title) title = source.title;
  if (
    source.body.firstElementChild?.matches("h1") &&
    source.body.firstElementChild.textContent === title
  )
    source.body.firstElementChild.remove();
  source
    .querySelectorAll("script,style,iframe,object")
    .forEach((el) => el.remove());
  const doc = SchemaParser.fromSchema(editor.schema).parse(source.body);
  await newDoc(title, doc.toJSON(), doc.textBetween(0, doc.content.size, "\n"));
});
$("#history").onclick = action(async () => {
  await flush();
  const versions = await invoke("versions", { id: current });
  $("#versions").replaceChildren();
  if (!versions.length)
    $("#versions").textContent = t("Здесь появятся предыдущие редакции.");
  for (const v of versions) {
    const b = document.createElement("button");
    b.textContent =
      new Date(v.saved * 1000).toLocaleString(language) +
      " · " +
      (v.title || t("Без названия"));
    b.onclick = action(async () => {
      const [title, content] = await invoke("read_version", { id: v.id });
      await newDoc(
        (title || t("Без названия")) + t(" (копия)"),
        content,
        content,
      );
      $("#dialog").close();
    });
    $("#versions").append(b);
  }
  $("#dialog").showModal();
});
$("#closeDialog").onclick = () => $("#dialog").close();
async function trashNote(id) {
  const app = $("#app");
  if (app.inert) return;
  app.inert = true;
  try {
    await flush();
    await invoke("trash_note", { id });
    await closeTab(id);
    tabs.closed = tabs.closed.filter((closed) => closed !== id);
    await refresh();
  } finally {
    app.inert = false;
  }
}
async function drawTrash() {
  const entries = await invoke("list_trash"),
    list = $("#trashList");
  list.replaceChildren();
  if (!entries.length) list.textContent = t("Корзина пуста.");
  for (const entry of entries) {
    const line = document.createElement("div"),
      path = document.createElement("span"),
      button = document.createElement("button");
    line.className = "trash-entry";
    path.textContent = entry.relative;
    button.textContent = t("Восстановить");
    button.onclick = async () => {
      button.disabled = true;
      try {
        const restored = await invoke("restore_note", { key: entry.key });
        await refresh();
        await drawTrash();
        $("#trashStatus").textContent = t("Восстановлено: ") + restored;
      } catch (err) {
        $("#trashStatus").textContent = t(String(err));
        button.disabled = false;
      }
    };
    line.append(path, button);
    list.append(line);
  }
}
$("#trashButton").onclick = action(async () => {
  await drawTrash();
  $("#trashStatus").textContent = "";
  $("#trashDialog").showModal();
});
const neighbor = (step) => {
  if (tabs.ids.length)
    return visit(
      tabs.ids[
        (tabs.ids.indexOf(tabs.active) + step + tabs.ids.length) %
          tabs.ids.length
      ],
    );
};
const runCommand = commandKeys({
  new: action(() => newDoc()),
  tab: action(blankTab),
  open: action(quickOpen),
  "close-tab": action(() => closeTab()),
  reopen: action(async () => {
    const id = tabs.closed.pop();
    if (id) await openDoc(id);
  }),
  next: action(() => neighbor(1)),
  previous: action(() => neighbor(-1)),
  number: action((n) => {
    const id = n === 9 ? tabs.ids.at(-1) : tabs.ids[n - 1];
    if (id) return visit(id);
  }),
  save: action(flush),
  find: find.open,
  replace: () => find.replace.open(),
  outline: () => {
    if (current) openOutline(editor);
  },
  search: () => {
    if ($("#library").hidden) $("#focus").click();
    $("#query").focus();
  },
  folder: folderDialog,
  sidebar: () => $("#focus").click(),
  compact: () => $("#compact").click(),
  settings: () => {
    if (!$("#settings").open) $("#settingsBtn").click();
  },
});
listen("folio-command", ({ payload }) => {
  if ($("#welcome").open) {
    if (payload === "close-tab" && !$("#finishWelcome").disabled)
      $("#finishWelcome").click();
    return;
  }
  const modal = document.querySelector("dialog[open]");
  if (payload === "close-tab" && modal) {
    modal.close();
    return;
  }
  if (!modal || payload === "settings") runCommand(payload);
}).catch(report);
function empty() {
  find.close();
  $("#outlineButton").disabled = $("#findButton").disabled = true;
  current = null;
  $("#cloudState").textContent = "";
  baseText = liveText = "";
  loadContent(blank);
  mode(false);
  for (const id of ["star", "history", "sourceToggle", "export"])
    document.getElementById(id).disabled = true;
  $("#docActions").hidden = true;
  $("footer").hidden = true;
  $("article").hidden = true;
  $("#toolbar").hidden = true;
  $("#startPage").hidden = false;
  editor.setEditable(false, false);
  $("#title").value = "";
  $("#title").disabled = true;
  $("#crumb").textContent = "";
  countWords();
}
async function describeVault() {
  vault = await invoke("vault_path");
  tree.use(vault.root);
  for (const select of [$("#vaultSelect"), $("#welcomeVault")]) {
    select.replaceChildren();
    for (const path of new Set([vault.cloud, ...vault.paths, vault.root])) {
      const option = new Option(
        path === vault.cloud ? "iCloud Drive / Folio" : path,
        path,
      );
      option.title = path;
      select.add(option);
    }
    select.value = vault.root;
    select.title = vault.root;
  }
  drawVaultHint();
  $("#vaultPath").textContent = vault.root;
  $("#vaultName").textContent =
    vault.root === vault.cloud
      ? "iCloud Drive / Folio"
      : vault.root.split(/[\\/]/).pop();
}
async function activate(seed = false) {
  await describeVault();
  $("#query").value = "";
  selectFilter(false);
  await refresh();
  const restored = tabs.restore(vault.root, rows);
  if (restored && (!tabs.active || tabs.active < 0)) empty();
  else if (rows.length) {
    const last = Number(localStorage.getItem("folio.current"));
    await openDoc(
      tabs.active ?? rows.find((r) => r.id === last)?.id ?? rows[0].id,
    );
  } else if (
    seed &&
    vault.available &&
    vault.root === vault.cloud &&
    !localStorage.getItem("folio.seeded")
  ) {
    loadContent(sample);
    await newDoc("Дом у воды", editor.getJSON(), editor.getText());
    localStorage.setItem("folio.seeded", "1");
    $("#title").blur();
  } else empty();
  if (!vault.available) {
    report(
      "Хранилище недоступно. Включите iCloud Drive или подключите папку в настройках.",
    );
  }
}
function drawVaultHint() {
  if (!vault) return;
  $("#welcomeVaultHint").textContent = t(
    vault.available
      ? "Здесь хранятся файлы .md. Можно выбрать папку Obsidian."
      : "Папка недоступна. Выберите другую папку или подключите хранилище.",
  );
}
onLanguage(() => {
  drawVaultHint();
  if (!$("#welcomeError").hidden)
    $("#welcomeError").textContent = t($("#welcomeError").dataset.message);
});
const welcomeKey = "folio.welcome.completed";
let workspaceReady = false;
function openWelcome() {
  const dialog = $("#welcome");
  $("#welcomeError").hidden = true;
  dialog.showModal();
  return new Promise((resolve) =>
    dialog.addEventListener(
      "close",
      () => {
        localStorage.setItem(welcomeKey, "1");
        resolve();
      },
      { once: true },
    ),
  );
}
$("#finishWelcome").onclick = () => $("#welcome").close();
$("#welcome").oncancel = (e) => {
  if ($("#finishWelcome").disabled) e.preventDefault();
};
$("#reopenWelcome").onclick = async () => {
  $("#settings").close();
  await openWelcome();
  $("#settingsBtn").focus();
};
async function changeVault(pick, path) {
  const app = $("#app"),
    welcome = $("#welcome").open;
  const wasInert = app.inert;
  app.inert = true;
  syncing = true;
  for (const el of [
    $("#welcomeChoose"),
    $("#welcomeVault"),
    $("#finishWelcome"),
  ])
    el.disabled = true;
  $("#welcomeError").hidden = true;
  try {
    await flush();
    if (pick) {
      if (!(await invoke("choose_vault"))) return;
    } else await invoke("switch_vault", { path });
    if (workspaceReady) {
      ++switchEpoch;
      current = null;
      await describeVault();
      await recoverDrafts();
      await activate();
    }
    if (!welcome) $("#settings").close();
  } catch (err) {
    if (!welcome) throw err;
    $("#welcomeError").dataset.message = String(err);
    $("#welcomeError").textContent = t(String(err));
    $("#welcomeError").hidden = false;
  } finally {
    try {
      await describeVault();
    } finally {
      app.inert = wasInert;
      syncing = false;
      for (const el of [
        $("#welcomeChoose"),
        $("#welcomeVault"),
        $("#finishWelcome"),
      ])
        el.disabled = false;
    }
  }
}
$("#chooseVault").onclick = $("#welcomeChoose").onclick = action(() =>
  changeVault(true),
);
for (const select of [$("#vaultSelect"), $("#welcomeVault")])
  select.onchange = action(() => changeVault(false, select.value));
async function syncDisk() {
  if (!vault || syncing || pending.size || document.hidden || $("#app").inert)
    return;
  syncing = true;
  try {
    await updateCloud();
    const turn = switchEpoch,
      id = current;
    await refresh();
    if (turn !== switchEpoch || pending.size) return;
    if (!id) return;
    if (!$("#query").value && !rows.some((r) => r.id === id)) {
      tabs.remove(id);
      current = null;
      await visit(tabs.active);
      return;
    }
    const [title, text] = await invoke("read_note", { id });
    if (turn === switchEpoch && !pending.size && baseText !== text) {
      baseText = text;
      renderMarkdown(text, sourceMode || undefined);
      $("#title").value = title;
      countWords();
      status("Обновлено из файла");
    }
  } finally {
    syncing = false;
  }
}
$("#rescan").onclick = action(syncDisk);
async function recoverDrafts() {
  for (const key of Object.keys(localStorage).filter((k) =>
    k.startsWith("folio.draft."),
  )) {
    const doc = JSON.parse(localStorage.getItem(key));
    if (doc.root === vault.root) pending.set(doc.id, doc);
  }
  await flush();
}
async function start() {
  $("#app").inert = true;
  try {
    await describeVault();
    await recoverDrafts();
    if (!localStorage.getItem(welcomeKey)) {
      await openWelcome();
      await recoverDrafts();
    }
    await activate(true);
    workspaceReady = true;
  } finally {
    $("#app").inert = false;
  }
  window.addEventListener("focus", action(syncDisk));
  setInterval(action(syncDisk), 8000);
  await getCurrentWindow().onCloseRequested(async (e) => {
    e.preventDefault();
    try {
      await flush();
      await getCurrentWindow().destroy();
    } catch (err) {
      report(err);
    }
  });
}
$("#notice").onclick = () => ($("#notice").hidden = true);

installContextMenu(
  editor,
  (target) => {
    const item = (label, run) => ({ label, run });
    const tab = target.closest("[data-tab-id]");
    if (tab)
      return [
        item("Новая вкладка", blankTab),
        item("Закрыть вкладку", () => closeTab(Number(tab.dataset.tabId))),
      ];
    const note = target.closest("[data-note-id]");
    if (note) {
      const row = rows.find((r) => r.id === Number(note.dataset.noteId));
      if (!row) return [];
      return [
        item("Открыть документ", () => openDoc(row.id)),
        item("Изменить название", async () => {
          await openDoc(row.id);
          $("#title").focus();
          $("#title").select();
        }),
        item("Переместить в папку…", () => showMove(row)),
        item(
          row.favorite ? "Удалить из избранного" : "Добавить в избранное",
          async () => {
            const value = !row.favorite;
            await invoke("favorite", { id: row.id, value });
            if (current === row.id) {
              $("#star").classList.toggle("on", value);
              $("#star").setAttribute("aria-pressed", String(value));
            }
            await refresh();
          },
        ),
        item("В корзину", () => trashNote(row.id)),
      ];
    }
    const folder = target.closest("[data-folder]");
    if (folder) {
      const select = () => {
        tree.select(folder.dataset.folder);
        drawList();
      };
      return [
        item("Новый документ в папке", () => {
          select();
          return newDoc();
        }),
        item("Новая подпапка", () => {
          select();
          folderDialog();
        }),
      ];
    }
    if (target.closest("dialog")) return [];
    return [
      item("Новый документ", () => newDoc()),
      item("Открыть документ", quickOpen),
      item("Настройки", () => runCommand("settings")),
    ];
  },
  report,
);
onLanguage(() => {
  if (!$("#error").hidden)
    $("#error").textContent = t($("#error").dataset.message);
  if (!$("#notice").hidden)
    $("#notice").textContent =
      t("Файл изменился снаружи. Ваши правки сохранены отдельно: ") +
      $("#notice").dataset.conflict +
      ".md";
  status(statusKey);
  countWords();
  tabs.draw();
  drawList();
  mode(sourceMode);
  if (!current) $("#toolbar").hidden = true;
  if (current) action(updateCloud)();
  invoke("set_ui_language", { language }).catch(report);
});
start().catch(report);

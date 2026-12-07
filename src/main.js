import "./style.css";
import { settings } from "./settings.js";
import { splitProperties } from "./markdown.js";
import { invoke } from "@tauri-apps/api/core";
import { DOMParser as SchemaParser } from "@tiptap/pm/model";
import { EditorState } from "@tiptap/pm/state";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { icon } from "./icons.js";
import { mountEditor, blank, sample, escapeHtml } from "./editor.js";

const $ = (selector) => document.querySelector(selector);
for (const el of document.querySelectorAll("[data-icon]"))
  el.outerHTML = icon(el.dataset.icon);
if (!navigator.platform.toLowerCase().includes("mac"))
  document.querySelector("kbd").textContent = "Ctrl K";
let current = null,
  filterFavorites = false,
  listEpoch = 0,
  switchEpoch = 0,
  timer;
let rows = [],
  pending = new Map(),
  saving = Promise.resolve();
const draftKey = (id) => "folio.draft." + id;
const status = (text) => ($("#status").textContent = text);
function report(err) {
  $("#error").textContent = String(err);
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
function mode(raw) {
  sourceMode = raw;
  $("#source").hidden = !raw;
  $("#editor").hidden = raw;
  $("#toolbar").hidden = raw;
  $("#sourceToggle").textContent = raw ? "Визуально" : "Markdown";
  $("#sourceToggle").setAttribute("aria-pressed", String(raw));
}
function renderMarkdown(raw, forceSource) {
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
      "iCloud · в очереди",
      "iCloud · отправка…",
      "iCloud · загружено",
      "iCloud · ошибка отправки",
    ][value] || "";
  field.classList.toggle("cloud-error", value === 4);
  field.title =
    value === 4
      ? "Файл сохранён в папке. Проверьте сеть и учётную запись в настройках iCloud Drive."
      : "Статус файла по данным macOS";
}
function countWords() {
  const plain = sourceMode ? liveText : editor.getText();
  $("#words").textContent =
    "Слов · " +
    (plain.match(/[\p{L}\p{N}]+(?:[-’'][\p{L}\p{N}]+)*/gu) || []).length;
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
  $("#crumb").textContent = title || "Без названия";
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
          $("#notice").textContent =
            "Файл изменился снаружи. Ваши правки сохранены отдельно: " +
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
function drawList() {
  const visible = rows.filter((r) => !filterFavorites || r.favorite);
  $("#notes").replaceChildren();
  $("#count").textContent = visible.length;
  for (const row of visible) {
    const btn = document.createElement("button");
    btn.className = "note";
    btn.classList.toggle("selected", row.id === current);
    btn.innerHTML = icon("file-text");
    const name = document.createElement("span");
    name.textContent =
      row.relative?.replace(/\.md$/i, "") || row.title || "Без названия";
    btn.title = row.relative || row.title;
    btn.append(name);
    btn.onclick = action(() => openDoc(row.id));
    $("#notes").append(btn);
  }
  if (!visible.length) {
    const p = document.createElement("p");
    p.className = "empty";
    p.textContent = $("#query").value
      ? "Ничего не найдено"
      : "Здесь пока нет документов";
    $("#notes").append(p);
  }
}
async function refresh() {
  const epoch = ++listEpoch;
  const found = await invoke("entries", { query: $("#query").value });
  if (epoch !== listEpoch) return;
  rows = found;
  drawList();
}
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
  const latest = pending.get(id);
  baseText = content;
  renderMarkdown(latest?.content ?? content);
  editor.setEditable(true, false);
  $("#title").disabled = false;
  $("#source").disabled = false;
  current = id;
  action(updateCloud)();
  $("#title").value = latest?.title ?? title;
  $("#crumb").textContent = $("#title").value || "Без названия";
  localStorage.setItem("folio.current", id);
  $("#scroll").scrollTop = 0;
  countWords();
  await refresh();
  if (turn !== switchEpoch) return;
  const row =
    rows.find((r) => r.id === id) ??
    (await invoke("entries", { query: "" })).find((r) => r.id === id);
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
    title,
    content:
      typeof content === "string"
        ? content
        : editor.markdown.serialize(content),
    plain,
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
$("#focus").onclick = () => $("#app").classList.toggle("focused");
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
  const title = $("#title").value || "Без названия";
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
    $("#versions").textContent = "Здесь появятся предыдущие редакции.";
  for (const v of versions) {
    const b = document.createElement("button");
    b.textContent =
      new Date(v.saved * 1000).toLocaleString("ru") +
      " · " +
      (v.title || "Без названия");
    b.onclick = action(async () => {
      const [title, content] = await invoke("read_version", { id: v.id });
      await newDoc((title || "Без названия") + " (копия)", content, content);
      $("#dialog").close();
    });
    $("#versions").append(b);
  }
  $("#dialog").showModal();
});
$("#closeDialog").onclick = () => $("#dialog").close();
document.addEventListener("keydown", (e) => {
  if (!(e.metaKey || e.ctrlKey)) return;
  const handlers = {
    KeyS: () => flush(),
    KeyN: () => newDoc(),
    KeyK: () => {
      $("#app").classList.remove("focused");
      $("#query").focus();
    },
  };
  if (!e.altKey && !e.shiftKey && handlers[e.code]) {
    e.preventDefault();
    action(handlers[e.code])();
  }
});
function empty() {
  current = null;
  $("#cloudState").textContent = "";
  baseText = liveText = "";
  loadContent(blank);
  mode(false);
  editor.setEditable(false, false);
  $("#title").value = "";
  $("#title").disabled = true;
  $("#crumb").textContent = "Нет открытого документа";
  countWords();
}
async function describeVault() {
  vault = await invoke("vault_path");
  const select = $("#vaultSelect");
  select.replaceChildren();
  for (const path of new Set([vault.cloud, ...vault.paths, vault.root])) {
    select.add(
      new Option(path === vault.cloud ? "iCloud Drive / Folio" : path, path),
    );
  }
  select.value = vault.root;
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
  if (rows.length) {
    const last = Number(localStorage.getItem("folio.current"));
    await openDoc(rows.find((r) => r.id === last)?.id ?? rows[0].id);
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
async function changeVault(pick) {
  await flush();
  const app = $("#app");
  app.inert = true;
  syncing = true;
  try {
    if (pick) {
      if (!(await invoke("choose_vault"))) return;
    } else await invoke("switch_vault", { path: $("#vaultSelect").value });
    ++switchEpoch;
    current = null;
    await activate();
    $("#settings").close();
  } finally {
    app.inert = false;
    syncing = false;
    await describeVault();
  }
}
$("#chooseVault").onclick = action(() => changeVault(true));
$("#vaultSelect").onchange = action(() => changeVault(false));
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
    if (!id) {
      if (rows.length) await openDoc(rows[0].id);
      return;
    }
    if (!$("#query").value && !rows.some((r) => r.id === id)) {
      if (rows.length) await openDoc(rows[0].id);
      else empty();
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
async function start() {
  $("#app").inert = true;
  try {
    await describeVault();
    for (const key of Object.keys(localStorage).filter((k) =>
      k.startsWith("folio.draft."),
    )) {
      const doc = JSON.parse(localStorage.getItem(key));
      if (doc.root === vault.root) pending.set(doc.id, doc);
    }
    await flush();
    await activate(true);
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
start().catch(report);

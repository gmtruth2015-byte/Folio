import { Editor } from "@tiptap/core";
import { tableActions } from "./table-actions.js";
import { t, bindChrome, onLanguage } from "./i18n.js";
import { Markdown } from "@tiptap/markdown";
import {
  ManuscriptTableView,
  paragraphGaps,
  setParagraphGap,
  toggleParagraphAlignment,
} from "./table-layout.js";
import { PortableTable } from "./markdown.js";
import StarterKit from "@tiptap/starter-kit";
import { TableKit } from "@tiptap/extension-table";
import { icon } from "./icons.js";

export const sample =
  "<p>Я записываю эту сцену с конца. Сначала появляется дом, потом скрипит калитка, и только тогда становится слышно реку.</p><h2>План сцены</h2><table><tbody><tr><th>Фрагмент</th><th>Деталь</th></tr><tr><td>Возвращение</td><td>Героиня узнаёт дом по запаху мокрых досок.</td></tr><tr><td>У реки</td><td>На берегу осталась одна перевёрнутая лодка.</td></tr><tr><td>Встреча</td><td>Из открытого окна доносится знакомый голос.</td></tr></tbody></table><h2>Первый набросок</h2><p>К вечеру вода поднялась до нижней ступеньки. Вера поставила сумку на крыльцо и прислушалась.</p>";
export const blank = { type: "doc", content: [{ type: "paragraph" }] };
export const escapeHtml = (text) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

export function pasteGrid(view, text) {
  if (!text?.includes("\t")) return false;
  const rows = text
    .replace(/\r\n?/g, "\n")
    .replace(/\n$/, "")
    .split("\n")
    .map((row) => row.split("\t"));
  const html = rows
    .map(
      (row) =>
        "<tr>" +
        row.map((cell) => "<td>" + escapeHtml(cell) + "</td>").join("") +
        "</tr>",
    )
    .join("");
  view.pasteHTML("<table>" + html + "</table>");
  return true;
}

export function mountEditor(onUpdate) {
  const toolbar = document.querySelector("#toolbar");
  const menu = document.querySelector("#menu");
  const controls = [];
  const editor = new Editor({
    element: document.querySelector("#editor"),
    extensions: [
      StarterKit.configure({ link: { openOnClick: false } }),
      TableKit.configure({ table: false }),
      PortableTable.configure({
        resizable: true,
        cellMinWidth: 56,
        View: ManuscriptTableView,
      }),
      Markdown,
    ],
    content: blank,
    editorProps: {
      attributes: {
        "aria-label": "Текст документа",
        role: "textbox",
        "aria-multiline": "true",
      },
      handlePaste(view, event) {
        const data = event.clipboardData;
        const text = data?.getData("text/plain");
        return !data?.getData("text/html") && pasteGrid(view, text);
      },
    },
    onUpdate: ({ editor }) => onUpdate(editor),
    onTransaction: () => queueMicrotask(sync),
  });
  function button(label, graphic, action, active, available, caption = "") {
    const b = document.createElement("button");
    b.title = label;
    b.ariaLabel = label;
    b.innerHTML = icon(graphic);
    if (caption) b.append(caption);
    b.onmousedown = (e) => e.preventDefault();
    b.onclick = () => action(b);
    toolbar.append(b);
    controls.push({ b, active, available });
    return b;
  }
  function divider() {
    const el = document.createElement("span");
    el.className = "sep";
    toolbar.append(el);
  }
  function command(name, ...args) {
    return editor
      .chain()
      .focus()
      [name](...args)
      .run();
  }
  button(
    "Отменить",
    "undo-2",
    () => command("undo"),
    null,
    () => editor.can().undo(),
  );
  button(
    "Повторить",
    "redo-2",
    () => command("redo"),
    null,
    () => editor.can().redo(),
  );
  divider();
  const style = document.createElement("select");
  style.ariaLabel = "Стиль абзаца";
  ["Абзац", "Заголовок 1", "Заголовок 2", "Заголовок 3"].forEach((s, i) =>
    style.add(new Option(s, i)),
  );
  style.onchange = () =>
    Number(style.value)
      ? command("setHeading", { level: Number(style.value) })
      : command("setParagraph");
  toolbar.append(style);
  divider();
  for (const [label, graphic, name, mark] of [
    ["Полужирный", "bold", "toggleBold", "bold"],
    ["Курсив", "italic", "toggleItalic", "italic"],
    ["Подчёркнутый", "underline", "toggleUnderline", "underline"],
    ["Маркированный список", "list", "toggleBulletList", "bulletList"],
    ["Нумерованный список", "list-ordered", "toggleOrderedList", "orderedList"],
    ["Цитата", "quote", "toggleBlockquote", "blockquote"],
  ])
    button(
      label,
      graphic,
      () => command(name),
      () => editor.isActive(mark),
    );
  divider();
  function popup(anchor) {
    menu.replaceChildren();
    menu.hidden = false;
    const rect = anchor.getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(rect.left, innerWidth - 230)) + "px";
    menu.style.top = rect.bottom + 5 + "px";
    menu.style.maxHeight = Math.max(50, innerHeight - rect.bottom - 13) + "px";
    menu.onmousedown = (e) => e.preventDefault();
  }
  function close() {
    menu.hidden = true;
  }
  button(
    "Вставить таблицу",
    "table-2",
    (anchor) => {
      popup(anchor);
      const label = document.createElement("div");
      label.className = "grid-label";
      label.textContent = t("Столбцы × строки");
      const grid = document.createElement("div");
      grid.className = "grid";
      menu.append(label, grid);
      for (let row = 1; row <= 6; row++)
        for (let col = 1; col <= 6; col++) {
          const b = document.createElement("button");
          b.ariaLabel = col + " × " + row;
          b.onmouseover = b.onfocus = () => {
            label.textContent = b.ariaLabel;
            [...grid.children].forEach((c, i) =>
              c.classList.toggle("lit", i % 6 < col && Math.floor(i / 6) < row),
            );
          };
          b.onclick = () => {
            command("insertTable", {
              rows: row,
              cols: col,
              withHeaderRow: true,
            });
            close();
          };
          grid.append(b);
        }
    },
    null,
    () => !editor.isActive("table"),
    "Таблица",
  );
  const editTable = button(
    "Действия с таблицей",
    "rows-3",
    (anchor) => {
      popup(anchor);
      for (const item of tableActions(editor)) {
        const b = document.createElement("button");
        b.textContent = t(item.label);
        b.disabled = item.enabled === false;
        b.onclick = () => {
          item.run();
          close();
        };
        menu.append(b);
      }
    },
    null,
    null,
    "Ячейки",
  );
  const alignLabel = "Выровнять абзацы по столбцам";
  const align = button(
    alignLabel,
    "align-paragraphs",
    () => toggleParagraphAlignment(editor),
    () => !!editor.getAttributes("table").alignParagraphs,
    null,
    "Выровнять абзацы",
  );

  const gap = document.createElement("select");
  gap.ariaLabel = gap.title = "Интервал между абзацами в таблице";
  for (const [value, label] of paragraphGaps) gap.add(new Option(label, value));
  gap.onchange = () => setParagraphGap(editor, gap.value);
  toolbar.append(gap);

  function sync() {
    for (const { b, active, available } of controls) {
      if (active) b.classList.toggle("on", active());
      if (available) b.disabled = !available();
    }
    style.value = editor.isActive("heading")
      ? editor.getAttributes("heading").level
      : 0;
    const inTable = editor.isActive("table");
    for (const control of [editTable, align, gap]) control.hidden = !inTable;
    align.setAttribute(
      "aria-pressed",
      String(!!editor.getAttributes("table").alignParagraphs),
    );
    gap.value = editor.getAttributes("table").paragraphGap ?? "";
  }
  document.addEventListener("pointerdown", (e) => {
    if (!menu.contains(e.target)) close();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") close();
  });
  bindChrome(toolbar);
  onLanguage(() => {
    editor.view.dom.setAttribute("aria-label", t("Текст документа"));
    close();
  });
  sync();
  return editor;
}

import { Editor } from "@tiptap/core";
import { selectedRect, moveTableRow, moveTableColumn } from "@tiptap/pm/tables";
import { Markdown } from "@tiptap/markdown";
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

export function mountEditor(onUpdate) {
  const toolbar = document.querySelector("#toolbar");
  const menu = document.querySelector("#menu");
  const controls = [];
  const editor = new Editor({
    element: document.querySelector("#editor"),
    extensions: [
      StarterKit.configure({ link: { openOnClick: false } }),
      TableKit.configure({ table: false }),
      PortableTable.configure({ resizable: true, cellMinWidth: 56 }),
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
        if (!text?.includes("\t") || data.getData("text/html")) return false;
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
      label.textContent = "Столбцы × строки";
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
      const rect = selectedRect(editor.state);
      for (const [label, move, from, step, limit] of [
        ["Строку вверх", moveTableRow, rect.top, -1, rect.map.height],
        ["Строку вниз", moveTableRow, rect.top, 1, rect.map.height],
        ["Столбец влево", moveTableColumn, rect.left, -1, rect.map.width],
        ["Столбец вправо", moveTableColumn, rect.left, 1, rect.map.width],
      ]) {
        const to = from + step;
        const b = document.createElement("button");
        b.textContent = label;
        b.disabled = to < 0 || to >= limit;
        b.onclick = () => {
          move({ from, to })(editor.state, editor.view.dispatch);
          editor.view.focus();
          close();
        };
        menu.append(b);
      }
      for (const [label, name] of [
        ["Строка выше", "addRowBefore"],
        ["Строка ниже", "addRowAfter"],
        ["Столбец слева", "addColumnBefore"],
        ["Столбец справа", "addColumnAfter"],
        ["Объединить ячейки", "mergeCells"],
        ["Разделить ячейку", "splitCell"],
        ["Заголовок строки", "toggleHeaderRow"],
        ["Удалить строку", "deleteRow"],
        ["Удалить столбец", "deleteColumn"],
        ["Удалить таблицу", "deleteTable"],
      ]) {
        const b = document.createElement("button");
        b.textContent = label;
        b.disabled = !editor.can()[name]();
        b.onclick = () => {
          command(name);
          close();
        };
        menu.append(b);
      }
    },
    null,
    null,
    "Ячейки",
  );
  function sync() {
    for (const { b, active, available } of controls) {
      if (active) b.classList.toggle("on", active());
      if (available) b.disabled = !available();
    }
    style.value = editor.isActive("heading")
      ? editor.getAttributes("heading").level
      : 0;
    editTable.style.display = editor.isActive("table") ? "" : "none";
  }
  document.addEventListener("pointerdown", (e) => {
    if (!menu.contains(e.target)) close();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") close();
  });
  sync();
  return editor;
}

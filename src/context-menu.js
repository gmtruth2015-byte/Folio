import { pasteGrid } from "./editor.js";
import { invoke } from "@tauri-apps/api/core";
import { Selection, TextSelection } from "@tiptap/pm/state";
import {
  CellSelection,
  deleteCellSelection,
  selectedRect,
} from "@tiptap/pm/tables";
import { t, onLanguage } from "./i18n.js";
import {
  paragraphGaps,
  setParagraphGap,
  toggleParagraphAlignment,
} from "./table-layout.js";
import { tableActions } from "./table-actions.js";

const action = (label, run, enabled = true) => ({ label, run, enabled });

// Spreadsheet programs expect a tab-separated plain-text representation alongside HTML.
function selectedCellsText(state) {
  const { map, table, top, bottom, left, right } = selectedRect(state);
  const seen = new Set(),
    rows = [];
  for (let row = top; row < bottom; row++) {
    const values = [];
    for (let col = left; col < right; col++) {
      const pos = map.map[row * map.width + col],
        cell = table.nodeAt(pos);
      const value = seen.has(pos)
        ? ""
        : cell.textBetween(0, cell.content.size, "\n");
      seen.add(pos);
      values.push(
        /[\n\r\t"]/.test(value)
          ? '"' + value.replaceAll('"', '""') + '"'
          : value,
      );
    }
    rows.push(values.join("\t"));
  }
  return rows.join("\n");
}

function editorActions(editor) {
  const { view, state } = editor;
  const selection = state.selection;
  const stillSelected = () =>
    editor.state.doc === state.doc && editor.state.selection.eq(selection);
  async function copy(cut) {
    const { dom, text } = view.serializeForClipboard(selection.content());
    await invoke("write_clipboard", {
      text:
        selection instanceof CellSelection ? selectedCellsText(state) : text,
      html: dom.innerHTML,
    });
    if (cut && stillSelected()) {
      if (selection instanceof CellSelection)
        deleteCellSelection(state, view.dispatch);
      else editor.commands.deleteSelection();
    }
  }
  async function paste() {
    const [text, html] = await invoke("read_clipboard");
    if (!stillSelected()) return;
    if (html) view.pasteHTML(html);
    else if (!pasteGrid(view, text)) view.pasteText(text);
  }
  function command(label, name, args = [], active, attrs) {
    return {
      ...action(
        label,
        () =>
          editor
            .chain()
            .focus()
            [name](...args)
            .run(),
        editor.can()[name](...args),
      ),
      checked: active ? editor.isActive(active, attrs) : undefined,
    };
  }
  const styles = [
    command("Полужирный", "toggleBold", [], "bold"),
    command("Курсив", "toggleItalic", [], "italic"),
    command("Подчёркнутый", "toggleUnderline", [], "underline"),
    command("Зачёркнутый", "toggleStrike", [], "strike"),
    command("Абзац", "setParagraph", [], "paragraph"),
    ...[1, 2, 3].map((level) =>
      command("Заголовок " + level, "setHeading", [{ level }], "heading", {
        level,
      }),
    ),
    command("Маркированный список", "toggleBulletList", [], "bulletList"),
    command("Нумерованный список", "toggleOrderedList", [], "orderedList"),
    command("Цитата", "toggleBlockquote", [], "blockquote"),
  ];
  return [
    { label: "Текст", children: styles },
    editor.isActive("table")
      ? {
          label: "Таблица",
          children: [
            {
              label: "Выровнять абзацы по столбцам",
              checked: !!editor.getAttributes("table").alignParagraphs,
              run: () => toggleParagraphAlignment(editor),
            },
            {
              label: "Интервал между абзацами в таблице",
              children: paragraphGaps.map(([value, label]) => ({
                label,
                checked:
                  value === (editor.getAttributes("table").paragraphGap ?? ""),
                run: () => setParagraphGap(editor, value),
              })),
            },
            ...tableActions(editor),
          ],
        }
      : {
          label: "Вставить таблицу",
          grid: true,
          children: Array.from({ length: 36 }, (_, i) => {
            const cols = (i % 6) + 1,
              rows = Math.floor(i / 6) + 1;
            return action(cols + " × " + rows, () =>
              editor
                .chain()
                .focus()
                .insertTable({ cols, rows, withHeaderRow: true })
                .run(),
            );
          }),
        },
    command("Отменить", "undo"),
    command("Повторить", "redo"),
    action("Вырезать", () => copy(true), !selection.empty),
    action("Копировать", () => copy(false), !selection.empty),
    action("Вставить", paste),
    command("Выделить всё", "selectAll"),
  ];
}

function inputActions(field) {
  field.focus({ preventScroll: true });
  const { selectionStart: start, selectionEnd: end, value } = field;
  const restore = () => {
    if (!field.isConnected || field.value !== value) return false;
    field.focus();
    field.setSelectionRange(start, end);
    return true;
  };
  async function copy(cut) {
    await invoke("write_clipboard", {
      text: value.slice(start, end),
      html: null,
    });
    if (cut && restore()) document.execCommand("delete");
  }
  return [
    ...[
      ["Отменить", "undo"],
      ["Повторить", "redo"],
    ].map(([label, cmd]) =>
      action(
        label,
        () => {
          if (restore()) document.execCommand(cmd);
        },
        !field.readOnly && document.queryCommandEnabled(cmd),
      ),
    ),
    action("Вырезать", () => copy(true), !field.readOnly && end > start),
    action("Копировать", () => copy(false), end > start),
    action(
      "Вставить",
      async () => {
        const [text] = await invoke("read_clipboard");
        if (text && restore()) document.execCommand("insertText", false, text);
      },
      !field.readOnly,
    ),
    action(
      "Выделить всё",
      () => {
        field.focus();
        field.select();
      },
      !!value,
    ),
  ];
}

function selectAtPointer(editor, target, x, y, previous) {
  const { view, state } = editor;
  const hit = view.posAtCoords({ left: x, top: y });
  if (!hit) return;
  const selection =
    previous?.doc === state.doc ? previous.selection : state.selection;
  const cell = target.closest("td,th");
  let keep =
    !selection.empty && hit.pos >= selection.from && hit.pos <= selection.to;
  if (selection instanceof CellSelection) {
    keep = false;
    selection.forEachCell((_, pos) => {
      if (view.nodeDOM(pos) === cell) keep = true;
    });
  }
  let pos = hit.pos;
  if (!keep && cell && !cell.contains(view.domAtPos(pos).node))
    pos = view.posAtDOM(cell, 0) + 1;
  view.dispatch(
    state.tr.setSelection(
      keep ? selection : Selection.near(state.doc.resolve(pos)),
    ),
  );
}

export function installContextMenu(editor, workspaceItems, report) {
  const menu = document.createElement("div");
  menu.className = "context-menu";
  menu.setAttribute("role", "menu");
  menu.tabIndex = -1;
  let previous,
    origin,
    frames = [],
    left = 0,
    top = 0;
  function close(restore = false) {
    if (!menu.isConnected) return;
    menu.remove();
    frames = [];
    if (restore && origin?.isConnected) {
      if (origin === editor.view.dom) editor.view.focus();
      else origin.focus({ preventScroll: true });
    }
  }
  function render() {
    const { items, grid } = frames.at(-1);
    menu.replaceChildren();
    function add(item, host = menu) {
      const b = document.createElement("button");
      b.type = "button";
      b.tabIndex = -1;
      b.setAttribute(
        "role",
        item.checked === undefined ? "menuitem" : "menuitemcheckbox",
      );
      if (item.checked !== undefined)
        b.setAttribute("aria-checked", String(item.checked));
      b.textContent = t(item.label);
      b.setAttribute("aria-label", t(item.label));
      b.disabled = item.enabled === false;
      if (item.children) b.setAttribute("aria-haspopup", "menu");
      b.onclick = () => {
        if (item.children) {
          frames.push({ items: item.children, grid: item.grid });
          render();
          return;
        }
        if (item.back) {
          frames.pop();
          render();
          return;
        }
        close(true);
        Promise.resolve().then(item.run).catch(report);
      };
      host.append(b);
    }
    if (frames.length > 1) add({ label: "Назад", back: true });
    let host = menu;
    if (grid) {
      const label = document.createElement("div");
      label.className = "grid-label";
      label.textContent = t("Столбцы × строки");
      menu.append(label);
      host = document.createElement("div");
      host.className = "context-sizes";
      menu.append(host);
    }
    for (const item of items) add(item, host);
    const rect = menu.getBoundingClientRect();
    menu.style.left =
      Math.max(4, Math.min(left, innerWidth - rect.width - 4)) + "px";
    menu.style.top =
      Math.max(4, Math.min(top, innerHeight - rect.height - 4)) + "px";
    menu.querySelector("button:enabled")?.focus({ preventScroll: true });
  }
  menu.onkeydown = (e) => {
    const all = [...menu.querySelectorAll("button:enabled")];
    const index = all.indexOf(document.activeElement);
    if (e.key === "Escape" || e.key === "Tab") {
      close(true);
      if (e.key === "Tab") return;
    } else if (e.key === "ArrowLeft" && frames.length > 1) {
      frames.pop();
      render();
    } else if (
      e.key === "ArrowRight" &&
      document.activeElement?.hasAttribute("aria-haspopup")
    )
      document.activeElement.click();
    else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key))
      all[
        e.key === "Home"
          ? 0
          : e.key === "End"
            ? all.length - 1
            : (index + (e.key === "ArrowDown" ? 1 : -1) + all.length) %
              all.length
      ]?.focus();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (!menu.contains(e.target)) close();
      previous = null;
      if ((e.button === 2 || e.ctrlKey) && editor.view.dom.contains(e.target)) {
        const { view, state } = editor;
        let selection = state.selection;
        const dom = window.getSelection();
        if (
          !(selection instanceof CellSelection) &&
          dom &&
          !dom.isCollapsed &&
          view.dom.contains(dom.anchorNode) &&
          view.dom.contains(dom.focusNode)
        ) {
          selection = TextSelection.between(
            state.doc.resolve(view.posAtDOM(dom.anchorNode, dom.anchorOffset)),
            state.doc.resolve(view.posAtDOM(dom.focusNode, dom.focusOffset)),
          );
        }
        previous = { doc: state.doc, selection };
      }
    },
    true,
  );
  function open(target, x, y, keyboard) {
    if (menu.contains(target)) return;
    close();
    let items;
    origin =
      target.closest("button,input,textarea,[contenteditable=true]") ||
      document.activeElement;
    if (editor.isEditable && editor.view.dom.contains(target)) {
      if (!keyboard) selectAtPointer(editor, target, x, y, previous);
      origin = editor.view.dom;
      items = editorActions(editor);
    } else if (
      target.matches(
        'textarea:enabled,input:not([type]):enabled,input[type="text"]:enabled,input[type="search"]:enabled',
      )
    )
      items = inputActions(target);
    else items = workspaceItems(target);
    previous = null;
    if (!items?.length) return;
    left = x;
    top = y;
    frames = [{ items }];
    menu.setAttribute("aria-label", t("Связанные команды"));
    (target.closest("dialog[open]") || document.body).append(menu);
    render();
  }
  document.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    open(e.target, e.clientX, e.clientY, !e.clientX && !e.clientY);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
      e.preventDefault();
      const bounds = editor.view.dom.contains(e.target)
        ? editor.view.coordsAtPos(editor.state.selection.head)
        : e.target.getBoundingClientRect();
      open(e.target, bounds.left, bounds.bottom, true);
    }
  });
  window.addEventListener("blur", () => close());
  window.addEventListener("resize", () => close());
  document.addEventListener("close", () => close(), true);
  onLanguage(() => close());
}

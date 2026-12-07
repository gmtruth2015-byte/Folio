import { selectedRect, CellSelection } from "@tiptap/pm/tables";
import { closeHistory } from "@tiptap/pm/history";
import { t } from "./i18n.js";

function columnRanges(editor) {
  if (!editor.isActive("table")) return [];
  const { map, table, tableStart, left } = selectedRect(editor.state);
  const cells = new Set();
  for (let row = 0; row < map.height; row++)
    cells.add(map.map[row * map.width + left]);
  const ranges = [];
  for (const pos of cells) {
    const cell = table.nodeAt(pos);
    // A horizontally merged cell also belongs to an adjacent column.
    if (cell.attrs.colspan === 1)
      ranges.push({
        from: tableStart + pos + 1,
        to: tableStart + pos + cell.nodeSize - 1,
      });
  }
  return ranges;
}

export function replacementTools(editor, { openFind, refresh, getHits }) {
  const el = (id) => document.getElementById(id);
  const bar = el("replaceBar"),
    scope = el("replaceScope"),
    source = el("source"),
    field = el("replacement"),
    status = el("replaceStatus");
  let limits = null,
    editing = false;
  function selectionRanges() {
    if (!source.hidden)
      return source.selectionStart === source.selectionEnd
        ? []
        : [{ from: source.selectionStart, to: source.selectionEnd }];
    const sel = editor.state.selection;
    return sel.empty && !(sel instanceof CellSelection)
      ? []
      : sel.ranges
          .map((r) => ({ from: r.$from.pos, to: r.$to.pos }))
          .sort((a, b) => a.from - b.from);
  }
  function options() {
    scope.options[1].disabled =
      scope.value !== "selection" && !selectionRanges().length;
    scope.options[2].disabled =
      scope.value !== "column" && (!source.hidden || !editor.isActive("table"));
  }
  function choose() {
    limits =
      scope.value === "column"
        ? columnRanges(editor)
        : scope.value === "selection"
          ? selectionRanges()
          : null;
    status.textContent = "";
    refresh(true, true);
  }
  function open(value) {
    openFind();
    if (el("findBar").hidden) return;
    bar.hidden = false;
    el("replaceToggle").setAttribute("aria-expanded", "true");
    scope.value = value === "column" ? "column" : "document";
    options();
    choose();
    el("findQuery").focus();
    el("findQuery").select();
  }
  function reset() {
    bar.hidden = true;
    el("replaceToggle").setAttribute("aria-expanded", "false");
    limits = null;
    scope.value = "document";
    status.textContent = "";
  }
  function filter(hits) {
    if (!limits) return hits;
    let i = 0;
    return hits.filter((h) => {
      while (i < limits.length && limits[i].to <= h.from) i++;
      return (
        i < limits.length && limits[i].from <= h.from && h.to <= limits[i].to
      );
    });
  }
  function run(all) {
    const { hits, current } = getHits();
    const matches = all ? hits : hits.slice(current, current + 1);
    if (!matches.length) return;
    const value = field.value,
      start = matches[0].from,
      active = document.activeElement;
    editing = true;
    try {
      if (source.hidden) {
        const tr = closeHistory(editor.state.tr);
        for (let i = matches.length - 1; i >= 0; i--) {
          const { from, to } = matches[i];
          if (value)
            tr.replaceWith(
              from,
              to,
              editor.schema.text(value, editor.state.doc.nodeAt(from)?.marks),
            );
          else tr.delete(from, to);
        }
        editor.view.dispatch(tr);
        editor.view.dispatch(closeHistory(editor.state.tr));
      } else {
        const text = source.value,
          parts = [];
        let end = start;
        for (const m of matches) {
          parts.push(text.slice(end, m.from), value);
          end = m.to;
        }
        const inserted = parts.join("");
        source.focus({ preventScroll: true });
        source.setSelectionRange(start, end);
        if (
          !document.execCommand(
            inserted ? "insertText" : "delete",
            false,
            inserted,
          )
        ) {
          source.setRangeText(inserted, start, end, "end");
          source.dispatchEvent(new Event("input", { bubbles: true }));
        }
        if (limits) limits[0].to += source.value.length - text.length;
        active?.focus({ preventScroll: true });
      }
    } finally {
      editing = false;
    }
    refresh(true, true, start + value.length);
    status.textContent = t("Заменено: ") + matches.length;
  }
  editor.on("transaction", ({ transaction: tr }) => {
    if (source.hidden && limits && tr.docChanged)
      limits = limits.map((r) => ({
        from: tr.mapping.map(r.from, -1),
        to: tr.mapping.map(r.to, 1),
      }));
  });
  editor.on("selectionUpdate", () => {
    if (!bar.hidden) {
      options();
      if (!editing && editor.view.hasFocus() && scope.value !== "document")
        choose();
    }
  });
  source.addEventListener("select", () => {
    if (!bar.hidden) options();
  });
  source.addEventListener("input", () => {
    if (!editing && limits) {
      reset();
      refresh();
    }
  });
  editor.view.dom.addEventListener("folio-column-replace", () =>
    open("column"),
  );
  scope.onchange = choose;
  el("replaceToggle").onclick = () => {
    if (bar.hidden) open();
    else {
      reset();
      refresh(true);
    }
  };
  el("replaceOne").onclick = () => run(false);
  el("replaceAll").onclick = () => run(true);
  bar.onkeydown = (e) => {
    if (e.isComposing) return;
    if (e.key === "Escape") {
      e.preventDefault();
      el("findClose").click();
    } else if (e.key === "Enter" && e.target === field) {
      e.preventDefault();
      run(false);
    }
  };
  return { open, reset, filter };
}

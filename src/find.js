import { replacementTools } from "./replace.js";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { t, onLanguage } from "./i18n.js";

const key = new PluginKey("folioFind");
const paint = new Plugin({
  key,
  state: {
    init: () => DecorationSet.empty,
    apply(tr, previous) {
      return tr.getMeta(key) ?? previous.map(tr.mapping, tr.doc);
    },
  },
  props: { decorations: (state) => key.getState(state) },
});

// Adjacent text nodes can carry different marks within one word. Stop at
// structural boundaries so a query cannot join unrelated table cells.
function findRanges(pattern, doc, source) {
  const ranges = [];
  function scan(text, offset) {
    for (const match of text.matchAll(pattern)) {
      const from = offset + match.index;
      ranges.push({ from, to: from + match[0].length });
    }
  }
  if (source !== null) scan(source, 0);
  else
    doc.descendants((node, pos) => {
      if (!node.isTextblock) return;
      let run = "",
        start = 0;
      node.forEach((child, offset) => {
        if (child.isText) {
          if (!run) start = pos + 1 + offset;
          run += child.text;
        } else if (run) {
          scan(run, start);
          run = "";
        }
      });
      if (run) scan(run, start);
      return false;
    });
  return ranges;
}

export function documentFind(editor, hasDocument) {
  editor.registerPlugin(paint);
  const el = (id) => document.getElementById(id);
  const bar = el("findBar"),
    field = el("findQuery"),
    source = el("source"),
    mirror = el("findMirror");
  let hits = [],
    current = -1,
    all = DecorationSet.empty,
    marks = [],
    matchCase = false;
  const isSource = () => !source.hidden;
  const replace = replacementTools(editor, {
    openFind: open,
    refresh,
    getHits: () => ({ hits, current }),
  });
  function decorate(set) {
    if (key.getState(editor.state) !== set)
      editor.view.dispatch(
        editor.state.tr.setMeta(key, set).setMeta("addToHistory", false),
      );
  }
  function count() {
    el("findCount").textContent = field.value
      ? hits.length
        ? current + 1 + " / " + hits.length
        : t("Совпадений нет")
      : "";
    el("replaceOne").disabled = el("replaceAll").disabled = !hits.length;
    el("findPrev").disabled = el("findNext").disabled = hits.length === 0;
  }
  function syncSourceScroll() {
    mirror.scrollTop = source.scrollTop;
    mirror.scrollLeft = source.scrollLeft;
  }
  source.addEventListener("scroll", syncSourceScroll);
  const sizeMirror = () => {
    if (!mirror.hidden) {
      mirror.style.width = source.clientWidth + "px";
      syncSourceScroll();
    }
  };
  new ResizeObserver(sizeMirror).observe(source);
  function paintSource() {
    const text = source.value,
      fragment = document.createDocumentFragment();
    let end = 0;
    marks = hits.map(({ from, to }) => {
      const mark = document.createElement("mark");
      mark.className = "find-hit";
      mark.textContent = text.slice(from, to);
      fragment.append(text.slice(end, from), mark);
      end = to;
      return mark;
    });
    fragment.append(text.slice(end) + "\n");
    mirror.replaceChildren(fragment);
    mirror.hidden = false;
    sizeMirror();
  }
  function show(scroll) {
    count();
    const hit = hits[current];
    if (isSource()) {
      const mark = marks[current];
      if (!mark) return;
      mark.classList.add("find-current");
      if (scroll) {
        const delta =
          mark.getBoundingClientRect().top - mirror.getBoundingClientRect().top;
        if (delta < 0 || delta + mark.offsetHeight > source.clientHeight)
          source.scrollTop += delta - source.clientHeight / 2;
        syncSourceScroll();
        mark.scrollIntoView({ block: "nearest", inline: "nearest" });
        syncSourceScroll();
      }
    } else {
      const set = hit
        ? all.add(editor.state.doc, [
            Decoration.inline(hit.from, hit.to, { class: "find-current" }),
          ])
        : all;
      decorate(set);
      if (scroll)
        editor.view.dom
          .querySelector(".find-current")
          ?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }
  function clear() {
    hits = [];
    current = -1;
    marks = [];
    all = DecorationSet.empty;
    decorate(all);
    mirror.hidden = true;
    mirror.replaceChildren();
    count();
  }
  function refresh(reset = false, scroll = false, start = 0) {
    if (bar.hidden || !hasDocument() || !field.value) {
      clear();
      return;
    }
    const anchor = reset ? start : (hits[current]?.from ?? 0);
    const literal = field.value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    hits = replace.filter(
      findRanges(
        new RegExp(literal, matchCase ? "gu" : "giu"),
        editor.state.doc,
        isSource() ? source.value : null,
      ),
    );
    current = hits.length ? hits.findIndex((hit) => hit.from >= anchor) : -1;
    if (current < 0 && hits.length) current = hits.length - 1;
    if (isSource()) {
      decorate(DecorationSet.empty);
      paintSource();
    } else {
      mirror.hidden = true;
      mirror.replaceChildren();
      marks = [];
      all = DecorationSet.create(
        editor.state.doc,
        hits.map(({ from, to }) =>
          Decoration.inline(from, to, { class: "find-hit" }),
        ),
      );
    }
    show(scroll);
  }
  function open() {
    if (!hasDocument()) return;
    if (bar.hidden) {
      const selection = isSource()
        ? source.value.slice(source.selectionStart, source.selectionEnd)
        : editor.state.doc.textBetween(
            editor.state.selection.from,
            editor.state.selection.to,
            "\n",
          );
      const useSelection =
        selection && !selection.includes("\n") && selection.length <= 256;
      if (useSelection) field.value = selection;
      bar.hidden = false;
      el("findButton").setAttribute("aria-expanded", "true");
      const start = useSelection
        ? isSource()
          ? source.selectionStart
          : editor.state.selection.from
        : 0;
      refresh(true, true, start);
    }
    field.focus();
    field.select();
  }
  function close(focus = false) {
    if (bar.hidden) return;
    const hit = hits[current];
    replace.reset();
    bar.hidden = true;
    el("findButton").setAttribute("aria-expanded", "false");
    clear();
    if (!focus || !hasDocument()) return;
    if (isSource()) {
      source.focus({ preventScroll: true });
      if (hit) source.setSelectionRange(hit.from, hit.to);
    } else {
      if (hit)
        editor.view.dispatch(
          editor.state.tr.setSelection(
            TextSelection.create(editor.state.doc, hit.from, hit.to),
          ),
        );
      editor.view.focus();
    }
  }
  function move(step) {
    if (!hits.length) return;
    marks[current]?.classList.remove("find-current");
    current = (current + step + hits.length) % hits.length;
    show(true);
  }
  el("findButton").onclick = open;
  el("findClose").onclick = () => close(true);
  el("findNext").onclick = () => move(1);
  el("findPrev").onclick = () => move(-1);
  el("findCase").onclick = () => {
    matchCase = !matchCase;
    el("findCase").setAttribute("aria-pressed", String(matchCase));
    refresh(true, true);
  };
  field.oninput = () => refresh(true, true);
  bar.onkeydown = (e) => {
    if (e.isComposing) return;
    if (e.key === "Escape") {
      e.preventDefault();
      close(true);
    } else if (e.key === "Enter" && e.target === field) {
      e.preventDefault();
      move(e.shiftKey ? -1 : 1);
    }
  };
  editor.on("update", () => {
    if (!bar.hidden && !isSource()) refresh();
  });
  source.addEventListener("input", () => {
    if (!bar.hidden) refresh();
  });
  onLanguage(count);
  return { open, close, refresh, replace };
}

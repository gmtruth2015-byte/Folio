import { t } from "./i18n.js";
import { splitProperties } from "./markdown.js";

function sourceHeadings(editor, text) {
  const { prefix, body } = splitProperties(text);
  const headings = [],
    starts = [prefix.length];
  for (let i = 0; i < body.length; i++)
    if (body[i] === "\n") starts.push(prefix.length + i + 1);
  function plain(tokens) {
    return tokens
      .map((t) => (t.tokens ? plain(t.tokens) : (t.text ?? t.raw)))
      .join("");
  }
  // Quote and list lexers strip indentation, but preserve source line numbers.
  function visit(tokens, source, line) {
    let offset = 0;
    for (const token of tokens) {
      const pos = source.indexOf(token.raw, offset);
      if (pos < 0) continue;
      line += source.slice(offset, pos).split("\n").length - 1;
      if (token.type === "heading") {
        headings.push({
          level: token.depth,
          title: plain(token.tokens),
          pos: starts[line],
        });
      } else if (token.type === "list") visit(token.items, token.raw, line);
      else if (token.type === "blockquote" || token.type === "list_item")
        visit(token.tokens, token.text, line);
      line += token.raw.split("\n").length - 1;
      offset = pos + token.raw.length;
    }
  }
  visit(editor.markdown.instance.lexer(body), body, 0);
  return headings;
}

function sourceJump(source, pos) {
  source.focus({ preventScroll: true });
  source.setSelectionRange(pos, pos);
  // Measure wrapped lines using the source editor's own typography and width.
  const mirror = document.createElement("div");
  mirror.className = "source-measure";
  mirror.style.width = source.clientWidth + "px";
  const point = document.createElement("span");
  point.textContent = "\u200b";
  mirror.append(source.value.slice(0, pos), point, source.value.slice(pos));
  source.parentNode.append(mirror);
  source.scrollTop = point.offsetTop - source.clientHeight / 3;
  mirror.remove();
  source.scrollIntoView({ block: "nearest" });
}

export function openOutline(editor) {
  const dialog = document.getElementById("outline"),
    list = document.getElementById("outlineList"),
    source = document.getElementById("source");
  const raw = !source.hidden,
    snapshot = raw ? source.value : editor.state.doc;
  const headings = raw ? sourceHeadings(editor, source.value) : [];
  if (!raw)
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === "heading")
        headings.push({
          title: node.textContent,
          level: node.attrs.level,
          pos,
        });
    });
  list.replaceChildren();
  if (!headings.length)
    list.textContent = t("В документе пока нет заголовков.");
  for (const { title, level, pos } of headings) {
    const button = document.createElement("button");
    button.style.paddingInlineStart = 8 + (level - 1) * 12 + "px";
    button.textContent = title || t("Без заголовка");
    button.onclick = () => {
      dialog.close();
      if (document.getElementById("outlineButton").disabled) return;
      if (
        raw !== !source.hidden ||
        snapshot !== (raw ? source.value : editor.state.doc)
      ) {
        openOutline(editor);
        return;
      }
      if (raw) sourceJump(source, pos);
      else {
        editor.commands.setTextSelection(pos + 1);
        editor.view.focus();
        editor.view.nodeDOM(pos)?.scrollIntoView({ block: "start" });
      }
    };
    list.append(button);
  }
  dialog.showModal();
}

export function pinTableHeaders(editor) {
  const scroll = document.getElementById("scroll"),
    toggle = document.getElementById("pinHeaders");
  toggle.checked = localStorage.getItem("folio.pinHeaders") !== "false";
  let frame = 0;
  function paint() {
    frame = 0;
    const top = scroll.getBoundingClientRect().top;
    for (const wrapper of editor.view.dom.querySelectorAll(".tableWrapper")) {
      const table = wrapper.querySelector("table"),
        first = table?.rows[0];
      if (!first || !first.cells.length) continue;
      const isHeader = Array.from(first.cells).every(
        (cell) => cell.tagName === "TH" && cell.rowSpan === 1,
      );
      const rect = table.getBoundingClientRect(),
        height = first.offsetHeight;
      const offset =
        toggle.checked && isHeader
          ? Math.max(0, Math.min(top - rect.top, rect.height - height))
          : 0;
      // The wrapper belongs to the table view and is never serialized into Markdown.
      if (offset > 0) wrapper.style.setProperty("--pinned-top", offset + "px");
      else wrapper.style.removeProperty("--pinned-top");
    }
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(paint);
  }
  toggle.onchange = () => {
    localStorage.setItem("folio.pinHeaders", String(toggle.checked));
    schedule();
  };
  scroll.addEventListener("scroll", schedule, { passive: true });
  const observer = new ResizeObserver(schedule);
  observer.observe(scroll);
  observer.observe(editor.view.dom);
  editor.on("update", schedule);
  return schedule;
}

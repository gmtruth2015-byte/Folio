import { generateHTML } from "@tiptap/core";
import { validGap } from "./table-layout.js";
import StarterKit from "@tiptap/starter-kit";
import { Table, TableKit } from "@tiptap/extension-table";

// Pipe tables cover simple grids. HTML inside Markdown also carries spans,
// multiple block elements and the widths written by ProseMirror.
export const PortableTable = Table.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      paragraphGap: {
        default: null,
        parseHTML: (el) => validGap(el.getAttribute("data-folio-gap")),
        renderHTML: ({ paragraphGap }) =>
          paragraphGap === null ? {} : { "data-folio-gap": paragraphGap },
      },
      alignParagraphs: {
        default: false,
        parseHTML: (el) => el.getAttribute("data-folio-align") === "true",
        renderHTML: ({ alignParagraphs }) =>
          alignParagraphs ? { "data-folio-align": "true" } : {},
      },
    };
  },
  renderMarkdown(node, helpers, context) {
    const rich = node.content.some((row, i) =>
      row.content.some(
        (cell) =>
          cell.type !== (i === 0 ? "tableHeader" : "tableCell") ||
          cell.attrs?.colwidth?.length ||
          (cell.attrs?.colspan || 1) > 1 ||
          (cell.attrs?.rowspan || 1) > 1 ||
          cell.content?.length !== 1 ||
          cell.content[0].type !== "paragraph" ||
          cell.content[0].content?.some((n) => n.type !== "text"),
      ),
    );
    if (
      !rich &&
      node.attrs?.paragraphGap == null &&
      !node.attrs?.alignParagraphs
    )
      return this.parent(node, helpers, context);
    const html = generateHTML({ type: "doc", content: [node] }, [
      StarterKit,
      TableKit.configure({ table: false }),
      PortableTable,
    ]);
    const dom = new DOMParser().parseFromString(html, "text/html");
    const table = dom.querySelector("table");
    table.querySelector("colgroup")?.remove();
    table.removeAttribute("style");
    return table.outerHTML;
  },
});
export function splitProperties(raw) {
  const match = raw.match(
    /^(?:\uFEFF)?---\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)(?:\r?\n|$)/,
  );
  const prefix = match?.[0] || "";
  return { prefix, body: raw.slice(prefix.length) };
}

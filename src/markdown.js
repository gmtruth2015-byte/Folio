import { generateHTML } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { Table, TableKit } from "@tiptap/extension-table";

// Pipe tables cover simple grids. HTML inside Markdown also carries spans,
// multiple block elements and the widths written by ProseMirror.
export const PortableTable = Table.extend({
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
    if (!rich) return this.parent(node, helpers, context);
    const html = generateHTML({ type: "doc", content: [node] }, [
      StarterKit,
      TableKit,
    ]);
    const dom = new DOMParser().parseFromString(html, "text/html");
    const table = dom.querySelector("table");
    table.querySelector("colgroup")?.remove();
    return (
      "<table>" +
      Array.from(table.rows, (r) => r.outerHTML).join("") +
      "</table>"
    );
  },
});
export function splitProperties(raw) {
  const match = raw.match(
    /^(?:\uFEFF)?---\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)(?:\r?\n|$)/,
  );
  const prefix = match?.[0] || "";
  return { prefix, body: raw.slice(prefix.length) };
}

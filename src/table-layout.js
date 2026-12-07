import { TableView } from "@tiptap/extension-table";

// Null uses the original half-em gap and lets plain tables stay in pipe Markdown.
export const paragraphGaps = [
  ["", "Интервал по умолчанию"],
  ["0", "Без интервала"],
  ["4", "4 px"],
  ["8", "8 px"],
  ["12", "12 px"],
  ["16", "16 px"],
  ["24", "24 px"],
];
export const validGap = (value) =>
  paragraphGaps.some(([gap]) => gap === value && gap !== "") ? value : null;

export function toggleParagraphAlignment(editor) {
  const enabled = editor.getAttributes("table").alignParagraphs;
  return editor
    .chain()
    .focus()
    .updateAttributes("table", { alignParagraphs: !enabled })
    .run();
}

export function setParagraphGap(editor, value) {
  return editor
    .chain()
    .focus()
    .updateAttributes("table", { paragraphGap: validGap(value) })
    .run();
}

let nextLayoutId = 0;

export class ManuscriptTableView extends TableView {
  constructor(node, cellMinWidth, view, attrs) {
    super(node, cellMinWidth, view, attrs);
    if (node.attrs.paragraphGap !== null)
      this.table.style.setProperty(
        "--folio-paragraph-gap",
        node.attrs.paragraphGap + "px",
      );
    if (node.attrs.alignParagraphs) {
      this.table.dataset.folioLayout = String(++nextLayoutId);
      this.styles = document.createElement("style");
      document.head.append(this.styles);
      this.observed = new Set();
      this.resize = new ResizeObserver(() => this.schedule());
      this.resize.observe(this.table);
      this.schedule();
    }
  }

  update(node) {
    if (!super.update(node)) return false;
    if (this.resize) this.schedule();
    return true;
  }

  schedule() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.align();
    });
  }

  align() {
    if (!this.table.getClientRects().length) return;
    const paragraphs = new Set();
    // Geometry belongs to the view. A scoped stylesheet avoids editor mutations
    // and keeps measured offsets out of undo history, clipboard and Markdown.
    const rules = [];
    const selector = `table[data-folio-layout="${this.table.dataset.folioLayout}"] > tbody`;
    for (const row of this.table.rows) {
      // A vertically merged cell belongs to several rows and has no single peer.
      const columns = Array.from(row.cells)
        .filter((cell) => cell.rowSpan === 1)
        .map((cell) => ({
          cell,
          blocks: Array.from(cell.children).filter((el) => el.tagName === "P"),
          delta: 0,
        }));
      for (let i = 0; columns.some(({ blocks }) => i < blocks.length); i++) {
        const peers = columns.filter(({ blocks }) => i < blocks.length);
        const tops = peers.map(
          ({ blocks, delta }) => blocks[i].getBoundingClientRect().top + delta,
        );
        const target = Math.max(...tops);
        for (const [j, column] of peers.entries()) {
          const p = column.blocks[i];
          const before = parseFloat(getComputedStyle(p).paddingTop) || 0;
          const after = target - tops[j];
          column.delta += after - before;
          paragraphs.add(p);
          if (after > 0.02) {
            const path = ` > tr:nth-child(${row.sectionRowIndex + 1}) > :nth-child(${column.cell.cellIndex + 1}) > p:nth-of-type(${i + 1})`;
            rules.push(`${selector}${path}{padding-top:${after}px}`);
          }
        }
      }
    }
    for (const p of this.observed) {
      if (!paragraphs.has(p)) {
        this.resize.unobserve(p);
      }
    }
    for (const p of paragraphs) {
      if (!this.observed.has(p)) this.resize.observe(p);
    }
    this.observed = paragraphs;
    const css = rules.join("\n");
    if (this.styles.textContent !== css) this.styles.textContent = css;
  }

  destroy() {
    cancelAnimationFrame(this.frame);
    this.resize?.disconnect();
    this.styles?.remove();
  }
}

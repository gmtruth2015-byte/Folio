import {
  CellSelection,
  selectedRect,
  selectionCell,
  moveTableRow,
  moveTableColumn,
} from "@tiptap/pm/tables";
export function tableActions(editor) {
  const { state } = editor;
  const rect = selectedRect(state);
  const items = [
    {
      label: "Заменить в этом столбце…",
      run: () =>
        editor.view.dom.dispatchEvent(new Event("folio-column-replace")),
    },
  ];
  for (const [label, move, from, step, limit] of [
    ["Строку вверх", moveTableRow, rect.top, -1, rect.map.height],
    ["Строку вниз", moveTableRow, rect.top, 1, rect.map.height],
    ["Столбец влево", moveTableColumn, rect.left, -1, rect.map.width],
    ["Столбец вправо", moveTableColumn, rect.left, 1, rect.map.width],
  ]) {
    const to = from + step;
    const cmd = move({ from, to });
    items.push({
      label,
      enabled: to >= 0 && to < limit && cmd(state),
      run: () => {
        cmd(editor.state, editor.view.dispatch);
        editor.view.focus();
      },
    });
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
    items.push({
      label,
      enabled: editor.can()[name](),
      run: () => editor.chain().focus()[name]().run(),
    });
  }
  for (const [label, type] of [
    ["Выбрать строку", "row"],
    ["Выбрать столбец", "col"],
    ["Выбрать таблицу", "table"],
  ]) {
    items.push({
      label,
      run: () => {
        const s = editor.state;
        const cell = selectionCell(s);
        const selection =
          type === "row"
            ? CellSelection.rowSelection(cell)
            : type === "col"
              ? CellSelection.colSelection(cell)
              : new CellSelection(
                  s.doc.resolve(rect.tableStart + rect.map.map[0]),
                  s.doc.resolve(rect.tableStart + rect.map.map.at(-1)),
                );
        editor.view.dispatch(s.tr.setSelection(selection));
        editor.view.focus();
      },
    });
  }
  return items;
}

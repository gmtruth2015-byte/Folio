# <img src="src-tauri/icons/128x128.png" width="38" alt=""> Folio — Markdown editor for writers and translators

**English** · [Русский](README.ru.md)

Write a manuscript and edit its translation side by side. Folio keeps matching paragraphs lined up as you type and saves your work as Markdown files in a folder you choose.

**Download Folio 0.7.0** · [macOS 14+ · Apple Silicon and Intel](https://github.com/gmtruth2015-byte/Folio/releases/download/v0.7.0/Folio-0.7.0-macOS.dmg) · [Windows x64](https://github.com/gmtruth2015-byte/Folio/releases/download/v0.7.0/Folio-0.7.0-Windows-x64-setup.exe) · [Latest release](https://github.com/gmtruth2015-byte/Folio/releases/latest)

![The Last Ferry open in Folio’s light theme, with chapter folders on the left and a translation in the next tab.](docs/images/writing-en.webp)

## Edit a translation in two columns

1. Choose **Table** and create two columns. Put the original in the left cell and the translation in the right cell of the same row. Press **Enter** between paragraphs within each cell.
2. Click **Align paragraphs**. The second paragraph on each side starts at the same height, even when the first paragraph runs longer in one language. The alignment adjusts when you edit the text or resize a column.
3. Choose the **paragraph spacing** beside the alignment button. Folio saves both settings with the table. If you skip a paragraph in a draft translation, leave an empty paragraph in its place.

![The same passage in English and Russian in Folio’s dark theme. The second paragraphs align across the table with 16 px spacing selected.](docs/images/parallel-en.webp)

To change a recurring term in just the translation, right-click a cell in that column and choose **Table → Replace in this column…**. You can also paste a range from a spreadsheet, drag column borders, merge cells and pin the header of a long table.

## Open a folder or an Obsidian vault

On Mac, open the disk image and drag **Folio** to **Applications**. On Windows, run the installer. On the welcome screen, pick a language, theme and font, then choose where to keep your manuscripts.

- **iCloud Drive.** Folio uses the **Folio** folder in iCloud Drive by default. For cloud sync on Windows, set up iCloud Drive for Windows. For local storage on either platform, select **Choose folder…**.
- **Existing Markdown files.** Choose the folder that contains your documents. Folio shows its subfolders and saves edits back to the same `.md` files.
- **Obsidian vaults.** Open **Settings → Vaults → Add Obsidian folder…** to keep a vault alongside your other folders. Notes containing wikilinks or tasks open in Markdown source mode. Simple tables use Markdown pipes. Tables with multiple paragraphs, merged cells or alignment settings use HTML inside the Markdown file.

## Write and revise a manuscript

| When you want to… | In Folio |
| --- | --- |
| Move between chapters | Open documents in tabs or select a heading in the outline. Folio remembers the tabs for each vault. |
| Find a passage | Press **⌘F** on Mac or **Ctrl+F** on Windows. Search and replace in the document, a selection or one table column. |
| Set up a writing space | Choose a typewriter, serif or sans-serif font, adjust the page width and line spacing, or hide the sidebar. Turn on word and character counts and choose whether spaces count as characters. |
| Recover a draft | Open the document history to read an earlier revision as a copy. To recover a deleted file, open **Trash** and choose **Restore**. |
| Share a finished text | Export the document as HTML or share the Markdown file from its folder. |

import alignParagraphs from "lucide-static/icons/align-vertical-justify-start.svg?raw";
import trashIcon from "lucide-static/icons/trash-2.svg?raw";
import outlineIcon from "lucide-static/icons/list-tree.svg?raw";
import settingsIcon from "lucide-static/icons/settings.svg?raw";
import extra4 from "lucide-static/icons/folder-input.svg?raw";
import extra3 from "lucide-static/icons/x.svg?raw";
import extra2 from "lucide-static/icons/minimize.svg?raw";
import extra1 from "lucide-static/icons/folder-plus.svg?raw";
import extra0 from "lucide-static/icons/folder.svg?raw";
import icon0 from "lucide-static/icons/plus.svg?raw";
import icon1 from "lucide-static/icons/search.svg?raw";
import icon2 from "lucide-static/icons/library-big.svg?raw";
import icon3 from "lucide-static/icons/star.svg?raw";
import icon4 from "lucide-static/icons/hard-drive.svg?raw";
import icon5 from "lucide-static/icons/panel-left.svg?raw";
import icon6 from "lucide-static/icons/history.svg?raw";
import icon7 from "lucide-static/icons/download.svg?raw";
import icon8 from "lucide-static/icons/feather.svg?raw";
import icon9 from "lucide-static/icons/undo-2.svg?raw";
import icon10 from "lucide-static/icons/redo-2.svg?raw";
import icon11 from "lucide-static/icons/bold.svg?raw";
import icon12 from "lucide-static/icons/italic.svg?raw";
import icon13 from "lucide-static/icons/underline.svg?raw";
import icon14 from "lucide-static/icons/list.svg?raw";
import icon15 from "lucide-static/icons/list-ordered.svg?raw";
import icon16 from "lucide-static/icons/quote.svg?raw";
import icon17 from "lucide-static/icons/table-2.svg?raw";
import icon18 from "lucide-static/icons/chevron-down.svg?raw";
import icon19 from "lucide-static/icons/file-text.svg?raw";
import icon20 from "lucide-static/icons/rows-3.svg?raw";
import icon21 from "lucide-static/icons/columns-3.svg?raw";
const icons = {
  "align-paragraphs": alignParagraphs,
  trash: trashIcon,
  outline: outlineIcon,
  settings: settingsIcon,
  "folder-input": extra4,
  x: extra3,
  minimize: extra2,
  "folder-plus": extra1,
  folder: extra0,
  plus: icon0,
  search: icon1,
  "library-big": icon2,
  star: icon3,
  "hard-drive": icon4,
  "panel-left": icon5,
  history: icon6,
  download: icon7,
  feather: icon8,
  "undo-2": icon9,
  "redo-2": icon10,
  bold: icon11,
  italic: icon12,
  underline: icon13,
  list: icon14,
  "list-ordered": icon15,
  quote: icon16,
  "table-2": icon17,
  "chevron-down": icon18,
  "file-text": icon19,
  "rows-3": icon20,
  "columns-3": icon21,
};
export function icon(name) {
  return icons[name];
}

import { t, language } from "./i18n.js";
import { icon } from "./icons.js";
export const normalize = (path) => (path || "").replaceAll("\\", "/");
export const parentOf = (path) =>
  normalize(path).split("/").slice(0, -1).join("/");
export class FileTree {
  constructor({ open, move, organize }) {
    Object.assign(this, { open, move, organize });
    this.selected = "";
    this.expanded = new Set();
  }
  use(root) {
    if (this.root === root) return;
    this.root = root;
    this.selected = "";
    this.expanded = new Set(
      JSON.parse(localStorage.getItem("folio.tree." + root) || "[]"),
    );
  }
  remember() {
    localStorage.setItem(
      "folio.tree." + this.root,
      JSON.stringify([...this.expanded]),
    );
  }
  select(path) {
    this.selected = normalize(path);
    for (let p = this.selected; p; p = parentOf(p)) this.expanded.add(p);
    this.remember();
  }
  render(container, folders, rows, current, filtered) {
    const paths = new Map([["", { folders: [], notes: [] }]]);
    function branch(path) {
      if (!paths.has(path)) {
        branch(parentOf(path)).folders.push(path);
        paths.set(path, { folders: [], notes: [] });
      }
      return paths.get(path);
    }
    if (!filtered) folders.forEach((p) => branch(normalize(p)));
    for (const row of rows) branch(parentOf(row.relative)).notes.push(row);
    const render = (path, depth, host) => {
      const node = paths.get(path);
      const dir = document.createElement("button");
      dir.className = "directory";
      dir.dataset.folder = path;
      dir.style.setProperty("--depth", depth);
      dir.classList.toggle("chosen", this.selected === path);
      dir.title = path || t("Корень хранилища");
      const open = !path || filtered || this.expanded.has(path);
      dir.setAttribute("aria-expanded", String(open));
      dir.innerHTML = icon("chevron-down") + icon("folder");
      const text = document.createElement("span");
      text.textContent = path ? path.split("/").pop() : t("Корень");
      dir.append(text);
      dir.onclick = () => {
        this.selected = path;
        if (path) {
          if (this.expanded.has(path)) this.expanded.delete(path);
          else this.expanded.add(path);
        }
        this.remember();
        this.render(container, folders, rows, current, filtered);
      };
      dir.ondragover = (e) => {
        if (e.dataTransfer.types.includes("application/x-folio-note")) {
          e.preventDefault();
          dir.classList.add("drop");
        }
      };
      dir.ondragleave = () => dir.classList.remove("drop");
      dir.ondrop = (e) => {
        e.preventDefault();
        dir.classList.remove("drop");
        const id = Number(e.dataTransfer.getData("application/x-folio-note"));
        if (id) this.move(id, path);
      };
      host.append(dir);
      if (!open) return;
      node.folders
        .sort((a, b) => a.localeCompare(b, language, { numeric: true }))
        .forEach((p) => render(p, depth + 1, host));
      for (const row of node.notes) {
        const line = document.createElement("div");
        line.className = "noteline";
        line.dataset.noteId = row.id;
        line.style.setProperty("--depth", depth + 1);
        const b = document.createElement("button");
        b.className = "note";
        b.classList.toggle("selected", row.id === current);
        b.title = row.relative || row.title;
        b.innerHTML = icon("file-text");
        const name = document.createElement("span");
        name.textContent = row.title || t("Без названия");
        b.append(name);
        b.onclick = () => this.open(row.id);
        b.draggable = true;
        b.ondragstart = (e) => {
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("application/x-folio-note", String(row.id));
        };
        const more = document.createElement("button");
        more.className = "moveFile";
        more.ariaLabel = t("Переместить ") + name.textContent;
        more.title = t("Переместить в папку…");
        more.innerHTML = icon("folder-input");
        more.onclick = () => this.organize(row);
        line.append(b, more);
        host.append(line);
      }
    };
    container.replaceChildren();
    render("", -1, container);
    if (filtered && !rows.length) {
      const p = document.createElement("p");
      p.className = "empty";
      p.textContent = t("Ничего не найдено");
      container.append(p);
    }
  }
}

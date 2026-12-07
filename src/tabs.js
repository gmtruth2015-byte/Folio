import { t } from "./i18n.js";
import { icon } from "./icons.js";
export class Tabs {
  constructor(visit, close) {
    this.visit = visit;
    this.close = close;
    this.ids = [];
    this.names = new Map();
    this.views = new Map();
    this.closed = [];
  }
  restore(root, rows) {
    this.key = "folio.tabs." + root;
    this.names = new Map(rows.map((r) => [r.id, r.title]));
    this.views.clear();
    this.closed = [];
    const saved = JSON.parse(localStorage.getItem(this.key) || "null");
    this.ids = (saved?.ids || []).filter((id) => id < 0 || this.names.has(id));
    this.active = this.ids.includes(saved?.active)
      ? saved.active
      : this.ids.at(-1);
    this.draw();
    return saved !== null;
  }
  persist() {
    localStorage.setItem(
      this.key,
      JSON.stringify({ ids: this.ids, active: this.active }),
    );
    this.draw();
  }
  blank() {
    const id = Math.min(0, ...this.ids) - 1;
    this.ids.push(id);
    this.active = id;
    this.persist();
    return id;
  }
  select(id, title) {
    if (!this.ids.includes(id)) {
      if (this.active < 0)
        this.ids.splice(this.ids.indexOf(this.active), 1, id);
      else this.ids.push(id);
    }
    this.active = id;
    if (title !== undefined) this.names.set(id, title);
    this.persist();
  }
  remove(id) {
    const index = this.ids.indexOf(id);
    if (index < 0) return;
    this.ids.splice(index, 1);
    if (id > 0) this.closed.push(id);
    this.views.delete(id);
    if (this.active === id)
      this.active = this.ids[Math.min(index, this.ids.length - 1)];
    this.persist();
  }
  draw() {
    const bar = document.getElementById("tabs");
    bar.replaceChildren();
    for (const id of this.ids) {
      const box = document.createElement("div");
      box.className = "docTab";
      box.dataset.tabId = id;
      box.classList.toggle("current", id === this.active);
      const name =
        this.names.get(id) || (id < 0 ? t("Новая вкладка") : t("Без названия"));
      const button = document.createElement("button");
      button.setAttribute("role", "tab");
      button.setAttribute("aria-selected", String(id === this.active));
      button.textContent = name;
      button.title = name;
      button.onclick = () => this.visit(id);
      const close = document.createElement("button");
      close.className = "tabClose";
      close.ariaLabel = t("Закрыть: ") + name;
      close.innerHTML = icon("x");
      close.onclick = () => this.close(id);
      box.append(button, close);
      bar.append(box);
    }
    bar
      .querySelector(".current")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
}

import { onLanguage, t } from "./i18n.js";
const $ = (id) => document.getElementById(id);
const mac = /mac/i.test(navigator.platform);
const items = [
  ["new", "Новый документ", "Mod+KeyN"],
  ["tab", "Новая вкладка", "Mod+KeyT"],
  ["open", "Быстрый переход", "Mod+KeyO"],
  ["palette", "Палитра команд", "Mod+KeyP"],
  ["close-tab", "Закрыть вкладку", "Mod+KeyW"],
  ["reopen", "Вернуть закрытую вкладку", "Mod+Shift+KeyT"],
  ["next", "Следующая вкладка", "Ctrl+Tab"],
  ["previous", "Предыдущая вкладка", "Ctrl+Shift+Tab"],
  ["save", "Сохранить документ", "Mod+KeyS"],
  ["outline", "Оглавление", ""],
  ["replace", "Найти и заменить", mac ? "Mod+Alt+KeyF" : "Mod+KeyH"],
  ["find", "Найти в тексте", "Mod+KeyF"],
  ["search", "Поиск по библиотеке", "Mod+KeyK"],
  ["folder", "Новая папка", ""],
  ["sidebar", "Свернуть или показать боковое меню", "Mod+Alt+KeyB"],
  ["compact", "Компактные панели", ""],
  ["settings", "Настройки", "Mod+Comma"],
];
const defaults = Object.fromEntries(items.map(([id, , key]) => [id, key]));
const savedKeys = JSON.parse(localStorage.getItem("folio.keys") || "{}");
const keys = { ...defaults, ...savedKeys };
// Existing users may already have assigned the new default to another command.
for (const id of ["find", "replace"])
  if (
    !Object.hasOwn(savedKeys, id) &&
    Object.values(savedKeys).includes(defaults[id])
  )
    keys[id] = "";
function label(key) {
  return key
    .split("+")
    .filter(Boolean)
    .map(
      (s) =>
        ({
          Mod: mac ? "⌘" : "Ctrl",
          Ctrl: mac ? "⌃" : "Ctrl",
          Shift: "⇧",
          Alt: mac ? "⌥" : "Alt",
          Comma: ",",
          Tab: "Tab",
        })[s] || s.replace(/^(Key|Digit)/, ""),
    )
    .join(mac ? "" : " + ");
}
function physical(e) {
  const parts = [];
  if (mac ? e.metaKey : e.ctrlKey) parts.push("Mod");
  else if (e.ctrlKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  parts.push(e.code);
  return parts.join("+");
}
export function picker(title, entries) {
  const dialog = $("picker"),
    field = $("pickQuery"),
    list = $("pickResults");
  let selected = 0,
    visible = [];
  function draw() {
    visible = entries.filter((item) =>
      item.name
        .toLocaleLowerCase()
        .includes(field.value.trim().toLocaleLowerCase()),
    );
    selected = Math.max(0, Math.min(selected, visible.length - 1));
    list.replaceChildren();
    for (const [index, item] of visible.slice(0, 200).entries()) {
      const b = document.createElement("button");
      b.textContent = item.name;
      b.classList.toggle("chosen", index === selected);
      if (item.hint) {
        const k = document.createElement("kbd");
        k.textContent = item.hint;
        b.append(k);
      }
      b.onclick = () => {
        dialog.close();
        item.run();
      };
      list.append(b);
    }
    if (!visible.length) list.textContent = t("Ничего не найдено");
  }
  $("pickTitle").textContent = t(title);
  field.value = "";
  field.oninput = () => {
    selected = 0;
    draw();
  };
  dialog.onkeydown = (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      selected = Math.min(199, selected + (e.key === "ArrowDown" ? 1 : -1));
      draw();
      list.children[selected]?.scrollIntoView({ block: "nearest" });
    }
    if (e.key === "Enter" && e.target === field) {
      e.preventDefault();
      list.children[selected]?.click();
    }
  };
  draw();
  dialog.showModal();
  field.focus();
}
export function commandKeys(actions) {
  let recording = null;
  const run = (id) => {
    if (id === "palette") {
      picker(
        "Палитра команд",
        items
          .filter(([i]) => i !== "palette")
          .map(([i, name]) => ({
            name: t(name),
            hint: label(keys[i]),
            run: () => run(i),
          })),
      );
    } else actions[id]?.();
  };
  function draw() {
    const list = $("hotkeyList");
    list.replaceChildren();
    for (const [id, title] of items) {
      const line = document.createElement("div"),
        b = document.createElement("button");
      line.textContent = t(title);
      b.textContent =
        id === recording
          ? t("Нажмите сочетание…")
          : label(keys[id]) || t("Назначить");
      b.disabled = mac && ["settings", "close-tab"].includes(id);
      b.onclick = () => {
        recording = id;
        draw();
      };
      line.append(b);
      list.append(line);
    }
    const hint = document.createElement("p");
    hint.textContent =
      t("Вкладки 1–8 · ") +
      label("Mod+Digit1") +
      "…" +
      label("Mod+Digit8") +
      t("; последняя · ") +
      label("Mod+Digit9");
    list.append(hint);
    const reset = document.createElement("button");
    reset.textContent = t("Восстановить сочетания");
    reset.onclick = () => {
      Object.assign(keys, defaults);
      recording = null;
      save();
    };
    list.append(reset);
  }
  function save() {
    localStorage.setItem("folio.keys", JSON.stringify(keys));
    draw();
  }
  $("settings").addEventListener("close", () => {
    recording = null;
    draw();
  });
  function normalize(key) {
    return mac ? key : key.replace(/^Ctrl\+/, "Mod+");
  }
  document.addEventListener(
    "keydown",
    (e) => {
      const combo = physical(e);
      if (recording) {
        e.preventDefault();
        e.stopPropagation();
        if (e.code === "Escape") {
          recording = null;
          draw();
          return;
        }
        if (e.code === "Backspace") {
          keys[recording] = "";
          recording = null;
          save();
          return;
        }
        if (
          !(e.ctrlKey || e.metaKey || e.altKey) ||
          /^(Control|Meta|Shift|Alt)(Left|Right)$/.test(e.code)
        )
          return;
        if (
          Object.entries(keys).some(
            ([id, k]) => id !== recording && normalize(k) === combo,
          ) ||
          /^Mod\+Digit[1-9]$/.test(combo)
        ) {
          $("keyHint").textContent = t("Это сочетание уже занято.");
          return;
        }
        keys[recording] = combo;
        recording = null;
        $("keyHint").textContent = "";
        save();
        return;
      }
      if (document.querySelector("dialog[open]")) return;
      if (/^Mod\+Digit[1-9]$/.test(combo)) {
        e.preventDefault();
        actions.number(Number(e.code.slice(-1)));
        return;
      }
      const found = items.find(
        ([id]) => keys[id] && normalize(keys[id]) === combo,
      );
      if (found) {
        e.preventDefault();
        e.stopPropagation();
        run(found[0]);
      }
    },
    true,
  );
  onLanguage(() => {
    draw();
    if ($("keyHint").textContent)
      $("keyHint").textContent = t("Это сочетание уже занято.");
  });
  return run;
}

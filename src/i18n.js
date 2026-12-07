import english from "./en.json";
const storage = "folio.language";
export let language = localStorage.getItem(storage) === "en" ? "en" : "ru";
export const t = (text) => (language === "en" ? (english[text] ?? text) : text);
const renderers = [];
export function onLanguage(render) {
  renderers.push(render);
  render();
}
export function setLanguage(next) {
  if (!["en", "ru"].includes(next) || next === language) return;
  language = next;
  localStorage.setItem(storage, next);
  document.documentElement.lang = next;
  for (const render of renderers) render();
}
// Bind only application-authored controls, before any document or filename is loaded.
export function bindChrome(root) {
  const bindings = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode,
      raw = node.data,
      source = raw.trim(),
      key = source.replace(/\s+/g, " ");
    if (Object.hasOwn(english, key))
      bindings.push(() => {
        node.data = language === "ru" ? raw : raw.replace(source, () => t(key));
      });
  }
  for (const element of [
    root,
    ...root.querySelectorAll("[title],[aria-label],[placeholder]"),
  ]) {
    for (const attr of ["aria-label", "title", "placeholder"]) {
      const value = element.getAttribute(attr);
      if (value && Object.hasOwn(english, value))
        bindings.push(() => element.setAttribute(attr, t(value)));
    }
  }
  onLanguage(() => bindings.forEach((render) => render()));
}
document.documentElement.lang = language;

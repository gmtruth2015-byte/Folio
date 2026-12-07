import { t, onLanguage } from "./i18n.js";
const key = "folio.workspace";
const prefs = {
  width: 242,
  compact: false,
  collapsed: false,
  words: true,
  characters: true,
  spaces: true,
  ...JSON.parse(localStorage.getItem(key) || "{}"),
};
const $ = (id) => document.getElementById(id);
export function initLayout(updateCount) {
  const divider = $("divider");
  function apply() {
    document.documentElement.style.setProperty(
      "--side-width",
      prefs.width + "px",
    );
    $("app").classList.toggle("compact", prefs.compact);
    $("library").hidden = prefs.collapsed;
    $("app").classList.toggle("collapsed", prefs.collapsed);
    const label = prefs.collapsed ? t("Показать меню") : t("Свернуть меню");
    $("sideAction").textContent = label;
    $("focus").title = label;
    $("focus").setAttribute("aria-expanded", String(!prefs.collapsed));
    $("compact").setAttribute("aria-pressed", String(prefs.compact));
    divider.setAttribute("aria-valuenow", prefs.width);
    $("sideWidth").value = prefs.width;
    $("smallPanels").checked = prefs.compact;
    $("showWords").checked = prefs.words;
    $("showChars").checked = prefs.characters;
    $("countSpaces").checked = prefs.spaces;
    $("countSpaces").disabled = !prefs.characters;
  }
  function change(prop, value) {
    prefs[prop] = value;
    apply();
    localStorage.setItem(key, JSON.stringify(prefs));
    if (["words", "spaces", "characters"].includes(prop)) updateCount();
  }
  const width = (value) =>
    change("width", Math.min(420, Math.max(156, Math.round(value))));
  $("sideWidth").oninput = (e) => width(+e.target.value);
  $("focus").onclick = () => change("collapsed", !prefs.collapsed);
  $("compact").onclick = () => change("compact", !prefs.compact);
  for (const [id, prop] of [
    ["smallPanels", "compact"],
    ["showWords", "words"],
    ["showChars", "characters"],
    ["countSpaces", "spaces"],
  ]) {
    $(id).onchange = (e) => change(prop, e.target.checked);
  }
  divider.onpointerdown = (e) => {
    divider.setPointerCapture(e.pointerId);
    e.preventDefault();
  };
  divider.onpointermove = (e) => {
    if (divider.hasPointerCapture(e.pointerId)) width(e.clientX);
  };
  divider.onpointerup = (e) => divider.releasePointerCapture(e.pointerId);
  divider.ondblclick = () => width(242);
  divider.onkeydown = (e) => {
    if (["ArrowLeft", "ArrowRight"].includes(e.key)) {
      e.preventDefault();
      width(prefs.width + (e.key === "ArrowRight" ? 8 : -8));
    }
  };
  onLanguage(apply);
}
const graphemes = new Intl.Segmenter("ru", { granularity: "grapheme" });
export function stats(text) {
  const labels = [];
  if (prefs.words)
    labels.push(
      t("Слов · ") +
        (text.match(/[\p{L}\p{N}]+(?:[-’'][\p{L}\p{N}]+)*/gu) || []).length,
    );
  if (prefs.characters) {
    let count = 0;
    for (const item of graphemes.segment(text)) {
      if (prefs.spaces || !/^[\s]+$/u.test(item.segment)) count++;
    }
    labels.push(t("Символов · ") + count);
  }
  return labels.join("   /   ");
}

import { language, setLanguage, onLanguage, t } from "./i18n.js";
const fonts = {
  mono: '"PT Mono", monospace',
  plex: '"IBM Plex Mono", monospace',
  serif: '"PT Serif", Georgia, serif',
  literary: '"Spectral", Georgia, serif',
  sans: '"Inter", system-ui, sans-serif',
};
// Each palette defines paper, sidebar, ink, accent and the softer selection color.
const palettes = {
  typewriter: {
    label: "Машинопись",
    font: "mono",
    light: ["#faf4e5", "#eee5d2", "#342f28", "#843b32", "#e9d9ca"],
    dark: ["#29241f", "#211d19", "#f1e5ce", "#e2a494", "#48372f"],
  },
  ink: {
    label: "Синие чернила",
    font: "literary",
    light: ["#f6f8fc", "#e8eef6", "#202c45", "#36548f", "#dee7f6"],
    dark: ["#1b2434", "#151e2b", "#e6ebf7", "#a2bdf4", "#2d3d58"],
  },
  graphite: {
    label: "Графит",
    font: "sans",
    light: ["#fafafa", "#efefef", "#252525", "#404040", "#dedede"],
    dark: ["#222222", "#191919", "#f0f0f0", "#c9c9c9", "#393939"],
  },
  sage: {
    label: "Шалфей",
    font: "serif",
    light: ["#fdfcf8", "#f1f1e8", "#302f2b", "#345943", "#e1e8da"],
    dark: ["#242824", "#1d221e", "#e3e4da", "#b4cfaa", "#374739"],
  },
};
const defaults = {
  theme: "system",
  palette: "typewriter",
  family: "auto",
  size: 17,
  width: 938,
  leading: 1.75,
};
const key = "folio.settings";
let saved = {};
try {
  saved = JSON.parse(localStorage.getItem(key)) || {};
} catch {
  /* Start with the built-in appearance. */
}
const prefs = { ...defaults, ...saved };
const media = matchMedia("(prefers-color-scheme: dark)");
const byId = (id) => document.getElementById(id);
function apply() {
  const dark =
    prefs.theme === "dark" || (prefs.theme === "system" && media.matches);
  const theme = dark ? "dark" : "light";
  const preset = palettes[prefs.palette] || palettes.typewriter;
  const font = fonts[prefs.family] || fonts[preset.font];
  const root = document.documentElement;
  resetControls();
  byId("welcomeTheme").value = prefs.theme;
  byId("welcomeFamily").value = prefs.family;
  root.dataset.theme = theme;
  root.dataset.palette = prefs.palette;
  const colors = preset[theme];
  ["--paper", "--sidebar", "--ink", "--accent", "--selection"].forEach(
    (token, i) => root.style.setProperty(token, colors[i]),
  );
  root.style.colorScheme = theme;
  root.style.setProperty("--writing-font", font);
  root.style.setProperty(
    "--source-font",
    font.includes("Mono") ? font : fonts.plex,
  );
  root.style.setProperty("--writing-size", prefs.size + "px");
  root.style.setProperty("--page-width", prefs.width + "px");
  root.style.setProperty("--leading", prefs.leading);
  for (const id of ["size", "width", "leading"])
    byId(id + "Value").textContent =
      id === "leading"
        ? Number(prefs[id]).toLocaleString(language)
        : prefs[id] + " px";
  for (const control of document.querySelectorAll(".palette-options button")) {
    const variant = palettes[control.value][theme];
    control.style.setProperty("--swatch-paper", variant[0]);
    control.style.setProperty("--swatch-ink", variant[2]);
    control.style.setProperty("--swatch-accent", variant[3]);
    control.setAttribute(
      "aria-pressed",
      String(control.value === prefs.palette),
    );
  }
}
function persist() {
  localStorage.setItem(key, JSON.stringify(prefs));
  apply();
}
function resetControls() {
  for (const id of ["theme", "family", "size", "width", "leading"])
    byId(id).value = prefs[id];
}
export function settings() {
  for (const group of document.querySelectorAll(".palette-options"))
    for (const [id, preset] of Object.entries(palettes)) {
      const button = document.createElement("button");
      button.type = "button";
      button.value = id;
      const swatch = document.createElement("span");
      swatch.className = "swatch";
      swatch.ariaHidden = "true";
      swatch.textContent = "Аа";
      swatch.style.fontFamily = fonts[preset.font];
      const label = document.createTextNode("");
      button.append(swatch, label);
      onLanguage(() => (label.data = t(preset.label)));
      button.onclick = () => {
        prefs.palette = id;
        persist();
      };
      group.append(button);
    }
  for (const [id, pref] of [
    ["welcomeTheme", "theme"],
    ["welcomeFamily", "family"],
  ]) {
    byId(id).oninput = (e) => {
      prefs[pref] = e.target.value;
      persist();
    };
  }
  resetControls();
  for (const id of ["theme", "family", "size", "width", "leading"]) {
    byId(id).oninput = () => {
      prefs[id] = byId(id).value;
      persist();
    };
  }
  byId("restoreStyle").onclick = () => {
    Object.assign(prefs, defaults);
    resetControls();
    persist();
  };
  for (const id of ["language", "welcomeLanguage"]) {
    byId(id).onchange = (e) => setLanguage(e.target.value);
    onLanguage(() => (byId(id).value = language));
  }
  onLanguage(apply);
  media.addEventListener("change", apply);
  apply();
  for (const button of document.querySelectorAll("[data-pane]")) {
    button.onclick = () => {
      for (const other of document.querySelectorAll("[data-pane]")) {
        const selected = button === other;
        other.setAttribute("aria-pressed", String(selected));
        byId(other.dataset.pane).hidden = !selected;
      }
    };
  }
  function drawPreview() {
    byId("previewLine").textContent = (
      document.querySelector(".tiptap p")?.textContent ||
      t("К вечеру вода поднялась до нижней ступеньки.")
    ).slice(0, 100);
  }
  onLanguage(drawPreview);
  byId("settingsBtn").onclick = () => {
    drawPreview();
    byId("settings").showModal();
  };
  byId("closeSettings").onclick = () => byId("settings").close();
}

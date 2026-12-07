const defaults = { theme: "system", family: "serif", size: 17, width: 938 };
const prefs = {
  ...defaults,
  ...JSON.parse(localStorage.getItem("folio.settings") || "{}"),
};
const media = matchMedia("(prefers-color-scheme: dark)");
function apply() {
  const dark =
    prefs.theme === "dark" || (prefs.theme === "system" && media.matches);
  const root = document.documentElement;
  root.dataset.theme = dark ? "dark" : "light";
  root.style.setProperty(
    "--writing-font",
    prefs.family === "serif"
      ? "var(--serif)"
      : "-apple-system,system-ui,sans-serif",
  );
  root.style.setProperty("--writing-size", prefs.size + "px");
  root.style.setProperty("--page-width", prefs.width + "px");
  for (const key of ["size", "width"])
    document.querySelector("#" + key + "Value").textContent =
      prefs[key] + " px";
}
export function settings() {
  for (const key of Object.keys(defaults)) {
    const control = document.getElementById(key);
    control.value = prefs[key];
    control.oninput = () => {
      prefs[key] = control.value;
      localStorage.setItem("folio.settings", JSON.stringify(prefs));
      apply();
    };
  }
  media.addEventListener("change", apply);
  apply();
  document.getElementById("settingsBtn").onclick = () =>
    document.getElementById("settings").showModal();
  document.getElementById("closeSettings").onclick = () =>
    document.getElementById("settings").close();
}

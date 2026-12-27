// A classic script in the document head applies the saved look before first paint.
(() => {
  const root = document.documentElement;
  if (/Mac|iPhone|iPad/.test(navigator.platform)) root.dataset.apple = "";
  const system = window.matchMedia("(prefers-color-scheme: dark)");
  const tint = document.querySelector('meta[name="theme-color"]');
  const choices = {
    theme: ["system", "light", "dark"],
    icons: ["default", "dark", "clear", "tinted"],
    accent: ["blue", "purple", "pink", "red", "orange", "green", "graphite"],
    glass: ["regular", "clear", "frosted"],
  };
  const read = key => { try { return localStorage.getItem(key); } catch { return null; } };
  function apply(look) {
    for (const [key, allowed] of Object.entries(choices)) {
      const value = allowed.includes(look[key]) ? look[key] : allowed[0];
      root.dataset[key === "theme" ? "appearance" : key] = value;
    }
    const choice = root.dataset.appearance;
    const dark = choice === "dark" || (choice === "system" && system.matches);
    root.dataset.theme = dark ? "dark" : "light";
    root.classList.toggle("dark", dark);
    root.classList.toggle("light", !dark);
    root.style.colorScheme = dark ? "dark" : "light";
    tint.content = window.innerWidth < 1024 ? (dark ? "#000000" : "#f2f2f7") : (dark ? "#1c1c1e" : "#ffffff");
  }
  const saved = () => Object.fromEntries(Object.keys(choices).map(key => [key, read(key)]));
  const now = () => ({ theme: root.dataset.appearance, icons: root.dataset.icons, accent: root.dataset.accent, glass: root.dataset.glass });
  apply(saved());
  system.addEventListener("change", () => apply(now()));
  window.addEventListener("storage", event => { if (event.key === null || event.key in choices) apply(saved()); });
  window.addEventListener("spillup:appearance", event => apply({ ...now(), ...event.detail }));
})();

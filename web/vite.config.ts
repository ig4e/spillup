import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

/**
 * The vendored glass kit keeps its shaders to itself, and that it once found no WebGL. src/lib/glass-ready.ts compiles
 * them ahead and has the kit look again, so both leave here, in the build alone.
 */
function glassShaders(): Plugin {
  const asks = "virtual:glass-shaders";
  const kept: Record<string, string> = { "liquid-glass/engine.ts": "[VERTEX, FRAGMENT, MIX]", "liquid-glass/controls/glass/runtime.ts": "[VERTEX, FRAGMENT]" };
  const looks: Record<string, string> = { "liquid-glass/engine.ts": "engine", "liquid-glass/glass-gather.ts": "begun field", "liquid-glass/glass-sweep.ts": "band wave" };
  const from = (file: string) => `"@/components/${file.slice(0, -3)}"`;
  return {
    name: "glass-shaders",
    resolveId: id => (id === asks ? "\0" + asks : undefined),
    load: id => id === "\0" + asks ? [
      ...Object.keys(kept).map((file, i) => `export { SHADERS as ${["surface", "controls"][i]} } from ${from(file)};`),
      ...Object.keys(looks).map((file, i) => `import { lookAgain as look${i} } from ${from(file)};`),
      `export const lookAgain = () => { ${Object.keys(looks).map((_, i) => `look${i}();`).join(" ")} };`,
    ].join("\n") : undefined,
    transform(code, id) {
      const named = (files: Record<string, string>) => files[Object.keys(files).find(end => id.split("?")[0].endsWith(end)) ?? ""];
      const shaders = named(kept), found = named(looks);
      if (!shaders && !found) return undefined;
      const more = [shaders && `export const SHADERS = ${shaders};`, found && `export const lookAgain = () => { ${found.split(" ").map(v => `if (${v} === null) ${v} = undefined;`).join(" ")} };`];
      return { code: [code, ...more.filter(Boolean)].join("\n"), map: null };
    },
  };
}

// The build is embedded in the spinup binary (internal/webui); `spinup ui` serves it on localhost.
export default defineConfig({
  plugins: [glassShaders(), react(), tailwindcss()],
  resolve: { alias: { "@": new URL("./src", import.meta.url).pathname } },
  build: {
    outDir: "../internal/webui/dist",
    emptyOutDir: true,
    chunkSizeWarningLimit: 1500,
  },
  worker: { format: "es" },
  server: {
    proxy: { "/api": "http://localhost:8320" },
  },
});

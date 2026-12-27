import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

/** The vendored glass kit keeps its shaders to itself. src/lib/glass-ready.ts compiles them ahead, so they leave here, in the build alone. */
function glassShaders(): Plugin {
  const asks = "virtual:glass-shaders";
  const kept: Record<string, string> = { "liquid-glass/engine.ts": "[VERTEX, FRAGMENT, MIX]", "liquid-glass/controls/glass/runtime.ts": "[VERTEX, FRAGMENT]" };
  return {
    name: "glass-shaders",
    resolveId: id => (id === asks ? "\0" + asks : undefined),
    load: id => id === "\0" + asks ? `export { SHADERS as surface } from "@/components/liquid-glass/engine"; export { SHADERS as controls } from "@/components/liquid-glass/controls/glass/runtime";` : undefined,
    transform(code, id) {
      const file = Object.keys(kept).find(end => id.split("?")[0].endsWith(end));
      return file ? { code: `${code}\nexport const SHADERS = ${kept[file]};`, map: null } : undefined;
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

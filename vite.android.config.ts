// Android offline bundle config — SPA shell + client assets, no server.
// The APK serves this build from its own assets (intercepting the live
// origin) so the POS cold-starts with no internet. See android/README.md.
import { defineConfig } from "vite";
import tailwindcss from "@tailwindcss/vite";
import tsConfigPaths from "vite-tsconfig-paths";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [
    tailwindcss(),
    tsConfigPaths({ projects: ["./tsconfig.json"] }),
    tanstackStart({
      server: { entry: "server" },
      spa: { enabled: true },
    }),
    viteReact(),
  ],
  build: {
    outDir: "android/app/src/main/assets/www",
    emptyOutDir: true,
  },
});

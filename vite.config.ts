/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import { APP_NAME } from "./src/lib/brand";

const appName: Plugin = {
  name: "app-name",
  transformIndexHtml: (html) => html.replaceAll("%APP_NAME%", APP_NAME),
};

/** Folds the script and styles into the page, so Swift can load one file. */
const oneFile: Plugin = {
  name: "one-file",
  enforce: "post",
  generateBundle(_, bundle) {
    const page = bundle["imessage.html"];
    if (page?.type !== "asset") throw new Error("imessage.html is missing");
    let html = String(page.source);
    for (const [name, file] of Object.entries(bundle)) {
      if (file === page) continue;
      const code = file.type === "chunk" ? file.code : String(file.source);
      const tag = name.endsWith(".css")
        ? new RegExp(`<link[^>]*${name}[^>]*>`)
        : new RegExp(`<script[^>]*${name}[^>]*></script>`);
      if (!tag.test(html)) throw new Error(`Nothing in the page loads ${name}`);
      html = html.replace(tag, () =>
        name.endsWith(".css")
          ? `<style>${code}</style>`
          : `<script type="module">${code.replaceAll("</script", "<\\/script")}</script>`,
      );
      delete bundle[name];
    }
    page.source = html;
  },
};

// Three builds share this file: the website (default), the same app for the
// iPhone wrapper (--mode native), and the iMessage screens (--mode imessage).
export default defineConfig(({ mode }) => {
  if (mode === "imessage") {
    return {
      plugins: [react(), appName, oneFile],
      publicDir: false,
      build: {
        outDir: "native/ios/App/Messages/web",
        emptyOutDir: true,
        assetsInlineLimit: Number.MAX_SAFE_INTEGER,
        modulePreload: false,
        rollupOptions: { input: "imessage.html" },
      },
    };
  }
  return {
    plugins: [
      react(),
      appName,
      // Inside the app everything is already on the phone.
      mode !== "native" &&
        VitePWA({
          registerType: "autoUpdate",
          includeAssets: ["favicon.svg", "icon.svg", "apple-touch-icon.png"],
          manifest: {
            name: `${APP_NAME}: tabs with friends`,
            short_name: APP_NAME,
            description:
              "A private, on-device tracker for money you've lent to or borrowed from friends.",
            theme_color: "#d9f24b",
            background_color: "#d9f24b",
            display: "standalone",
            orientation: "portrait",
            start_url: "/",
            scope: "/",
            icons: [
              { src: "icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
              { src: "icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
              {
                src: "icon-maskable-512.png",
                sizes: "512x512",
                type: "image/png",
                purpose: "maskable",
              },
            ],
          },
          workbox: {
            globPatterns: ["**/*.{js,css,html,svg,png,ico,woff2,wav}"],
          },
        }),
    ],
    build: mode === "native" ? { outDir: "native/www", emptyOutDir: true } : {},
    test: {
      environment: "node",
      include: ["tests/**/*.test.ts"],
    },
  };
});

import type { ElectrobunConfig } from "electrobun";

export = {
  app: {
    identifier: "dev.principia.chat",
    name: "Principia",
    version: "0.1.0",
  },
  build: {
    bun: { entrypoint: "src/main/index.ts", external: ["@napi-rs/canvas"] },
    copy: {
      ".local/codex": "codex",
      ".local/telete": "telete",
      "apps/ashtray": "ashtray",
      "apps/framebook/frontend/styles.css": "views/framebook/styles.css",
      legal: "legal",
      "node_modules/@napi-rs/canvas": "node_modules/@napi-rs/canvas",
      "node_modules/@napi-rs/canvas-darwin-arm64": "node_modules/@napi-rs/canvas-darwin-arm64",
      "node_modules/mermaid/dist/mermaid.min.js": "views/main/mermaid.min.js",
      "src/filesystem/read.ts": "src/filesystem/read.ts",
      "src/profile": "src/profile",
      "src/view/framebook.html": "views/framebook/index.html",
      "src/view/index.html": "views/main/index.html",
      "src/view/styles.css": "views/main/styles.css",
      "tools/active-jobs": "tools/active-jobs",
      "tools/search": "tools/search",
    },
    mac: {
      bundleMode: "expanded",
      createDmg: false,
      defaultRenderer: "native",
      icons: "assets/Principia.iconset",
    },
    mainProcess: "bun",
    views: {
      framebook: { entrypoint: "src/view/framebook-editor.ts" },
      main: { entrypoint: "src/view/desktop.tsx" },
    },
  },
  runtime: {
    exitOnLastWindowClosed: true,
    rpcTransport: "native",
  },
} satisfies ElectrobunConfig;

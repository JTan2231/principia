import type { ElectrobunConfig } from "electrobun";

export = {
  app: {
    identifier: "dev.principia.chat",
    name: "Principia",
    version: "0.1.0",
  },
  build: {
    bun: { entrypoint: "src/main/index.ts" },
    copy: {
      ".local/codex": "codex",
      ".local/telete": "telete",
      legal: "legal",
      "src/view/index.html": "views/main/index.html",
      "src/view/styles.css": "views/main/styles.css",
      "tools/search": "search",
    },
    mac: {
      bundleMode: "expanded",
      createDmg: false,
      defaultRenderer: "native",
      icons: "assets/Principia.iconset",
    },
    mainProcess: "bun",
    views: { main: { entrypoint: "src/view/desktop.tsx" } },
  },
  runtime: {
    exitOnLastWindowClosed: true,
    rpcTransport: "native",
  },
} satisfies ElectrobunConfig;

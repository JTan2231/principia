import type { ElectrobunConfig } from "electrobun";

export default {
  app: {
    name: "Principia",
    identifier: "dev.principia.chat",
    version: "0.1.0",
  },
  build: {
    mainProcess: "bun",
    bun: { entrypoint: "src/main/index.ts" },
    views: { main: { entrypoint: "src/view/desktop.tsx" } },
    copy: {
      "src/view/index.html": "views/main/index.html",
      "src/view/styles.css": "views/main/styles.css",
      ".local/codex": "codex",
      ".local/telete": "telete",
      legal: "legal",
    },
    mac: {
      icons: "assets/Principia.iconset",
      defaultRenderer: "native",
      bundleMode: "expanded",
      createDmg: false,
    },
  },
  runtime: {
    exitOnLastWindowClosed: true,
    rpcTransport: "native",
  },
} satisfies ElectrobunConfig;

import { homedir } from "node:os";
import { join } from "node:path";
import { directory } from "./directory";
import { writePrivateJsonOnce, readPrivateJson } from "#src/main/private-json";
import type { Action, RemoteCall } from "./types";

const root = join(homedir(), ".principia", "remote");
const profileFile = join(root, "profile.json");
await writePrivateJsonOnce(profileFile, crypto.randomUUID());
const profile = await readPrivateJson(profileFile);
if (typeof profile !== "string") throw new Error("Invalid Principia client profile.");
const service = await directory(root, profile);
const build = await Bun.build({
  entrypoints: [join(import.meta.dir, "browser.ts")],
  target: "browser",
  minify: true,
});
if (!build.success) throw new AggregateError(build.logs, "Client build failed.");
const script = await build.outputs[0].text();
const view = join(import.meta.dir, "../../src/view");
const html = (await Bun.file(join(view, "index.html")).text())
  .replace("default-src 'none';", "default-src 'none'; connect-src 'self';")
  .replaceAll(" views:;", ";")
  .replace("frame-src views://framebook/index.html;", "");
const css = await Bun.file(join(view, "styles.css")).text();
const secret = crypto.randomUUID();
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  development: false,
  idleTimeout: 65,
  maxRequestBodySize: 1024 * 1024,
  async fetch(request, listener) {
    const url = new URL(request.url);
    const origin = "http://127.0.0.1:" + listener.port;
    const forbidden = () => new Response(null, { status: 403 });
    if (url.origin !== origin || request.headers.get("host") !== url.host) return forbidden();
    if (request.method === "GET") {
      const headers = { "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer", "Cache-Control": "no-store" };
      if (url.pathname === "/")
        return new Response(html, { headers: { ...headers, "Content-Type": "text/html; charset=utf-8" } });
      if (url.pathname === "/index.js")
        return new Response(script, { headers: { ...headers, "Content-Type": "text/javascript" } });
      if (url.pathname === "/mermaid.min.js")
        return new Response(Bun.file(join(import.meta.dir, "../../node_modules/mermaid/dist/mermaid.min.js")),
          { headers: { ...headers, "Content-Type": "text/javascript" } });
      if (url.pathname === "/styles.css")
        return new Response(css, { headers: { ...headers, "Content-Type": "text/css" } });
    }
    if (
      request.method !== "POST" ||
      request.headers.get("origin") !== origin ||
      request.headers.get("authorization") !== "Bearer " + secret
    )
      return forbidden();
    try {
      if (url.pathname === "/devices")
        return Response.json({ value: await service.devices((await request.json()) as Action) });
      if (url.pathname === "/remote")
        return Response.json({ value: await service.remote((await request.json()) as RemoteCall) });
      return forbidden();
    } catch (error) {
      return Response.json({ error: error instanceof Error ? error.message : "Local client unavailable." });
    }
  },
});
console.log("Open on this device only\n" + server.url.href + "#" + secret);

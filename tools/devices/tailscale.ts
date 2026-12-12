import { endpoint, port, type Identity } from "./types";
import { validId, validProfile, validSignature, type Credentials } from "./identity";
interface Node {
  ID: string;
  DNSName: string;
  HostName: string;
  OS: string;
  Online: boolean;
}
interface Status {
  BackendState: string;
  Self: Node;
  Peer?: Record<string, Node>;
  MagicDNSSuffix: string;
}
function executable() {
  return (
    Bun.which("tailscale") ??
    (process.platform === "darwin" ? "/Applications/Tailscale.app/Contents/MacOS/Tailscale" : "/usr/bin/tailscale")
  );
}
export async function status(): Promise<Status> {
  const cli = executable();
  const child = Bun.spawn([cli, "status", "--json"], { stdout: "pipe", stderr: "ignore", timeout: 5000 });
  const content = await new Response(child.stdout).text();
  if ((await child.exited) || !content) throw new Error("Check Tailscale and sign in.");
  const state: Status = JSON.parse(content);
  if (state.BackendState !== "Running") throw new Error("Tailscale · " + state.BackendState);
  return state;
}
export function address(peer: Node, suffix: string) {
  const dns = peer.DNSName.replace(/\.$/u, "");
  if (!suffix || !dns.endsWith("." + suffix) || !/^[a-z0-9.-]+$/iu.test(dns)) return;
  return "https://" + dns + ":" + port + endpoint;
}
async function request(url: string, body?: string, timeout = 3000) {
  return fetch(url, {
    method: body ? "POST" : "GET",
    body,
    redirect: "error",
    signal: AbortSignal.timeout(timeout),
    headers: body ? { "content-type": "application/json" } : {},
  });
}
async function limited(response: Response, limit: number) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Empty Principia reply.");
  const decoder = new TextDecoder();
  let result = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return result + decoder.decode();
    limit -= value.length;
    if (limit < 0) {
      await reader.cancel();
      throw new Error("Principia reply exceeds the size limit.");
    }
    result += decoder.decode(value, { stream: true });
  }
}
export async function probe(url: string) {
  const nonce = crypto.randomUUID();
  const response = await request(url + "?nonce=" + nonce);
  if (!response.ok) throw new Error("No discovery response.");
  const { device, signature, session } = JSON.parse(await limited(response, 8192)) as {
    device: Identity;
    signature: string;
    session: string;
  };
  if (
    !validId(device.id) ||
    !validProfile(device.profile) ||
    typeof device.name !== "string" ||
    typeof device.os !== "string" ||
    !Array.isArray(device.capabilities) ||
    device.name.length > 256 ||
    !device.capabilities.every((c) => typeof c === "string") ||
    !validProfile(session) ||
    !validSignature(device.id, nonce + session + JSON.stringify(device), signature)
  )
    throw new Error("Invalid device identity.");
  return { device, session };
}
export class Denied extends Error {}
export interface Destination {
  url: string;
  session: string;
  node: string;
}
export async function call(
  credentials: Credentials,
  destination: Destination,
  target: string,
  method: string,
  params?: unknown,
) {
  const client = credentials.local.id;
  const nonce = crypto.randomUUID();
  const { session, node, url } = destination;
  const data = JSON.stringify({
    client,
    target,
    method,
    params,
    time: Date.now(),
    nonce,
    session,
    node,
    identity: method === "snapshot" ? credentials.local : undefined,
  });
  const body = JSON.stringify({ data, signature: credentials.signature(data) });
  const response = await request(url, body, method === "snapshot" ? 6000 : 50000);
  if (response.status === 403) throw new Denied("Pair this device on the host.");
  if (!response.ok) throw new Error("Host unavailable.");
  const text = await limited(response, 32 * 1024 * 1024);
  if (!validSignature(target.split(".")[0], nonce + text, response.headers.get("x-principia-signature") ?? "")) {
    throw new Error("The host identity changed. Refresh Devices.");
  }
  const result = JSON.parse(text) as { error?: string; value?: unknown };
  if (result.error) throw new Error(result.error);
  return result.value;
}

// A foreground Serve session belongs to this child process. Never reset shared Serve state.
export async function serve(localPort: number, report: (message: string) => void) {
  const current = await status();
  if (!address(current.Self, current.MagicDNSSuffix)) throw new Error("Enable MagicDNS and HTTPS on the tailnet.");
  const cli = executable();
  const list = Bun.spawn([cli, "serve", "status", "--json"], { stdout: "pipe", stderr: "ignore", timeout: 5000 });
  const text = await new Response(list.stdout).text();
  if (await list.exited) throw new Error("Could not check Tailscale Serve configuration.");
  const config = JSON.parse(text);
  if (JSON.stringify(config).includes('"' + port + '"') || JSON.stringify(config).includes(":" + port + '"')) {
    throw new Error(
      "Tailscale Serve already uses port " + port + ". Keep that configuration or free the port before hosting.",
    );
  }
  const child = Bun.spawn([cli, "serve", "--https=" + port, "http://127.0.0.1:" + localPort], {
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  let output = "";
  const consume = async (stream: ReadableStream<Uint8Array>) => {
    const reader = stream.getReader();
    const decoder = new TextDecoder();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      output = (output + decoder.decode(value, { stream: true })).slice(-2048);
      report(output.trim());
    }
  };
  const exited = Promise.allSettled([consume(child.stdout), consume(child.stderr), child.exited]).then(
    () => child.exited,
  );
  return {
    exited,
    output: () => output,
    close: async () => {
      if (child.exitCode === null) child.kill("SIGINT");
      const timeout = setTimeout(() => {
        if (child.exitCode === null) child.kill("SIGKILL");
      }, 2000);
      try {
        await exited;
      } finally {
        clearTimeout(timeout);
      }
    },
  };
}

import { join } from "node:path";
import { writePrivateJson, writePrivateJsonOnce } from "#src/main/private-json";
import { credentials, readOr, validId } from "./identity";
import { listen, type Host } from "./host";
import { setOrigin } from "./origins";
import { address, call, Denied, probe, serve, status, type Destination } from "./tailscale";
import {
  keyOf,
  levels,
  protocol,
  type Action,
  type Identity,
  type Peer,
  type Policy,
  type RemoteCall,
  type Roster,
  type Snapshot,
} from "./types";

interface Storage {
  owner: string;
  peers: Peer[];
  grants: Policy[];
}
const offline = (peer: Peer): Peer => ({ ...peer, ready: false, online: false, status: "Offline" });
export async function directory(root: string, profile: string, host?: Host) {
  const keys = await credentials(profile, !!host);
  const local = keys.local;
  if (host) setOrigin(root, local.id, profile);
  const file = join(root, "devices.json");
  await writePrivateJsonOnce(file, { owner: local.id, peers: [], grants: [] });
  const saved = await readOr<Storage>(file, { owner: local.id, peers: [], grants: [] });
  let peers = saved.peers.map(offline);
  let network = "Checking Tailscale…";
  let server: ReturnType<typeof listen> | undefined;
  let forwarding: Awaited<ReturnType<typeof serve>> | undefined;
  let serveStatus: string | undefined;
  let closed = false;
  async function stop() {
    const child = forwarding;
    const active = server;
    server = undefined;
    forwarding = undefined;
    await Promise.all([child?.close(), active?.stop(true)]);
  }
  const urls = new Map<string, Destination>();
  const contacts = new Map<string, { device: Identity; node: string; time: number }>();
  const contact = (device: Identity, node: string) => {
    contacts.set(keyOf(device), { device, node, time: Date.now() });
  };
  const conflict = () => saved.owner !== local.id;
  const view = (): Roster => ({
    local,
    workspace: host?.workspace,
    peers,
    hosting: !!server,
    network,
    serveStatus,
    grants: conflict() ? [] : saved.grants,
    conflict: conflict() ? saved.owner : undefined,
  });
  const save = async () => {
    saved.peers = peers;
    await writePrivateJson(file, saved);
  };
  async function remote({ target, method, params }: RemoteCall) {
    const url = urls.get(target);
    if (!url || conflict() || closed) throw new Error("Host unavailable. Refresh Devices and reconnect.");
    // A name can be reused after a reinstall. Check the pinned key before sending any work.
    if (method !== "snapshot") {
      const info = await probe(url.url);
      if (
        keyOf(info.device) !== target ||
        info.session !== url.session ||
        urls.get(target)?.session !== info.session
      ) {
        throw new Error("Host changed. Refresh Devices and verify the host ID.");
      }
    }
    return call(keys, url, target, method, params);
  }
  async function refresh() {
    const next = peers.map(offline);
    const links = new Map<string, Destination>();
    try {
      const state = await status();
      network = "Connected · " + state.Self.HostName;
      const queue = Object.values(state.Peer ?? {});
      async function worker() {
        for (let node = queue.shift(); node && !closed; node = queue.shift()) {
          const base = { node: node.ID, name: node.HostName, os: node.OS, online: node.Online };
          const url = address(node, state.MagicDNSSuffix);
          const existing = next.filter((p) => p.node === node.ID);
          const result = node.Online && url ? await probe(url).catch(() => undefined) : undefined;
          const device = result?.device;
          if (!device || !url || !result) {
            const status = !node.Online ? "Offline" : url ? "Principia unavailable" : "MagicDNS unavailable";
            if (!existing.length) next.push({ ...base, status });
            for (const item of existing) Object.assign(item, base, { status });
            continue;
          }
          const key = keyOf(device);
          let peer = existing.find((p) => p.device && keyOf(p.device) === key) ?? existing.find((p) => !p.device);
          if (!peer) {
            peer = { ...base, status: "Unpaired" };
            next.push(peer);
          }
          Object.assign(peer, base, { device, lastSeen: Date.now(), status: "Unpaired" });
          if (device.version !== protocol || !device.capabilities.includes("chat")) peer.status = "Incompatible";
          else if (peer.trusted && !conflict()) {
            try {
              const destination = { url, node: state.Self.ID, session: result.session };
              const info = (await call(keys, destination, key, "snapshot")) as Snapshot;
              peer.maximum = info.maximum;
              peer.workspace = info.workspace;
              peer.ready =
                info.state.connection === "ready" &&
                info.state.account === "signedIn" &&
                (!!info.workspace || info.projects.length > 0);
              peer.status = peer.ready ? "Ready" : "Codex or project unavailable";
              links.set(key, destination);
            } catch (error) {
              peer.status = error instanceof Denied ? "Awaiting host approval" : "Codex unavailable";
            }
          }
        }
      }
      await Promise.all(Array.from({ length: 6 }, worker));
      // A signed client announcement supplies display metadata only. Access always uses the verified public key.
      for (const [key, { device, node, time }] of contacts) {
        const visible = next.find((p) => p.node === node);
        if (!visible || !saved.grants.some((p) => p.client === device.id)) continue;
        let row = next.find((p) => p.node === node && p.device && keyOf(p.device) === key);
        if (row?.device?.capabilities.includes("chat")) continue;
        if (!row && !visible.device) row = visible;
        if (!row) {
          row = { name: visible.name, node, os: visible.os, status: "Offline" };
          next.push(row);
        }
        Object.assign(row, {
          device,
          lastSeen: time,
          status: visible.online && Date.now() - time < 45000 ? "Paired client" : "Offline",
        });
      }
    } catch (error) {
      network = error instanceof Error ? error.message : "Tailscale unavailable";
    }
    urls.clear();
    for (const [key, url] of links) urls.set(key, url);
    peers = next;
    await save();
  }
  async function update(input: Action) {
    if (closed) throw new Error("Principia is closing.");
    if (input.action === "refresh") await refresh();
    else if (input.action === "rename") {
      const name = input.name.trim();
      if (!name || name.length > 80) throw new Error("Enter a name of up to 80 characters.");
      await writePrivateJson(keys.file, { ...keys.record, name });
      local.name = name;
    } else if (input.action === "adopt" && conflict()) {
      saved.owner = local.id;
      saved.grants = [];
      peers = peers.map((peer) => offline({ ...peer, trusted: false }));
      await save();
    } else if (conflict()) throw new Error("Confirm the new device identity.");
    else if (input.action === "hosting" && host) {
      if (input.enable && !server) {
        server = listen(host, keys, (id) => server && saved.grants.find((g) => g.client === id), contact);
        try {
          serveStatus = "Starting Tailscale Serve…";
          const active = await serve(server.port!, (message) => {
            serveStatus = message;
          });
          if (closed) {
            await active.close();
            return view();
          }
          forwarding = active;
          void active.exited.then(async (code) => {
            if (forwarding !== active) return;
            serveStatus = "Serve stopped (" + code + "). Check Tailscale HTTPS and port 8443. " + active.output();
            forwarding = undefined;
            await stop();
          });
        } catch (error) {
          await stop();
          serveStatus = String(error);
          throw error;
        }
      }
      if (!input.enable) {
        serveStatus = undefined;
        await stop();
      }
    } else if (input.action === "grant" && host) {
      const policy = input.policy;
      const projects = await host.rpc.codex().listProjects();
      if (
        !validId(policy.client) ||
        policy.client === local.id ||
        !levels.includes(policy.maximum) ||
        !policy.projects.length ||
        !policy.projects.every((id) => id === "" || projects.some((p) => p.id === id))
      ) {
        throw new Error("Provide the client's full ID and at least one local project.");
      }
      const grants = [...saved.grants.filter((g) => g.client !== policy.client), policy];
      await writePrivateJson(file, { ...saved, grants });
      saved.grants = grants;
    } else if (input.action === "revoke") {
      saved.grants = saved.grants.filter((g) => g.client !== input.client);
      try {
        await save();
      } catch (error) {
        await stop();
        throw error;
      }
    } else if (input.action === "trust" || input.action === "forget") {
      const peer = peers.find((p) => p.node === input.node && p.device && keyOf(p.device) === keyOf(input));
      if (!peer || !peer.device) throw new Error("Refresh Devices.");
      for (const other of peers) {
        if (other.device && (other.node === peer.node || other.device.id === input.id)) {
          other.trusted = false;
          other.ready = false;
          urls.delete(keyOf(other.device));
        }
      }
      peer.trusted = input.action === "trust";
      await save();
      await refresh();
    }
    return view();
  }
  let pending = Promise.resolve();
  function devices(action: Action) {
    if (action.action === "list") return Promise.resolve(view());
    const result = pending.then(() => update(action));
    pending = result.then(
      () => {},
      () => {},
    );
    return result;
  }
  void devices({ action: "refresh" }).catch((error) => {
    network = String(error);
  });
  return {
    devices,
    remote,
    close: async () => {
      closed = true;
      await stop();
      await pending;
    },
  };
}
export function desktopDirectory(root: string, profile: string, host: Host) {
  const ready = directory(root, profile, host);
  void ready.catch((error) => console.error("Device discovery unavailable", error));
  return {
    channel: {
      devices: async (action: Action) => (await ready).devices(action),
      remote: async (request: RemoteCall) => (await ready).remote(request),
    },
    close: async () => (await ready).close(),
  };
}

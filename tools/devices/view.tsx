import React from "react";
import { AppDialog } from "#src/view/app-dialog";
import { Icon } from "#src/view/icon";
import type { ChatWorkspace } from "#src/view/use-chat-workspace";
import type { ProjectFolder } from "#src/view/snapshots";
import type { AppBridge, ModelOption, PermissionMode } from "#src/shared/rpc";
import { Network, scope, targetOf } from "./bridge";
import { keyOf, label, levels, short, type Peer } from "./types";

export const Context = React.createContext<Network | null>(null);
function useNetwork() {
  const network = React.useContext(Context)!;
  const state = React.useSyncExternalStore(network.subscribe, network.get);
  return { network, ...state };
}
export function useAccount<T extends Pick<ChatWorkspace["connection"], "appState" | "online" | "ready">>(
  connection: T,
) {
  const { network } = useNetwork();
  const appState = network.account;
  if (!appState) return connection;
  return {
    ...connection,
    appState,
    online: appState.connection !== "offline",
    ready: appState.connection === "ready",
    signedIn: appState.account === "signedIn",
    signingIn: appState.account === "signingIn",
  };
}
export function useDesktop() {
  return !!React.useContext(Context)?.local;
}
function useDevice(target: string) {
  const { network, roster, hosts } = useNetwork();
  const peer = roster?.peers.find((p) => p.device && keyOf(p.device) === target);
  const live = hosts.get(target);
  const device = target ? peer?.device : roster?.local;
  const name = device ? label(device) : target ? short(target) : "This device";
  const ready = target
    ? !!live &&
      !live.stale &&
      live.snapshot.state.connection === "ready" &&
      live.snapshot.state.account === "signedIn" &&
      (live.snapshot.projects.length > 0 || !!live.snapshot.workspace)
    : !!network.local && network.localReady;
  return { network, name, ready, roster, live, hosts };
}
export function useTarget(bridge: AppBridge, id?: string | null) {
  const target = targetOf(id);
  const { network, ready, live } = useDevice(target);
  const settings = React.useMemo(
    () =>
      target
        ? new Proxy(bridge, {
            get: (base, key) =>
              key === "listModels"
                ? async () => network.channel.remote({ target, method: "listModels" }) as Promise<ModelOption[]>
                : Reflect.get(base, key),
          })
        : bridge,
    [bridge, target, network],
  );
  const maximum = live?.snapshot.maximum;
  function limit(options: ChatWorkspace["settings"]) {
    if (!maximum) return options;
    return {
      ...options,
      permissionsLocked: options.permissionsLocked || maximum === "read-only",
      permissionValue:
        levels.indexOf(options.permissionValue) > levels.indexOf(maximum)
          ? ("read-only" as const)
          : options.permissionValue,
    };
  }
  return { settings, ready, remote: !!target, maximum, limit };
}
function CopyId({ id }: { id: string }) {
  const { network } = useNetwork();
  const [message, set] = React.useState("Copy ID");
  return (
    <button
      type="button"
      className="text-button"
      title={id}
      onClick={() => {
        void network.bridge.copyMessageText({ text: id }).then(
          () => set("Copied"),
          () => set(id),
        );
      }}
    >
      {message}
    </button>
  );
}
function PeerRow({ peer }: { peer: Peer }) {
  const { network, hosts } = useNetwork();
  const { device } = peer;
  const [confirm, setConfirm] = React.useState(false);
  const active = device && hosts.get(keyOf(device));
  const status = active?.stale ? "Out of date" : peer.status;
  return (
    <section className="device-row">
      <div>
        <strong>{device ? label(device) : peer.name}</strong> · {peer.os}
        <span className="device-status" data-ready={status === "Ready"}>
          {status}
        </span>
      </div>
      <small>
        {peer.name} · {peer.node} {peer.lastSeen && " · Last contact " + new Date(peer.lastSeen).toLocaleString()}
      </small>
      {device && (
        <>
          <small>
            {device.capabilities.join(" · ")} · Profile {short(device.profile)}
            {peer.maximum && " · " + peer.maximum}
          </small>
          <div>
            <CopyId id={device.id} />
            {peer.trusted ? (
              <button
                type="button"
                onClick={() => void network.scan({ action: "forget", node: peer.node, ...device })}
              >
                Remove trust
              </button>
            ) : (
              peer.online &&
              peer.status === "Unpaired" && (
                <button type="button" onClick={() => setConfirm(true)}>
                  Pair
                </button>
              )
            )}
          </div>
          {confirm && (
            <div>
              Compare this ID with the host. Pairing replaces any previous host on this node.
              <code>{device.id}</code>
              <button
                type="button"
                onClick={() => {
                  setConfirm(false);
                  void network.scan({ action: "trust", node: peer.node, ...device });
                }}
              >
                Trust this ID
              </button>
              <button type="button" onClick={() => setConfirm(false)}>
                Cancel
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
function HostControls({ folders }: { folders: readonly ProjectFolder[] }) {
  const { network, roster } = useNetwork();
  const [client, setClient] = React.useState("");
  const [maximum, setMax] = React.useState<PermissionMode>("read-only");
  const [projects, setProjects] = React.useState<string[]>([]);
  if (!roster) return null;
  const choices = [{ id: "", name: "Profile workspace" }, ...folders.filter((f) => !targetOf(f.id))];
  return (
    <section className="device-row">
      <div>
        <strong>Host on this Mac</strong>
        <button type="button" onClick={() => void network.scan({ action: "hosting", enable: !roster.hosting })}>
          {roster.hosting ? "Stop hosting" : "Start hosting"}
        </button>
      </div>
      {roster.serveStatus && (
        <small role="status" className="serve-details">
          {roster.serveStatus}
        </small>
      )}
      {roster.grants.map((g) => (
        <div key={g.client} title={g.client}>
          {short(g.client)} · {g.maximum} ·{" "}
          {g.projects.map((id) => choices.find((f) => f.id === id)?.name ?? id).join(", ")}
          <button type="button" onClick={() => void network.scan({ action: "revoke", client: g.client })}>
            Revoke
          </button>
        </div>
      ))}
      <details>
        <summary>Authorize a client or replace its access</summary>
        <label>
          Full client device ID
          <input value={client} onChange={(e) => setClient(e.target.value.trim())} />
        </label>
        {choices.map((f) => (
          <label key={f.id}>
            <input
              type="checkbox"
              checked={projects.includes(f.id)}
              onChange={(e) =>
                setProjects(e.target.checked ? [...projects, f.id] : projects.filter((p) => p !== f.id))
              }
            />
            {f.name}
          </label>
        ))}
        <label>
          Maximum permissions{" "}
          <select value={maximum} onChange={(e) => setMax(e.target.value as PermissionMode)}>
            {levels.map((level) => (
              <option key={level}>{level}</option>
            ))}
          </select>
        </label>
        <p>
          Authorize only trusted devices. Project selection limits chats. Agents can read other files. Full Access
          can change this Mac.
        </p>
        <button
          type="button"
          disabled={!client || !projects.length}
          onClick={() => void network.scan({ action: "grant", policy: { client, projects, maximum } })}
        >
          Authorize client
        </button>
      </details>
    </section>
  );
}
function DevicePage({ folders, close }: { folders: readonly ProjectFolder[]; close: () => void }) {
  const { network, roster, error } = useNetwork();
  React.useEffect(() => {
    void network.scan();
    const timer = setInterval(() => void network.scan(), 12000);
    return () => clearInterval(timer);
  }, [network]);
  return (
    <AppDialog title="Devices" busy={false} onCancel={close}>
      <div className="device-page">
        <div>
          {roster?.network}
          <button type="button" onClick={() => void network.scan()}>
            Refresh
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        {roster && (
          <>
            <section className="device-row">
              <div>
                <strong>This device · {label(roster.local)}</strong> <CopyId id={roster.local.id} />
              </div>
              <small>
                {roster.local.os} · {roster.local.capabilities.join(" · ")} · Profile {short(roster.local.profile)}
              </small>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void network.scan({ action: "rename", name: String(new FormData(e.currentTarget).get("name")) });
                }}
              >
                <input name="name" aria-label="Device name" defaultValue={roster.local.name} maxLength={80} />
                <button>Rename</button>
              </form>
            </section>
            {roster.conflict ? (
              <section>
                Profile belongs to {roster.conflict}. Confirm to clear all grants and trust on this copy.
                <button type="button" onClick={() => void network.scan({ action: "adopt" })}>
                  Use this device identity
                </button>
              </section>
            ) : (
              network.local && <HostControls folders={folders} />
            )}
            <strong>Network roster</strong>
            {!roster.peers.length && <p>No visible peers. Sign in to the same tailnet on both devices.</p>}
            {roster.peers.map((p) => (
              <PeerRow key={p.node + (p.device ? keyOf(p.device) : "")} peer={p} />
            ))}
          </>
        )}
      </div>
    </AppDialog>
  );
}
export function Devices({ folders }: { folders: readonly ProjectFolder[] }) {
  const [open, set] = React.useState(false);
  return (
    <>
      <button type="button" className="history-button chat-link" aria-haspopup="dialog" onClick={() => set(true)}>
        Devices
      </button>
      {open && <DevicePage folders={folders} close={() => set(false)} />}
    </>
  );
}
function useLocation({ navigation, feeds }: ChatWorkspace) {
  const target = targetOf(navigation.selectedId ?? navigation.composerProjectId);
  const device = useDevice(target);
  const path =
    feeds.project?.path ??
    (feeds.projectId ? "Project unavailable" : target ? device.live?.snapshot.workspace : device.roster?.workspace);
  return { ...device, target, path };
}
function DeviceSelect({ workspace, location }: { workspace: ChatWorkspace; location: ReturnType<typeof useLocation> }) {
  const { target, roster, network, ready, name, hosts } = location;
  const local = network.local && roster ? label(roster.local) : network.local ? "This device" : "Choose device";
  const options = (roster?.peers ?? []).flatMap((peer) => {
    if (!peer.trusted || !peer.device) return [];
    const key = keyOf(peer.device);
    const host = hosts.get(key);
    if (!host || host.stale || host.snapshot.state.account !== "signedIn" || host.snapshot.state.connection !== "ready")
      return [];
    const first = workspace.feeds.folders.find((folder) => targetOf(folder.id) === key);
    return first ? [{ key, name: label(peer.device), projectId: first.id }] : [];
  });
  const selected = target ? name + (ready ? "" : " · Offline") : local;
  function change(event: React.ChangeEvent<HTMLSelectElement>) {
    const key = event.currentTarget.value;
    const option = options.find((item) => item.key === key);
    if (option) workspace.navigation.setComposerProject(option.projectId);
    else if (!key && network.local) workspace.navigation.setComposerProject(null);
  }
  return (
    <label className="device-select">
      Work on
      <span className="picker-menu">
        <span aria-hidden="true">{selected}</span>
        <Icon name="chevron" size={15} />
        <select value={target} disabled={workspace.actions.busy} onChange={change}>
          <option value="" disabled={!network.local}>{local}</option>
          {target && !options.some((item) => item.key === target) && (
            <option disabled value={target}>{selected}</option>
          )}
          {options.map((item) => (
            <option key={item.key} value={item.key}>{item.name}</option>
          ))}
        </select>
      </span>
    </label>
  );
}
export function WorkOn({ workspace }: { workspace: ChatWorkspace }) {
  const location = useLocation(workspace);
  const { target, network, ready, name, live, path } = location;
  const { kind } = workspace.navigation.view;
  return (
    <>
      {kind === "chooser" || kind === "composer" ? (
        <DeviceSelect workspace={workspace} location={location} />
      ) : (
        <p>{name}{!ready && " · Offline"}</p>
      )}
      {live && <p>Up to {live.snapshot.maximum}</p>}
      {(target || network.local) && <p className="device-path">{path ?? "Loading folder…"}</p>}
    </>
  );
}
export function Location({ workspace }: { workspace: ChatWorkspace }) {
  const { name, ready, path } = useLocation(workspace);
  return (
    <small className="device-location" title={path}>
      {name} · {path ?? "Loading folder…"}
      {!ready && " · Offline"}
    </small>
  );
}
export function DeviceLabel({ id }: { id: string }) {
  const { name, ready } = useDevice(targetOf(id));
  return (
    <>
      {name}
      {!ready && " · Out of date"} ·{" "}
    </>
  );
}
export function OriginLabel({ id }: { id?: string }) {
  const { roster } = useNetwork();
  const device = roster?.local.id === id ? roster?.local : roster?.peers.find((p) => p.device?.id === id)?.device;
  return id ? (
    <small className="device-origin" title={id}>
      Sent from {device ? label(device) : short(id)}
    </small>
  ) : null;
}
export function DeviceFilter({ value, change }: { value: string; change: (value: string) => void }) {
  const { roster, network } = useNetwork();
  return (
    <label className="history-select">
      Device
      <select value={value} onChange={(e) => change(e.target.value)}>
        <option value="*">All devices</option>
        {network.local && <option value="">{roster ? label(roster.local) : "This device"}</option>}
        {roster?.peers.map(
          (p) =>
            p.trusted &&
            p.device && (
              <option key={keyOf(p.device)} value={keyOf(p.device)}>
                {label(p.device)}
              </option>
            ),
        )}
      </select>
    </label>
  );
}
export function RemoteJobs({ open }: { open: (id: string) => void }) {
  const { hosts, roster, network } = useNetwork();
  return (
    <>
      {Array.from(hosts, ([target, host]) => {
        const device = roster?.peers.find((p) => p.device && keyOf(p.device) === target)?.device;
        return (
          <section key={target} className="device-row">
            <strong>
              {device ? label(device) : short(target)} {host.stale && "· Out of date"}
            </strong>
            {!host.snapshot.turns.length && <small>No active jobs.</small>}
            {host.snapshot.turns.map((turn) => (
              <div key={JSON.stringify([turn.threadId, turn.turnId])} data-job-id={JSON.stringify(["remote", target, turn.threadId, turn.turnId])}>
                <button
                  type="button"
                  disabled={!turn.chatId || host.stale}
                  onClick={() => open(scope(target, turn.chatId!))}
                >
                  {turn.label}
                </button>
                {turn.activity?.label ?? turn.message} <OriginLabel id={turn.requesterId} />
              </div>
            ))}
          </section>
        );
      })}
      {!network.local && !hosts.size && <p>Select Devices to connect to a host.</p>}
    </>
  );
}

import type { ActivityUpdate } from "./events";
import type { AppState, PermissionMode, ProjectFolder } from "#src/shared/rpc";
import type { ActiveTurn } from "#src/shared/active-jobs";

export const protocol = 1;
export const port = 8443;
export const endpoint = "/principia/v1";
export const levels = ["read-only", "ask", "full-access"] as const;
export interface Identity {
  id: string;
  name: string;
  os: string;
  profile: string;
  version: number;
  capabilities: string[];
}
export interface Policy {
  client: string;
  projects: string[];
  maximum: PermissionMode;
}
export interface Peer {
  node: string;
  name: string;
  os: string;
  device?: Identity;
  lastSeen?: number;
  trusted?: boolean;
  online?: boolean;
  status: string;
  ready?: boolean;
  maximum?: PermissionMode;
  workspace?: string;
}
export interface Roster {
  local: Identity;
  workspace?: string;
  peers: Peer[];
  grants: Policy[];
  hosting: boolean;
  serveStatus?: string;
  conflict?: string;
  network: string;
}
export interface Snapshot {
  state: AppState;
  turns: readonly ActiveTurn[];
  revision: number;
  activity: ActivityUpdate[];
  projects: ProjectFolder[];
  workspace?: string;
  maximum: PermissionMode;
}
export type Action =
  | { action: "list" | "refresh" | "adopt" }
  | { action: "rename"; name: string }
  | { action: "hosting"; enable: boolean }
  | { action: "grant"; policy: Policy }
  | { action: "revoke"; client: string }
  | { action: "trust" | "forget"; node: string; id: string; profile: string };
export interface RemoteCall {
  target: string;
  method: string;
  params?: unknown;
}
export interface Channel {
  readonly devices: (action: Action) => Promise<Roster>;
  readonly remote: (call: RemoteCall) => Promise<unknown>;
}
export const keyOf = (device: Pick<Identity, "id" | "profile">): string => device.id + "." + device.profile;
export const short = (id: string): string => id.slice(0, 8);
export const label = (device: Identity): string => device.name + " · " + short(device.id);

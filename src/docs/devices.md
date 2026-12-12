# Devices

Use **Devices** to pair devices. Use **Codex and device** to
[select a filesystem](#select-a-filesystem) for an agent.

For example, connect from the Arch laptop and select the Mac mini in
**Work on**. Select a Mac project. Codex runs on the Mac and uses its
project instructions, files, tools and signed-in profile. The laptop
keeps its own device key. It does not need a Codex installation or a
mounted Mac folder.

## Supported devices

An Apple silicon Mac with Principia open can host work and connect to
other hosts. The Arch Linux client runs Bun and displays the React
workspace in a local browser. It can connect to several Mac hosts.

The Arch client supports text chats, drafts, observations, discussions,
branches, revisions, implementation, agent approvals and cancellation.
Use the host desktop to sign in, add project folders, change project
settings, manage chat names and deletion, work with attachments, use
Framebook or operate managed CI. **Active jobs** shows remote Codex turns
and delegated agents. Process and Telete details stay on the Mac.

A Linux execution host would require a pinned Linux Codex package and
checksum, executable verification, a supported credential store, Linux
process management and a Linux implementation of the host services.
See [Desktop runtime](runtime.md) and [Build](../../ci/docs/build.md).

## Connect the Mac mini and Arch laptop

The Mac mini was connected to Tailscale during setup. The Mac reported
an empty Serve configuration. The Arch laptop was absent from its peer
list. Check the current status on both devices before pairing.

1. Open Tailscale on the Mac. Sign in to the private tailnet.
2. Enable MagicDNS and HTTPS certificates in the tailnet DNS settings.
   Review the certificate transparency notice. Public certificate logs
   can contain the machine name and tailnet DNS name.
3. Allow the client to reach TCP port 8443 on the host in the tailnet
   access policy. Reserve that HTTPS port for Principia.
4. Install Tailscale on Arch. Start the daemon and sign in to the same
   tailnet.

```sh
sudo pacman -S --needed tailscale
sudo systemctl enable --now tailscaled
sudo tailscale up
tailscale status
```

5. Open Principia on the Mac. [Sign in to Codex](runtime.md#sign-in).
   Add the project folders that you want to share.
6. Select **Devices** and **Start hosting**. Check the Serve message.
   Complete any HTTPS setup that Tailscale requests. Keep the Mac awake
   and Principia open.
7. Install Bun 1.4.4 on Arch. Open a checkout of this version of Principia.
   Run these commands from its root.

```sh
bun install --frozen-lockfile
bun run remote
```

8. Open the complete loopback URL that Bun prints in a browser on the
   laptop. Keep the terminal open. Keep the URL private. Its fragment
   authorizes this browser tab to use the local client.

See [Tailscale on Arch](https://wiki.archlinux.org/title/Tailscale),
[HTTPS certificates](https://tailscale.com/docs/how-to/set-up-https-certificates)
and [Tailscale Serve](https://tailscale.com/docs/reference/tailscale-cli/serve).

## Pair the devices

1. Select **Devices** on Arch. Select **Copy ID** beside **This device**.
2. Open **Devices** on the Mac. Expand **Authorize a client or replace
   its access**. Enter the full Arch device ID. Verify it directly on Arch.
3. Select each permitted project. Select **Profile workspace** separately
   to allow chats outside projects.
4. Set the maximum permissions. Start with **read-only**. Select **ask**
   for changes that use the Codex approval workflow. Select **full-access**
   only for a device you trust with the Mac account.
5. Select **Authorize client**. Select **Copy ID** beside the Mac name.
6. Select **Refresh** on Arch. Select **Pair** beside the Mac. Compare
   the entire ID with the Mac ID. Select **Trust this ID** if they match.
7. Wait for **Ready**. Close **Devices**. Select **New tab** and
   [select a filesystem](#select-a-filesystem) on the Mac.

The host grant permits access to chat history and agent work in the
selected projects. The project list limits the Principia operations a
client can request. The [Codex permission mode](conversations.md#permissions)
controls file access. A project selection alone cannot confine file reads.
A trusted agent with sufficient access can read secrets or change the host.

To change a grant, authorize the same ID with the new list and limit.
Select **Revoke** on the Mac to end the grant. Select **Remove trust** on
the client to disconnect from a saved host. A disconnected client can
retain information that it already received. Stop active work on the
host if necessary.

## Select a filesystem

1. Select the **Codex** status row at the bottom of the sidebar to open
   **Codex and device**.
2. Select the host in **Work on** under **Target device**.
3. Close the dialog. Use **Project** in the tab header to select the folder.
4. Open **Codex and device** again to check the path before you send the
   first message.

Each tab keeps its own selection. A change to **Work on** immediately
updates **Project** with folders from the new host. Principia selects
the profile workspace if permitted, or the first permitted project.

The first send binds the chat to the host and profile. The same host
handles follow-ups, branches, revisions and implementation. Start a new
chat to change hosts. **Target device** shows the assigned device and
path for a saved chat. A connection failure keeps the original destination.

Open **Chat history** to filter by device. Open **Active jobs** to see
where agents run. Check **Sent from** to identify the device that requested
a turn. For example, a chat on the Mac can contain turns from both Arch
and the Mac. A delegated agent inherits its parent turn's origin.
Older records can have an unknown origin.

## Discovery and recovery

Principia reads the local Tailscale peer list at startup, on **Refresh**
and periodically. Discovery uses up to six concurrent HTTPS probes with
a three-second timeout per probe. The signed discovery response at
`/principia/v1` identifies the device, profile, protocol and capabilities.
Only paired clients can retrieve projects, chats or activity.

| Status | Action |
| --- | --- |
| Offline | Check the power state, tailnet account and peer visibility. Refresh the roster. |
| MagicDNS unavailable | Enable MagicDNS. Check that both devices use the same tailnet. |
| Principia unavailable | Start hosting. Check port 8443, tailnet access and HTTPS. |
| Incompatible | Install matching versions of Principia. |
| Unpaired | Compare the full IDs and pair the devices. |
| Awaiting host approval | Authorize the current client ID on the host. Check both system clocks. |
| Codex unavailable | [Reconnect Codex](runtime.md#recovery) on the Mac. Check the sign-in and project access. |
| Out of date | Treat the displayed work as the last known state. Refresh Devices to reconnect. |

Keep the client tab open during a network interruption. It retains unsent
text. The host continues accepted work. Reconnect to the original host
and review history. Retry an unchanged message in the same destination
to check its message ID against the host receipt and saved turn history.
If delivery remains uncertain, check the host before sending an edited
message. Closing the browser discards unsent text.

Select **Stop hosting** to stop this app's foreground Serve session and
loopback listener. Quitting Principia also closes both. Existing Serve
routes stay in place. If another route uses 8443, review it with
`tailscale serve status` and free the port before hosting. Keep the
service private to the tailnet. Hosting starts only on request.

The full device ID is the public Ed25519 key. The name, address and
Tailscale node ID can change independently. Compare full IDs after a
reinstall. Confirm the replacement in **Devices**. A copied profile with
a different device key requires **Use this device identity**. This clears
grants and trust on the copy. Pair again. Keep the original key private
on its device. [File ownership](../filesystem/ownership.md) lists the
identity and history files.

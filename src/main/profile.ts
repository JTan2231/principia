import { ashtrayDirectory, ashtrayScope, codexDirectory } from "#src/profile/locations";
import { chmod } from "node:fs/promises";
import nodePath from "node:path";
import { privateDirectory } from "#src/filesystem/directories";
import { writePrivateFile } from "#src/filesystem/write";

const privateDirectoryMode = 0o700;

const tomlString = (value: string): string => JSON.stringify(value).replaceAll("\u007F", String.raw`\u007F`);

const config = (profile: string, appDirectory: string): string => `approval_policy = "never"
sandbox_mode = "read-only"
cli_auth_credentials_store = "keyring"
forced_login_method = "chatgpt"
allow_login_shell = false
web_search = "disabled"

[features]
shell_tool = true
shell_snapshot = false
apps = false
plugins = false
hooks = false
multi_agent = false
multi_agent_v2 = false
memories = false
view_image = false
code_mode = false
default_mode_request_user_input = false
goals = false
remote_control = false
remote_plugin = false
request_permissions_tool = false

[agents]
enabled = true

[mcp_servers.principia]
command = ${tomlString(process.execPath)}
args = ["--no-env-file", ${tomlString(nodePath.join(appDirectory, "tools", "search", "mcp.ts"))}, ${tomlString(profile)}]
cwd = ${tomlString(nodePath.join(appDirectory, "tools", "search"))}

[mcp_servers.ashtray]
command = ${tomlString(process.execPath)}
args = ["--no-env-file", ${tomlString(nodePath.join(appDirectory, "ashtray", "mcp", "index.ts"))}, "--managed"]
cwd = ${tomlString(nodePath.join(appDirectory, "ashtray"))}

[mcp_servers.ashtray.env]
PRINCIPIA_ASHTRAY_ACCESS = "read"
PRINCIPIA_ASHTRAY_ROOT = ${tomlString(ashtrayDirectory(profile))}
PRINCIPIA_ASHTRAY_SCOPE = ${tomlString(ashtrayScope())}
`;

const prepareProfile = async (dataDirectory: string, appDirectory: string): Promise<{ codexHome: string; cwd: string }> => {
  const profile = nodePath.resolve(dataDirectory);
  const codexHome = codexDirectory(profile);
  const cwd = nodePath.join(profile, "workspace");
  await Promise.all(
    [codexHome, cwd].map(async (path) => {
      await privateDirectory(path);
      await chmod(path, privateDirectoryMode);
    }),
  );

  await writePrivateFile(nodePath.join(codexHome, "config.toml"), config(profile, appDirectory));
  return { codexHome, cwd };
};

export { prepareProfile };

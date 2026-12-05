import { chmod, mkdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

const config = `approval_policy = "never"
sandbox_mode = "read-only"
cli_auth_credentials_store = "keyring"
forced_login_method = "chatgpt"
allow_login_shell = false
web_search = "disabled"

[features]
shell_tool = false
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
enabled = false
`;

export async function prepareProfile(dataDirectory: string) {
  const codexHome = join(dataDirectory, "codex");
  const cwd = join(dataDirectory, "workspace");
  await Promise.all([codexHome, cwd].map(async (path) => {
    await mkdir(path, { recursive: true, mode: 0o700 });
    await chmod(path, 0o700);
  }));

  const temporary = join(codexHome, `config.${process.pid}.tmp`);
  await writeFile(temporary, config, { mode: 0o600 });
  await rename(temporary, join(codexHome, "config.toml"));
  return { codexHome, cwd };
}

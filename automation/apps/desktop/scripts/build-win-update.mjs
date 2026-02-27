import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

const updateUrl = process.env.AISKADI_UPDATE_URL?.trim();
if (!updateUrl) {
  process.stderr.write(
    "Missing AISKADI_UPDATE_URL. Example: https://updates.example.com/aiskadi/win\n"
  );
  process.exit(1);
}

const channel = process.env.AISKADI_UPDATE_CHANNEL?.trim() || "latest";
const cliPath = require.resolve("electron-builder/out/cli/cli.js");

const env = { ...process.env };
if (!env.CSC_IDENTITY_AUTO_DISCOVERY && !env.CSC_LINK && !env.WIN_CSC_LINK && !env.CSC_NAME) {
  env.CSC_IDENTITY_AUTO_DISCOVERY = "false";
}

const args = [
  cliPath,
  "--config",
  "electron-builder.yml",
  "--win",
  "nsis",
  "--x64",
  "--publish",
  "always",
  "-c.publish.provider=generic",
  `-c.publish.url=${updateUrl}`,
  `-c.publish.channel=${channel}`
];

process.stdout.write(
  `Building NSIS updater artifacts for channel "${channel}" at ${updateUrl}\n`
);

const result = spawnSync(process.execPath, args, {
  stdio: "inherit",
  env
});

process.exit(result.status ?? 1);

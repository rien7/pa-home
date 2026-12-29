// Compiles the daemon into the app's directory and packages the app with it.
// Arguments go to `nsh package`; `--daemon-only` stops after the daemon.
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const platform = { darwin: "macos", linux: "linux" }[process.platform as string];
if (!platform) throw new Error(`the daemon does not run on ${process.platform}`);

const args = process.argv.slice(2).filter((a) => a !== "--daemon-only");
const i = args.indexOf("--target");
const target = i < 0 ? platform : args[i + 1];
if (target !== platform) throw new Error(`a daemon for ${target} is built on ${target}, not here`);

const run = (cmd: string[], cwd: string) => {
  const { exitCode } = Bun.spawnSync(cmd, { cwd, stdio: ["inherit", "inherit", "inherit"] });
  if (exitCode !== 0) process.exit(exitCode);
};

run(["bun", "build", "--compile", "daemon/src/main.ts", "--outfile", `app/bin/${platform}/pa-homed`], root);
if (args.length === process.argv.length - 2) run(["nsh", "package", "App.tsx", ...(i < 0 ? ["--target", platform] : []), ...args], join(root, "app"));

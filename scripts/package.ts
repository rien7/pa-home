// Compiles the daemon into the app's directory and packages the app with it.
// Arguments go to `nsh package`; `--daemon-only` stops after the daemon.
// A daemon for another system is compiled here only with `--daemon-only`: nsh packages on the system it is for.
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const platform = { darwin: "macos", linux: "linux" }[process.platform as string];
if (!platform) throw new Error(`the daemon does not run on ${process.platform}`);

const daemonOnly = process.argv.includes("--daemon-only");
const args = process.argv.slice(2).filter((a) => a !== "--daemon-only");
const i = args.indexOf("--target");
const target = i < 0 ? platform : args[i + 1];
// What bun compiles for another system: the processor the release is for (docs/releases.md).
const cross: Record<string, string> = { macos: "bun-darwin-arm64", linux: "bun-linux-x64" };
if (!(target in cross)) throw new Error(`the daemon does not run on ${target}`);
if (target !== platform && !daemonOnly) throw new Error(`a package for ${target} is made on ${target}, not here; --daemon-only compiles its daemon`);

const run = (cmd: string[], cwd: string) => {
  const { exitCode } = Bun.spawnSync(cmd, { cwd, stdio: ["inherit", "inherit", "inherit"] });
  if (exitCode !== 0) process.exit(exitCode);
};

run(["bun", "build", "--compile", ...(target === platform ? [] : [`--target=${cross[target]}`]), "daemon/src/main.ts", "--outfile", `app/bin/${target}/pa-homed`], root);
if (!daemonOnly) run(["nsh", "package", "App.tsx", ...(i < 0 ? ["--target", platform] : []), ...args], join(root, "app"));

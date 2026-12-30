#!/usr/bin/env python3
"""Sets up this machine for the hub's published image: docs/hub.md.

May be run again, with a newer checkout: tokens, state and the Bark key stay. It
starts nothing and leaves the proxy's configuration alone.
"""
import argparse
import fcntl
import json
import os
from pathlib import Path
import re
import shutil
import subprocess

SOURCE = Path(__file__).resolve().parent
UNIT = "pa-hub-auto-deploy"
DEFAULTS = {"repository": "ghcr.io/rien7/pa-hub", "network": "edge"}
ENV = """\
# Tokens of the hub's principals; one that is empty: that service does not run.
# RELAY_TOKEN: with relay:check
RELAY_TOKEN=
# PUSH_TOKEN: with push:send
PUSH_TOKEN=
"""


def settings(root, given):
    """What is given now, else what was before, else what is usual."""
    config = root / "config.json"
    before = json.loads(config.read_text()) if config.exists() else {}
    return {**DEFAULTS, **before, **{key: value for key, value in given.items() if value}}


def install(root, units, config):
    root.mkdir(mode=0o700, exist_ok=True)
    root.chmod(0o700)
    # Not under a deployment.
    with (root / "deploy.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        for name in ["auto-deploy.py", "compose.yaml"]:
            shutil.copyfile(SOURCE / name, root / name)
        (root / "config.json").write_text(json.dumps(config) + "\n")
        env = root / ".env"
        if not env.exists():
            env.touch(mode=0o600)
            env.write_text(ENV)
        for secret in [env, root / "notify.json"]:
            if secret.exists():
                secret.chmod(0o600)
        for kind in ["service", "timer"]:
            unit = units / f"{UNIT}.{kind}"
            shutil.copyfile(SOURCE / "systemd" / unit.name, unit)
            unit.chmod(0o644)


def main(argv=None):
    parser = argparse.ArgumentParser(description="Set up this machine for pa-hub")
    parser.add_argument("--repository", help=f"where the images are; {DEFAULTS['repository']} unless given or set before")
    parser.add_argument("--network", help=f"the Docker network the proxy is in; {DEFAULTS['network']} unless given or set before")
    args = parser.parse_args(argv)
    if args.repository and not re.fullmatch(r"ghcr\.io/[a-z0-9_.-]+/[a-z0-9_./-]+", args.repository):
        parser.error("--repository: ghcr.io/<owner>/<name> is expected, in lower case")
    if args.network and not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]*", args.network):
        parser.error("--network: not a name of a Docker network")
    if os.geteuid() != 0:
        parser.error("run it with sudo")
    root = Path("/etc/pa-hub")
    config = settings(root, vars(args))
    for needed in [["docker", "compose", "version"], ["docker", "network", "inspect", config["network"]]]:
        subprocess.run(needed, check=True, stdout=subprocess.DEVNULL)
    os.umask(0o077)
    install(root, Path("/etc/systemd/system"), config)
    subprocess.run(["systemctl", "daemon-reload"], check=True)
    print(f"Installed in {root}, for the network {config['network']}. Next: systemctl start {UNIT}.service; the timer is not on yet.")


if __name__ == "__main__":
    main()

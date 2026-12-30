#!/usr/bin/env python3
"""Sets up this machine for the center's published image: docs/center.md.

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
UNIT = "pa-home-center-auto-deploy"
REPOSITORY = "ghcr.io/rien7/pa-home-center"
ENV = """\
# Tokens of the center's principals; one that is empty: that service does not run.
# RELAY_TOKEN: with relay:check
RELAY_TOKEN=
# PUSH_TOKEN: with push:send
PUSH_TOKEN=
"""


def install(root, units, repository=None):
    root.mkdir(mode=0o700, exist_ok=True)
    root.chmod(0o700)
    # Not under a deployment.
    with (root / "deploy.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        for name in ["auto-deploy.py", "compose.yaml"]:
            shutil.copyfile(SOURCE / name, root / name)
        config = root / "config.json"
        if repository or not config.exists():
            config.write_text(json.dumps({"repository": repository or REPOSITORY}) + "\n")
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


def main():
    parser = argparse.ArgumentParser(description="Set up this machine for the pa-home center")
    parser.add_argument("--repository", help=f"where the images are; {REPOSITORY} unless given or set before")
    args = parser.parse_args()
    if args.repository and not re.fullmatch(r"ghcr\.io/[a-z0-9_.-]+/[a-z0-9_./-]+", args.repository):
        parser.error("--repository: ghcr.io/<owner>/<name> is expected, in lower case")
    if os.geteuid() != 0:
        parser.error("run it with sudo")
    for needed in [["docker", "compose", "version"], ["docker", "network", "inspect", "edge"]]:
        subprocess.run(needed, check=True, stdout=subprocess.DEVNULL)
    os.umask(0o077)
    install(Path("/etc/pa-home-center"), Path("/etc/systemd/system"), args.repository)
    subprocess.run(["systemctl", "daemon-reload"], check=True)
    print(f"Installed in /etc/pa-home-center. Next: systemctl start {UNIT}.service; the timer is not on yet.")


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Runs the published image of the hub on this machine, by its digest.

Started by a timer, or by hand; how it is set up: docs/hub.md. It needs no
checkout of the repository. In the directory it works in:
  config.json   which repository of images, and which network the proxy is in
  compose.yaml  the services
  .env          their tokens
  notify.json   a Bark key; without it nobody is told
  state.json    what runs, what ran before, what failed
"""
import argparse
from datetime import datetime, timezone
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

SEQUENCE = "pa-hub.release-sequence"
REVISION = "org.opencontainers.image.revision"
# What runs beside the hub, and what in `.env` it cannot run without: the
# hub itself makes these tokens, so at first they are not there.
TOKENS = {"relay": "RELAY_TOKEN", "push": "PUSH_TOKEN"}
# How often Bark is tried in all: for a quarter of an hour.
TRIES = 5


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *_):
        return None


def run(*args, **kwargs):
    return subprocess.run(args, text=True, **{"check": True, **kwargs})


def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def write_json(path, value):
    """All of it or nothing, whenever the machine stops."""
    temporary = path.with_suffix(".tmp")
    with temporary.open("w") as file:
        file.write(json.dumps(value, indent=2) + "\n")
        file.flush()
        os.fsync(file.fileno())
    temporary.replace(path)


def send_notification(config, release):
    key, url = config["device_key"], config.get("url")
    if not isinstance(key, str) or not key.strip():
        raise ValueError("no device_key")
    if url is not None and urlsplit(url).scheme != "https":
        raise ValueError("url is not https")
    message = {
        "device_key": key,
        "title": "pa-hub · 更新完成",
        "subtitle": release["revision"][:7],
        "body": "新版本已启动，健康检查通过。\n部署时间：" + release["deployed_at"],
        "group": "pa-hub",
        "level": "active",
        "isArchive": 1,
        # The same release again takes the place of its message. At most 64 bytes.
        "id": hashlib.sha256(release["image"].encode()).hexdigest(),
        **({"url": url} if url else {}),
    }
    request = Request("https://api.day.app/push", data=json.dumps(message, ensure_ascii=False).encode(), headers={"Content-Type": "application/json; charset=utf-8"}, method="POST")
    # The key goes to nobody else.
    with build_opener(NoRedirect()).open(request, timeout=8) as response:
        if json.loads(response.read(65536)).get("code") != 200:
            raise RuntimeError("refused")


def flush_notification(root, state):
    """Tells of the current release, if that is still to be done. Whatever goes wrong here, the release is good."""
    notice, config = state.get("notification"), root / "notify.json"
    if not notice or notice["status"] != "pending" or not config.exists() or time.time() < notice["next_attempt_at"]:
        return
    try:
        # Counted before it is sent: one that ends the process is not tried for ever.
        notice["attempts"] += 1
        notice["next_attempt_at"] = time.time() + 60 * 2 ** (notice["attempts"] - 1)
        notice["status"] = "exhausted" if notice["attempts"] >= TRIES else "pending"
        write_json(root / "state.json", state)
        send_notification(json.loads(config.read_text()), state["current"])
        notice["status"] = "sent"
        write_json(root / "state.json", state)
        print("Bark took the notification", flush=True)
    except Exception as error:
        # No more than its kind: what it says may have the key.
        kind = f"HTTP {error.code}" if isinstance(error, HTTPError) else type(error).__name__
        print(f"Bark did not take the notification ({kind}); {notice['status']}", flush=True)


def release_of(image, repository):
    references = [x for x in image.get("RepoDigests") or [] if re.fullmatch(re.escape(repository) + r"@sha256:[a-f0-9]{64}", x)]
    if len(references) != 1:
        raise ValueError("The image has not exactly one digest in its repository")
    labels = image["Config"].get("Labels") or {}
    sequence, revision = labels.get(SEQUENCE, ""), labels.get(REVISION, "")
    if not re.fullmatch(r"[1-9][0-9]{0,17}", sequence) or not re.fullmatch(r"[a-f0-9]{40}", revision):
        raise ValueError("The image has no valid release sequence or revision")
    return {"image": references[0], "sequence": int(sequence), "revision": revision}


def read_env(root):
    path = root / ".env"
    lines = path.read_text().splitlines() if path.exists() else []
    pairs = (line.split("=", 1) for line in lines if "=" in line and not line.lstrip().startswith("#"))
    return {key.strip(): value.strip().strip("\"'") for key, value in pairs}


def fingerprint(root, network):
    """Of all that is set up here: when it changes, the same image is started anew."""
    env = root / ".env"
    return hashlib.sha256(network.encode() + b"\0" + (root / "compose.yaml").read_bytes() + b"\0" + (env.read_bytes() if env.exists() else b"")).hexdigest()


def start(root, image, network):
    """The hub, and when it is well what needs it. One that does not get well is stopped, and only that one. Which run, and which failed."""
    environment = {**os.environ, "APP_IMAGE": image, "PROXY_NETWORK": network}
    compose = ["docker", "compose", "--project-directory", str(root), "-f", str(root / "compose.yaml")]
    up = [*compose, "up", "-d", "--no-build", "--pull", "never", "--wait", "--wait-timeout", "120", "--no-deps"]
    env = read_env(root)
    running, failed = [], []
    for service in ["hub", *TOKENS]:
        wanted = service == "hub" or env.get(TOKENS[service])
        try:
            run(*(up if wanted else [*compose, "rm", "--stop", "--force"]), service, env=environment)
            if wanted:
                running.append(service)
        except Exception as error:
            print(f"{service}: {error}", flush=True)
            run(*compose, "stop", service, env=environment, check=False)
            failed.append(service)
            # The relay and push from before are left alone then: who is connected stays so.
            if service == "hub":
                break
    return running, failed


def prune(repository, keep):
    """Only this repository's images; Docker keeps those a container is made of."""
    listed = run("docker", "image", "ls", "--digests", "--format", "{{.Repository}}@{{.Digest}}", repository, stdout=subprocess.PIPE, check=False).stdout
    for old in sorted(set(listed.splitlines()) - keep):
        if re.fullmatch(re.escape(repository) + r"@sha256:[a-f0-9]{64}", old):
            run("docker", "image", "rm", old, check=False)


def deploy(root, retry=False):
    config = json.loads((root / "config.json").read_text())
    repository, network = config["repository"], config["network"]
    if not re.fullmatch(r"ghcr\.io/[a-z0-9_.-]+/[a-z0-9_./-]+", repository):
        raise ValueError("config.json: repository is not one of ghcr.io")
    path = root / "state.json"
    state = json.loads(path.read_text()) if path.exists() else {}
    # Before anything that may fail.
    flush_notification(root, state)
    if state.get("failed") and not retry:
        which = ", ".join(state["failed"].get("services", [])) or "broken off"
        raise RuntimeError(f"Revision {state['failed']['revision']} failed ({which}); when the reason is gone: auto-deploy.py --retry")

    tag = f"{repository}:production"
    run("docker", "pull", "--quiet", tag)
    release = release_of(json.loads(run("docker", "image", "inspect", tag, stdout=subprocess.PIPE).stdout)[0], repository)
    current = state.get("current") or {}
    new = release["image"] != current.get("image")
    if new and release["sequence"] <= current.get("sequence", 0):
        raise RuntimeError(f"Refusing sequence {release['sequence']}: {current['sequence']} runs")
    settings = fingerprint(root, network)
    if not new and settings == current.get("settings") and not state.get("failed"):
        print("Nothing new:", current["revision"])
        return

    # Written down first: one that is broken off is not begun again by the timer.
    state["failed"] = {**release, "at": now()}
    write_json(path, state)
    services, failed = start(root, release["image"], network)
    if failed:
        state["failed"]["services"] = failed
        write_json(path, state)
        raise RuntimeError(f"{', '.join(failed)} did not get healthy; when the reason is gone: auto-deploy.py --retry")

    history = state.get("history", [])
    state = {
        "current": {**release, "deployed_at": now() if new else current["deployed_at"], "services": services, "settings": settings},
        "history": ([current] if new and current else []) + history,
        "notification": state.get("notification"),
    }
    state["history"] = state["history"][:2]
    if new:
        state["notification"] = {"status": "pending", "attempts": 0, "next_attempt_at": 0} if (root / "notify.json").exists() else None
    write_json(path, state)
    print("Deployed:", release["image"], ", ".join(services), flush=True)
    flush_notification(root, state)
    prune(repository, {x["image"] for x in [state["current"], *state["history"]]})


def main(argv=None):
    parser = argparse.ArgumentParser(description="Run the published image of pa-hub")
    parser.add_argument("--root", type=Path, default=Path("/etc/pa-hub"))
    parser.add_argument("--retry", action="store_true", help="go on after a release that failed")
    args = parser.parse_args(argv)
    os.umask(0o077)
    with (args.root / "deploy.lock").open("a") as lock:
        try:
            # Who asks for a retry waits for the timer's run; the timer comes again anyway.
            fcntl.flock(lock, fcntl.LOCK_EX | (0 if args.retry else fcntl.LOCK_NB))
        except BlockingIOError:
            print("Another deployment is under way")
            return
        try:
            deploy(args.root, args.retry)
        except (RuntimeError, ValueError, subprocess.CalledProcessError) as error:
            sys.exit(f"Not deployed: {error}")


if __name__ == "__main__":
    main()

"""publish.sh in a repository made for it, with a `docker` that only writes down what it is asked."""
import os
from pathlib import Path
import subprocess
import tempfile
import time
import unittest

IMAGE = "ghcr.io/test/center"
DOCKER = """\
#!/usr/bin/env bash
echo "$*" >>"$DOCKER_CALLS"
case "$1" in
  login) cat >/dev/null ;;
  pull) [[ -z "$PULL_SAYS" ]] || { echo "$PULL_SAYS" >&2; exit 1; } ;;
  image) echo "$PRODUCTION" ;;
  push)
    [[ "$2" != *:"$PUSH_REFUSED" ]] || { echo "denied: no" >&2; exit 1; }
    digest="$(printf 'a%.0s' {1..64})"
    [[ "$2" != *:"$PUSH_DIFFERS" ]] || digest="$(printf 'b%.0s' {1..64})"
    echo "${2##*:}: digest: sha256:$digest size: 1234"
    ;;
esac
"""


class Publish(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.dir = Path(temp.name)
        self.repo = self.dir / "repo"
        self.repo.mkdir()
        (self.dir / "bin").mkdir()
        docker = self.dir / "bin" / "docker"
        docker.write_text(DOCKER)
        docker.chmod(0o755)
        self.git("init", "-q")
        self.git("commit", "-q", "--allow-empty", "-m", "one")
        self.git("update-ref", "refs/remotes/origin/main", "HEAD")
        self.revision = self.git("rev-parse", "HEAD")

    def git(self, *args):
        who = ["-c", "user.name=test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", "-c", "tag.gpgsign=false"]
        # A hook that runs the tests has these set, and they are not of this repository.
        env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
        return subprocess.run(["git", *who, *args], cwd=self.repo, env=env, check=True, text=True, stdout=subprocess.PIPE).stdout.strip()

    def publish(self, tag="center-1", sha=None, **more):
        """Whether it went through, what it said, what Docker was asked."""
        for old in ("calls", "summary"):
            (self.dir / old).write_text("")
        env = {
            **{k: v for k, v in os.environ.items() if not k.startswith("GIT_")},
            "PATH": f"{self.dir / 'bin'}:{os.environ['PATH']}",
            "DOCKER_CALLS": str(self.dir / "calls"), "GITHUB_STEP_SUMMARY": str(self.dir / "summary"), "GITHUB_REPOSITORY": "test/repo",
            "IMAGE": IMAGE, "RELEASE_TAG": tag, "EVENT_SHA": sha or self.revision, "GHCR_USER": "test", "GHCR_TOKEN": "test-secret",
            "PULL_SAYS": "", "PRODUCTION": "5", "PUSH_REFUSED": "none", "PUSH_DIFFERS": "none", **more,
        }
        p = subprocess.run([str(Path(__file__).with_name("publish.sh"))], cwd=self.repo, env=env, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        calls = (self.dir / "calls").read_text().splitlines()
        self.assertNotIn("test-secret", p.stdout + "".join(calls))
        return p.returncode == 0, p.stdout, calls

    def pushes(self, calls):
        return [call.split(":")[-1] for call in calls if call.startswith("push ")]

    def sequence(self, calls):
        build = next(call for call in calls if call.startswith("build "))
        return int(build.split("release-sequence=")[1].split()[0])

    def test_one_build_goes_out_under_three_names_production_last(self):
        self.git("tag", "-a", "center-1", "-m", "one")
        ok, said, calls = self.publish(sha=self.git("rev-parse", "center-1"))
        self.assertTrue(ok, said)
        self.assertEqual(self.pushes(calls), [f"sha-{self.revision}", "center-1", "production"])
        self.assertEqual(len([call for call in calls if call.startswith("build ")]), 1)
        self.assertLess(abs(self.sequence(calls) / 1000 - time.time()), 60)
        self.assertIn("a" * 64, (self.dir / "summary").read_text())

    def test_the_sequence_is_above_the_one_before_whatever_the_clock_says(self):
        ok, said, calls = self.publish(PRODUCTION="99999999999999")
        self.assertTrue(ok, said)
        self.assertEqual(self.sequence(calls), 100000000000000)

    def test_the_first_has_none_before_it(self):
        for none in ("Error response from daemon: manifest unknown", "Error response from daemon: denied", f"failed to resolve reference: {IMAGE}:production: not found"):
            ok, said, calls = self.publish(PULL_SAYS=none)
            self.assertTrue(ok, said)
            self.assertEqual(self.pushes(calls)[-1], "production")

    def test_it_stops_when_it_cannot_tell_what_was_before(self):
        for more in ({"PULL_SAYS": "net/http: TLS handshake timeout"}, {"PRODUCTION": "<no value>"}, {"PRODUCTION": ""}):
            ok, _, calls = self.publish(**more)
            self.assertFalse(ok)
            self.assertFalse([call for call in calls if call.startswith(("build", "push"))])

    def test_nothing_is_asked_of_docker_for_a_tag_that_is_not_to_be_published(self):
        for tag in ("v1", "center-", "center-a/b", "center-" + "x" * 122):
            self.assertEqual(self.publish(tag)[::2], (False, []))
        before = self.revision
        self.git("commit", "-q", "--allow-empty", "-m", "not in main")
        self.assertEqual(self.publish(sha=before)[::2], (False, []))
        ok, said, calls = self.publish(sha=self.git("rev-parse", "HEAD"))
        self.assertEqual((ok, calls), (False, []))
        self.assertIn("not in main", said)

    def test_production_stays_where_it_is_when_a_push_goes_wrong(self):
        for wrong in ({"PUSH_DIFFERS": "center-1"}, {"PUSH_REFUSED": "center-1"}, {"PUSH_REFUSED": f"sha-{self.revision}"}):
            ok, _, calls = self.publish(**wrong)
            self.assertFalse(ok)
            self.assertNotIn("production", self.pushes(calls))
        self.assertFalse(self.publish(PUSH_DIFFERS="production")[0])


if __name__ == "__main__":
    unittest.main()

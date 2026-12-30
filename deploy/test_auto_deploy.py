"""Docker and Bark are stand-ins: nothing is started and nobody is told."""
import contextlib
import fcntl
import importlib.util
import io
import json
from pathlib import Path
import subprocess
import tempfile
import threading
import unittest
from unittest.mock import MagicMock, patch

spec = importlib.util.spec_from_file_location("auto_deploy", Path(__file__).with_name("auto-deploy.py"))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

REPOSITORY = "ghcr.io/test/hub"
FIRST, SECOND, THIRD, FOURTH = (f"{REPOSITORY}@sha256:{x * 64}" for x in "abcd")
BOTH = "RELAY_TOKEN=pac_relay-secret\nPUSH_TOKEN=pac_push-secret\n"


class Deployment(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.write("config.json", json.dumps({"repository": REPOSITORY, "network": "web"}))
        self.write("compose.yaml", "services: {}\n")
        self.write(".env", BOTH)
        self.network = "web"
        self.calls, self.images, self.ill, self.output = [], [], set(), io.StringIO()
        self.publish(FIRST, 10)

    def write(self, name, text):
        (self.root / name).write_text(text)

    def publish(self, image, sequence):
        self.image = {"RepoDigests": [image], "Config": {"Labels": {module.SEQUENCE: str(sequence), module.REVISION: image[-1] * 40}}}

    def run_stand_in(self, *args, check=True, env=None, **_):
        self.calls.append(args)
        if args[:3] == ("docker", "image", "inspect"):
            return subprocess.CompletedProcess(args, 0, json.dumps([self.image]))
        if args[:3] == ("docker", "image", "ls"):
            return subprocess.CompletedProcess(args, 0, "\n".join(self.images))
        if args[:2] == ("docker", "compose"):
            self.assertEqual((env["APP_IMAGE"], env["PROXY_NETWORK"]), (self.image["RepoDigests"][0], self.network))
        if check and "up" in args and self.ill & set(args):
            raise subprocess.CalledProcessError(1, args)
        return subprocess.CompletedProcess(args, 0, "")

    def deploy(self, *args):
        """One run, as the timer's or by hand; the services Docker was asked for, in order."""
        self.calls.clear()
        with patch.object(module, "run", self.run_stand_in), contextlib.redirect_stdout(self.output):
            module.main(["--root", str(self.root), *args])
        return self.asked()

    def fails(self, why, *args):
        with self.assertRaises(SystemExit) as stopped:
            self.deploy(*args)
        self.assertRegex(str(stopped.exception.code), why)
        return self.asked()

    def asked(self):
        verbs = ("up", "stop", "rm")
        out = []
        for call in self.calls:
            if call[:2] == ("docker", "compose"):
                verb = next(x for x in call if x in verbs)
                out.append(" ".join([verb, *(x for x in call if x in ("hub", "relay", "push"))]))
        return out

    @property
    def state(self):
        return json.loads((self.root / "state.json").read_text())


class Releases(Deployment):
    def test_a_new_release_starts_the_hub_and_then_what_needs_it(self):
        self.assertEqual(self.deploy(), ["up hub", "up relay", "up push"])
        ups = [call for call in self.calls if "up" in call]
        for call in ups:
            self.assertIn("--wait", call)
            self.assertEqual(call[call.index("--pull") + 1], "never")
            self.assertIn("--no-deps", call)
        self.publish(SECOND, 11)
        self.assertEqual(self.deploy(), ["up hub", "up relay", "up push"])
        state = self.state
        self.assertEqual((state["current"]["image"], state["current"]["sequence"], state["current"]["services"]), (SECOND, 11, ["hub", "relay", "push"]))
        self.assertEqual([x["image"] for x in state["history"]], [FIRST])
        self.assertNotIn("failed", state)

    def test_the_same_digest_is_left_alone(self):
        self.deploy()
        before = self.state
        self.assertEqual(self.deploy(), [])
        self.assertEqual(self.state, before)

    def test_a_lower_or_equal_sequence_is_refused_and_what_runs_goes_on(self):
        self.deploy()
        before = self.state
        for sequence in (9, 10):
            self.publish(SECOND, sequence)
            self.assertEqual(self.fails("Refusing sequence"), [])
        self.assertEqual(self.state, before)

    def test_an_image_of_another_place_or_without_its_labels_is_refused(self):
        self.image["RepoDigests"] = ["ghcr.io/other/hub@sha256:" + "a" * 64]
        self.assertEqual(self.fails("digest"), [])
        self.publish(FIRST, "soon")
        self.assertEqual(self.fails("sequence"), [])
        self.image["Config"]["Labels"] = None
        self.assertEqual(self.fails("sequence"), [])
        self.assertFalse((self.root / "state.json").exists())

    def test_two_releases_from_before_are_kept_and_older_images_removed(self):
        for n, image in enumerate([FIRST, SECOND, THIRD, FOURTH]):
            self.publish(image, 10 + n)
            self.images.append(image)
            self.deploy()
        self.assertEqual([x["image"] for x in self.state["history"]], [THIRD, SECOND])
        self.assertEqual([call[-1] for call in self.calls if call[:3] == ("docker", "image", "rm")], [FIRST])


class Failures(Deployment):
    def setUp(self):
        super().setUp()
        self.deploy()
        self.publish(SECOND, 11)

    def test_a_hub_that_is_not_well_is_stopped_and_not_tried_again(self):
        self.ill = {"hub"}
        # The relay and push from before are not touched.
        self.assertEqual(self.fails("^Not deployed: hub did not get healthy"), ["up hub", "stop hub"])
        self.assertEqual((self.state["current"]["image"], self.state["failed"]["image"], self.state["failed"]["services"]), (FIRST, SECOND, ["hub"]))
        self.ill = set()
        self.assertEqual(self.fails(r"failed \(hub\).*--retry"), [])
        # Not a newer one either, nor the one before.
        for image, sequence in ((THIRD, 12), (FIRST, 10)):
            self.publish(image, sequence)
            self.assertEqual(self.fails("--retry"), [])

    def test_when_only_push_is_not_well_the_hub_and_the_relay_go_on(self):
        self.ill = {"push"}
        self.assertEqual(self.fails("^Not deployed: push did not"), ["up hub", "up relay", "up push", "stop push"])
        self.assertEqual((self.state["current"]["image"], self.state["failed"]["image"], self.state["failed"]["services"]), (FIRST, SECOND, ["push"]))
        self.assertEqual(self.fails(r"failed \(push\).*--retry"), [])

    def test_when_the_relay_is_not_well_the_hub_goes_on_and_push_is_started(self):
        self.ill = {"relay"}
        self.assertEqual(self.fails("^Not deployed: relay did not"), ["up hub", "up relay", "stop relay", "up push"])
        self.assertEqual(self.state["failed"]["services"], ["relay"])
        self.assertEqual(self.fails(r"failed \(relay\).*--retry"), [])
        self.ill = {"relay", "push"}
        self.assertEqual(self.fails("relay, push did not", "--retry"), ["up hub", "up relay", "stop relay", "up push", "stop push"])
        self.ill = set()
        self.deploy("--retry")
        self.assertEqual(self.state["current"]["services"], ["hub", "relay", "push"])
        self.assertNotIn("failed", self.state)

    def test_a_retry_goes_on(self):
        self.ill = {"hub"}
        self.fails("did not get healthy")
        self.assertEqual(self.fails("did not get healthy", "--retry"), ["up hub", "stop hub"])
        self.ill = set()
        self.assertEqual(self.deploy("--retry"), ["up hub", "up relay", "up push"])
        self.assertEqual(self.state["current"]["image"], SECOND)
        self.assertNotIn("failed", self.state)
        self.assertEqual(self.deploy(), [])

    def test_a_retry_starts_the_release_from_before_when_that_is_published_again(self):
        self.ill = {"hub"}
        self.fails("did not get healthy")
        self.ill = set()
        self.publish(FIRST, 10)
        self.assertEqual(self.deploy("--retry"), ["up hub", "up relay", "up push"])
        self.assertEqual((self.state["current"]["image"], self.state["history"]), (FIRST, []))

    def test_one_that_is_broken_off_is_not_begun_again(self):
        with patch.object(module, "start", side_effect=KeyboardInterrupt), self.assertRaises(KeyboardInterrupt):
            self.deploy()
        self.assertEqual(self.fails("broken off.*--retry"), [])


class Settings(Deployment):
    def test_the_hub_runs_alone_until_the_others_have_their_tokens(self):
        self.write(".env", "# RELAY_TOKEN=pac_not-yet\nRELAY_TOKEN=\n")
        self.assertEqual(self.deploy(), ["up hub", "rm relay", "rm push"])
        self.assertEqual(self.state["current"]["services"], ["hub"])
        self.write(".env", "RELAY_TOKEN='pac_relay-secret'\nPUSH_TOKEN=\"\"\n")
        self.assertEqual(self.deploy(), ["up hub", "up relay", "rm push"])
        self.write(".env", BOTH)
        self.assertEqual(self.deploy(), ["up hub", "up relay", "up push"])
        self.assertEqual(self.deploy(), [])
        self.assertEqual(self.state["history"], [])
        self.assertNotIn("secret", self.output.getvalue() + json.dumps(self.state))

    def test_another_compose_file_is_put_to_work_with_the_same_image(self):
        self.deploy()
        self.write("compose.yaml", "services: {hub: {}}\n")
        self.assertEqual(self.deploy(), ["up hub", "up relay", "up push"])

    def test_so_is_another_network(self):
        self.deploy()
        self.network = "other"
        self.write("config.json", json.dumps({"repository": REPOSITORY, "network": "other"}))
        self.assertEqual(self.deploy(), ["up hub", "up relay", "up push"])
        self.assertEqual(self.deploy(), [])

    def test_a_token_that_does_not_work_out_leaves_the_hub_running(self):
        self.write(".env", "")
        self.deploy()
        self.write(".env", BOTH)
        self.ill = {"relay"}
        self.assertEqual(self.fails("relay did not"), ["up hub", "up relay", "stop relay", "up push"])
        # Taken back, it is what ran before; still it was stopped, so it is started.
        self.write(".env", "")
        self.assertEqual(self.fails("--retry"), [])
        self.assertEqual(self.deploy("--retry"), ["up hub", "rm relay", "rm push"])


class Lock(Deployment):
    def test_two_do_not_deploy_at_once(self):
        with (self.root / "deploy.lock").open("a") as other:
            fcntl.flock(other, fcntl.LOCK_EX)
            self.assertEqual(self.deploy(), [])
            self.assertEqual(self.calls, [])
            self.assertIn("under way", self.output.getvalue())
            # By hand it waits for its turn.
            retry = threading.Thread(target=self.deploy, args=("--retry",))
            retry.start()
            retry.join(0.2)
            self.assertTrue(retry.is_alive())
            self.assertEqual(self.calls, [])
            fcntl.flock(other, fcntl.LOCK_UN)
            retry.join(10)
        self.assertEqual(self.state["current"]["image"], FIRST)


class Notifications(Deployment):
    def setUp(self):
        super().setUp()
        self.write("notify.json", json.dumps({"device_key": "test-secret"}))
        self.time = 1000
        clock = patch.object(module.time, "time", side_effect=lambda: self.time)
        clock.start()
        self.addCleanup(clock.stop)
        sender = patch.object(module, "send_notification")
        self.send = sender.start()
        self.addCleanup(sender.stop)

    def test_it_is_sent_once_when_the_release_is_written_down(self):
        def look(_, release):
            self.assertEqual(self.state["current"], release)
            self.assertNotIn("failed", self.state)
            self.assertEqual(self.state["notification"]["attempts"], 1)
        self.send.side_effect = look
        self.deploy()
        self.deploy()
        self.assertEqual((self.send.call_count, self.state["notification"]["status"]), (1, "sent"))
        # Another token is no release.
        self.write(".env", "")
        self.deploy()
        self.assertEqual(self.send.call_count, 1)

    def test_nobody_is_told_of_a_release_that_failed_or_without_a_key(self):
        self.ill = {"push"}
        self.fails("did not get healthy")
        (self.root / "notify.json").unlink()
        self.ill = set()
        self.deploy("--retry")
        self.write("notify.json", json.dumps({"device_key": "test-secret"}))
        self.deploy()
        self.send.assert_not_called()

    def test_one_that_did_not_get_through_is_tried_again_later_and_the_release_stays(self):
        self.send.side_effect = RuntimeError("test-secret")
        self.deploy()
        self.time += 59
        self.deploy()
        self.assertEqual(self.send.call_count, 1)
        self.assertEqual(self.state["current"]["image"], FIRST)
        self.assertNotIn("failed", self.state)
        self.send.side_effect = None
        self.time += 1
        self.assertEqual(self.deploy(), [])
        self.assertEqual((self.send.call_count, self.state["notification"]["status"]), (2, "sent"))
        self.assertNotIn("test-secret", self.output.getvalue() + json.dumps(self.state))

    def test_it_gives_up_in_the_end(self):
        self.send.side_effect = TimeoutError
        for _ in range(8):
            self.deploy()
            self.time += 1000
        self.assertEqual((self.send.call_count, self.state["notification"]["status"]), (5, "exhausted"))

    def test_it_is_tried_again_while_the_registry_is_away(self):
        self.send.side_effect = TimeoutError
        self.deploy()
        self.send.side_effect = None
        self.time += 1000
        with patch.object(self, "run_stand_in", side_effect=subprocess.CalledProcessError(1, "docker pull")):
            self.fails("docker pull")
        self.assertEqual(self.state["notification"]["status"], "sent")

    def test_a_newer_release_takes_the_place_of_one_not_told_yet(self):
        self.send.side_effect = TimeoutError
        self.deploy()
        self.send.side_effect = None
        self.publish(SECOND, 11)
        self.deploy()
        self.assertEqual(self.send.call_args.args[1]["image"], SECOND)
        self.assertEqual(self.state["notification"]["attempts"], 1)

    def test_a_broken_notify_json_does_not_touch_the_release(self):
        self.write("notify.json", "test-secret")
        self.deploy()
        self.send.assert_not_called()
        self.assertEqual(self.state["current"]["image"], FIRST)
        self.assertNotIn("test-secret", self.output.getvalue())


class Bark(unittest.TestCase):
    def test_what_is_sent_and_what_counts_as_taken(self):
        release = {"image": FIRST, "revision": "a" * 40, "deployed_at": "2026-01-02T03:04:05+00:00"}
        config = {"device_key": "test-secret", "url": "https://relay.example.com"}
        response = MagicMock()
        response.__enter__.return_value = response
        response.read.return_value = b'{"code":200}'
        with patch.object(module, "build_opener") as opener:
            opener.return_value.open.return_value = response
            sent = lambda: json.loads(opener.return_value.open.call_args.args[0].data)
            module.send_notification(config, release)
            request = opener.return_value.open.call_args.args[0]
            self.assertEqual((request.full_url, request.method), ("https://api.day.app/push", "POST"))
            first = sent()
            self.assertEqual((first["device_key"], first["url"], first["subtitle"]), ("test-secret", "https://relay.example.com", "aaaaaaa"))
            self.assertLessEqual(len(first["id"]), 64)
            module.send_notification({"device_key": "test-secret"}, {**release, "image": SECOND})
            self.assertNotIn("url", sent())
            self.assertNotEqual(sent()["id"], first["id"])
            for answer, error in ((b'{"code":400}', RuntimeError), (b"no json", ValueError)):
                response.read.return_value = answer
                with self.assertRaises(error):
                    module.send_notification(config, release)
            opener.reset_mock()
            for wrong in ({"device_key": " "}, {**config, "url": "http://relay.example.com"}):
                with self.assertRaises(ValueError):
                    module.send_notification(wrong, release)
            opener.assert_not_called()
        self.assertIsNone(module.NoRedirect().redirect_request(None, None, 302, "", {}, "https://other.example.com"))


if __name__ == "__main__":
    unittest.main()

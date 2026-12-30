import contextlib
import importlib.util
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("install", Path(__file__).with_name("install.py"))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class Install(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root, self.units = Path(temp.name) / "hub", Path(temp.name) / "units"
        self.units.mkdir()

    def install(self, **given):
        module.install(self.root, self.units, module.settings(self.root, given))

    def mode(self, path):
        return path.stat().st_mode & 0o777

    def test_the_first_time_all_is_there_and_shut_to_others(self):
        self.install()
        self.assertEqual((self.mode(self.root), self.mode(self.root / ".env")), (0o700, 0o600))
        self.assertEqual({x.name for x in self.root.iterdir()}, {"auto-deploy.py", "compose.yaml", "config.json", ".env", "deploy.lock"})
        self.assertEqual(json.loads((self.root / "config.json").read_text()), module.DEFAULTS)
        self.assertEqual({x.name: self.mode(x) for x in self.units.iterdir()}, {f"{module.UNIT}.service": 0o644, f"{module.UNIT}.timer": 0o644})

    def test_again_it_brings_the_files_up_to_date_and_keeps_what_is_this_machines(self):
        self.install(repository="ghcr.io/test/hub", network="web")
        kept = {".env": "RELAY_TOKEN=pac_synthetic\n", "state.json": '{"current": {}}\n', "notify.json": '{"device_key": "test-secret"}\n'}
        for name, text in kept.items():
            (self.root / name).write_text(text)
            (self.root / name).chmod(0o644)
        (self.root / "compose.yaml").write_text("old")
        self.install()
        self.assertEqual({name: (self.root / name).read_text() for name in kept}, kept)
        self.assertEqual([self.mode(self.root / name) for name in (".env", "notify.json")], [0o600, 0o600])
        self.assertEqual((self.root / "compose.yaml").read_text(), (module.SOURCE / "compose.yaml").read_text())
        self.assertEqual(json.loads((self.root / "config.json").read_text()), {"repository": "ghcr.io/test/hub", "network": "web"})
        # One is changed without the other.
        self.install(network="other", repository=None)
        self.assertEqual(json.loads((self.root / "config.json").read_text()), {"repository": "ghcr.io/test/hub", "network": "other"})

    def test_the_network_that_has_to_be_there_is_the_one_it_is_for(self):
        self.install(network="web")
        asked = []
        run = lambda args, **_: asked.append(args)
        for words, network in (([], "web"), (["--network", "other"], "other")):
            asked.clear()
            with patch.object(module, "Path", side_effect=lambda x: {"/etc/pa-hub": self.root, "/etc/systemd/system": self.units}[x]), patch.object(module.os, "geteuid", return_value=0), patch.object(module.subprocess, "run", run), contextlib.redirect_stdout(io.StringIO()):
                module.main(words)
            self.assertIn(["docker", "network", "inspect", network], asked)
            self.assertEqual(json.loads((self.root / "config.json").read_text())["network"], network)


if __name__ == "__main__":
    unittest.main()

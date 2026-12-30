import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

spec = importlib.util.spec_from_file_location("install", Path(__file__).with_name("install.py"))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class Install(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root, self.units = Path(temp.name) / "center", Path(temp.name) / "units"
        self.units.mkdir()

    def mode(self, path):
        return path.stat().st_mode & 0o777

    def test_the_first_time_all_is_there_and_shut_to_others(self):
        module.install(self.root, self.units)
        self.assertEqual((self.mode(self.root), self.mode(self.root / ".env")), (0o700, 0o600))
        self.assertEqual({x.name for x in self.root.iterdir()}, {"auto-deploy.py", "compose.yaml", "config.json", ".env", "deploy.lock"})
        self.assertEqual(json.loads((self.root / "config.json").read_text()), {"repository": module.REPOSITORY})
        self.assertEqual({x.name: self.mode(x) for x in self.units.iterdir()}, {f"{module.UNIT}.service": 0o644, f"{module.UNIT}.timer": 0o644})

    def test_again_it_brings_the_files_up_to_date_and_keeps_what_is_this_machines(self):
        module.install(self.root, self.units, "ghcr.io/test/center")
        kept = {".env": "RELAY_TOKEN=pac_synthetic\n", "state.json": '{"current": {}}\n', "notify.json": '{"device_key": "test-secret"}\n'}
        for name, text in kept.items():
            (self.root / name).write_text(text)
            (self.root / name).chmod(0o644)
        (self.root / "compose.yaml").write_text("old")
        module.install(self.root, self.units)
        self.assertEqual({name: (self.root / name).read_text() for name in kept}, kept)
        self.assertEqual([self.mode(self.root / name) for name in (".env", "notify.json")], [0o600, 0o600])
        self.assertEqual((self.root / "compose.yaml").read_text(), (module.SOURCE / "compose.yaml").read_text())
        self.assertEqual(json.loads((self.root / "config.json").read_text()), {"repository": "ghcr.io/test/center"})


if __name__ == "__main__":
    unittest.main()

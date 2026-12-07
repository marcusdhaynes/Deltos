import tempfile
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path
from configure_android_updater import ANDROID, PREFIX, attr, install


class ConfigureTest(unittest.TestCase):
    def test_overlay_preserves_launcher_and_is_idempotent(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            base = root / "app/src/main"
            base.mkdir(parents=True)
            manifest = base / "AndroidManifest.xml"
            manifest.write_text(f'<manifest xmlns:android="{ANDROID}"><uses-permission android:name="android.permission.INTERNET"/><application android:label="Deltos"><activity android:name=".MainActivity"/></application></manifest>')
            install(root, "")
            install(root, "A0:" * 31 + "A0")
            result = ET.parse(manifest).getroot()
            app = result.find("application")
            self.assertEqual(app.find("activity").get(attr("name")), ".MainActivity")
            self.assertEqual(len(result.findall("uses-permission")), 5)
            self.assertIn("android.permission.ACCESS_NETWORK_STATE",
                          [node.get(attr("name")) for node in result.findall("uses-permission")])
            for tag, name in [("provider", PREFIX), ("service", PREFIX + "$UpdateJob"), ("receiver", PREFIX + "$Result")]:
                self.assertEqual(len(app.findall(tag)), 1)
                self.assertEqual(app.find(tag).get(attr("name")), name)
                self.assertEqual(app.find(tag).get(attr("exported")), "false")
            self.assertIn("a0" * 32, next(base.rglob("DeltosUpdateConfig.java")).read_text())

    def test_invalid_pin_is_rejected_before_mutating_generated_files(self):
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaises(ValueError):
                install(Path(tmp), "not-present")


if __name__ == "__main__":
    unittest.main()

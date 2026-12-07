#!/usr/bin/env python3
"""Wire the Deltos updater into Tauri's generated Android project."""
import os
import re
import shutil
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

ANDROID = "http://schemas.android.com/apk/res/android"
PREFIX = "com.marcusdhaynes.updates.DeltosUpdates"
ET.register_namespace("android", ANDROID)


def attr(name):
    return f"{{{ANDROID}}}{name}"


def install(root, cert):
    cert = cert.strip().lower()
    if cert and not re.fullmatch(r"(?:[0-9a-f]{64}|(?:[0-9a-f]{2}:){31}[0-9a-f]{2})", cert):
        raise ValueError("Invalid release cert pin")
    cert = cert.replace(":", "")
    source = Path(__file__).resolve().parent.parent / "native/android/DeltosUpdates.java"
    main = root / "app/src/main"
    manifest = main / "AndroidManifest.xml"
    tree = ET.parse(manifest)
    m = tree.getroot()
    app = m.find("application")
    if app is None:
        raise ValueError("Generated Tauri application missing")
    if app.get(attr("name"), "").startswith(PREFIX):
        raise ValueError("Unexpected Tauri application class")
    for permission in ("android.permission.ACCESS_NETWORK_STATE",
                       "android.permission.REQUEST_INSTALL_PACKAGES",
                       "android.permission.UPDATE_PACKAGES_WITHOUT_USER_ACTION",
                       "android.permission.RECEIVE_BOOT_COMPLETED"):
        if not any(n.get(attr("name")) == permission for n in m.findall("uses-permission")):
            m.insert(0, ET.Element("uses-permission", {attr("name"): permission}))
    components = [
        ("provider", {"name": PREFIX, "authorities": "${applicationId}.silent-update", "exported": "false"}),
        ("service", {"name": PREFIX + "$UpdateJob", "permission": "android.permission.BIND_JOB_SERVICE", "exported": "false"}),
        ("receiver", {"name": PREFIX + "$Result", "exported": "false"}),
    ]
    for tag, a in components:
        for prior in app.findall(tag):
            if prior.get(attr("name")) == a["name"]:
                app.remove(prior)
        ET.SubElement(app, tag, {attr(k): v for k, v in a.items()})
    dest = main / "java/com/marcusdhaynes/updates"
    dest.mkdir(parents=True, exist_ok=True)
    shutil.copy(source, dest / source.name)
    (dest / "DeltosUpdateConfig.java").write_text(
        'package com.marcusdhaynes.updates;\n'
        'final class DeltosUpdateConfig { static final String CERT = "' + cert + '"; static final boolean FIXTURE = false; }\n'
    )
    tree.write(manifest, encoding="utf-8", xml_declaration=True)


if __name__ == "__main__":
    install(Path(sys.argv[1]), os.environ.get("DELTOS_ANDROID_CERT_SHA256", ""))

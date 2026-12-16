"""Check an offline pilot or a connected Android artifact before distribution."""

import argparse
from base64 import b64encode
import hashlib
import os
from pathlib import Path
import subprocess
from urllib.parse import urlsplit
import zipfile

ROOT = Path(__file__).resolve().parents[1]
ABI = ("arm64-v8a", "armeabi-v7a", "x86_64")


def run(*args):
    return subprocess.check_output(args, encoding="utf-8", errors="replace")


def check(ok, reason):
    if not ok:
        raise SystemExit(reason)


def verify_manifest(archive):
    # Android's Signflinger writes the manifest last. Streaming JAR readers may
    # warn about order, so verify every file through the signed digest table too.
    raw = archive.read("META-INF/MANIFEST.MF")
    sections = raw.replace(b"\r\n ", b"").decode("utf-8").split("\r\n\r\n")
    covered = set()
    for part in sections[1:]:
        if not part:
            continue
        fields = dict(line.split(": ", 1) for line in part.splitlines())
        name = fields["Name"]
        actual = b64encode(hashlib.sha256(archive.read(name)).digest()).decode("ascii")
        check(actual == fields["SHA-256-Digest"], "Digest mismatch for " + name)
        covered.add(name)
    payload = {name for name in archive.namelist() if not name.startswith("META-INF/")}
    check(payload == covered, "Unsigned entries in bundle")
    print("Verified", len(covered), "signed manifest digests")


def check_connect(archive, prefix, bytecode):
    origin = urlsplit(os.environ["CONNECT_ORIGIN"])
    check(origin.scheme == "https" and origin.hostname and origin.path in ("", "/")
          and not origin.username and not origin.password and not origin.query and not origin.fragment,
          "Provide the same deployed HTTPS origin used during compilation")
    expected = "https://" + origin.hostname
    if origin.port not in (None, 443):
        expected += ":" + str(origin.port)
    check(b"MovementConnect" in bytecode and b"ConnectPortal" in bytecode,
          "Missing online portal registration")
    check(b"MovementPilot" not in bytecode and b"PracticePortal" not in bytecode,
          "Offline pilot shell included in online build")
    paths = archive.namelist()
    check(not any(name.startswith(prefix + "assets/portal/") for name in paths),
          "Offline portal assets included in online build")
    dex = [archive.read(name) for name in paths if name.endswith(".dex")]
    check(any(expected.encode("ascii") + bytes(1) in part for part in dex),
          "Compiled HTTPS origin does not match CONNECT_ORIGIN")
    check(not any(b"appassets.androidplatform.net" in part for part in dex),
          "Offline asset manager packaged in connected build")
    print("Verified single online portal and compiled HTTPS origin", expected)


def verify(file, connect=False):
    bundle = file.suffix.lower() == ".aab"
    check(bundle or file.suffix.lower() == ".apk", "Expected an APK or Android App Bundle")
    exe = ".exe" if os.name == "nt" else ""
    jdk = Path(os.environ["JAVA_HOME"]) / "bin"
    tools = Path(os.environ["ANDROID_HOME"]) / "build-tools" / "36.0.0"
    if bundle:
        # AABs use JAR signatures. Verification may warn about the local self-signed pilot certificate.
        status = run(jdk / ("jarsigner" + exe), "-J-Duser.language=en", "-verify", file)
        check("jar verified." in status, "App Bundle signature verification failed")
        print("\n".join(line for line in status.splitlines() if not line.startswith("- Entry ")))
        print(run(jdk / ("keytool" + exe), "-printcert", "-jarfile", file).split("Extensions:")[0])
    else:
        print(run(jdk / ("java" + exe), "-jar", tools / "lib/apksigner.jar",
                  "verify", "--verbose", "--print-certs", file).strip())
        run(tools / ("zipalign" + exe), "-c", "-P", "16", "4", file)
        print("APK alignment passed")
        metadata = run(tools / ("aapt" + exe), "dump", "badging", file)
        package = "com.mwp.connect" if connect else "com.mwp.pilot"
        label = "Movement Connect" if connect else "Movement Pilot"
        for item in [f"package: name='{package}'", f"application-label:'{label}'",
                     "sdkVersion:'24'", "targetSdkVersion:'36'"]:
            check(item in metadata, "Unexpected APK metadata for " + item)
        check("application-debuggable" not in metadata, "Debuggable APK")
        print(metadata.splitlines()[0])

    prefix = "base/" if bundle else ""
    with zipfile.ZipFile(file) as archive:
        check(archive.testzip() is None, "ZIP integrity check failed")
        names = set(archive.namelist())
        check(len(names) == len(archive.namelist()), "Duplicate archive entries")
        if bundle:
            verify_manifest(archive)
        for abi in ABI:
            for library in ("libreactnative.so", "libhermes.so"):
                check(f"{prefix}lib/{abi}/{library}" in names, f"Missing {abi}/{library}")
        private = (".keystore", ".p12", ".jks", ".dpapi", ".pem", ".key", ".env")
        check(not any(p.lower().endswith(private) for p in names), "Unexpected private file")
        assets = prefix + "assets/"
        bytecode = archive.read(assets + "index.android.bundle")
        check(bytecode[:8] == bytes.fromhex("c61fbc03c103191f"), "Invalid Hermes bytecode header")
        if connect:
            check_connect(archive, prefix, bytecode)
        else:
            check(b"MovementPilot" in bytecode, "Missing MovementPilot registration")
            check(b"PracticePortal" in bytecode, "Missing PracticePortal integration")
            portal = ROOT / "app/src/main/assets/portal"
            required = ["pilot.html", "index.html", "host.js", "portal.js", "app.js", "offline.js",
                        "offline-worker.js", "sql-wasm.wasm", "motion/vendor/pose_landmarker_lite.task",
                        "motion/vendor/vision_wasm_internal.wasm"]
            for name in required:
                expected = (portal / name).read_bytes()
                check(expected and expected == archive.read(assets + "portal/" + name),
                      "Bundled asset mismatch for " + name)
            print("Checked three ABIs, Hermes bytecode and", len(required), "staged portal files")

    print("Bytes", file.stat().st_size)
    print("SHA-256", hashlib.sha256(file.read_bytes()).hexdigest())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--connect", action="store_true", help="verify CONNECT_ORIGIN and exclude offline assets")
    parser.add_argument("file", type=Path)
    args = parser.parse_args()
    verify(args.file.resolve(strict=True), connect=args.connect)

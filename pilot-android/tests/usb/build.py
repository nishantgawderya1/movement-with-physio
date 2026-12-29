"""Build a USB rehearsal APK from the installed Android SDK and JDK, without Gradle or network access."""
import argparse
import os
import secrets
import shutil
import subprocess
import tempfile
import zipfile
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("public_cert", type=Path)
    parser.add_argument("output_apk", type=Path)
    args = parser.parse_args()
    pem = args.public_cert.read_bytes().strip()
    if pem.count(b"-----BEGIN") != 1 or not pem.startswith(b"-----BEGIN CERTIFICATE-----") or not pem.endswith(b"-----END CERTIFICATE-----"):
        parser.error("The first argument must contain one public PEM certificate.")
    output = args.output_apk.resolve()
    if output.exists():
        parser.error("Choose a new output path. Each build uses a fresh test signing key.")
    here = Path(__file__).resolve().parent
    native = here.parents[1] / "app/src/connect"
    sdk = Path(os.environ["ANDROID_HOME"])
    platform = sdk / "platforms/android-36/android.jar"
    tools = sdk / "build-tools/36.0.0"
    jdk = Path(os.environ["JAVA_HOME"]) / "bin"
    is_windows = os.name == "nt"

    def tool(name):
        suffix = (".bat" if name in {"d8", "apksigner"} else ".exe") if is_windows else ""
        return (jdk if name in {"javac", "keytool"} else tools) / (name + suffix)

    def run(name, *args, env=None):
        subprocess.run([str(tool(name)), *map(str, args)], check=True, env=env)

    with tempfile.TemporaryDirectory(prefix="revive-usb-") as temp:
        work = Path(temp)
        res = work / "res"
        shutil.copytree(here / "res", res)
        for directory in ("drawable", "drawable-nodpi", "mipmap-anydpi", "mipmap-anydpi-v26", "mipmap-anydpi-v33"):
            shutil.copytree(native / "res" / directory, res / directory)
        (res / "values").mkdir()
        shutil.copy(native / "res/values/colors.xml", res / "values")
        (res / "raw").mkdir()
        (res / "raw/revive_usb_ca.pem").write_bytes(pem + b"\n")
        run("aapt2", "compile", "--dir", res, "-o", work / "res.zip")
        unsigned = work / "unsigned.apk"
        run("aapt2", "link", "-I", platform, "--manifest", here / "AndroidManifest.xml",
            "-o", unsigned, work / "res.zip")
        classes = work / "classes"
        classes.mkdir()
        run("javac", "--release", "8", "-classpath", platform, "-d", classes,
            native / "java/com/mwp/connect/TrustedOrigin.java", here / "UsbPracticeActivity.java")
        run("d8", "--min-api", "24", "--lib", platform, "--output", work, *sorted(classes.rglob("*.class")))
        with zipfile.ZipFile(unsigned, "a", compression=zipfile.ZIP_DEFLATED) as archive:
            archive.write(work / "classes.dex", "classes.dex")
        aligned = work / "aligned.apk"
        run("zipalign", "4", unsigned, aligned)
        password_env = {**os.environ, "REVIVE_EPHEMERAL_STORE_PASS": secrets.token_hex(24)}
        keystore = work / "rehearsal.p12"
        run("keytool", "-genkeypair", "-storetype", "PKCS12", "-keystore", keystore,
            "-alias", "usb-test", "-keyalg", "RSA", "-keysize", "2048", "-validity", "14",
            "-dname", "CN=ReVive local USB rehearsal", "-storepass:env", "REVIVE_EPHEMERAL_STORE_PASS",
            env=password_env)
        signed = work / "signed.apk"
        run("apksigner", "sign", "--ks", keystore, "--ks-pass", "env:REVIVE_EPHEMERAL_STORE_PASS",
            "--v4-signing-enabled", "false", "--out", signed, aligned, env=password_env)
        run("apksigner", "verify", "--verbose", signed)
        output.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(signed, output)
    print("Built", output)


if __name__ == "__main__":
    main()

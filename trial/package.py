"""Create the trial archive before any fixture is generated, or run a downloaded one."""
from pathlib import Path
import plistlib
import shutil
import subprocess
import sys

mode, kind = sys.argv[1:]
mac = sys.platform == "darwin"
assert kind in ("electron", "tauri")
base = Path("trial/dist/app")
archive = Path(kind + ".zip").resolve()
tauri = Path("trial/tauri/target/release")
app = "Electron.app" if kind == "electron" else "DeskTrial.app"

def run(*args, **kwargs):
    subprocess.run(args, check=True, **kwargs)

def executable(root):
    if mac:
        with (root/app/"Contents/Info.plist").open("rb") as plist:
            name = plistlib.load(plist)["CFBundleExecutable"]
        return Path(app)/"Contents/MacOS"/name
    return Path("electron.exe" if kind == "electron" else "desk-trial.exe")

if mode == "pack":
    if kind == "electron":
        runtime = Path("trial/node_modules/electron/dist")
        if mac:
            run("ditto", runtime/app, base/app)
            resources = base/app/"Contents/Resources"
        else:
            shutil.copytree(runtime, base, dirs_exist_ok=True)
            resources = base/"resources"
        (resources/"default_app.asar").unlink(missing_ok=True)
        shutil.copytree("trial/electron", resources/"app")
    elif mac:
        run("ditto", tauri/"bundle/macos"/app, base/app)
    else:
        shutil.copy2(tauri/"desk-trial.exe", base)
    shutil.copyfile("trial/start.mjs", base/"start.mjs")
    binary = executable(base)
    if mac:
        start = base/"Start.command"
        start.write_text('#!/bin/sh\ncd "$(dirname "$0")" || exit 1\nexec ./node start.mjs "' + str(binary) + '"\n')
        start.chmod(0o755)
        run("codesign", "--force", "--deep", "--sign", "-", base/app)
        run("codesign", "--verify", "--deep", "--strict", base/app)
        run("ditto", "-c", "-k", base, archive)
    else:
        (base/"Start.cmd").write_text('@cd /d "%~dp0"\nnode.exe start.mjs "' + str(binary) + '"\n')
        run("7z", "a", "-tzip", archive, ".", cwd=base)
elif mode == "measure":
    root = Path("unpacked")
    root.mkdir()
    if mac:
        run("ditto", "-x", "-k", archive, root)
        run("codesign", "--verify", "--deep", "--strict", root/app)
    else:
        run("7z", "x", archive, "-ounpacked")
    binary = root/executable(root)
    run("node", "trial/measure.mjs", kind, root, binary)
else:
    raise ValueError(mode)

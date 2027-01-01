#!/usr/bin/env python3
"""Real hosted-runner Chromium smoke; never use a personal profile."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


require(os.environ.get("GITHUB_ACTIONS") == "true", "Hosted CI only")
require(os.geteuid() != 0, "Do not run browser as root")
expected_os = os.environ["TG_EXPECTED_OS"]
expected_arch = os.environ["TG_EXPECTED_ARCH"]
require(expected_os in ("linux", "macos"), "Unix live CI only")
require(len(sys.argv) == 2, "Usage: ci-live.py BINARY")
source = Path(sys.argv[1]).resolve(strict=True)
require(source.is_file() and 0 < source.stat().st_size < 10_000_000, "Invalid native executable")
repo = Path(__file__).resolve().parent.parent
runner_temp = Path(os.environ["RUNNER_TEMP"]).resolve(strict=True)
root = Path(tempfile.mkdtemp(prefix="traceglint portable ", dir=runner_temp)).resolve()
require(root.parent == runner_temp, "Unexpected staging directory")
exe = root / "traceglint"
tmp = root / "tmp"
home = root / "home"
tmp.mkdir()
home.mkdir()
shutil.copy2(source, exe)
require(os.access(exe, os.X_OK), "Executable permission not preserved")
fixture = root / "mini-timeline.json"
shutil.copy2(repo / "examples/mini-timeline.json", fixture)
digest = hashlib.sha256(source.read_bytes()).hexdigest()
require(hashlib.sha256(exe.read_bytes()).hexdigest() == digest, "Copy mismatch")
canary = tmp / "unrelated-profile"
canary.mkdir()
(canary / "sentinel").write_text("untouched", encoding="utf-8")
env = {
    "PATH": "/usr/bin:/bin", "HOME": str(home), "TMPDIR": str(tmp),
    "XDG_CONFIG_HOME": str(home / "config"), "XDG_CACHE_HOME": str(home / "cache"),
    "TRACEGLINT_SESSION": "CI_DISPOSABLE_IGNORED_CANARY",
}


def profiles():
    return sorted(p.name for p in tmp.iterdir() if p.name.startswith("traceglint-profile-"))


def own_processes():
    # Only match our unique staging path on an ephemeral hosted runner.
    # Never log command lines or signal a browser outside the native owner.
    ps = subprocess.run(["/bin/ps", "-ax", "-o", "pid=", "-o", "command="],
                        capture_output=True, text=True, check=True, timeout=5)
    return sum(str(root) in line for line in ps.stdout.splitlines())


def clean():
    deadline = time.monotonic() + 35
    while time.monotonic() < deadline and (profiles() or own_processes()):
        time.sleep(.08)
    require(profiles() == [], "Owned profile remained")
    require(own_processes() == 0, "Owned process remained")
    require((canary / "sentinel").read_text(encoding="utf-8") == "untouched",
            "Unrelated temporary entry changed")


def command(args, expected=0, override=None):
    result = subprocess.run([str(exe), *args], cwd=root, env=override or env,
                            capture_output=True, text=True, timeout=45)
    # No arbitrary subprocess stdout/stderr in public CI logs.
    require(result.returncode == expected,
            f"{args[0]} exited {result.returncode}, expected {expected}")
    require(env["TRACEGLINT_SESSION"] not in result.stdout + result.stderr,
            "Inherited session canary leaked")
    value = json.loads(result.stdout)
    require(value["status"] == ("ok" if expected == 0 else "error"),
            f"{args[0]} incorrect result status")
    return value


def check_case(value, status, warnings, attempts, stored, ui):
    require(value["observed"] == {"requests": 1, "httpStatus": status, "warnings": warnings},
            "Incorrect browser observation")
    require(value["watchWitness"] == {"method": "POST", "status": status}, "Wrong watch witness")
    require(value["diagnosticHypothesis"] == "pass", "Hypothesis mismatch")
    require(value["independentApp"] == {"saveAttempts": attempts, "storedRecords": stored,
                                       "visibleState": ui}, "App truth mismatch")
    require(all(value["coverage"][k] == 0 for k in ("pending", "gaps", "dropped", "byteDrops")),
            "Incomplete capture")


child = None
try:
    version = command(["--version"])["version"]
    doctor = command(["doctor"])
    require(doctor["schema"] == "traceglint.doctor.v1" and doctor["version"] == version,
            "Doctor schema/version mismatch")
    require(doctor["platform"]["os"] == expected_os and doctor["platform"]["arch"] == expected_arch,
            "Unexpected native OS/arch")
    require(doctor["binary"] == {"bytes": exe.stat().st_size, "sha256": digest}, "Doctor identity mismatch")
    require(doctor["sessionInspected"] is False and doctor["externalNetworkUsed"] is False
            and doctor["chrome"]["launchTested"] is False, "Doctor changed scope")
    chrome = doctor["chrome"]["systemPath"]
    allowed = ("/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium") if expected_os == "linux" else ("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",)
    require(chrome in allowed and doctor["chrome"]["systemExecutableFound"] is True, "Missing expected installed browser")
    browser_version = subprocess.run([chrome, "--version"], env=env, cwd=root,
                                     capture_output=True, text=True, check=True, timeout=10).stdout.strip()
    require(bool(browser_version), "Browser version missing")
    clean()
    window = command(["trace-window", str(fixture), "1", "7", "1000", "1100"])
    require(window["observedInstrumentedWallUnionUs"] == 80, "Timeline oracle failed")
    task = [x for x in window["instrumentedCost"] if x["type"] == "RunTask"]
    require(len(task) == 1 and task[0]["instrumentedSelfUs"] == 45, "Self time oracle failed")
    blocked = root / "temp-is-a-file"
    blocked.write_text("ordinary file", encoding="utf-8")
    refused = command(["demo"], expected=2, override=dict(env, TMPDIR=str(blocked)))
    require(refused["error"]["code"] == "BROWSER_STARTUP", "Incorrect startup refusal")
    clean()
    demo = command(["demo"])
    require(demo["schema"] == "traceglint.demo.v1", "Demo schema mismatch")
    check_case(demo["result"]["before"], 409, 1, 1, 0, "Conflict: not saved")
    check_case(demo["result"]["after"], 204, 0, 2, 1, "Saved")
    require(demo["result"]["independentReload"] == {"documentLoads": 2, "storedRecords": 1, "visibleState": "Saved"}, "Reload truth mismatch")
    require(demo["cleanup"] == {"fixtureStopped": True, "privateBrowserClosed": True, "temporaryProfileRemoved": True}, "Missing cleanup confirmation")
    clean()
    child = subprocess.Popen([str(exe), "demo"], cwd=root, env=env,
                             stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    until = time.monotonic() + 12
    while time.monotonic() < until and child.poll() is None and not profiles():
        time.sleep(.01)
    require(child.poll() is None and len(profiles()) == 1, "No live owned profile before owner death")
    child.kill()
    require(child.wait(timeout=5) != 0, "Owner did not terminate abruptly")
    clean()
    print(json.dumps({"status": "ok", "version": version, "os": expected_os,
                      "arch": expected_arch, "binarySha256": digest,
                      "binaryBytes": exe.stat().st_size, "browser": browser_version,
                      "before": {"http": 409, "stored": 0}, "after": {"http": 204, "stored": 1},
                      "reload": True, "startupRefusal": True, "abruptCleanup": True,
                      "scope": "isolated real live demo only; not full platform qualification"}))
finally:
    if child is not None and child.poll() is None:
        child.kill()
        child.wait(timeout=5)
    # Preserve diagnostics on failed cleanup until ephemeral runner teardown.
    clean()
    require(root.parent == runner_temp and root.name.startswith("traceglint portable "),
            "Refuse unsafe cleanup")
    shutil.rmtree(root)

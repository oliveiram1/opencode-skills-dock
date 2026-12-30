"""Smoke-test the packed plugin in an isolated OpenCode TUI without a prompt."""

import errno
import fcntl
import json
import os
import pty
import select
import signal
import struct
import subprocess
import tempfile
import termios
import time
from pathlib import Path


def wait_for_sidebar(master):
    # A skill name alone could appear in a discovery log or an error message.
    markers = (b"Group:", b"Sort:", b"dock-fixture")
    output = bytearray()
    deadline = time.monotonic() + 30
    while time.monotonic() < deadline:
        if not select.select([master], [], [], 0.25)[0]:
            continue
        try:
            chunk = os.read(master, 65536)
        except OSError as exc:
            # Linux PTYs report EIO at EOF after the slave closes.
            if exc.errno == errno.EIO:
                break
            raise
        if not chunk:
            break
        output.extend(chunk)
        if all(marker in output for marker in markers):
            print("PASS: Skills Dock rendered Group:, Sort: and dock-fixture")
            return
    missing = [marker.decode() for marker in markers if marker not in output]
    raise RuntimeError(f"Missing sidebar output: {missing}. Last bytes: {output[-500:]!r}")


def check_host(base):
    packed = subprocess.run(
        ["npm", "pack", "--json", "--pack-destination", str(base)],
        cwd=Path(__file__).resolve().parent.parent,
        capture_output=True, text=True, timeout=120, check=True,
    )
    result = json.loads(packed.stdout)
    # npm 12+ keys the result by package name instead of returning a list.
    entry = result[0] if isinstance(result, list) else next(iter(result.values()))
    archive = base / entry["filename"]
    subprocess.run(["tar", "-xzf", str(archive)], cwd=base, check=True)

    project = base / "project"
    fixture = project / ".opencode/skills/dock-fixture"
    fixture.mkdir(parents=True)
    (fixture / "SKILL.md").write_text(
        "---\nname: dock-fixture\ndescription: Skills Dock smoke test.\n---\nFixture.\n"
    )
    for name in ("home", "config", "xdg-config", "data", "cache", "state"):
        (base / name).mkdir()
    (base / "config/cli.json").write_text(
        json.dumps({"plugins": [str(base / "package")], "highlights": False})
    )
    env = {
        "PATH": os.environ["PATH"],
        "HOME": str(base / "home"),
        "OPENCODE_TEST_HOME": str(base / "home"),
        "OPENCODE_CONFIG_DIR": str(base / "config"),
        "XDG_CONFIG_HOME": str(base / "xdg-config"),
        "XDG_DATA_HOME": str(base / "data"),
        "XDG_CACHE_HOME": str(base / "cache"),
        "XDG_STATE_HOME": str(base / "state"),
        "TERM": "xterm-256color",
        "LANG": "C.UTF-8",
    }
    created = subprocess.run(
        ["opencode", "--standalone", "api", "session.create", "--data",
         json.dumps({"location": {"directory": str(project)}})],
        cwd=project, env=env, stdout=subprocess.PIPE, timeout=30, check=True,
    )
    session_id = json.loads(created.stdout)["data"]["id"]
    master, slave = pty.openpty()
    # Keep the terminal wide enough for the sidebar.
    fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", 48, 160, 0, 0))
    process = subprocess.Popen(
        ["opencode", "--standalone", "--session", session_id, str(project)],
        cwd=project, env=env, stdin=slave, stdout=slave, stderr=slave,
        start_new_session=True,
    )
    os.close(slave)

    def signal_group(sig):
        try:
            os.killpg(process.pid, sig)
        except ProcessLookupError:
            pass

    try:
        wait_for_sidebar(master)
    finally:
        signal_group(signal.SIGTERM)
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            signal_group(signal.SIGKILL)
            process.wait()
        os.close(master)


if __name__ == "__main__":
    subprocess.run(["opencode", "--version"], check=True, timeout=10)
    with tempfile.TemporaryDirectory(prefix="skills-dock-host-") as temp:
        check_host(Path(temp))

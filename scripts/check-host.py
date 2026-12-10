#!/usr/bin/env python3
"""Exercise the built plugin in an isolated OpenCode TUI, without a model prompt."""

import codecs
import fcntl
import json
import os
import pty
import select
import shutil
import signal
import struct
import subprocess
import sys
import tempfile
import termios
import time
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WIDTH, HEIGHT = 160, 48


class Screen:
    """Minimal terminal screen for the cursor and erase sequences used by OpenTUI."""

    def __init__(self):
        self.rows = [[" "] * WIDTH for _ in range(HEIGHT)]
        self.x = self.y = 0
        self.pending = ""
        self.decode = codecs.getincrementaldecoder("utf-8")("replace")

    def feed(self, data):
        text = self.pending + self.decode.decode(data)
        self.pending = ""
        i = 0
        while i < len(text):
            ch = text[i]
            if ch == "\x1b":
                if i + 1 >= len(text):
                    break
                if text[i + 1] == "[":
                    end = i + 2
                    while end < len(text) and not ("@" <= text[end] <= "~"):
                        end += 1
                    if end == len(text):
                        break
                    self.csi(text[i + 2 : end], text[end])
                    i = end + 1
                    continue
                if text[i + 1] in "]P_":
                    end = i + 2
                    while (
                        end < len(text)
                        and text[end] != "\x07"
                        and text[end : end + 2] != "\x1b\\"
                    ):
                        end += 1
                    if end == len(text):
                        break
                    i = end + (2 if text[end] == "\x1b" else 1)
                    continue
                i += 2
                continue
            if ch == "\r":
                self.x = 0
            elif ch == "\n":
                self.y = min(self.y + 1, HEIGHT - 1)
            elif ch == "\b":
                self.x = max(0, self.x - 1)
            elif ch >= " " and ch != "\x7f":
                width = 0 if unicodedata.combining(ch) else (
                    2 if unicodedata.east_asian_width(ch) in "WF" else 1
                )
                if width and 0 <= self.y < HEIGHT and 0 <= self.x < WIDTH:
                    self.rows[self.y][self.x] = ch
                    if width == 2 and self.x + 1 < WIDTH:
                        self.rows[self.y][self.x + 1] = " "
                    self.x = min(WIDTH, self.x + width)
            i += 1
        self.pending = text[i:]

    def csi(self, params, command):
        if params.startswith(("?", ">", "!")):
            return
        try:
            values = [int(value or "0") for value in params.split(";")]
        except ValueError:
            return
        first = values[0] if values else 0
        n = first or 1
        if command in "Hf":
            self.y = max(0, min(HEIGHT - 1, n - 1))
            column = values[1] if len(values) > 1 and values[1] else 1
            self.x = max(0, min(WIDTH - 1, column - 1))
        elif command == "G":
            self.x = min(WIDTH - 1, n - 1)
        elif command == "d":
            self.y = min(HEIGHT - 1, n - 1)
        elif command == "A":
            self.y = max(0, self.y - n)
        elif command == "B":
            self.y = min(HEIGHT - 1, self.y + n)
        elif command == "C":
            self.x = min(WIDTH - 1, self.x + n)
        elif command == "D":
            self.x = max(0, self.x - n)
        elif command == "J" and first in (2, 3):
            self.rows = [[" "] * WIDTH for _ in range(HEIGHT)]
        elif command == "K":
            start, end = (
                (0, WIDTH) if first == 2
                else (0, self.x + 1) if first == 1
                else (self.x, WIDTH)
            )
            self.rows[self.y][start:end] = [" "] * (end - start)

    def find(self, value):
        for y, row in enumerate(self.rows):
            x = "".join(row).find(value)
            if x >= 0:
                return x, y
        return None

    def dump(self):
        return "\n".join("".join(row).rstrip() for row in self.rows)


def main():
    executable = shutil.which("opencode")
    if not executable:
        raise RuntimeError("opencode is not on PATH")
    version = subprocess.run(
        [executable, "--version"],
        capture_output=True, text=True, timeout=10, check=True,
    ).stdout.strip()
    print(f"Host: {version}", flush=True)

    with tempfile.TemporaryDirectory(prefix="skills-dock-host-") as temp:
        base = Path(temp)
        packed = subprocess.run(
            ["npm", "pack", "--json", "--pack-destination", str(base)],
            cwd=ROOT, capture_output=True, text=True, timeout=120, check=True,
        )
        archive = base / json.loads(packed.stdout)[0]["filename"]
        subprocess.run(["tar", "-xzf", str(archive)], cwd=base, check=True)
        package = base / "package"
        for name in ("home", "config", "xdg-config", "data", "cache", "state"):
            (base / name).mkdir()
        project = base / "project"
        fixture = project / ".opencode/skills/dock-fixture"
        fixture.mkdir(parents=True)
        (fixture / "SKILL.md").write_text(
            "---\nname: dock-fixture\n"
            "description: Isolated fixture for Skills Dock TUI integration.\n"
            "---\nFixture content.\n"
        )
        (base / "config/cli.json").write_text(
            json.dumps({"plugins": [str(package)], "highlights": False})
        )
        env = {
            "PATH": os.environ.get("PATH", ""),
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
            [
                executable, "--standalone", "api", "session.create", "--data",
                json.dumps({"location": {"directory": str(project)}}),
            ],
            cwd=project, env=env, capture_output=True, text=True, timeout=30, check=True,
        )
        response = json.loads(created.stdout).get("data", {})
        if "id" not in response:
            raise RuntimeError(f"Unexpected session.create response: {response}")
        session_id = response["id"]
        master, slave = pty.openpty()
        fcntl.ioctl(
            slave, termios.TIOCSWINSZ, struct.pack("HHHH", HEIGHT, WIDTH, 0, 0)
        )
        process = subprocess.Popen(
            [executable, "--standalone", "--session", session_id, str(project)],
            cwd=project, env=env, stdin=slave, stdout=slave, stderr=slave,
            start_new_session=True,
        )
        os.close(slave)
        screen = Screen()

        def read_frame(timeout):
            ready, _, _ = select.select([master], [], [], timeout)
            if not ready:
                return False
            data = os.read(master, 65536)
            if not data:
                raise RuntimeError("OpenCode closed the terminal")
            screen.feed(data)
            return True

        def wait_until(description, predicate, timeout=30):
            deadline = time.monotonic() + timeout
            while time.monotonic() < deadline:
                result = predicate()
                if result:
                    return result
                if process.poll() is not None:
                    raise RuntimeError(
                        f"OpenCode exited with status {process.returncode} before {description}"
                    )
                timeout = max(0, min(0.25, deadline - time.monotonic()))
                read_frame(timeout)
            raise RuntimeError(f"Timed out waiting for {description}")

        def wait_for(text, below=None):
            def found():
                position = screen.find(text)
                anchor = screen.find(below) if below else None
                if position and (not below or (anchor and position[1] > anchor[1])):
                    return position
                return None

            return wait_until(repr(text), found)

        def click(text, below=None):
            wait_for(text, below=below)
            # Layout changes can redraw the sidebar in several writes. Drain
            # those writes before taking coordinates for the next click.
            deadline = time.monotonic() + 0.5
            while time.monotonic() < deadline and read_frame(0.05):
                pass
            x, y = wait_for(text, below=below)
            os.write(
                master,
                f"\x1b[<0;{x + 1};{y + 1}M\x1b[<0;{x + 1};{y + 1}m".encode(),
            )

        try:
            wait_for("Skills")
            wait_for("dock-fixture")
            print("PASS: fixture skill appears in the sidebar", flush=True)
            click("Inactive ▾")
            wait_for("Inactive ▸")
            wait_until(
                "fixture to disappear", lambda: screen.find("dock-fixture") is None
            )
            click("Inactive ▸")
            wait_for("dock-fixture")
            print("PASS: inactive skill hides and reappears", flush=True)
            click("Scope")
            wait_for("[Scope]")
            wait_for("Local")
            print("PASS: scope grouping shows the local group", flush=True)
            click("dock-fixture", below="Local")
            wait_for("View details")
            os.write(master, b"\x1b[B\x1b[B\r")
            wait_for("Isolated fixture for Skills Dock TUI integration.")
            print("PASS: fixture details dialog shows its description", flush=True)
        except Exception:
            print("Final terminal screen:\n" + screen.dump(), file=sys.stderr)
            raise
        finally:
            try:
                os.killpg(process.pid, signal.SIGTERM)
            except ProcessLookupError:
                pass
            if process.poll() is None:
                try:
                    process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    try:
                        os.killpg(process.pid, signal.SIGKILL)
                    except ProcessLookupError:
                        pass
                    process.wait()
            os.close(master)


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(f"Host check failed: {error}", file=sys.stderr)
        if isinstance(error, subprocess.CalledProcessError):
            if error.stdout:
                print(error.stdout, file=sys.stderr)
            if error.stderr:
                print(error.stderr, file=sys.stderr)
        sys.exit(1)

import atexit
import contextlib
import ctypes
import mmap
import os
import re
import resource
import select
import struct
import sys
from pathlib import Path

HERE = Path(__file__).parent
MOST_MEMORY = mmap.mmap(-1, 8)  # in KB. watch_memory writes it from another process
# What the programs that open files may read: programs, their settings, and fonts. Nothing that belongs to a visitor.
READABLE = ["/usr", "/lib", "/lib64", "/bin", "/etc/fonts", "/etc/libreoffice", "/etc/ld.so.cache", "/var/cache/fontconfig", "/var/spool/libreoffice", sys.prefix, sys.base_prefix, HERE]


def restrict(memory_mb, seconds, output_mb, folder, sockets=None):
    """Limits this process, and every program it starts, before it opens a visitor's file. A hostile file can then
    stop only its own work, and read only its own folder.

    LibreOffice can't start without a socket in /tmp. `sockets` names a folder where one may be made and removed."""
    for limit, most in {
        resource.RLIMIT_AS: memory_mb * 1024**2,
        resource.RLIMIT_CPU: seconds,
        resource.RLIMIT_FSIZE: output_mb * 1024**2,
        resource.RLIMIT_NOFILE: 256,
        resource.RLIMIT_CORE: 0,  # a crash dump would hold the document
    }.items():
        resource.setrlimit(limit, (most, most))
    try:
        os.unshare(os.CLONE_NEWUSER | os.CLONE_NEWNET)  # no network, not even to this machine
    except (OSError, AttributeError):
        pass  # many hosts forbid this. Give the container no way out instead: see backend/README.md
    if fence_version():
        fence(folder, sockets)


def fence_version():
    """Which version of Landlock, Linux's file fence, this machine has. 0 for none."""
    return max(0, ctypes.CDLL(None).syscall(444, None, 0, 1)) if sys.platform == "linux" else 0


def fence(folder, sockets=None):
    """After this, files outside READABLE and `folder` can't be opened, by this process or any it starts."""
    libc, version = ctypes.CDLL(None, use_errno=True), fence_version()

    def call(number, *arguments):
        answer = libc.syscall(number, *arguments)
        if answer < 0:
            raise OSError(ctypes.get_errno(), "The file fence couldn't be set up")
        return answer

    execute, write, read, list_folder, remove, make_socket, truncate = (1 << bit for bit in (0, 1, 2, 3, 5, 9, 14))
    everything = (1 << 13) - 1 | (version >= 2) << 13 | (version >= 3) * truncate
    network = 0b11 if version >= 4 else 0  # no TCP either, for hosts that forbid the network step above
    outsiders = 0b11 if version >= 6 else 0  # no signals or hidden sockets to other programs
    wanted = struct.pack("QQQ", everything, network, outsiders)[: 24 if version >= 6 else 16 if version >= 4 else 8]
    rules = call(444, wanted, len(wanted), 0)
    allowed = {path: execute | read | list_folder for path in READABLE} | {"/dev/null": read | write, "/dev/urandom": read, folder: everything}
    if sockets:
        allowed[sockets] = make_socket | remove
    for path, rights in allowed.items():
        if not os.path.exists(path):
            continue
        if not os.path.isdir(path):
            rights &= execute | read | write
        place = os.open(path, os.O_PATH)
        call(445, rules, 1, struct.pack("=Qi", rights, place), 0)
        os.close(place)
    libc.prctl(38, 1, 0, 0, 0)  # no new privileges, which the fence requires
    call(446, rules, 0)
    os.close(rules)


def watch_memory():
    """Starts a process that notes the most memory any program we start has taken. Call it before `restrict`: the fence
    hides that from this process, and from whatever a hostile file could do to it."""
    parent, (ended, running) = os.getpid(), os.pipe()
    if watcher := os.fork():
        atexit.register(lambda: (os.close(running), os.waitpid(watcher, 0)))
        return
    try:
        os.close(running)
        os.close(1)  # jobs.py reads this until everyone has closed it
        most = 0
        while not select.select([ended], [], [], 0.05)[0]:  # it closes when the parent ends, however that happens
            for program in Path(f"/proc/{parent}/task/{parent}/children").read_text().split():
                with contextlib.suppress(OSError):  # it has just ended
                    taken = re.search(r"VmPeak:\s+(\d+)", Path(f"/proc/{program}/status").read_text())
                    most = max(most, int(taken[1]) if taken and int(program) != os.getpid() else 0)
            MOST_MEMORY[:] = most.to_bytes(8, "little")
    finally:
        os._exit(0)


def ran_short():
    """Whether a program we started came close to the memory limit. Only known after `watch_memory`."""
    return int.from_bytes(MOST_MEMORY[:], "little") * 1024 > 0.9 * resource.getrlimit(resource.RLIMIT_AS)[0]

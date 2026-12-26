import os
import resource


def restrict(memory_mb, seconds, output_mb):
    """Limits this process before it opens a visitor's file. A hostile file can then stop only its own work."""
    for limit, most in {
        resource.RLIMIT_AS: memory_mb * 1024**2,
        resource.RLIMIT_CPU: seconds,
        resource.RLIMIT_FSIZE: output_mb * 1024**2,
        resource.RLIMIT_NOFILE: 64,
        resource.RLIMIT_CORE: 0,  # a crash dump would hold the document
    }.items():
        resource.setrlimit(limit, (most, most))
    try:
        os.unshare(os.CLONE_NEWUSER | os.CLONE_NEWNET)  # no network, not even to this machine
    except OSError:
        pass  # many hosts forbid this. Give the container no way out instead: see backend/README.md

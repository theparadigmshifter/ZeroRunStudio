"""Deprecated stub — superseded in Sprint 05 by `scripts/tune-winners.ts`.

Run `npm run tune` or `node scripts/tune-winners.ts [--dry-run] [--min-views=50]`.
"""

import subprocess
import sys


def main() -> int:
    print(
        "[deprecated] scripts/tune_winners.py has been replaced by scripts/tune-winners.ts; forwarding...",
        file=sys.stderr,
    )
    proc = subprocess.run(["node", "scripts/tune-winners.ts", *sys.argv[1:]], check=False)
    return proc.returncode


if __name__ == "__main__":
    raise SystemExit(main())

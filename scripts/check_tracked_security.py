"""Check tracked paths and common credential formats without printing matched content."""
import argparse
from collections import Counter
from pathlib import PurePosixPath
import subprocess


PRIVATE_SUFFIXES = {
    ".pem", ".key", ".p12", ".pfx", ".sqlite", ".sqlite3", ".sqlite-wal", ".sqlite-shm", ".db", ".bson", ".wt", ".dump", ".archive",
    ".mp4", ".mov", ".webm",
}
PRIVATE_PREFIXES = ("Signs/", "avatar-authoring/drafts/", ".aws/", ".ssh/", "backups/", "data/db/", ".playwright-mcp/")
CREDENTIAL_FORMATS = (
    r"-----BEGIN ([A-Z0-9]+ )*PRIVATE KEY-----",
    r"(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|(AKIA|ASIA)[A-Z0-9]{16})",
    r"(gsk_[A-Za-z0-9]{24,}|sk-(proj-|svcacct-)?[A-Za-z0-9_-]{24,})",
    r"mongodb(\+srv)?://[^[:space:]@:/]+:[^[:space:]@/]+@",
    r"^[[:space:]]*(SSP|VITE)_[A-Z0-9_]*(KEYS?|SECRET|PASSWORD|TOKEN)[[:space:]]*=[[:space:]]*[^#[:space:]]",
    r'^[[:space:]]*(//[^[:space:]]+:)?_authToken[[:space:]]*=[[:space:]]*[^$#[:space:]]',
)


def git(*args, matches_optional=False):
    result = subprocess.run(["git", *args], capture_output=True, check=False)
    if result.returncode == 0 or matches_optional and result.returncode == 1:
        return result.stdout
    raise RuntimeError("Git could not enumerate or scan tracked files.")


def tracked_paths(data):
    return {path.decode("utf-8", errors="surrogateescape") for path in data.split(b"\0") if path}


def private_path(path):
    basename = PurePosixPath(path).name
    dotenv = (basename == ".env" or basename.startswith(".env.")) and path != ".env.example"
    credential_file = basename == "credentials.json" or (
        basename.startswith(("client_secret_", "service-account")) and basename.endswith(".json"))
    private_file = PurePosixPath(path).suffix.lower() in PRIVATE_SUFFIXES or path.lower().endswith(".bson.gz")
    return dotenv or credential_file or private_file or path.startswith(PRIVATE_PREFIXES)


def findings(staged):
    paths = tracked_paths(git("ls-files", "-z"))
    if not staged:
        paths -= tracked_paths(git("ls-files", "--deleted", "-z"))
    counts = Counter()
    counts["restricted paths"] = sum(map(private_path, paths))
    scope = ("--cached",) if staged else ()
    args = [part for pattern in CREDENTIAL_FORMATS for part in ("-e", pattern)]
    counts["credential matches"] = len(tracked_paths(git(
        "grep", *scope, "-I", "-l", "-z", "-E", *args, "--", matches_optional=True
    )))
    return counts


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--staged", action="store_true", help="Scan the Git index instead of working-tree content.")
    args = parser.parse_args()
    try:
        counts = findings(args.staged)
    except (OSError, RuntimeError):
        parser.exit(2, "Unable to run tracked-file security scan.\n")
    print("Tracked-file scan", " | ".join(f"{kind}={count}" for kind, count in counts.items()))
    return int(any(counts.values()))


if __name__ == "__main__":
    raise SystemExit(main())

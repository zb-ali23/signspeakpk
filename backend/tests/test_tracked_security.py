from pathlib import Path
import shutil
import subprocess
import sys

import pytest


pytestmark = pytest.mark.skipif(shutil.which("git") is None, reason="Requires Git.")
SCANNER = Path(__file__).resolve().parents[2] / "scripts" / "check_tracked_security.py"


def test_tracked_file_scan_reports_counts_without_printing_values(tmp_path):
    subprocess.run(["git", "init", "--quiet"], cwd=tmp_path, check=True, capture_output=True)
    template = tmp_path / ".env.example"
    template.write_text("SSP_GROQ_API_KEY=\n", encoding="utf-8")
    subprocess.run(["git", "add", ".env.example"], cwd=tmp_path, check=True, capture_output=True)

    def scan():
        return subprocess.run([sys.executable, str(SCANNER), "--staged"], cwd=tmp_path, capture_output=True, text=True)

    assert scan().returncode == 0
    marker = "fixture-sensitive-value"
    (tmp_path / ".env.production").write_text(f"SSP_GROQ_API_KEY={marker}\n", encoding="utf-8")
    subprocess.run(["git", "add", "-f", ".env.production"], cwd=tmp_path, check=True, capture_output=True)
    result = scan()
    assert result.returncode == 1
    assert "restricted paths=1 | credential matches=1" in result.stdout
    assert marker not in result.stdout + result.stderr

"""Run the legacy regression suite in a disposable copy of the site."""
from pathlib import Path
import argparse, concurrent.futures, json, shutil, subprocess, sys, tempfile

ROOT = Path(__file__).resolve().parents[1]
def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--browser", action="store_true", help="Also run historical Playwright tests; requires a local browser.")
    p.add_argument("--report", type=Path, default=ROOT / "reports" / "test-results.json")
    args = p.parse_args()
    with tempfile.TemporaryDirectory(prefix="mathboard-audit-") as tmp:
        root = Path(tmp) / "site"
        shutil.copytree(ROOT / "public", root)
        for path in (ROOT / "tests").glob("test*"):
            if path.is_file() and path.suffix in (".js", ".mjs", ".py"):
                shutil.copy2(path, root / path.name)
        shutil.copytree(ROOT / "room-worker", root / "room-worker", ignore=shutil.ignore_patterns(".wrangler", "node_modules", ".dev.vars", ".env*"))
        files = sorted(root.glob("test*.js")) + sorted(root.glob("test*.mjs")) + sorted((root / "room-worker").glob("test*.mjs")) + sorted(root.glob("test-release*.py")) + sorted(root.glob("test-chains*.py")) + sorted(root.glob("test-dependencies*.py"))
        if args.browser:
            files += sorted(set(root.glob("test*.py")) - set(files))
        if not files:
            raise SystemExit("No tests found")
        def run(path):
            try:
                r = subprocess.run([sys.executable if path.suffix == ".py" else "node", str(path)], capture_output=True, text=True, timeout=90 if args.browser else 25, cwd=path.parent)
                return {"file": str(path.relative_to(root)), "code": r.returncode, "output": (r.stdout + r.stderr)[-2000:]}
            except Exception as e:
                return {"file": str(path.relative_to(root)), "code": -1, "output": str(e)}
        with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
            results = list(pool.map(run, files))
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding="utf-8")
    print("total", len(results), "pass", sum(r["code"] == 0 for r in results))
    for r in results:
        if r["code"] != 0:
            print(r["file"], r["output"][-500:])
    return int(any(r["code"] != 0 for r in results))

if __name__ == "__main__":
    sys.exit(main())

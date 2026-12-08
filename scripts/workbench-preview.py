"""Serve the built NovaKit UI and local workbench API on one loopback origin."""
import argparse
from pathlib import Path
import sys

from fastapi.staticfiles import StaticFiles
import uvicorn

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from backend.workbench import make_app


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8791)
    parser.add_argument("--db", type=Path, default=Path.home() / ".novakit" / "workbench.sqlite3")
    args = parser.parse_args()
    if not 1 <= args.port <= 65535:
        parser.error("--port must be between 1 and 65535")
    dist = ROOT / "dist"
    if not (dist / "workbench" / "index.html").is_file():
        parser.error("dist/workbench/index.html missing; build with npm run build")
    app = make_app(args.db)
    app.mount("/", StaticFiles(directory=dist, html=True), name="novakit-ui")
    print(f"NovaKit Workbench: http://127.0.0.1:{args.port}/workbench/", flush=True)
    uvicorn.run(app, host="127.0.0.1", port=args.port)


if __name__ == "__main__":
    main()

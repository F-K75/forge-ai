"""Export the built-in skill catalogue (backend/skills/*/SKILL.md) for demo mode.

The frontend's demo Skills page has no backend, so it reads a JSON copy of the
catalogue: every manifest field plus a short instructions excerpt and the
SHA-256 of the source file. frontend/src/lib/demo/skillCatalog.drift.test.ts
fails when a SKILL.md is added, removed or edited without re-running this.

    python backend/scripts/export_skill_catalog.py           # write the copy
    python backend/scripts/export_skill_catalog.py --check   # exit 1 on drift
"""

from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))

from core.skill_engine import parse_skill_markdown  # noqa: E402

SKILLS_DIR = ROOT / "backend" / "skills"
OUTPUT = ROOT / "frontend" / "src" / "lib" / "demo" / "skillCatalog.json"
EXCERPT_CHARS = 900
EXCERPT_NOTE = "_Excerpt. The full playbook ships with the skill engine._"


def excerpt(body: str, limit: int = EXCERPT_CHARS) -> str:
    """Leading lines of the instructions, cut at a line boundary."""
    body = body.strip()
    if len(body) <= limit:
        return body
    out: list[str] = []
    size = 0
    for line in body.split("\n"):
        if out and size + len(line) + 1 > limit:
            break
        out.append(line)
        size += len(line) + 1
    return "\n".join(out).rstrip() + "\n\n" + EXCERPT_NOTE


def build() -> str:
    skills = []
    for path in sorted(SKILLS_DIR.glob("*/SKILL.md")):
        raw = path.read_bytes()
        rel = path.relative_to(ROOT).as_posix()
        manifest = parse_skill_markdown(
            raw.decode("utf-8"), fallback_name=path.parent.name, source_path=rel, strict=True, origin="builtin"
        )
        entry = manifest.to_dict()
        entry["instructions"] = excerpt(manifest.instructions)
        entry["source_sha256"] = hashlib.sha256(raw).hexdigest()
        skills.append(entry)
    # One skill per line keeps diffs readable without bloating the file.
    rows = ",\n".join("  " + json.dumps(s, ensure_ascii=False) for s in skills)
    return '{\n "generated_by": "backend/scripts/export_skill_catalog.py",\n "skills": [\n' + rows + "\n ]\n}\n"


def main(argv: list[str]) -> int:
    content = build()
    current = OUTPUT.read_text("utf-8") if OUTPUT.exists() else None
    if current == content:
        return 0
    if "--check" in argv:
        print(f"{OUTPUT.relative_to(ROOT)} is stale: run backend/scripts/export_skill_catalog.py")
        return 1
    OUTPUT.write_text(content, "utf-8")
    print(f"wrote {OUTPUT.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))

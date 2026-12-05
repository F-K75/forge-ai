import { describe, it, expect } from "vitest"
import { createHash } from "node:crypto"
import { readdirSync, readFileSync, existsSync } from "node:fs"
import { resolve } from "node:path"
import { EXPORTED_SKILLS } from "./skillCatalog"

// Tests run from frontend/, so the repo root is one level up.
const SKILLS_DIR = resolve(process.cwd(), "..", "backend", "skills")
const FIX = "re-run `python backend/scripts/export_skill_catalog.py`"

const onDisk = readdirSync(SKILLS_DIR)
  .filter((dir) => existsSync(resolve(SKILLS_DIR, dir, "SKILL.md")))
  .sort()

describe("demo skill catalogue copy", () => {
  it(`lists exactly the skills in backend/skills (${FIX} if this fails)`, () => {
    expect(EXPORTED_SKILLS.map((s) => s.source_path).sort()).toEqual(onDisk.map((d) => `backend/skills/${d}/SKILL.md`))
  })

  it.each(EXPORTED_SKILLS.map((s) => [s.name, s] as const))(`%s matches its SKILL.md (${FIX} if this fails)`, (_n, s) => {
    const raw = readFileSync(resolve(process.cwd(), "..", s.source_path!))
    expect(createHash("sha256").update(raw).digest("hex")).toBe(s.source_sha256)
    // Spot-check the parsed frontmatter against the source too.
    const text = raw.toString("utf8")
    expect(text).toMatch(new RegExp(`^name:\\s*${s.name}\\s*$`, "m"))
    expect(text).toMatch(new RegExp(`^domain:\\s*${s.domain}\\s*$`, "m"))
  })
})

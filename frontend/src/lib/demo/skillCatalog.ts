// The demo catalogue is the real built-in catalogue: skillCatalog.json is
// written by backend/scripts/export_skill_catalog.py from backend/skills/*/SKILL.md
// (skillCatalog.drift.test.ts fails when it is stale). Mirrors
// GET /v1/projects/{id}/skills/{name}, with the instructions cut to an excerpt.
import type { SkillManifest } from "../kernelApi"
import catalog from "./skillCatalog.json"

export interface SkillManifestWithInstructions extends SkillManifest {
  instructions: string
}

interface ExportedSkill extends SkillManifestWithInstructions {
  source_sha256: string
}

export const EXPORTED_SKILLS: ExportedSkill[] = catalog.skills

export const DEMO_SKILL_CATALOG: SkillManifestWithInstructions[] = EXPORTED_SKILLS.map(
  ({ source_sha256: _sha, ...skill }) => skill
)

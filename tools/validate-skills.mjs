#!/usr/bin/env node
// EXSALA HERMES MOD · powered by Gienetic
// validate-skills.mjs — frontmatter compliance gate for a SKILL.md repo
// Usage:  node validate-skills.mjs [rootDir]     (default ".")
// Env:    STRICT=1  → warnings also fail (exit 1)
// Exit:   0 = clean (or warnings when not STRICT), 1 = errors / STRICT warnings
// Checks: fences at byte 0, required name+description, name format (lowercase-hyphenated),
//         name == directory, description length/style, cross-repo name uniqueness, CRLF.
// Dependency-free; Node >= 18.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, basename, relative } from "node:path";

const root = process.argv[2] || ".";
const STRICT = process.env.STRICT === "1";
const NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function findSkillFiles(dir) {
  const out = [];
  for (const e of readdirSync(dir)) {
    if (e === ".git" || e === "node_modules") continue;
    const p = join(dir, e);
    const st = statSync(p);
    if (st.isDirectory()) out.push(...findSkillFiles(p));
    else if (e === "SKILL.md") out.push(p);
  }
  return out;
}

// Frontmatter must start at byte 0: "---\n" ... closing "---\n".
function parseFrontmatter(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!m) return { ok: false, reason: "no '---' frontmatter fences at byte 0" };
  const fm = {};
  let key = null;
  for (const line of m[1].split(/\r?\n/)) {
    if (/^\s*$/.test(line)) continue;
    const kv = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (kv) {
      key = kv[1];
      fm[key] = kv[2];
    } else if (/^\s/.test(line) && key) {
      fm[key] += " " + line.trim(); // naive continuation
    } else {
      return { ok: false, reason: `unparseable frontmatter line: "${line.slice(0, 60)}"` };
    }
  }
  return { ok: true, fm };
}

const errors = [];
const warns = [];
const names = new Map();

const files = findSkillFiles(root);
if (!files.length) errors.push(`no SKILL.md files found under ${root}`);

for (const f of files) {
  const rel = relative(root, f) || "SKILL.md";
  const dirName = basename(f.slice(0, -"SKILL.md".length)); // "" for a root-level SKILL.md
  const text = readFileSync(f, "utf8");

  const { ok, reason, fm } = parseFrontmatter(text);
  if (!ok) {
    errors.push(`${rel}: ${reason} (required by the Agent Skills / Claude Code spec)`);
    continue;
  }

  const name = fm.name ?? "";
  const description = fm.description ?? "";

  if (!name) errors.push(`${rel}: frontmatter missing 'name' (required)`);
  else {
    if (!NAME_RE.test(name)) errors.push(`${rel}: name '${name}' must be lowercase-hyphenated (a-z0-9, single hyphens)`);
    if (dirName && name !== dirName) warns.push(`${rel}: name '${name}' != directory '${dirName}' (official guidance: keep them equal so /command works)`);
    names.set(name.toLowerCase(), [...(names.get(name.toLowerCase()) || []), rel]);
  }

  if (!description) errors.push(`${rel}: frontmatter missing 'description' (required)`);
  else {
    if (description.length > 1024) warns.push(`${rel}: description is ${description.length} chars (>1024; it is injected into model context)`);
    if (/^use this skill/i.test(description)) warns.push(`${rel}: second-person description ("Use this skill…") — official style is third-person trigger phrases ("This skill should be used when…")`);
  }

  if (/\r\n/.test(text)) warns.push(`${rel}: CRLF line endings — normalize to LF in git`);
}

for (const [n, list] of names) {
  if (list.length > 1) errors.push(`duplicate skill name '${n}' in: ${list.join(", ")} — one silently shadows the other`);
}

for (const w of warns) console.warn(`WARN   ${w}`);
for (const e of errors) console.error(`ERROR  ${e}`);

if (errors.length) {
  console.log(`FAIL: ${errors.length} error(s), ${warns.length} warning(s)`);
  process.exit(1);
}
if (STRICT && warns.length) {
  console.log(`FAIL (STRICT): 0 errors, ${warns.length} warning(s)`);
  process.exit(1);
}
console.log(`PASS: ${files.length} SKILL.md file(s), ${warns.length} warning(s)`);
process.exit(0);

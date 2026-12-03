// Prints the CHANGELOG section for a tag (v0.3.0 → "## [0.3.0] – …") so releases use curated notes.
// Usage: node scripts/release-notes.ts v0.3.0 > release-notes.md

import { readFileSync } from "node:fs";

const tag = process.argv[2] ?? "";
const version = tag.replace(/^v/, "");
const changelog = readFileSync("CHANGELOG.md", "utf8");
const start = changelog.indexOf(`## [${version}]`);
if (!tag || start < 0) {
  console.log(`## ${tag || "Release"}\n\nSee [CHANGELOG.md](CHANGELOG.md).`);
  process.exit(0);
}
const next = changelog.indexOf("\n## [", start + 3);
const section = changelog.slice(start, next < 0 ? undefined : next).trim();
console.log(section);

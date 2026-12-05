// Prints the CHANGELOG section for a tag (v0.3.0 → "## [0.3.0] – …") so releases use curated notes.
// Usage: node scripts/release-notes.ts v0.3.0 > release-notes.md

import { readFileSync } from "node:fs";

const tag = process.argv[2] ?? "";
const version = tag.replace(/^v/, "");
const changelog = readFileSync("CHANGELOG.md", "utf8");
const start = changelog.indexOf(`## [${version}]`);
const next = start < 0 ? -1 : changelog.indexOf("\n## [", start + 3);
const section = start < 0 ? "See [CHANGELOG.md](CHANGELOG.md)." : changelog.slice(start, next < 0 ? undefined : next).trim();
const header = `## opencode-pixel-office ${version || tag || "release"}

Fork of [gingerthighs/opencode-pixel-office](https://github.com/gingerthighs/opencode-pixel-office), focused on
opencode **2.4.x**. Assets: \`pixel-office.js\` and its SHA-256 checksum.

`;
const footer = `

## Install

Copy \`pixel-office.js\` to \`~/.config/opencode/plugins/\` (Windows: \`%USERPROFILE%\\.config\\opencode\\plugins\\\`)
or clone the repo and run \`./install.sh\`.

Verify the download first:

\`\`\`bash
sha256sum -c pixel-office.js.sha256
\`\`\`
`;
console.log(header + section + footer);

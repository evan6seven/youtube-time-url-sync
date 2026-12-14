#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const defaultScriptPath = path.resolve(
  __dirname,
  "..",
  "userscript",
  "video-time-url-sync.user.js"
);

const args = process.argv.slice(2);
let dryRun = false;
let explicitVersion = null;
let targetPath = defaultScriptPath;

for (let i = 0; i < args.length; i += 1) {
  const arg = args[i];
  if (arg === "--dry-run" || arg === "-n") {
    dryRun = true;
  } else if (arg === "--file" || arg === "-f") {
    const next = args[i + 1];
    if (!next) {
      console.error("Missing path after --file");
      process.exit(1);
    }
    targetPath = path.resolve(next);
    i += 1;
  } else if (arg === "--help" || arg === "-h") {
    console.log(
      [
        "Usage: bump-version.mjs [version] [--dry-run] [--file <path>]",
        "",
        "Increments the single-integer @version in userscript/video-time-url-sync.user.js by 1,",
        "or sets it to an explicit positive integer if provided.",
      ].join("\n")
    );
    process.exit(0);
  } else if (/^\d+$/.test(arg) && explicitVersion === null) {
    explicitVersion = Number.parseInt(arg, 10);
  } else {
    console.error(`Unexpected argument: ${arg}`);
    process.exit(1);
  }
}

const source = fs.readFileSync(targetPath, "utf8");
const metadataMatch = source.match(/(\/\/\s*==UserScript==[\s\S]*?\/\/\s*==\/UserScript==)/);

if (!metadataMatch) {
  console.error(`Could not find ==UserScript== metadata block in ${targetPath}`);
  process.exit(1);
}

const metadataBlock = metadataMatch[1];
const versionLineRegex = /^(\/\/\s*@version\s+)(\S+)([ \t]*)$/m;
const versionMatch = metadataBlock.match(versionLineRegex);

if (!versionMatch) {
  console.error(`Could not find @version header in ${targetPath}`);
  process.exit(1);
}

const [, prefix, currentRaw, trailing] = versionMatch;

if (!/^\d+$/.test(currentRaw)) {
  console.error(
    `Expected single-integer @version, found "${currentRaw}" in ${targetPath}`
  );
  process.exit(1);
}

const currentVersion = Number.parseInt(currentRaw, 10);
const nextVersion = explicitVersion !== null ? explicitVersion : currentVersion + 1;

if (!Number.isSafeInteger(nextVersion) || nextVersion < 1) {
  console.error(`Invalid target version: ${nextVersion}`);
  process.exit(1);
}

const updatedMetadataBlock = metadataBlock.replace(
  versionLineRegex,
  `${prefix}${nextVersion}${trailing}`
);
const updatedSource = source.replace(metadataBlock, updatedMetadataBlock);

if (dryRun) {
  console.log(`[dry-run] Would bump version: ${currentVersion} -> ${nextVersion}`);
  process.exit(0);
}

fs.writeFileSync(targetPath, updatedSource, "utf8");
console.log(`Bumped version: ${currentVersion} -> ${nextVersion}`);

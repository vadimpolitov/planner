// Run from the repository root with: node seeds/generate-local.cjs
const fs = require("node:fs");
const path = require("node:path");

const seed = JSON.parse(fs.readFileSync(path.join(__dirname, "exercises.json"), "utf8"));
const generated = "// Generated from exercises.json for file:// installs. Regenerate when the JSON changes.\n"
  + "globalThis.ritmLocalExerciseSeed = " + JSON.stringify(seed) + ";\n";
const output = path.join(__dirname, "exercises.local.js");

if (process.argv.includes("--check")) {
  if (!fs.existsSync(output) || fs.readFileSync(output, "utf8").replace(/\r\n/g, "\n") !== generated) {
    throw new Error("Run node seeds/generate-local.cjs to refresh the bundled exercise catalog.");
  }
} else {
  fs.writeFileSync(output, generated);
}

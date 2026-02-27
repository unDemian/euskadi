#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

function usage() {
  console.log("Usage: node scripts/startup-profile-report.mjs <path-to-profiling.json>");
}

const inputPath = process.argv[2];
if (!inputPath) {
  usage();
  process.exit(1);
}

const profilePath = path.resolve(process.cwd(), inputPath);
if (!fs.existsSync(profilePath)) {
  console.error(`Profiling file not found: ${profilePath}`);
  process.exit(1);
}

const raw = fs.readFileSync(profilePath, "utf8");
const store = JSON.parse(raw);
if (!store || !Array.isArray(store.runs) || store.runs.length === 0) {
  console.error(`No runs found in: ${profilePath}`);
  process.exit(1);
}

const latest = store.runs[store.runs.length - 1];
const stages = Array.isArray(latest.stages) ? latest.stages : [];

function elapsed(name) {
  const stage = stages.find((entry) => entry.name === name);
  return stage && typeof stage.elapsedMs === "number" ? stage.elapsedMs : null;
}

function fmtMs(value) {
  return value === null ? "n/a" : `${value.toFixed(2)} ms`;
}

const entryMs = elapsed("process.entry");
const appReadyMs = elapsed("app.ready");
const windowCreatedMs = elapsed("main-window.created");
const windowReadyMs = elapsed("main-window.ready-to-show");
const rendererReadyMs = elapsed("renderer.did-finish-load");
const backendReadyMs = elapsed("backend.ready");

console.log(`Profiling file: ${profilePath}`);
console.log(`Run ID: ${latest.id}`);
console.log(`Status: ${latest.status}`);
console.log(`Started: ${latest.startedAt}`);
console.log(`Total: ${fmtMs(typeof latest.totalMs === "number" ? latest.totalMs : null)}`);
console.log("");
console.log("Milestones:");
console.log(`- process.entry: ${fmtMs(entryMs)}`);
console.log(`- app.ready: ${fmtMs(appReadyMs)}`);
console.log(`- main-window.created: ${fmtMs(windowCreatedMs)}`);
console.log(`- main-window.ready-to-show: ${fmtMs(windowReadyMs)}`);
console.log(`- renderer.did-finish-load: ${fmtMs(rendererReadyMs)}`);
console.log(`- backend.ready: ${fmtMs(backendReadyMs)}`);
console.log("");

const sorted = [...stages]
  .filter((stage) => typeof stage.deltaMs === "number")
  .sort((a, b) => b.deltaMs - a.deltaMs)
  .slice(0, 10);

console.log("Top stage deltas:");
for (const stage of sorted) {
  console.log(`- ${stage.name}: ${stage.deltaMs.toFixed(2)} ms (elapsed: ${stage.elapsedMs.toFixed(2)} ms)`);
}

import { readFile, writeFile } from "node:fs/promises";

const registryUrl = new URL("../avatar-authoring/registry.json", import.meta.url);
const drafts = new URL("./drafts/", registryUrl);
const readJson = async (url) => JSON.parse(await readFile(url, "utf8"));
const { candidates } = await readJson(registryUrl);
const steps = [];
for (const candidate of candidates) {
  if (!candidate.permission?.derivationRecord) throw new Error("Missing private derivation permission.");
  const clip = candidate.plannedClip;
  const url = new URL(clip, drafts);
  const { duration } = await readJson(url);
  const report = candidate.id === "hello" ? null : await readJson(new URL(clip.replace(/\.json$/, ".review.json"), drafts));
  if (report && (report.id !== candidate.id || report.reference !== candidate.referenceFile ||
      report.duration !== duration || report.clip !== clip)) {
    throw new Error("Draft and review report disagree for " + candidate.id);
  }
  steps.push({
    id: candidate.id, label: candidate.label, reference: candidate.referenceFile, clip,
    start: report?.start ?? candidate.excerpt.start, duration,
    flags: { ...report?.flags, ...candidate.draftFlags },
  });
}
await writeFile(new URL("demo-review.json", drafts), JSON.stringify({ steps }, null, 2) + "\n");
console.log("Prepared private conversation with " + steps.length + " review steps.");

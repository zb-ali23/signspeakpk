const MAX_DRAFT_BYTES = 8 * 1024 * 1024;

export async function readReviewJson(file) {
  if (!file || !file.name.toLowerCase().endsWith(".json") || !file.size || file.size > MAX_DRAFT_BYTES) {
    throw new Error("Invalid review file.");
  }
  return JSON.parse(await file.text());
}

export async function checkDraftFiles(files) {
  const candidates = [...new Map(files.map(file => [file.name, file])).values()];
  const accepted = [];
  const rejected = [];
  for (const file of candidates) {
    try {
      const draft = await readReviewJson(file);
      const channels = [draft?.rotations ?? {}, draft?.face ?? {}];
      if (!/^[a-z0-9-]+\.json$/.test(file.name) || typeof draft?.rigVersion !== "string" ||
        !Number.isFinite(draft.duration) || draft.duration < 0.1 || draft.duration > 15 ||
        channels.some(channel => typeof channel !== "object" || Array.isArray(channel)) ||
        channels.every(channel => !Object.keys(channel).length)) {
        throw new Error("Invalid draft clip.");
      }
      accepted.push(file);
    } catch {
      rejected.push(file.name);
    }
  }
  return { accepted, rejected };
}

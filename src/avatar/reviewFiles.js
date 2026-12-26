const MAX_DRAFT_BYTES = 8 * 1024 * 1024;
const MAX_REFERENCE_BYTES = 128 * 1024 * 1024;
const MAX_REFERENCE_TOTAL = 256 * 1024 * 1024;
const MAX_REFERENCES = 12;

/** @param {File} file */
async function hasMp4Header(file) {
  const header = new DataView(await file.slice(0, 16).arrayBuffer());
  if (header.byteLength < 16 || header.getUint32(4) !== 0x66747970) return false; // ISO BMFF ftyp
  const size = header.getUint32(0);
  return size >= 16 && size <= file.size;
}

/** @param {File} file @param {AbortSignal} [signal] @returns {Promise<boolean>} */
function referenceMetadata(file, signal) {
  return new Promise((resolve) => {
    const video = document.createElement("video");
    const url = URL.createObjectURL(file);
    /** @param {boolean} ok */
    const finish = (ok) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
      video.onloadedmetadata = video.onerror = null;
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(url);
      resolve(ok);
    };
    const cancel = () => finish(false);
    const timer = setTimeout(cancel, 5000);
    video.onloadedmetadata = () => finish(Number.isFinite(video.duration) &&
      video.duration > 0 && video.duration <= 180 && video.videoWidth > 0 && video.videoHeight > 0 &&
      Math.max(video.videoWidth, video.videoHeight) <= 4096 && video.videoWidth * video.videoHeight <= 3840 * 2160);
    video.onerror = cancel;
    if (signal?.aborted) { cancel(); return; }
    signal?.addEventListener("abort", cancel, { once: true });
    video.preload = "metadata";
    video.src = url;
  });
}

/** @param {File[]} files @param {AbortSignal} [signal] */
export async function checkReferenceVideos(files, signal) {
  const accepted = [];
  const rejected = [];
  const names = new Set();
  let total = 0;
  for (const file of files.slice(0, MAX_REFERENCES)) {
    if (signal?.aborted) break;
    try {
      if (names.has(file.name) || !/\.mp4$/i.test(file.name) ||
        (file.type && file.type !== "video/mp4") || file.size < 16 || file.size > MAX_REFERENCE_BYTES ||
        total + file.size > MAX_REFERENCE_TOTAL || !await hasMp4Header(file) || !await referenceMetadata(file, signal)) {
        throw new Error("Invalid reference video.");
      }
      accepted.push(file);
      names.add(file.name);
      total += file.size;
    } catch {
      rejected.push(file.name);
    }
  }
  rejected.push(...files.slice(MAX_REFERENCES).map(file => file.name));
  return { accepted, rejected };
}

/** @param {File | null | undefined} file */
export async function readReviewJson(file) {
  if (!file || !file.name.toLowerCase().endsWith(".json") || !file.size || file.size > MAX_DRAFT_BYTES) {
    throw new Error("Invalid review file.");
  }
  return JSON.parse(await file.text());
}

/** @param {File[]} files */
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

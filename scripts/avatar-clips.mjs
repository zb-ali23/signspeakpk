import { readFile, readdir } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { RIG_VERSION, validateAvatarClip } from "../src/avatar/keyframes.js";

const projectFile = (path) => new URL(`../${path}`, import.meta.url);

async function readJson(path) {
  return JSON.parse(await readFile(path, "utf8"));
}

async function getRigTargets() {
  const glb = await readFile(projectFile("public/avatar/rocketbox-male-04.glb"));
  const jsonLength = glb.readUInt32LE(12);
  if (glb.toString("ascii", 0, 4) !== "glTF" || glb.toString("ascii", 16, 20) !== "JSON") {
    throw new Error("Expected a GLB with a JSON chunk.");
  }
  const gltf = JSON.parse(glb.toString("utf8", 20, 20 + jsonLength));
  return {
    bones: new Set(gltf.skins.flatMap(({ joints }) => joints.map((index) => gltf.nodes[index].name))),
    face: new Set(gltf.meshes.flatMap((mesh) => mesh.extras?.targetNames ?? [])),
  };
}

export function checkPublicClips(signs, entries) {
  const released = new Set();
  for (const sign of signs) {
    if (sign.availability !== "available") continue;
    const technicalDemo = sign.id === "technical-rig-test" && sign.clip === "rig-demo.json" &&
      sign.reviewStatus === "technical";
    if (!technicalDemo && sign.reviewStatus !== "reviewed") {
      throw new Error("An available PSL clip requires linguistic approval.");
    }
    released.add(sign.clip);
  }
  if (entries.some(entry => !entry.isFile() || !released.has(entry.name))) {
    throw new Error("The public avatar clip directory contains content outside the release manifest.");
  }
}

async function checkRegistry(registry, rig) {
  const ids = new Set(registry.candidates.map(({ id }) => id));
  if (ids.size !== registry.candidates.length || registry.rigVersion !== RIG_VERSION) {
    throw new Error("The authoring registry has duplicate IDs or the wrong rig version.");
  }
  const manifest = await readJson(projectFile("public/avatar/manifest.json"));
  if (manifest.rigVersion !== RIG_VERSION) throw new Error("The release must use the authoring rig.");
  checkPublicClips(manifest.signs, await readdir(projectFile("public/avatar/clips"), { withFileTypes: true }));
  for (const sign of manifest.signs) {
    const candidate = registry.candidates.find(({ id }) => id === sign.id);
    if (candidate && (!candidate.permission?.publicationRecord?.trim() || !candidate.review?.record?.trim())) {
      throw new Error(`Release entry ${sign.id} lacks publication permission or a review record.`);
    }
    if (sign.availability === "available") {
      if (!/^[a-z0-9_-]+\.json$/i.test(sign.clip)) throw new Error(`Invalid clip path for ${sign.id}.`);
      const data = await readJson(projectFile(`public/avatar/clips/${sign.clip}`));
      validateAvatarClip(data, rig);
      if (data.duration !== sign.duration || data.rigVersion !== sign.rigVersion) {
        throw new Error(`Clip metadata does not match the release entry ${sign.id}.`);
      }
    }
  }

  let references;
  try {
    references = new Set(await readdir(projectFile("Signs")));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    references = new Set();
  }
  for (const candidate of registry.candidates) {
    const file = references.has(candidate.referenceFile) ? "local filename located" : "local filename absent";
    const permission = candidate.permission?.derivationRecord?.trim() ? "permission recorded" : "permission pending";
    const review = candidate.review?.record?.trim() ? "review recorded" : "review pending";
    console.log(`${candidate.id}: ${file}, ${permission}, ${review}`);
  }
  console.log(`Validated the release and ${registry.candidates.length} candidate records. Recording contents were not read.`);
}

async function main() {
  const [command = "check", id, file] = process.argv.slice(2);
  const registry = await readJson(projectFile("avatar-authoring/registry.json"));
  if (command === "validate" && id && file) {
    const candidate = registry.candidates.find((entry) => entry.id === id);
    if (!candidate) throw new Error(`Unknown candidate: ${id}.`);
    if (!candidate.permission?.derivationRecord?.trim()) {
      throw new Error(`Record permission to derive motion for ${id} before validating recording-derived keyframes.`);
    }
    if (!file.toLowerCase().endsWith(".json")) throw new Error("Expected a local keyframe JSON file.");
    const draft = await readJson(file);
    validateAvatarClip(draft, await getRigTargets());
    console.log(`Validated ${id} against ${RIG_VERSION}. Publication and PSL review are separate steps.`);
    return;
  }
  if (command !== "check" || id || file) {
    throw new Error("Usage: avatar-clips.mjs check | validate <candidate-id> <local-keyframes.json>");
  }
  await checkRegistry(registry, await getRigTargets());
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}


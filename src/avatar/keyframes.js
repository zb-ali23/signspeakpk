import { AnimationClip, Euler, NumberKeyframeTrack, Quaternion, QuaternionKeyframeTrack } from "three";

export const RIG_VERSION = "rocketbox-male-04-v1";
export const ENTRY_BLEND_SECONDS = 0.12;

function validatedTracks(tracks, targets, width, duration, bounds = () => true) {
  if (!tracks || typeof tracks !== "object" || Array.isArray(tracks)) {
    throw new Error("Keyframe tracks must be objects.");
  }
  for (const [name, frames] of Object.entries(tracks)) {
    if (!targets.has(name)) throw new Error(`Unmapped animation target: ${name}.`);
    const valid = Array.isArray(frames) && frames.length >= 2 && frames.length <= 500 &&
      frames.every((frame, index) =>
        Array.isArray(frame) && frame.length === width && frame.every(Number.isFinite) &&
        frame[0] >= 0 && frame[0] <= duration && (!index || frame[0] > frames[index - 1][0]) && bounds(frame)
      );
    if (!valid) throw new Error(`Invalid keyframes for ${name}.`);
  }
}

export function validateAvatarClip(data, rig) {
  if (data?.rigVersion !== RIG_VERSION) throw new Error("Clip does not match the avatar rig.");
  if (!Number.isFinite(data.duration) || data.duration < 0.1 || data.duration > 15) {
    throw new Error("Clip duration must be between 0.1 and 15 seconds.");
  }
  const { rotations = {}, face = {} } = data;
  validatedTracks(rotations, rig.bones, 4, data.duration);
  validatedTracks(face, rig.face, 2, data.duration, ([, weight]) => weight >= 0 && weight <= 1);
  if (!Object.keys(rotations).length && !Object.keys(face).length) {
    throw new Error("The clip has no usable keyframes.");
  }
}

export function captureAvatarPose(rig) {
  const rotations = new Map();
  const face = new Map();
  for (const [name, joint] of rig.bones) {
    if (joint.quaternion.angleTo(rig.neutral.get(name)) > 0.0001) {
      rotations.set(name, joint.quaternion.clone());
    }
  }
  for (const [name, { node, index }] of rig.face) {
    if (node.morphTargetInfluences[index]) face.set(name, node.morphTargetInfluences[index]);
  }
  return { rotations, face };
}

export function applyAvatarPose(rig, pose) {
  for (const [name, bone] of rig.bones) {
    bone.quaternion.copy(pose?.rotations.get(name) ?? rig.neutral.get(name));
  }
  for (const [name, { node, index }] of rig.face) {
    node.morphTargetInfluences[index] = pose?.face.get(name) ?? 0;
  }
}

function withEntryBlend(frames, start, duration) {
  const times = [0];
  const values = [...start];
  if (frames[0][0] > 0) {
    times.push(duration);
    values.push(...frames[0].slice(1));
  }
  for (const [time, ...value] of frames) {
    times.push(time + duration);
    values.push(...value);
  }
  return [times, values];
}

export function buildAvatarClip(data, rig, previous) {
  validateAvatarClip(data, rig);
  const { rotations = {}, face = {}, duration } = data;
  const tracks = [];
  const blend = Math.min(ENTRY_BLEND_SECONDS, duration / 4);

  for (const name of new Set([...Object.keys(rotations), ...(previous?.rotations.keys() ?? [])])) {
    const neutral = rig.neutral.get(name);
    const start = previous?.rotations.get(name) ?? neutral;
    const frames = (rotations[name] ?? [[0, 0, 0, 0]]).map(([time, x, y, z]) => [
      time, ...neutral.clone().multiply(new Quaternion().setFromEuler(new Euler(x, y, z))).normalize().toArray(),
    ]);
    tracks.push(new QuaternionKeyframeTrack(`${rig.bones.get(name).uuid}.quaternion`,
      ...withEntryBlend(frames, start.toArray(), blend)));
  }

  for (const name of new Set([...Object.keys(face), ...(previous?.face.keys() ?? [])])) {
    const { node, index } = rig.face.get(name);
    const start = previous?.face.get(name) ?? 0;
    tracks.push(new NumberKeyframeTrack(`${node.uuid}.morphTargetInfluences[${index}]`,
      ...withEntryBlend(face[name] ?? [[0, 0]], [start], blend)));
  }

  return new AnimationClip("Avatar motion", duration + blend, tracks);
}


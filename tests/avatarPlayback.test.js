import { readFileSync } from "node:fs";
import { AnimationMixer, Bone, Euler, LoopOnce, Mesh, Object3D, Quaternion } from "three";
import { describe, expect, it } from "vitest";
import { buildAvatarClip, validateAvatarClip, RIG_VERSION } from "../src/avatar/keyframes.js";

const technical = JSON.parse(readFileSync(new URL("../public/avatar/clips/rig-demo.json", import.meta.url)));

function fixture() {
  const root = new Object3D();
  const head = new Bone();
  const wrist = new Bone();
  const mesh = new Mesh();
  mesh.morphTargetInfluences = [0];
  mesh.morphTargetDictionary = { eyeBlinkLeft: 0 };
  root.add(head, wrist, mesh);
  const bones = new Map([["Head", head], ["RightHand", wrist]]);
  return { root, head, wrist, mesh, rig: {
    bones, neutral: new Map([...bones].map(([name, bone]) => [name, bone.quaternion.clone()])),
    face: new Map([["eyeBlinkLeft", { node: mesh, index: 0 }]]),
  } };
}

const clip = {
  rigVersion: RIG_VERSION, duration: 1,
  rotations: { Head: [[0, 0, 0.4, 0], [1, 0, 0.6, 0]] },
};
const angle = (amount) => new Quaternion().setFromEuler(new Euler(0, amount, 0));

describe("avatar clip playback", () => {
  it("validates the bundled technical clip and rejects malformed or unmapped tracks", () => {
    const inventory = {
      bones: new Set(Object.keys(technical.rotations)),
      face: new Set(Object.keys(technical.face)),
    };
    expect(() => validateAvatarClip(technical, inventory)).not.toThrow();
    expect(() => validateAvatarClip({ ...technical, duration: null }, inventory)).toThrow(/duration/i);
    expect(() => validateAvatarClip({ ...technical, rotations: { Head: [[0, 0, 0, 0], [0, 0, 0, 0]] } },
      inventory)).toThrow(/Head/);
    expect(() => validateAvatarClip({ ...technical, face: { fake: [[0, 0], [2, 1]] } }, inventory)).toThrow(/fake/);
    expect(() => validateAvatarClip({ ...technical, face: { eyeBlinkLeft: [[0, 0], [2, 1.5]] } },
      inventory)).toThrow(/eyeBlinkLeft/);
  });

  it("blends out of the previous pose without consuming any authored time", () => {
    const { root, head, wrist, mesh, rig } = fixture();
    const pose = { rotations: new Map([["Head", angle(-0.4)], ["RightHand", angle(0.45)]]),
      face: new Map([["eyeBlinkLeft", 0.7]]) };
    const animation = buildAvatarClip(clip, rig, pose);
    const mixer = new AnimationMixer(root);
    mixer.clipAction(animation).setLoop(LoopOnce, 1).play();
    mixer.update(0);
    expect(head.quaternion.angleTo(angle(-0.4))).toBeLessThan(0.001);
    expect(wrist.quaternion.angleTo(angle(0.45))).toBeLessThan(0.001);
    expect(mesh.morphTargetInfluences[0]).toBeCloseTo(0.7);
    mixer.update(0.06);
    expect(head.quaternion.angleTo(angle(0))).toBeLessThan(0.001);
    mixer.update(0.06);
    expect(head.quaternion.angleTo(angle(0.4))).toBeLessThan(0.001);
    expect(wrist.quaternion.angleTo(angle(0))).toBeLessThan(0.001);
    expect(mesh.morphTargetInfluences[0]).toBeCloseTo(0);
    expect(animation.duration).toBeCloseTo(1.12);
  });

  it("keeps pause, speed changes and a single completion working through the transition", () => {
    const { root, head, rig } = fixture();
    const animation = buildAvatarClip(clip, rig);
    const mixer = new AnimationMixer(root);
    const events = [];
    mixer.addEventListener("finished", (event) => events.push(event));
    const action = mixer.clipAction(animation).setLoop(LoopOnce, 1);
    action.clampWhenFinished = true;
    action.play();
    mixer.update(0.05);
    action.paused = true;
    mixer.update(1);
    expect(action.time).toBeCloseTo(0.05);
    action.paused = false;
    action.setEffectiveTimeScale(2);
    mixer.update(0.6);
    expect(events).toHaveLength(1);
    expect(head.quaternion.angleTo(angle(0.6))).toBeLessThan(0.001);
    mixer.update(1);
    expect(events).toHaveLength(1);
  });
});


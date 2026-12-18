import { readFile, writeFile } from "node:fs/promises";
import { createInterface } from "node:readline";
import { Euler, Matrix4, Object3D, Quaternion, Vector3 } from "three";
import { RIG_VERSION } from "../src/avatar/keyframes.js";

const [output] = process.argv.slice(2);
if (!output) throw new Error("Specify a private output JSON path.");
const glb = await readFile("public/avatar/rocketbox-male-04.glb");
const fields = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)));
const nodes = fields.nodes.map(({ name, translation, rotation, scale }) => {
  const node = new Object3D();
  node.name = name;
  if (translation) node.position.fromArray(translation);
  if (rotation) node.quaternion.fromArray(rotation);
  if (scale) node.scale.fromArray(scale);
  return node;
});
fields.nodes.forEach(({ children = [] }, id) => {
  for (const index of children) nodes[id].add(nodes[index]);
});
const scene = new Object3D();
scene.add(...fields.scenes[fields.scene ?? 0].nodes.map(index => nodes[index]));
const bones = new Map(fields.skins.flatMap(({ joints }) => joints.map(index => [nodes[index].name, nodes[index]])));
const morphs = new Set(fields.meshes.flatMap(mesh => mesh.extras?.targetNames ?? []));
const point = (p, aspect = 1) => new Vector3(p[0] * aspect, -p[1], -p[2] * aspect);
const position = bone => bone.getWorldPosition(new Vector3());
const world = bone => bone.getWorldQuaternion(new Quaternion());
const direction = (a, b) => b.clone().sub(a);
const applyWorld = (bone, q) => bone.quaternion.copy(world(bone.parent).invert().multiply(q));

function aim(bone, current, target) {
  if (target.lengthSq() < 1e-8) return;
  const correction = new Quaternion().setFromUnitVectors(current.normalize(), target.normalize());
  applyWorld(bone, correction.multiply(world(bone)));
}

function frame(up, side) {
  const y = up.normalize();
  const z = side.cross(y).normalize();
  const x = y.clone().cross(z);
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z));
}

for (const side of ["Left", "Right"]) {
  const arm = bones.get(side + "Arm");
  const elbow = bones.get(side + "ForeArm");
  const hand = bones.get(side + "Hand");
  const sign = Math.sign(position(hand).x);
  aim(arm, direction(position(arm), position(elbow)), new Vector3(sign * .55, -.79, .25));
  aim(elbow, direction(position(elbow), position(hand)), new Vector3(sign * -.2, -.15, .97));
}
const neutral = new Map([...bones].map(([name, bone]) => [name, bone.quaternion.clone()]));
const fingers = ["Thumb", "Index", "Middle", "Ring", "Pinky"];
const handFrame = (wrist, index, middle, pinky) => frame(direction(wrist, middle), direction(pinky, index));
const readings = [];
for await (const line of createInterface({ input: process.stdin })) {
  if (line.trim()) readings.push(JSON.parse(line));
}
if (readings.length < 3) throw new Error("Incomplete body capture.");
const poseGaps = readings.filter(r => !r.pose).map(r => r.time);
if (poseGaps.length) console.error("Body tracking gaps at clip seconds:", poseGaps);
for (const [i, reading] of readings.entries()) {
  if (reading.pose) continue;
  const prior = readings.slice(0, i).findLast(r => r.pose && !poseGaps.includes(r.time));
  const next = readings.slice(i + 1).find(r => r.pose);
  if (prior && next && next.time - prior.time <= .205) {
    const w = (reading.time - prior.time) / (next.time - prior.time);
    reading.pose = prior.pose.map((v,j) => v.map((x,k) => x + (next.pose[j][k] - x) * w));
  } else if (prior && reading.time - prior.time <= .081) {
    reading.pose = prior.pose;
  } else if (next && next.time - reading.time <= .081) {
    reading.pose = next.pose;
  } else {
    throw new Error("Body tracking lost too long for the permitted interpolation.");
  }
}

const headFrame = ({ facial, aspect }) => facial && frame(
  direction(point(facial[152], aspect), point(facial[168], aspect)),
  direction(point(facial[33], aspect), point(facial[263], aspect)),
);
const headReference = readings.map(headFrame).find(Boolean);
const torsoFrame = ({ pose }) => {
  const p = pose.map(v => point(v));
  const shoulderCenter = p[11].clone().lerp(p[12], .5);
  const hipCenter = p[23].clone().lerp(p[24], .5);
  return frame(direction(hipCenter, shoulderCenter), direction(p[12], p[11]));
};
const torsoReference = torsoFrame(readings[0]);
const widths = readings.filter(r => r.screenPose).map(r =>
  Math.abs(r.screenPose[11][0] - r.screenPose[12][0]) * r.aspect).sort((a, b) => a - b);
const shoulderWidth = position(bones.get("LeftArm")).distanceTo(position(bones.get("RightArm")));
const wristScale = shoulderWidth / widths[Math.floor(widths.length / 2)];

function alignWrist(arm, elbow, wrist, target, weight) {
  const shoulder = position(arm);
  const elbowPosition = position(elbow);
  const wristPosition = position(wrist);
  const upper = shoulder.distanceTo(elbowPosition);
  const lower = elbowPosition.distanceTo(wristPosition);
  const reach = direction(shoulder, wristPosition.lerp(target, weight));
  const distance = Math.min(upper + lower - .01, Math.max(Math.abs(upper - lower) + .01, reach.length()));
  const axis = reach.normalize();
  const bend = direction(shoulder, elbowPosition);
  bend.addScaledVector(axis, -bend.dot(axis));
  if (axis.lengthSq() < .9 || bend.lengthSq() < 1e-8) return;
  const along = (upper * upper - lower * lower + distance * distance) / (2 * distance);
  const newElbow = shoulder.clone().addScaledVector(axis, along)
    .addScaledVector(bend.normalize(), Math.sqrt(Math.max(0, upper * upper - along * along)));
  const newWrist = shoulder.clone().addScaledVector(axis, distance);
  aim(arm, direction(shoulder, elbowPosition), direction(shoulder, newElbow));
  aim(elbow, direction(position(elbow), position(wrist)), direction(newElbow, newWrist));
}

function facialWeights(reading) {
  const weights = { ...reading.expression };
  for (const side of ["Left", "Right"]) {
    const smile = "mouthSmile" + side;
    const lift = "mouthUpperUp" + side;
    weights[smile] = Math.min(1, (weights[smile] ?? 0) * 1.35);
    weights[lift] = (weights[lift] ?? 0) * .55;
  }
  weights.mouthShrugLower = (weights.mouthShrugLower ?? 0) * .35;
  if (reading.facial) {
    const lips = reading.facial;
    const width = point(lips[61], reading.aspect).distanceTo(point(lips[291], reading.aspect));
    const gap = Math.max(0, lips[14][1] - lips[13][1]);
    weights.jawOpen = Math.max(weights.jawOpen ?? 0, Math.min(.65, Math.max(0, gap / Math.max(width, .01) - .025) * 1.55));
  }
  return weights;
}

readings.forEach(reading => { reading.expression = facialWeights(reading); });
const facialTargets = [...morphs].filter(name => readings.some(r => (r.expression[name] ?? 0) > .04));
const expressionChannels = new Set(["jawOpen", "mouthSmileLeft", "mouthSmileRight"]);
const faceNeutral = Object.fromEntries(facialTargets.map(name => [name,
  expressionChannels.has(name) ? 0 : Math.min(...readings.slice(0, 4).map(r => r.expression[name] ?? 0))]));
const wristErrors = [];
const frames = readings.map((r, index) => {
  for (const [name, bone] of bones) bone.quaternion.copy(neutral.get(name));
  const values = new Map();
  const applyDelta = (name, reference, measured, weight) => {
    if (!reference || !measured) return;
    const bone = bones.get(name);
    const delta = measured.clone().multiply(reference.clone().invert());
    applyWorld(bone, new Quaternion().slerp(delta, weight).multiply(world(bone)));
    values.set(name, bone.quaternion.clone());
  };
  applyDelta("Spine2", torsoReference, torsoFrame(r), .65);
  const p = r.pose.map(v => point(v));
  for (const [side, start] of [["Left", 11], ["Right", 12]]) {
    const arm = bones.get(side + "Arm");
    const elbow = bones.get(side + "ForeArm");
    const wrist = bones.get(side + "Hand");
    aim(arm, direction(position(arm), position(elbow)), direction(p[start], p[start+2]));
    aim(elbow, direction(position(elbow), position(wrist)), direction(p[start+2], p[start+4]));
    const key = side.toLowerCase();
    let hand = r[key];
    if (!hand) {
      const prior = readings.slice(Math.max(0, index-3), index).findLast(item => item[key]);
      const next = readings.slice(index+1, index+4).find(item => item[key]);
      if (prior && next) {
        const weight = (r.time-prior.time)/(next.time-prior.time);
        hand = prior[key].map((v, i) => v.map((x, axis) => x+(next[key][i][axis]-x)*weight));
      }
    }
    const finger = (name, joint) => bones.get(side + "Hand" + name + joint);
    if (hand) {
      const h = hand.map(v => point(v, r.aspect));
      if (r.screenPose && Number.isFinite(wristScale)) {
        const shoulder = point(r.screenPose[start], r.aspect);
        const correction = direction(shoulder, h[0]).multiplyScalar(wristScale);
        const target = position(arm).add(correction);
        target.z = position(wrist).z;
        const nearby = readings.slice(Math.max(0,index-2), index+3);
        const weight = .9 * nearby.filter(item => item[key]).length / nearby.length;
        const screenError = () => {
          const current = position(wrist);
          return Math.hypot(current.x-target.x, current.y-target.y) / shoulderWidth;
        };
        const previousError = screenError();
        alignWrist(arm, elbow, wrist, target, weight);
        if (r[key]) wristErrors.push([previousError, screenError()]);
      }
      const rest = handFrame(position(wrist), position(finger("Index", 1)), position(finger("Middle", 1)), position(finger("Pinky", 1)));
      const capture = handFrame(h[0], h[5], h[9], h[17]);
      applyWorld(wrist, capture.multiply(rest.invert()).multiply(world(wrist)));
      fingers.forEach((name, f) => {
        for (let j = 1; j <= 3; j++) {
          const bone = finger(name, j);
          const current = j < 3 ? direction(position(bone), position(finger(name, j+1))) :
            new Vector3(0,1,0).applyQuaternion(world(bone));
          aim(bone, current, direction(h[4*f+j], h[4*f+j+1]));
        }
      });
    }
    values.set(arm.name, arm.quaternion.clone());
    values.set(elbow.name, elbow.quaternion.clone());
    values.set(wrist.name, wrist.quaternion.clone());
    for (const f of fingers) for (let j=1; j<=3; j++) {
      const bone = finger(f,j);
      values.set(bone.name, bone.quaternion.clone());
    }
  }
  applyDelta("Head", headReference, headFrame(r), .85);
  return { values, face: r.expression };
});

// Limit smoothing at fast strokes, retaining the first and final measured poses.
const smooth = (a, b, c) => {
  const midpoint = a.clone().slerp(c, .5);
  const weight = Math.min(.21, .045 / Math.max(.045, b.angleTo(midpoint)));
  return b.clone().slerp(midpoint, weight);
};
function reduce(values, interpolate, error, tolerance) {
  const keep = new Set([0, values.length-1]);
  function split(lo, hi) {
    let worst = tolerance;
    let pivot = -1;
    for (let i=lo+1; i<hi; i++) {
      const w = (readings[i].time-readings[lo].time)/(readings[hi].time-readings[lo].time);
      const miss = error(values[i], interpolate(values[lo], values[hi], w));
      if (miss > worst) { worst = miss; pivot = i; }
    }
    if (pivot >= 0) { keep.add(pivot); split(lo,pivot); split(pivot,hi); }
  }
  split(0,values.length-1);
  return [...keep].sort((a,b)=>a-b);
}
const num = n => +n.toFixed(4);
const rotations = {};
for (const bone of new Set(frames.flatMap(f => [...f.values.keys()]))) {
  const samples = frames.map(f => f.values.get(bone) ?? neutral.get(bone));
  if (samples.every(q => q.angleTo(neutral.get(bone)) < .005)) continue;
  const smoothed = samples.map((q,i) => i>0 && i<samples.length-1 ? smooth(samples[i-1],q,samples[i+1]) : q);
  rotations[bone] = reduce(smoothed, (a,b,t)=>a.clone().slerp(b,t), (a,b)=>a.angleTo(b), .022)
    .map(i => [num(readings[i].time), ...new Euler().setFromQuaternion(neutral.get(bone).clone().invert()
      .multiply(smoothed[i])).toArray().slice(0,3).map(num)]);
}
const face = {};
for (const name of facialTargets) {
  const samples = frames.map(f => Math.max(0, (f.face[name] ?? 0)-faceNeutral[name]));
  if (Math.max(...samples) < .04) continue;
  face[name] = reduce(samples, (a,b,t)=>a+(b-a)*t, (a,b)=>Math.abs(a-b), .025)
    .map(i => [num(readings[i].time), num(samples[i])]);
}
const duration = num(readings.at(-1).time);
const clip = { rigVersion:RIG_VERSION, duration, rotations, face };
await writeFile(output, JSON.stringify(clip));
const meanError = column => wristErrors.length ? num(
  wristErrors.reduce((total, pair) => total + pair[column], 0) / wristErrors.length) : null;
console.log(JSON.stringify({ duration, frames: readings.length, left: readings.filter(r=>r.left).length,
  right: readings.filter(r=>r.right).length, face: readings.filter(r=>r.facial).length,
  blendshapes: readings.filter(r=>Object.keys(r.expression).length).length,
  rotationTracks: Object.keys(rotations).length, facialTracks: Object.keys(face).length,
  trackedWristMeanErrorInShoulderWidths: { before: meanError(0), after: meanError(1) } }));

import { expect, it } from "vitest";
import { checkPublicClips } from "../scripts/avatar-clips.mjs";

const demo = { id: "technical-rig-test", clip: "rig-demo.json", availability: "available", reviewStatus: "technical" };
const sign = { id: "fixture-sign", clip: "sign.json", availability: "available", reviewStatus: "reviewed" };
const file = (name, regular = true) => ({ name, isFile: () => regular });

it("admits approved clips and the existing synthetic rig test", () => {
  expect(() => checkPublicClips([demo, sign], [file(demo.clip), file(sign.clip)])).not.toThrow();
});

it("keeps drafts and non-regular files out of the public clip directory", () => {
  expect(() => checkPublicClips([demo], [file(demo.clip), file("draft.json")])).toThrow(/outside the release/);
  expect(() => checkPublicClips([demo], [file(demo.clip, false)])).toThrow(/outside the release/);
  expect(() => checkPublicClips([{ ...sign, reviewStatus: "pending" }], [file(sign.clip)])).toThrow(/approval/);
});

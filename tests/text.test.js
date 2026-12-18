import { describe, it, expect } from "vitest";
import { normalizeText, tokenize, matchTokens, coverageSummary, isUrdu } from "../src/utils/text.js";

const ch = (...cps) => String.fromCodePoint(...cps);
// Urdu words built from code points so the test file stays ASCII safe.
const SALAAM = ch(0x0633, 0x0644, 0x0627, 0x0645);            // salaam
const ARABIC_KAF_WORD = ch(0x0643, 0x062A, 0x0627, 0x0628);   // kitab with Arabic kaf
const URDU_KAF_WORD = ch(0x06A9, 0x062A, 0x0627, 0x0628);     // kitab with Urdu keheh
const FULL_STOP = ch(0x06D4);

describe("normalizeText", () => {
  it("lowercases English and strips punctuation", () => {
    expect(normalizeText("Hello,  World!", "en")).toBe("hello world");
  });
  it("unifies Arabic kaf to Urdu keheh", () => {
    expect(normalizeText(ARABIC_KAF_WORD, "ur")).toBe(URDU_KAF_WORD);
  });
  it("removes Urdu full stop", () => {
    expect(normalizeText(SALAAM + FULL_STOP, "ur")).toBe(SALAAM);
  });
  it("removes diacritics", () => {
    expect(normalizeText(SALAAM + ch(0x064E), "ur")).toBe(SALAAM);
  });
});

describe("tokenize and isUrdu", () => {
  it("returns an empty list for blank input", () => {
    expect(tokenize("   ", "en")).toEqual([]);
  });
  it("splits words", () => {
    expect(tokenize("Thank you very much", "en")).toEqual(["thank", "you", "very", "much"]);
  });
  it("detects Urdu script", () => {
    expect(isUrdu(SALAAM)).toBe(true);
    expect(isUrdu("hello")).toBe(false);
  });
});

describe("matchTokens", () => {
  const vocab = [
    { id: 1, text: "thank you" },
    { id: 2, text: "thank" },
    { id: 3, text: "hello", aliases: ["hi"] },
  ];
  it("prefers the longest phrase first", () => {
    const out = matchTokens(tokenize("thank you", "en"), vocab);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ kind: "sign", text: "thank you" });
  });
  it("matches aliases", () => {
    expect(matchTokens(["hi"], vocab)[0].entry.id).toBe(3);
  });
  it("keeps input order and marks unknown words unsupported without letters", () => {
    const out = matchTokens(tokenize("hello Ali thank", "en"), vocab);
    expect(out.map((o) => o.kind)).toEqual(["sign", "unsupported", "sign"]);
  });
  it("fingerspells only when every letter has a reviewed animation", () => {
    const letters = new Set(["a", "l", "i"]);
    expect(matchTokens(["ali"], vocab, { letters })[0].kind).toBe("fingerspell");
    expect(matchTokens(["alix"], vocab, { letters })[0].kind).toBe("unsupported");
  });
  it("summarises coverage", () => {
    const out = matchTokens(tokenize("hello zzz thank you", "en"), vocab);
    expect(coverageSummary(out)).toEqual({ sign: 2, fingerspell: 0, unsupported: 1 });
  });
});

// Text normalization and tokenization for reverse translation (SRS FR 21).
// The real matching against the reviewed sign vocabulary happens on the server;
// this local version previews tokens and works with a vocabulary supplied by the API.

const ch = (...cps) => String.fromCodePoint(...cps);
const range = (a, b) => `${ch(a)}-${ch(b)}`;

const URDU_VARIANTS = [
  [new RegExp(`[${ch(0x064a, 0x06cc, 0x0649)}]`, "g"), ch(0x06cc)], // Arabic yeh, alef maksura -> Farsi yeh
  [new RegExp(`[${ch(0x0643, 0x06a9)}]`, "g"), ch(0x06a9)],         // Arabic kaf -> keheh
  [new RegExp(ch(0x0647), "g"), ch(0x06c1)],                         // Arabic heh -> Urdu heh goal
  [new RegExp(`[${range(0x064b, 0x065f)}${ch(0x0670)}]`, "g"), ""], // diacritics
  [new RegExp(ch(0x200c), "g"), " "],                                // zero width non joiner -> word gap
];
const URDU_PUNCT = new RegExp(`[${ch(0x06d4, 0x060c, 0x061f, 0x061b)}]`, "g");
const ARABIC_SCRIPT = new RegExp(`[${range(0x0600, 0x06ff)}]`);
const ASCII_PUNCT = /[.,!?;:"'()[\]{}<>/\\|@#$%^&*_+=~`]/g;

export function isUrdu(text = "") {
  return ARABIC_SCRIPT.test(text);
}

export function normalizeText(text = "", language = "en") {
  let t = String(text).normalize("NFC");
  if (language === "ur") {
    URDU_VARIANTS.forEach(([re, rep]) => { t = t.replace(re, rep); });
    t = t.replace(URDU_PUNCT, " ");
  } else {
    t = t.toLowerCase();
  }
  t = t.replace(ASCII_PUNCT, " ");
  return t.replace(/\s+/g, " ").trim();
}

export function tokenize(text = "", language = "en") {
  const n = normalizeText(text, language);
  return n ? n.split(" ") : [];
}

// Longest phrase first, then single words, left to right, keeping input order (SRS FR 21, FR 22).
// vocabulary: [{ id, text, aliases?, animationUrl? }]; letters: Set of letters that have reviewed animations.
export function matchTokens(tokens, vocabulary = [], { maxPhrase = 4, letters = new Set() } = {}) {
  const index = new Map();
  vocabulary.forEach((entry) => {
    [entry.text, ...(entry.aliases || [])].filter(Boolean).forEach((form) => index.set(form, entry));
  });
  const out = [];
  let i = 0;
  while (i < tokens.length) {
    let matched = null;
    for (let n = Math.min(maxPhrase, tokens.length - i); n >= 1; n--) {
      const phrase = tokens.slice(i, i + n).join(" ");
      if (index.has(phrase)) { matched = { n, entry: index.get(phrase), phrase }; break; }
    }
    if (matched) {
      out.push({ kind: "sign", text: matched.phrase, entry: matched.entry });
      i += matched.n;
    } else {
      const word = tokens[i];
      const chars = [...word];
      const canSpell = chars.length > 0 && letters.size > 0 && chars.every((c) => letters.has(c));
      out.push({ kind: canSpell ? "fingerspell" : "unsupported", text: word, letters: canSpell ? chars : [] });
      i += 1;
    }
  }
  return out;
}

export function coverageSummary(items) {
  return items.reduce((acc, it) => { acc[it.kind] = (acc[it.kind] || 0) + 1; return acc; }, { sign: 0, fingerspell: 0, unsupported: 0 });
}

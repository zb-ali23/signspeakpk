import { describe, it, expect } from "vitest";
import { validateEmail, validatePassword, validateName, passwordStrength } from "../src/utils/validation.js";
import { formatDuration } from "../src/utils/format.js";
import { STRINGS } from "../src/i18n/strings.js";

describe("validation", () => {
  it("validates email", () => {
    expect(validateEmail("")).toBe("required");
    expect(validateEmail("abc")).toBe("emailInvalid");
    expect(validateEmail("student@stmu.edu.pk")).toBeNull();
  });
  it("validates password", () => {
    expect(validatePassword("")).toBe("required");
    expect(validatePassword("abc1")).toBe("passwordShort");
    expect(validatePassword("abcdefg1")).toBe("passwordShort");
    expect(validatePassword("a long passphrase with spaces")).toBeNull();
    expect(validatePassword("🔐".repeat(128))).toBeNull();
    expect(validatePassword("🔐".repeat(129))).toBe("passwordLong");
  });
  it("validates name", () => {
    expect(validateName(" ")).toBe("required");
    expect(validateName("A")).toBe("nameShort");
    expect(validateName("Ali")).toBeNull();
  });
  it("scores password strength from 0 to 4", () => {
    expect(passwordStrength("")).toBe(0);
    expect(passwordStrength("a".repeat(32))).toBe(1);
    expect(passwordStrength("a long passphrase with spaces")).toBe(4);
  });
});

describe("format", () => {
  it("formats call duration", () => {
    expect(formatDuration(0)).toBe("00:00");
    expect(formatDuration(75)).toBe("01:15");
  });
});

describe("i18n", () => {
  it("every Urdu key exists in English", () => {
    const missing = Object.keys(STRINGS.ur).filter((k) => !(k in STRINGS.en));
    expect(missing).toEqual([]);
  });
  it("every validation key used by the utilities has English text", () => {
    ["required", "emailInvalid", "passwordShort", "passwordLong", "nameShort", "passwordMismatch"].forEach((k) => expect(STRINGS.en[k]).toBeTruthy());
  });
});

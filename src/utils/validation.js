// Client side checks give quick feedback only. The server must repeat every check (SRS FR 01, SEC 07).
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateEmail(v) {
  if (!v || !v.trim()) return "required";
  if (!EMAIL_RE.test(v.trim())) return "emailInvalid";
  return null;
}

export function validatePassword(v) {
  if (!v) return "required";
  const length = Array.from(v).length;
  if (length < 15) return "passwordShort";
  if (length > 128) return "passwordLong";
  return null;
}

export function validateName(v) {
  if (!v || !v.trim()) return "required";
  if (v.trim().length < 2) return "nameShort";
  return null;
}

export function passwordStrength(v = "") {
  const length = Array.from(v).length;
  const unique = new Set(v.toLowerCase()).size;
  const lengthScore = [8, 15, 20, 28].filter((minimum) => length >= minimum).length;
  return Math.min(lengthScore, Math.max(1, Math.floor(unique / 3)));
}

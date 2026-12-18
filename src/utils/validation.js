// Client side checks give quick feedback only. The server must repeat every check (SRS FR 01, SEC 07).
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateEmail(v) {
  if (!v || !v.trim()) return "required";
  if (!EMAIL_RE.test(v.trim())) return "emailInvalid";
  return null;
}

// Proposed client rule; the final password policy is an open item (SRS OI 15).
export function validatePassword(v) {
  if (!v) return "required";
  if (v.length < 8) return "passwordShort";
  if (!/[A-Za-z]/.test(v) || !/\d/.test(v)) return "passwordWeak";
  return null;
}

export function validateName(v) {
  if (!v || !v.trim()) return "required";
  if (v.trim().length < 2) return "nameShort";
  return null;
}

export function passwordStrength(v = "") {
  let s = 0;
  if (v.length >= 8) s++;
  if (v.length >= 12) s++;
  if (/[a-z]/.test(v) && /[A-Z]/.test(v)) s++;
  if (/\d/.test(v)) s++;
  if (/[^A-Za-z0-9]/.test(v)) s++;
  return Math.min(s, 4);
}

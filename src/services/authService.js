// Authentication service. Real mode calls the backend; the server is responsible for password
// hashing, lockout after failed attempts and session expiry (SRS FR 02, FR 39 to FR 41, SEC 01).
// DEV MOCK mode keeps fake accounts in this browser only and provides no real security.
import { DEV_MOCKS, ENDPOINTS } from "../config/api.js";
import { request, setCsrfToken } from "./http.js";
import { devGet, devSet, devDelay } from "./devStore.js";
import { sha256Hex } from "../utils/format.js";

const DEV_ADMIN = { email: "admin@dev.local", password: "Admin1234" };
const REMEMBER_KEY = "ssp.remember";
const MOCK_USER_KEY = "ssp.mockUser";

// Remembered logins set this flag so the frontend idle timer can stand down (SRS FR 41 OI 15).
function setRemembered(flag) {
  try {
    if (flag) localStorage.setItem(REMEMBER_KEY, "1");
    else localStorage.removeItem(REMEMBER_KEY);
  } catch { /* storage unavailable */ }
}

function storedMockUser() {
  try {
    return sessionStorage.getItem(MOCK_USER_KEY) || localStorage.getItem(MOCK_USER_KEY);
  } catch { return null; }
}

function clearLegacyStorage() {
  try { sessionStorage.removeItem("ssp.session"); } catch { /* storage unavailable */ }
  try { localStorage.removeItem("ssp.session"); } catch { /* storage unavailable */ }
}

function clearSession() {
  setCsrfToken(null);
  setRemembered(false);
  clearLegacyStorage();
  try { sessionStorage.removeItem(MOCK_USER_KEY); } catch { /* storage unavailable */ }
  try { localStorage.removeItem(MOCK_USER_KEY); } catch { /* storage unavailable */ }
}

clearLegacyStorage();

async function devUsers() {
  let users = devGet("users", null);
  if (!users) {
    users = [{ id: "u_admin", name: "Development Admin", email: DEV_ADMIN.email, passwordHash: await sha256Hex(DEV_ADMIN.password), role: "admin", profile: "hearing", mustChangePassword: false, createdAt: new Date().toISOString() }];
    devSet("users", users);
  }
  return users;
}
const publicUser = ({ passwordHash, ...u }) => u;

export const authService = {
  devAdmin: DEV_MOCKS ? DEV_ADMIN : null,
  clearSession,

  remembered() {
    try {
      return localStorage.getItem(REMEMBER_KEY) === "1";
    } catch { return false; }
  },

  async login(email, password, remember = false) {
    if (DEV_MOCKS) {
      await devDelay();
      const users = await devUsers();
      const user = users.find((u) => u.email.toLowerCase() === email.trim().toLowerCase());
      const hash = await sha256Hex(password);
      if (!user || user.passwordHash !== hash) throw Object.assign(new Error("invalidCredentials"), { code: "unauthorized" });
      sessionStorage.setItem(MOCK_USER_KEY, user.id);
      try {
        if (remember) localStorage.setItem(MOCK_USER_KEY, user.id);
        else localStorage.removeItem(MOCK_USER_KEY);
      } catch { /* storage unavailable */ }
      setRemembered(remember);
      return publicUser(user);
    }
    const data = await request(ENDPOINTS.login, { method: "POST", body: { email: email.trim(), password, remember: Boolean(remember) } });
    setCsrfToken(data.csrfToken);
    setRemembered(data.remembered ?? Boolean(remember));
    return data.user;
  },

  async register({ name, email, password, confirm, profile }) {
    if (DEV_MOCKS) throw new Error("Registration email is temporarily unavailable.");
    return request(ENDPOINTS.register, { method: "POST", body: { name: name.trim(), email: email.trim(), password, confirmation: confirm, communicationProfile: profile } });
  },

  async currentUser(isCurrent = () => true) {
    if (DEV_MOCKS) {
      const id = storedMockUser();
      const user = id && (await devUsers()).find((u) => u.id === id);
      if (!user && isCurrent()) clearSession();
      return user ? publicUser(user) : null;
    }
    try {
      const data = await request(ENDPOINTS.me);
      if (!isCurrent()) return null;
      if (!data?.user) {
        clearSession();
        return null;
      }
      setCsrfToken(data.csrfToken);
      if (typeof data.remembered === "boolean") setRemembered(data.remembered);
      return data.user;
    } catch (e) {
      if (e.code === "unauthorized") {
        if (isCurrent()) clearSession();
        return null;
      }
      throw e;
    }
  },

  async logout({ all = false } = {}) {
    try {
      if (!DEV_MOCKS) await request(all ? ENDPOINTS.logoutAll : ENDPOINTS.logout, { method: "POST" });
    } catch (error) {
      if (error.code !== "unauthorized") throw error;
    }
    clearSession();
  },

  async sessionActivity() {
    return request(ENDPOINTS.sessions);
  },

  async revokeSession(deviceId) {
    return request(`${ENDPOINTS.sessions}/${encodeURIComponent(deviceId)}`, { method: "DELETE" });
  },

  async twoFactor(action, body) {
    const data = await request(`/auth/mfa/${action}`, { method: "POST", body });
    if (data.csrfToken) {
      setCsrfToken(data.csrfToken);
      setRemembered(Boolean(data.remembered));
    }
    return data;
  },

  async changePassword(currentPassword, newPassword) {
    if (DEV_MOCKS) {
      await devDelay();
      const users = await devUsers();
      const id = storedMockUser();
      const user = users.find((u) => u.id === id);
      if (!user || user.passwordHash !== (await sha256Hex(currentPassword))) throw Object.assign(new Error("invalidCredentials"), { code: "unauthorized" });
      user.passwordHash = await sha256Hex(newPassword);
      user.mustChangePassword = false;
      devSet("users", users);
      return publicUser(user);
    }
    const data = await request(ENDPOINTS.changePassword, { method: "POST", body: { currentPassword, newPassword } });
    setCsrfToken(data.csrfToken);
    setRemembered(data.remembered ?? false);
    return data;
  },

  async updateProfile(patch) {
    if (DEV_MOCKS) {
      await devDelay(200);
      const users = await devUsers();
      const id = storedMockUser();
      const user = users.find((u) => u.id === id);
      Object.assign(user, { name: patch.name ?? user.name, profile: patch.profile ?? user.profile });
      devSet("users", users);
      return publicUser(user);
    }
    const data = await request(ENDPOINTS.profile, { method: "PATCH", body: patch });
    return data.user || data;
  },
};

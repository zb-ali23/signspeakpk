// Authentication service. Real mode calls the backend; the server is responsible for password
// hashing, lockout after failed attempts and session expiry (SRS FR 02, FR 39 to FR 41, SEC 01).
// DEV MOCK mode keeps fake accounts in this browser only and provides no real security.
import { DEV_MOCKS, ENDPOINTS } from "../config/api.js";
import { request, setCsrfToken } from "./http.js";
import { devGet, devSet, devDelay, devId } from "./devStore.js";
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

function clearStoredSession() {
  try {
    sessionStorage.removeItem(MOCK_USER_KEY);
    localStorage.removeItem(MOCK_USER_KEY);
    localStorage.removeItem(REMEMBER_KEY);
  } catch { /* storage unavailable */ }
}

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
    if (DEV_MOCKS) {
      await devDelay();
      const users = await devUsers();
      if (users.some((u) => u.email.toLowerCase() === email.trim().toLowerCase())) throw Object.assign(new Error("emailUsed"), { code: "conflict" });
      users.push({ id: "u_" + devId(), name: name.trim(), email: email.trim(), passwordHash: await sha256Hex(password), role: "user", profile, mustChangePassword: false, createdAt: new Date().toISOString() });
      devSet("users", users);
      return { ok: true };
    }
    return request(ENDPOINTS.register, { method: "POST", body: { name: name.trim(), email: email.trim(), password, confirmation: confirm, communicationProfile: profile } });
  },

  async currentUser() {
    if (DEV_MOCKS) {
      const id = storedMockUser();
      const user = id && (await devUsers()).find((u) => u.id === id);
      if (!user) clearStoredSession();
      return user ? publicUser(user) : null;
    }
    try {
      const data = await request(ENDPOINTS.me);
      setCsrfToken(data.csrfToken);
      if (typeof data.remembered === "boolean") setRemembered(data.remembered);
      return data.user;
    } catch (e) {
      if (e.code === "unauthorized") {
        clearStoredSession();
        setCsrfToken(null);
        return null;
      }
      throw e;
    }
  },

  async logout() {
    try {
      if (!DEV_MOCKS) await request(ENDPOINTS.logout, { method: "POST" });
    } catch (error) {
      if (error.code !== "unauthorized") throw error;
    }
    clearStoredSession();
    setCsrfToken(null);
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

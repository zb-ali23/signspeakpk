import { ENDPOINTS } from "../config/api.js";
import { request } from "./http.js";

const userPath = (id) => ENDPOINTS.adminUsers + "/" + encodeURIComponent(id);
const query = (path, filters) => path + "?" + new URLSearchParams(filters);

export const adminService = {
  overview: () => request("/admin/overview"),
  listUsers: (filters) => request(query(ENDPOINTS.adminUsers, filters)),
  auditLog: (filters) => request(query(ENDPOINTS.adminAudit, filters)),
  setRole: (id, role, proof) => request(userPath(id) + "/role", { method: "PUT", body: { role, ...proof } }),
  setSuspended: (id, suspended, proof) => request(userPath(id) + "/status", { method: "PATCH", body: { suspended, ...proof } }),
  setDeactivated: (id, deactivated, proof) => request(userPath(id) + "/activation", { method: "PATCH", body: { deactivated, ...proof } }),
  deleteAccount: (id, confirmEmail, proof) => request(userPath(id), { method: "DELETE", body: { confirmEmail, ...proof } }),
  revokeSessions: (id, proof) => request(userPath(id) + "/revoke-sessions", { method: "POST", body: proof }),
  issueResetLink: (id, proof) => request(userPath(id) + "/reset-link", { method: "POST", body: proof }),
};

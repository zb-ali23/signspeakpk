// Translation history (SRS FR 17, FR 18, FR 42). Saved only when the user enables it (default off).
// Records contain text only: never images, landmarks or audio (BR 03).
import { DEV_MOCKS, ENDPOINTS } from "../config/api.js";
import { request } from "./http.js";
import { devGet, devSet, devDelay } from "./devStore.js";

const key = (userId) => `history.${userId}`;

export const historyService = {
  async list(userId, kind, cursor) {
    if (DEV_MOCKS) {
      await devDelay(200);
      return { items: devGet(key(userId), []).filter((item) => !kind || item.type === kind), cursor: null };
    }
    const search = new URLSearchParams(cursor || {});
    if (kind) search.set("kind", kind);
    return request(ENDPOINTS.history + (search.size ? `?${search}` : ""));
  },
  async remove(userId, id) {
    if (DEV_MOCKS) { devSet(key(userId), devGet(key(userId), []).filter((i) => i.id !== id)); return true; }
    await request(ENDPOINTS.historyItem(id), { method: "DELETE" });
    return true;
  },
  async clear(userId) {
    if (DEV_MOCKS) { devSet(key(userId), []); return true; }
    await request(ENDPOINTS.history, { method: "DELETE" });
    return true;
  },
};

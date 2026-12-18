// Feedback (SRS FR 38).
import { DEV_MOCKS, ENDPOINTS } from "../config/api.js";
import { request } from "./http.js";
import { devGet, devSet, devDelay, devId } from "./devStore.js";

export const feedbackService = {
  async submit(userId, { category, message, sessionId }) {
    const body = { category, message: message.trim(), sessionId: sessionId || null };
    if (DEV_MOCKS) {
      await devDelay();
      const all = devGet("feedback", []);
      all.unshift({ id: devId(), userId, ...body, createdAt: new Date().toISOString() });
      devSet("feedback", all.slice(0, 100));
      return { ok: true };
    }
    return request(ENDPOINTS.feedback, { method: "POST", body });
  },
};

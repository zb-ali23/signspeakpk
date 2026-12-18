// Text to PSL avatar translation (SRS FR 19 to FR 23).
// Matching and animation lookup are done by the backend against reviewed PSL assets.
// The frontend never invents sign movements (SRS BR 17).
import { ENDPOINTS } from "../config/api.js";
import { request } from "./http.js";

/**
 * Expected backend response:
 * { items: [{ kind: "sign"|"fingerspell"|"unsupported", text, clipUrl?, letters?: [{ letter, clipUrl }] }],
 *   summary: { sign, fingerspell, unsupported } }
 */
export async function translateTextToSign(text, language, source, requestId) {
  return request(ENDPOINTS.translateText, { method: "POST", body: { text, language, source, requestId } });
}

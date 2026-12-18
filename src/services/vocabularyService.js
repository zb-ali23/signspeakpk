// Supported sign and avatar animation coverage (SRS FR 46). Comes only from the deployed release.
import { ENDPOINTS } from "../config/api.js";
import { request } from "./http.js";

/** Expected: { release: "x.y", entries: [{ id, label, type: "static"|"dynamic", category, ur, en, hasAnimation }] } */
export async function getVocabulary() {
  return request(ENDPOINTS.vocabulary);
}

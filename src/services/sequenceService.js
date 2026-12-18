import { request } from "./http.js";

export function simulationAvailable() {
  return request("/recognition/dev").then((result) => result.enabled);
}

export function openWorkflow() {
  return request("/recognition/sessions", { method: "POST" });
}

export function updateWorkflow(workflow, action, body = {}) {
  return request(`/recognition/sessions/${workflow.id}/${action}`, {
    method: "POST", body: { revision: workflow.revision, ...body },
  });
}

export function finalizeWorkflow(workflow, language) {
  return request("/language/sentence", {
    method: "POST", body: { workflowId: workflow.id, revision: workflow.revision, language },
  });
}

export async function synthesizeWorkflow(workflow, language, output) {
  const response = await request("/speech/tts", {
    method: "POST", raw: true, timeout: 80000,
    body: { workflowId: workflow.id, revision: workflow.revision, language, output },
  });
  return response.blob();
}


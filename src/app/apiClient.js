const API_ROOT = import.meta.env.VITE_API_ROOT || "";

async function request(path, options = {}) {
  const response = await fetch(`${API_ROOT}${path}`, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.error || `Request failed: ${response.status}`);
  }
  return response.json();
}

export function createApiClient() {
  return {
    getTemplate: () => request("/api/garden-template"),
    getPlants: () => request("/api/plants"),
    listDesigns: () => request("/api/designs"),
    createDesign: (payload) => request("/api/designs", { method: "POST", body: JSON.stringify(payload) }),
    updateDesign: (id, payload) => request(`/api/designs/${id}`, { method: "PUT", body: JSON.stringify(payload) }),
    evaluateDesign: (id) => request(`/api/designs/${id}/evaluate`, { method: "POST" }),
	    evaluateState: (state) => request("/api/evaluate", { method: "POST", body: JSON.stringify(state) }),
    listVersions: (id) => request(`/api/designs/${id}/versions`),
    createVersion: (id, payload) => request(`/api/designs/${id}/versions`, { method: "POST", body: JSON.stringify(payload) }),
    getPrompt: (versionId) => request(`/api/versions/${versionId}/prompt`, { method: "POST" }),
	    updateVersionPrompt: (versionId, prompt) => request(`/api/versions/${versionId}/prompt`, { method: "PUT", body: JSON.stringify({ prompt }) }),
    createImageValidation: (versionId, payload) =>
      request(`/api/versions/${versionId}/image-validations`, { method: "POST", body: JSON.stringify(payload) }),
    getVersionBrief: (versionId) => request(`/api/versions/${versionId}/brief`),
    listImageValidations: (versionId) => request(`/api/versions/${versionId}/image-validations`),
    getPlantingPack: (versionId) => request(`/api/versions/${versionId}/planting-pack`)
  };
}

const API_ROOT = import.meta.env.VITE_API_ROOT || "";

async function request(path, options = {}) {
  const isFormData = options.body instanceof FormData;
  const headers = isFormData
    ? { ...(options.headers || {}) }
    : { "Content-Type": "application/json", ...(options.headers || {}) };
  const response = await fetch(`${API_ROOT}${path}`, { ...options, headers });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.error || `请求失败：${response.status}`);
  }
  return response.json();
}

export function createApiClient() {
  return {
    getTemplate: () => request("/api/garden-template"),
    listTemplates: () => request("/api/templates"),
    getTemplateById: (id) => request(`/api/templates/${id}`),
    createTemplate: (template) => request("/api/templates", { method: "POST", body: JSON.stringify(template) }),
    updateTemplate: (id, template) => request(`/api/templates/${id}`, { method: "PUT", body: JSON.stringify(template) }),
    deleteTemplate: (id) => request(`/api/templates/${id}`, { method: "DELETE" }),
    getPlants: () => request("/api/plants"),
    getImageProviders: () => request("/api/image-providers"),
    listDesigns: () => request("/api/designs"),
    createDesign: (payload) => request("/api/designs", { method: "POST", body: JSON.stringify(payload) }),
    // keepalive：页面隐藏 / 关闭时的最后一次自动保存（fetch 在页面卸载后仍会完成）
    updateDesign: (id, payload, { keepalive = false } = {}) => request(`/api/designs/${id}`, { method: "PUT", body: JSON.stringify(payload), keepalive }),
    deleteDesign: (id) => request(`/api/designs/${id}`, { method: "DELETE" }),
    evaluateDesign: (id) => request(`/api/designs/${id}/evaluate`, { method: "POST" }),
    evaluateState: (state) => request("/api/evaluate", { method: "POST", body: JSON.stringify(state) }),
    listVersions: (id) => request(`/api/designs/${id}/versions`),
    createVersion: (id, payload) => request(`/api/designs/${id}/versions`, { method: "POST", body: JSON.stringify(payload) }),
    getPrompt: (versionId) => request(`/api/versions/${versionId}/prompt`, { method: "POST" }),
    updateVersionPrompt: (versionId, prompt) => request(`/api/versions/${versionId}/prompt`, { method: "PUT", body: JSON.stringify({ prompt }) }),
    renderVersionImage: (versionId, payload) => request(`/api/versions/${versionId}/render`, { method: "POST", body: JSON.stringify(payload) }),
    uploadImage: (file) => {
      const form = new FormData();
      form.append("file", file);
      return request("/api/uploads", { method: "POST", body: form });
    },
    createImageValidation: (versionId, payload) =>
      request(`/api/versions/${versionId}/image-validations`, { method: "POST", body: JSON.stringify(payload) }),
    getVersionBrief: (versionId) => request(`/api/versions/${versionId}/brief`),
    listImageValidations: (versionId) => request(`/api/versions/${versionId}/image-validations`),
    getPlantingPack: (versionId) => request(`/api/versions/${versionId}/planting-pack`)
  };
}

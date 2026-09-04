import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";

export function DesignBar({ designs, design, templates, onSelect, onCreate, onDelete }) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [templateId, setTemplateId] = useState("");

  return (
    <div className="design-bar" aria-label="设计管理">
      <select aria-label="选择设计" value={design?.id || ""} onChange={(event) => onSelect(event.target.value)}>
        {designs.map((candidate) => (
          <option key={candidate.id} value={candidate.id}>{candidate.name}</option>
        ))}
      </select>
      {creating ? (
        <div className="design-create-form">
          <input aria-label="新设计名称" placeholder="设计名称" value={name} onChange={(event) => setName(event.target.value)} />
          <select aria-label="选择花园模板" value={templateId} onChange={(event) => setTemplateId(event.target.value)}>
            <option value="">默认后院模板</option>
            {templates.map((candidate) => (
              <option key={candidate.id} value={candidate.id}>{candidate.name}{candidate.builtin ? "（内置）" : ""}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => {
              onCreate({ name: name || "未命名设计", templateId });
              setCreating(false);
              setName("");
            }}
          >
            创建
          </button>
          <button type="button" onClick={() => setCreating(false)}>取消</button>
        </div>
      ) : (
        <button type="button" onClick={() => setCreating(true)} aria-label="新建设计"><Plus size={15} /> 新建设计</button>
      )}
      <button type="button" className="icon-button danger" onClick={onDelete} aria-label="删除当前设计"><Trash2 size={15} /> 删除设计</button>
    </div>
  );
}

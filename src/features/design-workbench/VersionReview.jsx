import { Copy, ImagePlus, Save, Wand2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { TAG_LABELS, VERDICT_LABELS } from "./labels.js";

const discrepancyTags = Object.entries(TAG_LABELS);

export function VersionReview({ api, version, onVersionUpdate, onStatus, captureRef }) {
  const [brief, setBrief] = useState(null);
  const [validations, setValidations] = useState([]);
  const [refinedPrompt, setRefinedPrompt] = useState("");
  const [validationUrl, setValidationUrl] = useState("");
  const [validationNote, setValidationNote] = useState("");
  const [verdict, setVerdict] = useState("reference-only");
  const [tags, setTags] = useState([]);
  const [providers, setProviders] = useState([]);
  const [providerId, setProviderId] = useState("");
  const [rendering, setRendering] = useState(false);
  const [useSceneShot, setUseSceneShot] = useState(true);

  useEffect(() => {
    if (!api.getImageProviders) return;
    api.getImageProviders().then((list) => {
      setProviders(list);
      const firstAvailable = list.find((provider) => provider.available && provider.id !== "mock") || list.find((provider) => provider.available);
      if (firstAvailable) setProviderId(firstAvailable.id);
    }).catch(() => setProviders([]));
  }, [api]);

  useEffect(() => {
    if (!version) {
      setBrief(null);
      setValidations([]);
      return;
    }
    setRefinedPrompt(version.prompt || "");
    Promise.all([api.getVersionBrief(version.id), api.listImageValidations(version.id)])
      .then(([nextBrief, nextValidations]) => {
        setBrief(nextBrief);
        setValidations(nextValidations);
      })
      .catch((error) => onStatus(error.message));
  }, [api, onStatus, version]);

  const briefText = useMemo(() => brief ? JSON.stringify(brief, null, 2) : "", [brief]);
  const agentInstruction = `你是一位景观可视化助手。请阅读下面的结构化花园设计 brief，严格保留每个植物位置与受保护区域，把种植层次整合成一幅连贯的写实场景，然后只返回一段打磨好的英文图像生成 prompt。不要添加 brief 中没有的小径、平台、泳池、廊架、家具、人物、文字或植物。\n\n${briefText}`;

  async function copy(value, message) {
    await navigator.clipboard?.writeText(value);
    onStatus(message);
  }

  async function saveRefinedPrompt() {
    if (!version || !refinedPrompt.trim()) return;
    const updated = await api.updateVersionPrompt(version.id, refinedPrompt.trim());
    onVersionUpdate(updated);
    onStatus("图像 prompt 已保存");
  }

  async function generateImage() {
    if (!version || !providerId) return;
    setRendering(true);
    onStatus("正在生成效果图，请稍候…");
    try {
      const baseImage = useSceneShot && captureRef?.current ? captureRef.current() : "";
      const validation = await api.renderVersionImage(version.id, {
        provider: providerId,
        baseImage,
        prompt: refinedPrompt.trim()
      });
      setValidations((current) => [validation, ...current]);
      onStatus("效果图已生成，请在下方查看并评审");
    } catch (renderError) {
      onStatus(`效果图生成失败：${renderError.message}`);
    } finally {
      setRendering(false);
    }
  }

  async function uploadImageFile(file) {
    if (!file) return;
    try {
      const { url } = await api.uploadImage(file);
      setValidationUrl(url);
      onStatus("图片已上传，填写评审后点击「保存评审记录」");
    } catch (uploadError) {
      onStatus(`图片上传失败：${uploadError.message}`);
    }
  }

  async function attachValidation() {
    if (!version) return;
    const validation = await api.createImageValidation(version.id, {
      provider: validationUrl ? "manual-url" : "manual-note",
      status: "saved",
      imageUrl: validationUrl,
      note: validationNote,
      verdict,
      tags
    });
    setValidations((current) => [validation, ...current]);
    setValidationUrl("");
    setValidationNote("");
    setTags([]);
    onStatus("评审记录已保存");
  }

  function toggleTag(tag) {
    setTags((current) => current.includes(tag) ? current.filter((value) => value !== tag) : [...current, tag]);
  }

  if (!version) {
    return <section className="panel review-panel"><h2>效果图与验证</h2><p className="summary-text">先保存一个版本，即可生成设计 brief 与 AI 效果图。</p></section>;
  }

  const availableProviders = providers.filter((provider) => provider.available);

  return (
    <section className="panel review-panel">
      <div className="panel-head"><h2>效果图与验证</h2><span className="version-score">{version.evaluation?.overallScore ?? "--"}</span></div>

      <div className="render-block" aria-label="AI 效果图生成">
        <h3>生成 AI 效果图</h3>
        {availableProviders.length > 0 ? (
          <>
            <div className="render-controls">
              <select aria-label="选择图像服务" value={providerId} onChange={(event) => setProviderId(event.target.value)}>
                {availableProviders.map((provider) => (
                  <option key={provider.id} value={provider.id}>{provider.name}</option>
                ))}
              </select>
              <label className="toggle-line">
                <input type="checkbox" aria-label="以3D场景截图为底图" checked={useSceneShot} onChange={(event) => setUseSceneShot(event.target.checked)} />
                <span>以 3D 场景截图为底图（布局更精确）</span>
              </label>
              <button type="button" onClick={generateImage} disabled={rendering} aria-label="生成效果图">
                <Wand2 size={16} /> {rendering ? "生成中…" : "生成效果图"}
              </button>
            </div>
            {providers.some((provider) => !provider.available && provider.id !== "mock") ? (
              <p className="summary-text">提示：配置 GEMINI_API_KEY / OPENAI_API_KEY 环境变量后重启后端，可启用对应服务。</p>
            ) : null}
          </>
        ) : (
          <p className="summary-text">未检测到可用的图像服务。请在启动后端前配置 GEMINI_API_KEY 或 OPENAI_API_KEY。</p>
        )}
      </div>

      <div className="review-actions">
        <button type="button" onClick={() => copy(briefText, "设计 brief 已复制")}><Copy size={16} /> 复制设计 brief</button>
        <button type="button" onClick={() => copy(agentInstruction, "ChatGPT 交接指令已复制")}><Copy size={16} /> 复制 ChatGPT 交接指令</button>
      </div>
      <label><span>图像 prompt（可粘贴外部精修结果）</span><textarea value={refinedPrompt} onChange={(event) => setRefinedPrompt(event.target.value)} aria-label="图像 prompt" /></label>
      <button type="button" onClick={saveRefinedPrompt}><Save size={16} /> 保存 prompt</button>

      <div className="validation-form">
        <label><span>验证图片 URL</span><input value={validationUrl} onChange={(event) => setValidationUrl(event.target.value)} aria-label="验证图片 URL" placeholder="粘贴 URL 或使用下方本地上传" /></label>
        <label><span>本地上传图片</span><input type="file" accept="image/*" aria-label="本地上传验证图片" onChange={(event) => uploadImageFile(event.target.files?.[0])} /></label>
        <label><span>评审备注</span><input value={validationNote} onChange={(event) => setValidationNote(event.target.value)} aria-label="评审备注" /></label>
        <div className="segmented-control" aria-label="评审结论">
          <button type="button" className={verdict === "matches" ? "selected" : ""} onClick={() => setVerdict("matches")}>符合设计</button>
          <button type="button" className={verdict === "needs-revision" ? "selected" : ""} onClick={() => setVerdict("needs-revision")}>需修改</button>
          <button type="button" className={verdict === "reference-only" ? "selected" : ""} onClick={() => setVerdict("reference-only")}>仅供参考</button>
        </div>
        <div className="tag-row" aria-label="图像差异标签">
          {discrepancyTags.map(([tag, label]) => <button type="button" className={tags.includes(tag) ? "selected" : ""} key={tag} aria-label={`${label}标签`} onClick={() => toggleTag(tag)}>{label}</button>)}
        </div>
        <button type="button" onClick={attachValidation}><ImagePlus size={16} /> 保存评审记录</button>
      </div>

      <div className="validation-list">
        {validations.map((validation) => (
          <article className="validation-card" key={validation.id}>
            {validation.imageUrl ? <img src={validation.imageUrl} alt="花园效果图" /> : null}
            <div>
              <strong>{VERDICT_LABELS[validation.verdict] || validation.verdict}</strong>
              <p>{validation.note || "暂无评审备注。"}</p>
              <small>{(validation.tags || []).map((tag) => TAG_LABELS[tag] || tag).join(" · ") || "无差异标签"}{validation.provider ? ` · 来源：${validation.provider}` : ""}</small>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

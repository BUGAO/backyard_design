import { Copy, ImagePlus, Save } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

const discrepancyTags = [
  ["layout", "Layout"],
  ["scale", "Scale"],
  ["plant-identity", "Plant identity"],
  ["season", "Season"],
  ["hardscape", "Hardscape"]
];

export function VersionReview({ api, version, onVersionUpdate, onStatus }) {
  const [brief, setBrief] = useState(null);
  const [validations, setValidations] = useState([]);
  const [refinedPrompt, setRefinedPrompt] = useState("");
  const [validationUrl, setValidationUrl] = useState("");
  const [validationNote, setValidationNote] = useState("");
  const [verdict, setVerdict] = useState("reference-only");
  const [tags, setTags] = useState([]);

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
  const agentInstruction = `Act as a landscape visualisation agent. Read this structured backyard brief, preserve every placement and protected feature, resolve the planting hierarchy into one coherent realistic scene, and return only a polished image-generation prompt. Do not add paths, decks, pools, pergolas, furniture, people, labels, or plants not specified.\n\n${briefText}`;

  async function copy(value, message) {
    await navigator.clipboard?.writeText(value);
    onStatus(message);
  }

  async function saveRefinedPrompt() {
    if (!version || !refinedPrompt.trim()) return;
    const updated = await api.updateVersionPrompt(version.id, refinedPrompt.trim());
    onVersionUpdate(updated);
    onStatus("Refined prompt saved");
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
    onStatus("Image validation saved");
  }

  function toggleTag(tag) {
    setTags((current) => current.includes(tag) ? current.filter((value) => value !== tag) : [...current, tag]);
  }

  if (!version) {
    return <section className="panel review-panel"><h2>Visual validation</h2><p className="summary-text">Save a version to create its design brief and validation review.</p></section>;
  }

  return (
    <section className="panel review-panel">
      <div className="panel-head"><h2>Visual validation</h2><span className="version-score">{version.evaluation?.overallScore ?? "--"}</span></div>
      <div className="review-actions">
        <button type="button" onClick={() => copy(briefText, "Design brief copied")}><Copy size={16} /> Copy design brief</button>
        <button type="button" onClick={() => copy(agentInstruction, "ChatGPT handoff copied")}><Copy size={16} /> Copy ChatGPT handoff</button>
      </div>
      <label><span>Refined image prompt</span><textarea value={refinedPrompt} onChange={(event) => setRefinedPrompt(event.target.value)} aria-label="Refined image prompt" /></label>
      <button type="button" onClick={saveRefinedPrompt}><Save size={16} /> Save refined prompt</button>
      <div className="validation-form">
        <label><span>Validation image URL</span><input value={validationUrl} onChange={(event) => setValidationUrl(event.target.value)} aria-label="Validation image URL" /></label>
        <label><span>Review note</span><input value={validationNote} onChange={(event) => setValidationNote(event.target.value)} aria-label="Validation review note" /></label>
        <div className="segmented-control" aria-label="Validation verdict">
          <button type="button" className={verdict === "matches" ? "selected" : ""} onClick={() => setVerdict("matches")}>Matches design</button>
          <button type="button" className={verdict === "needs-revision" ? "selected" : ""} onClick={() => setVerdict("needs-revision")}>Needs revision</button>
          <button type="button" className={verdict === "reference-only" ? "selected" : ""} onClick={() => setVerdict("reference-only")}>Reference only</button>
        </div>
        <div className="tag-row" aria-label="Image discrepancy tags">
          {discrepancyTags.map(([tag, label]) => <button type="button" className={tags.includes(tag) ? "selected" : ""} key={tag} aria-label={`${label} tag`} onClick={() => toggleTag(tag)}>{label}</button>)}
        </div>
        <button type="button" onClick={attachValidation}><ImagePlus size={16} /> Attach reviewed image</button>
      </div>
      <div className="validation-list">
        {validations.map((validation) => (
          <article className="validation-card" key={validation.id}>
            {validation.imageUrl ? <img src={validation.imageUrl} alt="Garden validation" /> : null}
            <div><strong>{validation.verdict}</strong><p>{validation.note || "No review note."}</p><small>{validation.tags?.join(" · ") || "No discrepancy tags"}</small></div>
          </article>
        ))}
      </div>
    </section>
  );
}

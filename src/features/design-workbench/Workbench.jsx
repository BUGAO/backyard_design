import { Copy, ImagePlus, RotateCcw, Save, Sparkles } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { createDefaultState } from "./fixtures.js";

const plantLabels = {
  hydrangea: "Hydrangea",
  rose: "Shrub rose",
  peony: "Peony",
  evergreen: "Evergreen structure",
  perennial: "Perennial matrix",
  grass: "Ornamental grass"
};

export function Workbench({ api }) {
  const [template, setTemplate] = useState(null);
  const [plants, setPlants] = useState([]);
  const [design, setDesign] = useState(null);
  const [state, setState] = useState(createDefaultState());
  const [evaluation, setEvaluation] = useState(null);
  const [versions, setVersions] = useState([]);
  const [selectedVersion, setSelectedVersion] = useState(null);
  const [versionNotes, setVersionNotes] = useState("");
  const [validationUrl, setValidationUrl] = useState("");
  const [status, setStatus] = useState("Loading workbench...");
  const [error, setError] = useState("");

  useEffect(() => {
    let mounted = true;
    async function load() {
      try {
        const [nextTemplate, nextPlants, existingDesigns] = await Promise.all([
          api.getTemplate(),
          api.getPlants(),
          api.listDesigns()
        ]);
        if (!mounted) return;
        setTemplate(nextTemplate);
        setPlants(nextPlants);
        const nextDesign =
          existingDesigns[0] || (await api.createDesign({ name: "Backyard concept", state: createDefaultState() }));
        if (!mounted) return;
        setDesign(nextDesign);
        setState(nextDesign.state || createDefaultState());
        const [nextEvaluation, nextVersions] = await Promise.all([
          api.evaluateDesign(nextDesign.id),
          api.listVersions(nextDesign.id)
        ]);
        if (!mounted) return;
        setEvaluation(nextEvaluation);
        setVersions(nextVersions);
        setSelectedVersion(nextVersions[0] || null);
        setStatus("Ready");
      } catch (loadError) {
        setError(loadError.message);
        setStatus("Offline");
      }
    }
    load();
    return () => {
      mounted = false;
    };
  }, [api]);

  const plantsById = useMemo(() => Object.fromEntries(plants.map((plant) => [plant.id, plant])), [plants]);

  function updatePlant(plantId, patch) {
    setState((current) => ({
      ...current,
      plants: current.plants.map((plant) => (plant.plantId === plantId ? { ...plant, ...patch } : plant))
    }));
  }

  async function saveDesign() {
    if (!design) return;
    setError("");
    const updated = await api.updateDesign(design.id, { name: design.name, state });
    const nextEvaluation = await api.evaluateDesign(design.id);
    setDesign(updated);
    setEvaluation(nextEvaluation);
    setStatus("Design saved");
  }

  async function saveVersion() {
    if (!design) return;
    await saveDesign();
    const version = await api.createVersion(design.id, {
      name: `Balanced version`,
      notes: versionNotes
    });
    setVersions((current) => [version, ...current.filter((candidate) => candidate.id !== version.id)]);
    setSelectedVersion(version);
    setStatus("Version saved");
  }

  async function attachValidation() {
    if (!selectedVersion) return;
    await api.createImageValidation(selectedVersion.id, {
      provider: validationUrl ? "manual-url" : "manual-note",
      status: "saved",
      imageUrl: validationUrl,
      note: versionNotes
    });
    setStatus("Validation attached");
  }

  async function copyPrompt() {
    if (!selectedVersion?.prompt) return;
    await navigator.clipboard?.writeText(selectedVersion.prompt);
    setStatus("Prompt copied");
  }

  function restoreVersion(version) {
    setSelectedVersion(version);
    setState(version.snapshot);
    setEvaluation(version.evaluation);
    setStatus("Version restored");
  }

  return (
    <main className="workbench-shell">
      <header className="topbar">
        <div>
          <p className="eyebrow">{template?.name || "South-facing backyard"}</p>
          <h1>Garden Design Workbench</h1>
        </div>
        <div className="status-pill">{status}</div>
      </header>

      {error ? <p className="error-banner">{error}</p> : null}

      <section className="workspace-grid" aria-label="Garden design workspace">
        <div className="visual-band">
          <PlanView state={state} />
          <FrontView state={state} />
        </div>

        <PlantEditor state={state} plantsById={plantsById} updatePlant={updatePlant} saveDesign={saveDesign} />

        <RulePanel evaluation={evaluation} />

        <VersionPanel
          versions={versions}
          selectedVersion={selectedVersion}
          versionNotes={versionNotes}
          setVersionNotes={setVersionNotes}
          validationUrl={validationUrl}
          setValidationUrl={setValidationUrl}
          saveVersion={saveVersion}
          restoreVersion={restoreVersion}
          copyPrompt={copyPrompt}
          attachValidation={attachValidation}
        />

        <CatalogPanel plants={plants} />
      </section>
    </main>
  );
}

function PlantEditor({ state, plantsById, updatePlant, saveDesign }) {
  return (
    <section className="panel plant-panel">
      <div className="panel-head">
        <h2>Plant Editor</h2>
        <button type="button" onClick={saveDesign}>
          <Save size={16} /> Save design
        </button>
      </div>
      <div className="plant-list">
        {state.plants.map((selection) => {
          const profile = plantsById[selection.plantId];
          const name = profile?.commonName || plantLabels[selection.plantId] || selection.plantId;
          return (
            <div className="plant-row" key={selection.plantId}>
              <label className="toggle-line">
                <input
                  aria-label={`${name} enabled`}
                  type="checkbox"
                  checked={selection.enabled}
                  onChange={(event) => updatePlant(selection.plantId, { enabled: event.target.checked })}
                />
                <span>{name}</span>
              </label>
              <label>
                <span>Count</span>
                <input
                  aria-label={`${name} count`}
                  type="number"
                  min="0"
                  max="48"
                  value={selection.count}
                  onChange={(event) => updatePlant(selection.plantId, { count: Number(event.target.value) })}
                />
              </label>
              <label>
                <span>Color</span>
                <input
                  aria-label={`${name} color`}
                  type="color"
                  value={selection.color}
                  onChange={(event) => updatePlant(selection.plantId, { color: event.target.value })}
                />
              </label>
              <p>{profile?.notes}</p>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function RulePanel({ evaluation }) {
  const categories = evaluation?.categoryScores || {};
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Rule score {evaluation?.overallScore ?? "--"}</h2>
        <Sparkles size={18} />
      </div>
      <p className="summary-text">{evaluation?.summary || "Evaluating design..."}</p>
      <div className="score-grid">
        {Object.entries(categories).map(([key, value]) => (
          <span key={key}>
            <strong>{formatCategory(key)}</strong>
            {value}
          </span>
        ))}
      </div>
      <div className="rules-list">
        {(evaluation?.hardWarnings || []).map((warning) => (
          <p className="hard" key={warning.code}>{warning.message}</p>
        ))}
        {(evaluation?.softSuggestions || []).map((suggestion) => (
          <p key={suggestion.code}>{suggestion.message}</p>
        ))}
      </div>
    </section>
  );
}

function VersionPanel({
  versions,
  selectedVersion,
  versionNotes,
  setVersionNotes,
  validationUrl,
  setValidationUrl,
  saveVersion,
  restoreVersion,
  copyPrompt,
  attachValidation
}) {
  return (
    <section className="panel version-panel">
      <div className="panel-head">
        <h2>Versions</h2>
        <button type="button" onClick={saveVersion}>
          <Save size={16} /> Save version
        </button>
      </div>
      <label>
        <span>Version notes</span>
        <input value={versionNotes} onChange={(event) => setVersionNotes(event.target.value)} aria-label="Version notes" />
      </label>
      <div className="version-list">
        {versions.map((version) => (
          <button className={version.id === selectedVersion?.id ? "selected version-item" : "version-item"} key={version.id} type="button" onClick={() => restoreVersion(version)}>
            <RotateCcw size={15} />
            <span>{version.name}</span>
            <small>{version.evaluation?.overallScore ?? "--"}</small>
          </button>
        ))}
      </div>
      <label>
        <span>Prompt</span>
        <textarea readOnly value={selectedVersion?.prompt || ""} aria-label="Generated prompt" />
      </label>
      <div className="actions">
        <button type="button" onClick={copyPrompt}>
          <Copy size={16} /> Copy prompt
        </button>
      </div>
      <label>
        <span>Validation image URL</span>
        <input value={validationUrl} onChange={(event) => setValidationUrl(event.target.value)} aria-label="Validation image URL" />
      </label>
      <button type="button" onClick={attachValidation}>
        <ImagePlus size={16} /> Attach validation
      </button>
    </section>
  );
}

function CatalogPanel({ plants }) {
  return (
    <section className="panel catalog-panel">
      <h2>Plant Profiles</h2>
      <div className="catalog-grid">
        {plants.map((plant) => (
          <article key={plant.id}>
            <h3>{plant.commonName}</h3>
            <p>{plant.label}</p>
            <small>{plant.light} · {plant.water} · {plant.ph} · {plant.maintenance}</small>
          </article>
        ))}
      </div>
    </section>
  );
}

function PlanView({ state }) {
  const visible = Object.fromEntries(state.plants.filter((plant) => plant.enabled && plant.count > 0).map((plant) => [plant.plantId, plant.color]));
  return (
    <section className="drawing-panel">
      <h2>Top Plan</h2>
      <svg viewBox="0 0 1180 720" role="img" aria-label="Backyard top plan">
        <rect width="1180" height="720" fill="#f4f1e6" />
        <rect x="70" y="80" width="1040" height="170" fill="#d7c7aa" />
        <rect x="70" y="250" width="1040" height="70" fill="#8d8f86" />
        <rect x="500" y="285" width="180" height="250" fill="#bdb7a8" />
        <rect x="80" y="540" width="1020" height="120" fill="#a6bd78" />
        <circle cx="585" cy="210" r="72" fill="#6f7f56" opacity=".82" />
        {visible.evergreen && <PlantDots color={visible.evergreen} points={[[160, 130], [270, 140], [920, 135], [1030, 140], [840, 180]]} />}
        {visible.hydrangea && <PlantDots color={visible.hydrangea} points={[[430, 210], [500, 245], [675, 245], [750, 210]]} />}
        {visible.rose && <PlantDots color={visible.rose} points={[[220, 310], [320, 300], [860, 300], [960, 310]]} />}
        {visible.peony && <PlantDots color={visible.peony} points={[[390, 315], [455, 330], [730, 330], [790, 315]]} />}
        {visible.perennial && <PlantDots color={visible.perennial} points={[[165, 395], [255, 410], [365, 395], [815, 395], [925, 410], [1020, 395]]} r={17} />}
        {visible.grass && <PlantDots color={visible.grass} points={[[150, 575], [260, 600], [920, 600], [1030, 575]]} r={20} />}
        {state.customPlants.map((plant) => <circle key={plant.id} cx="610" cy="175" r="24" fill={plant.color} stroke="#fff" strokeWidth="4" />)}
      </svg>
    </section>
  );
}

function FrontView({ state }) {
  const color = state.plants.find((plant) => plant.plantId === "rose")?.color || "#d96f85";
  return (
    <section className="drawing-panel">
      <h2>Front View</h2>
      <svg viewBox="0 0 1180 520" role="img" aria-label="Backyard front concept">
        <rect width="1180" height="520" fill="#e8eef0" />
        <rect y="320" width="1180" height="200" fill="#9db36f" />
        <rect x="0" y="250" width="1180" height="95" fill="#96978e" />
        <rect x="515" y="265" width="150" height="180" fill="#c9c2b3" />
        <rect x="0" y="90" width="1180" height="86" fill="#c78d55" opacity=".72" />
        <circle cx="585" cy="155" r="110" fill="#657d50" />
        <PlantDots color="#31543a" points={[[130, 205], [230, 210], [940, 210], [1045, 205]]} r={42} />
        <PlantDots color="#e8b9c8" points={[[415, 255], [485, 275], [690, 275], [760, 255]]} r={34} />
        <PlantDots color={color} points={[[250, 300], [340, 300], [850, 300], [940, 300]]} r={28} />
        <PlantDots color="#8f7bb7" points={[[145, 335], [285, 345], [430, 340], [755, 340], [900, 345], [1035, 335]]} r={20} />
      </svg>
    </section>
  );
}

function PlantDots({ color, points, r = 24 }) {
  return points.map(([cx, cy]) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={r} fill={color} opacity=".9" />);
}

function formatCategory(key) {
  return key.replace(/([A-Z])/g, " $1").replace(/^./, (letter) => letter.toUpperCase());
}

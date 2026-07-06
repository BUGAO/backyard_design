import { Copy, ImagePlus, RotateCcw, Save, Sparkles } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { clampPlantPosition, GardenScene, normalizePlantSpecimens, resolveSpecimenPositions, withDefaultPlantPositions } from "./GardenScene.jsx";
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
          existingDesigns[0] || (await api.createDesign({ name: "Backyard concept", state: withDefaultPlantPositions(createDefaultState()) }));
        if (!mounted) return;
        const nextState = withDefaultPlantPositions(nextDesign.state || createDefaultState());
        setDesign(nextDesign);
        setState(nextState);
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
      plants: current.plants.map((plant) => {
        if (plant.plantId !== plantId) return plant;
        const next = { ...plant, ...patch };
        if (Object.hasOwn(patch, "count")) {
          return { ...next, specimens: normalizePlantSpecimens(next, next.count) };
        }
        return next;
      })
    }));
  }

  function movePlant(plantId, x, z, options = {}) {
    setState((current) => ({
      ...current,
      plants: current.plants.map((plant) => {
        if (plant.plantId !== plantId) return plant;
        if (Number.isInteger(options.specimenIndex)) {
          const specimens = resolveSpecimenPositions(plant);
          const clamped = clampPlantPosition(plant.plantId, x, z);
          specimens[options.specimenIndex] = {
            ...(specimens[options.specimenIndex] || { id: `${plant.plantId}-${options.specimenIndex + 1}` }),
            x: clamped.x,
            z: clamped.z
          };
          return { ...plant, specimens };
        }
        const next = clampPlantPosition(plant.plantId, x, z);
        const currentX = Number.isFinite(plant.x) ? plant.x : next.x;
        const currentZ = Number.isFinite(plant.z) ? plant.z : next.z;
        const dx = next.x - currentX;
        const dz = next.z - currentZ;
        const specimens = resolveSpecimenPositions(plant).map((specimen) => {
          const moved = clampPlantPosition(plant.plantId, specimen.x + dx, specimen.z + dz);
          return { ...specimen, x: moved.x, z: moved.z };
        });
        return { ...plant, x: next.x, z: next.z, specimens };
      })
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
    setState(withDefaultPlantPositions(version.snapshot));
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
          <GardenScene state={state} onMovePlant={movePlant} />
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

function formatCategory(key) {
  return key.replace(/([A-Z])/g, " $1").replace(/^./, (letter) => letter.toUpperCase());
}

function roundPosition(value) {
  return Math.round(value * 100) / 100;
}

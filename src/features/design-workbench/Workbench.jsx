import { RotateCcw, Save, Sparkles } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { clampPlantPosition, GardenScene, normalizePlantSpecimens, resolveSpecimenPositions, withDefaultPlantPositions } from "./GardenScene.jsx";
import { createDefaultState } from "./fixtures.js";
import { PlantingPack } from "./PlantingPack.jsx";
import { VersionReview } from "./VersionReview.jsx";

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
  const [selectedRule, setSelectedRule] = useState(null);
  const [comparisonVersionId, setComparisonVersionId] = useState("");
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

  useEffect(() => {
    if (!design || !api.evaluateState) return undefined;
    const timeout = window.setTimeout(async () => {
      try {
        const nextEvaluation = await api.evaluateState(state);
        setEvaluation(nextEvaluation);
      } catch (evaluateError) {
        setError(evaluateError.message);
      }
    }, 180);
    return () => window.clearTimeout(timeout);
  }, [api, design, state]);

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

  function removePlant(plantId) {
    setState((current) => ({ ...current, plants: current.plants.filter((plant) => plant.plantId !== plantId) }));
  }

  function addPlant(profile) {
    setState((current) => ({
      ...current,
      plants: [...current.plants, defaultPlantSelection(profile)]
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

  function restoreVersion(version) {
    setSelectedVersion(version);
    setState(withDefaultPlantPositions(version.snapshot));
    setEvaluation(version.evaluation);
    setStatus("Version restored");
  }

  function updateVersion(updatedVersion) {
    setVersions((current) => current.map((version) => version.id === updatedVersion.id ? updatedVersion : version));
    setSelectedVersion(updatedVersion);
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
          <GardenScene state={state} template={template} focusPlantId={selectedRule?.relatedPlantIds?.[0]} onMovePlant={movePlant} />
        </div>

        <PlantEditor state={state} plants={plants} plantsById={plantsById} updatePlant={updatePlant} removePlant={removePlant} addPlant={addPlant} saveDesign={saveDesign} />

        <RulePanel evaluation={evaluation} selectedRule={selectedRule} onSelectRule={setSelectedRule} />

        <VersionPanel
          versions={versions}
          selectedVersion={selectedVersion}
          versionNotes={versionNotes}
          setVersionNotes={setVersionNotes}
          saveVersion={saveVersion}
          restoreVersion={restoreVersion}
          selectVersion={setSelectedVersion}
          comparisonVersionId={comparisonVersionId}
          setComparisonVersionId={setComparisonVersionId}
        />

        <VersionReview api={api} version={selectedVersion} onVersionUpdate={updateVersion} onStatus={setStatus} />

        <PlantingPack api={api} versionId={selectedVersion?.id} />

        <CatalogPanel plants={plants} />
      </section>
    </main>
  );
}

function PlantEditor({ state, plants, plantsById, updatePlant, removePlant, addPlant, saveDesign }) {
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
              <button type="button" className="icon-button danger" aria-label={`Remove ${name}`} title={`Remove ${name}`} onClick={() => removePlant(selection.plantId)}>
                Remove
              </button>
              <p>{profile?.notes}</p>
            </div>
          );
        })}
      </div>
      <div className="plant-palette" aria-label="Plant palette">
        {plants.filter((profile) => !state.plants.some((selection) => selection.plantId === profile.id)).map((profile) => (
          <button type="button" key={profile.id} onClick={() => addPlant(profile)} aria-label={`Add ${profile.commonName}`}>
            Add {profile.commonName}
          </button>
        ))}
      </div>
    </section>
  );
}

function RulePanel({ evaluation, selectedRule, onSelectRule }) {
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
          <button type="button" className={selectedRule === warning ? "hard selected-rule" : "hard"} key={`${warning.code}-${warning.relatedSpecimenIds?.join("-") || "general"}`} onClick={() => onSelectRule(warning)}>{warning.message}</button>
        ))}
        {(evaluation?.softSuggestions || []).map((suggestion) => (
          <button type="button" className={selectedRule === suggestion ? "selected-rule" : ""} key={suggestion.code} onClick={() => onSelectRule(suggestion)}>{suggestion.message}</button>
        ))}
      </div>
    </section>
  );
}

function defaultPlantSelection(profile) {
  const defaults = {
    hydrangea: { x: -1.05, z: -1.8, count: 3, color: "#e8b9c8" },
    rose: { x: -3.35, z: -0.45, count: 3, color: "#d96f85" },
    peony: { x: 1.55, z: -0.25, count: 3, color: "#f0d7d2" },
    evergreen: { x: 4, z: -3.55, count: 3, color: "#31543a" },
    perennial: { x: -1.25, z: 1.15, count: 6, color: "#8f7bb7" },
    grass: { x: 0.75, z: 3.3, count: 4, color: "#c5a36b" }
  };
  const placement = defaults[profile.id] || { x: 0, z: 0, count: 3, color: "#6f9c61" };
  const selection = { plantId: profile.id, zoneId: profile.suitableZones?.[0] || "sunny-side-beds", enabled: true, ...placement };
  return { ...selection, specimens: normalizePlantSpecimens(selection, selection.count) };
}

function VersionPanel({
  versions,
  selectedVersion,
  versionNotes,
  setVersionNotes,
  saveVersion,
  restoreVersion,
  selectVersion,
  comparisonVersionId,
  setComparisonVersionId
}) {
  const comparisonVersion = versions.find((version) => version.id === comparisonVersionId);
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
          <div className={version.id === selectedVersion?.id ? "selected version-item" : "version-item"} key={version.id}>
            <button type="button" className="version-select" onClick={() => selectVersion(version)}><span>{version.name}</span><small>{version.evaluation?.overallScore ?? "--"}</small></button>
            <button type="button" className="version-action" aria-label={`Restore ${version.name}`} title={`Restore ${version.name}`} onClick={() => restoreVersion(version)}><RotateCcw size={15} /></button>
            <button type="button" className={comparisonVersionId === version.id ? "version-action selected" : "version-action"} aria-label={`Compare ${version.name}`} title={`Compare ${version.name}`} onClick={() => setComparisonVersionId(comparisonVersionId === version.id ? "" : version.id)}>Compare</button>
          </div>
        ))}
      </div>
      {comparisonVersion && selectedVersion ? <VersionComparison current={selectedVersion} baseline={comparisonVersion} /> : null}
    </section>
  );
}

function VersionComparison({ current, baseline }) {
  const scoreDelta = (current.evaluation?.overallScore || 0) - (baseline.evaluation?.overallScore || 0);
  const count = (version) => version.snapshot?.plants?.filter((plant) => plant.enabled).reduce((total, plant) => total + plant.count, 0) || 0;
  return <div className="version-comparison"><strong>Compared with {baseline.name}</strong><span>Score {scoreDelta >= 0 ? "+" : ""}{scoreDelta}</span><span>Plants {count(current) - count(baseline) >= 0 ? "+" : ""}{count(current) - count(baseline)}</span></div>;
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

import { RotateCcw, Save } from "lucide-react";

export function VersionPanel({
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
        <h2>版本</h2>
        <button type="button" onClick={saveVersion}>
          <Save size={16} /> 保存版本
        </button>
      </div>
      <label>
        <span>版本备注</span>
        <input value={versionNotes} onChange={(event) => setVersionNotes(event.target.value)} aria-label="版本备注" />
      </label>
      <div className="version-list">
        {versions.map((version) => (
          <div className={version.id === selectedVersion?.id ? "selected version-item" : "version-item"} key={version.id}>
            <button type="button" className="version-select" onClick={() => selectVersion(version)}><span>{version.name}</span><small>{version.evaluation?.overallScore ?? "--"}</small></button>
            <button type="button" className="version-action" aria-label={`恢复${version.name}`} title={`恢复${version.name}`} onClick={() => restoreVersion(version)}><RotateCcw size={15} /></button>
            <button type="button" className={comparisonVersionId === version.id ? "version-action selected" : "version-action"} aria-label={`对比${version.name}`} title={`对比${version.name}`} onClick={() => setComparisonVersionId(comparisonVersionId === version.id ? "" : version.id)}>对比</button>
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
  const countDelta = count(current) - count(baseline);
  return (
    <div className="version-comparison">
      <strong>与「{baseline.name}」对比</strong>
      <span>评分 {scoreDelta >= 0 ? "+" : ""}{scoreDelta}</span>
      <span>株数 {countDelta >= 0 ? "+" : ""}{countDelta}</span>
    </div>
  );
}

import { useEffect, useState } from "react";

export function PlantingPack({ api, versionId }) {
  const [pack, setPack] = useState(null);

  useEffect(() => {
    if (!versionId) {
      setPack(null);
      return;
    }
    api.getPlantingPack(versionId).then(setPack).catch(() => setPack(null));
  }, [api, versionId]);

  if (!versionId) return <section className="panel pack-panel"><h2>Planting pack</h2><p className="summary-text">Save and select a version to prepare an execution pack.</p></section>;
  if (!pack) return <section className="panel pack-panel"><h2>Planting pack</h2><p className="summary-text">Preparing version data...</p></section>;

  return (
    <section className="panel pack-panel">
      <div className="panel-head"><h2>Planting pack</h2><strong>{formatCurrency(pack.totalCostLow)} - {formatCurrency(pack.totalCostHigh)}</strong></div>
      {pack.advisory ? <div className="pack-warning">{pack.warnings.map((warning) => <p key={warning}>{warning}</p>)}</div> : <p className="summary-text">No hard planting conflicts remain in this version.</p>}
      <div className="pack-list">
        {pack.items.map((item) => <article key={item.plantId}><h3>{item.name} <small>{item.count} plants</small></h3><p>{item.zoneId} · target {item.recommendedSpacingM}m · actual {item.actualSpacingM || "--"}m</p><small>{formatCurrency(item.costLow)} - {formatCurrency(item.costHigh)} · {item.installationNote}</small></article>)}
      </div>
    </section>
  );
}

function formatCurrency(value) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(value || 0);
}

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

  if (!versionId) return <section className="panel pack-panel"><h2>种植清单</h2><p className="summary-text">保存并选择一个版本后，即可生成采购与施工清单。</p></section>;
  if (!pack) return <section className="panel pack-panel"><h2>种植清单</h2><p className="summary-text">正在准备版本数据…</p></section>;

  return (
    <section className="panel pack-panel">
      <div className="panel-head"><h2>种植清单</h2><strong>{formatCurrency(pack.totalCostLow)} - {formatCurrency(pack.totalCostHigh)}</strong></div>
      {pack.advisory ? <div className="pack-warning">{pack.warnings.map((warning) => <p key={warning}>{warning}</p>)}</div> : <p className="summary-text">该版本没有遗留的硬性种植冲突。</p>}
      <div className="pack-list">
        {pack.items.map((item) => (
          <article key={item.plantId}>
            <h3>{item.name} <small>{item.count} 株</small></h3>
            <p>建议间距 {item.recommendedSpacingM} 米 · 实际间距 {item.actualSpacingM || "--"} 米</p>
            <small>{formatCurrency(item.costLow)} - {formatCurrency(item.costHigh)} · {item.installationNote}</small>
          </article>
        ))}
      </div>
    </section>
  );
}

function formatCurrency(value) {
  return new Intl.NumberFormat("zh-CN", { style: "currency", currency: "CNY", maximumFractionDigits: 0 }).format(value || 0);
}

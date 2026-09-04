import { CATEGORY_LABELS } from "../labels.js";

export function RulePanel({ evaluation, onSelectRule }) {
  const categories = evaluation?.categoryScores || {};
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>规则评分 {evaluation?.overallScore ?? "--"}</h2>
      </div>
      <p className="summary-text">{evaluation?.summary || "正在评估设计…"}</p>
      <div className="score-grid">
        {Object.entries(categories).map(([key, value]) => (
          <span key={key} className={value < 70 ? "low-score" : ""}>
            <strong>{CATEGORY_LABELS[key] || key}</strong>
            {value}
          </span>
        ))}
      </div>
      <div className="rules-list">
        {(evaluation?.hardWarnings || []).map((warning) => (
          <button type="button" className="hard" key={`${warning.code}-${warning.relatedSpecimenIds?.join("-") || "general"}`} onClick={() => onSelectRule(warning)}>{warning.message}</button>
        ))}
        {(evaluation?.softSuggestions || []).map((suggestion) => (
          <button type="button" key={`${suggestion.code}-${suggestion.relatedSpecimenIds?.join("-") || "general"}`} onClick={() => onSelectRule(suggestion)}>{suggestion.message}</button>
        ))}
      </div>
      <p className="summary-text">点击警告会在画布中选中相关植物；冲突植株头顶有红色标记。</p>
    </section>
  );
}

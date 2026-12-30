import { useState } from "react";

const BASE_COLUMNS = [
  { key: "id", label: "id" },
  { key: "space_id", label: "space_id" },
  { key: "parent_id", label: "parent_id" },
  { key: "base_type", label: "base_type" },
  { key: "custom_item_type_id", label: "custom_item_type_id" },
  { key: "blueprint_id", label: "blueprint_id" },
  { key: "name", label: "name" },
  { key: "description", label: "description" },
  { key: "status", label: "status" },
  { key: "completed", label: "completed" },
  { key: "priority", label: "priority" },
  { key: "due_date", label: "due_date" },
  { key: "start_date", label: "start_date" },
  { key: "end_date", label: "end_date" },
  { key: "created_at", label: "created_at" },
  { key: "updated_at", label: "updated_at" },
];
const OPERATORS = ["=", "!=", ">", "<", ">=", "<=", "ILIKE"];
const API_BASE = "http://127.0.0.1:8000";

export default function CreateViewModal({ customFields = [], onClose, onCreated }) {
  const [mode, setMode] = useState("builder");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const allColumns = [
    ...BASE_COLUMNS,
    ...customFields.map((cf) => ({ key: cf.id, label: cf.name })),
  ];

  const [name, setName] = useState("");
  const [selectedCols, setSelectedCols] = useState([
    "id",
    "name",
    "base_type",
    "priority",
    "completed",
  ]);
  const [filters, setFilters] = useState([
    { column: "completed", operator: "=", value: "false", value_type: "literal" },
  ]);
  const [orderBy, setOrderBy] = useState("created_at");
  const [orderDir, setOrderDir] = useState("DESC");

  const [sql, setSql] = useState(
    `CREATE VIEW my_custom_view AS\nSELECT id, name, base_type, priority, completed, created_at, updated_at\nFROM work_items\nWHERE completed = false\nORDER BY updated_at DESC;`
  );

  const toggleColumn = (colKey) => {
    setSelectedCols((prev) =>
      prev.includes(colKey) ? prev.filter((c) => c !== colKey) : [...prev, colKey]
    );
  };

  const addFilter = () => {
    setFilters([
      ...filters,
      { column: "priority", operator: "=", value: "high", value_type: "literal" },
    ]);
  };

  const updateFilter = (idx, field, val) => {
    setFilters((prev) => prev.map((f, i) => (i === idx ? { ...f, [field]: val } : f)));
  };

  const removeFilter = (idx) => {
    setFilters((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);

    try {
      const endpoint = mode === "builder" ? "/views/builder" : "/views/sql";
      const body =
        mode === "builder"
          ? { name, columns: selectedCols, filters, order_by: orderBy, order_dir: orderDir }
          : { sql };

      const res = await fetch(`${API_BASE}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Failed to create view");

      onCreated();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={styles.backdrop}>
      <div style={styles.modal}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h3 style={{ margin: 0 }}>Create Database View</h3>
          <button onClick={onClose}>✕</button>
        </div>

        <div style={{ display: "flex", gap: 8, margin: "16px 0" }}>
          <button
            type="button"
            onClick={() => setMode("builder")}
            style={mode === "builder" ? styles.activeTab : styles.tab}
          >
            UI Builder
          </button>
          <button
            type="button"
            onClick={() => setMode("sql")}
            style={mode === "sql" ? styles.activeTab : styles.tab}
          >
            SQL Query
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          {mode === "builder" ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <label>
                View Name:
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. high_priority_pending"
                  style={{ width: "100%", padding: 6, marginTop: 4 }}
                />
              </label>

              <div>
                <strong>Columns:</strong>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 6 }}>
                  {allColumns.map((col) => (
                    <label key={col.key} style={{ fontSize: 14 }}>
                      <input
                        type="checkbox"
                        checked={selectedCols.includes(col.key)}
                        onChange={() => toggleColumn(col.key)}
                      />{" "}
                      {col.label}
                    </label>
                  ))}
                </div>
              </div>

              <div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <strong>Filters (WHERE):</strong>
                  <button type="button" onClick={addFilter}>+ Add Filter</button>
                </div>
                {filters.map((f, idx) => (
                  <div key={idx} style={{ display: "flex", gap: 6, marginTop: 6 }}>
                    <select
                      value={f.column}
                      onChange={(e) => updateFilter(idx, "column", e.target.value)}
                    >
                      {allColumns.map((c) => (
                        <option key={c.key} value={c.key}>{c.label}</option>
                      ))}
                    </select>
                    <select
                      value={f.operator}
                      onChange={(e) => updateFilter(idx, "operator", e.target.value)}
                    >
                      {OPERATORS.map((op) => (
                        <option key={op} value={op}>{op}</option>
                      ))}
                    </select>
                    <select
                      value={f.value_type || "literal"}
                      onChange={(e) => {
                        const nextType = e.target.value;
                        updateFilter(idx, "value_type", nextType);
                        updateFilter(
                          idx,
                          "value",
                          nextType === "column" ? allColumns[0]?.key || "" : ""
                        );
                      }}
                    >
                      <option value="literal">Value</option>
                      <option value="column">Field</option>
                    </select>
                    {f.value_type === "column" ? (
                      <select
                        value={f.value}
                        onChange={(e) => updateFilter(idx, "value", e.target.value)}
                        style={{ flex: 1 }}
                      >
                        {allColumns.map((c) => (
                          <option key={c.key} value={c.key}>{c.label}</option>
                        ))}
                      </select>
                    ) : (
                      <input
                        value={f.value}
                        onChange={(e) => updateFilter(idx, "value", e.target.value)}
                        placeholder="value"
                        style={{ flex: 1 }}
                      />
                    )}
                    <button type="button" onClick={() => removeFilter(idx)}>🗑</button>
                  </div>
                ))}
              </div>

              <div style={{ display: "flex", gap: 8 }}>
                <label style={{ flex: 1 }}>
                  Order By:
                  <select
                    value={orderBy}
                    onChange={(e) => setOrderBy(e.target.value)}
                    style={{ width: "100%", padding: 6 }}
                  >
                    {allColumns.map((c) => (
                      <option key={c.key} value={c.key}>{c.label}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Direction:
                  <select
                    value={orderDir}
                    onChange={(e) => setOrderDir(e.target.value)}
                    style={{ width: "100%", padding: 6 }}
                  >
                    <option value="DESC">DESC</option>
                    <option value="ASC">ASC</option>
                  </select>
                </label>
              </div>
            </div>
          ) : (
            <textarea
              value={sql}
              onChange={(e) => setSql(e.target.value)}
              rows={8}
              style={{ width: "100%", fontFamily: "monospace", padding: 8 }}
            />
          )}

          {error && <p style={{ color: "crimson", fontSize: 13 }}>{error}</p>}

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
            <button type="button" onClick={onClose}>Cancel</button>
            <button type="submit" disabled={submitting}>
              {submitting ? "Creating..." : "Create View"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

const styles = {
  backdrop: {
    position: "fixed",
    inset: 0,
    background: "rgba(0,0,0,0.45)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 1000,
  },
  modal: {
    background: "#fff",
    padding: 20,
    borderRadius: 8,
    width: 600,
    maxWidth: "94vw",
    boxShadow: "0 10px 30px rgba(0,0,0,0.2)",
  },
  tab: { padding: "6px 14px", border: "1px solid #ccc", background: "#f5f5f5", cursor: "pointer" },
  activeTab: {
    padding: "6px 14px",
    border: "1px solid #222",
    background: "#222",
    color: "#fff",
    cursor: "pointer",
  },
};
import { useEffect, useState } from "react";
import CreateViewModal from "./CreateViewModal";

const API_BASE = "http://localhost:8000";

export default function App() {
  const [views, setViews] = useState([]);
  const [activeView, setActiveView] = useState("tasks");
  const [columns, setColumns] = useState([]);
  const [rows, setRows] = useState([]);
  const [title, setTitle] = useState("");
  const [showModal, setShowModal] = useState(false);

  const fetchViews = async () => {
    const res = await fetch(`${API_BASE}/views`);
    setViews(await res.json());
  };

  const fetchData = async (viewName) => {
    const res = await fetch(`${API_BASE}/views/${viewName}/data`);
    if (res.ok) {
      const data = await res.json();
      setColumns(data.columns);
      setRows(data.rows);
    }
  };

  useEffect(() => {
    fetchViews();
    fetchData(activeView);
  }, [activeView]);

  const addTask = async (e) => {
    e.preventDefault();
    if (!title.trim()) return;
    await fetch(`${API_BASE}/tasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title }),
    });
    setTitle("");
    fetchData(activeView);
  };

  const deleteView = async (viewName) => {
    const confirmed = window.confirm(
      `Delete view "${viewName}"?\n\nThis will permanently run DROP VIEW on PostgreSQL. Your underlying tasks table will NOT be affected.`
    );
    if (!confirmed) return;
  
    const res = await fetch(`${API_BASE}/views/${viewName}`, { method: "DELETE" });
    if (!res.ok) {
      alert(`Failed to delete view "${viewName}".`);
      return;
    }
  
    if (activeView === viewName) setActiveView("tasks");
    fetchViews();
  };

  return (
    <div style={{ maxWidth: 820, margin: "40px auto", fontFamily: "sans-serif" }}>
      <h2>Task Tracker</h2>

      <form onSubmit={addTask} style={{ display: "flex", gap: 8, marginBottom: 20 }}>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Add a new task..."
          style={{ flex: 1, padding: 8 }}
        />
        <button type="submit" style={{ padding: "8px 16px" }}>Add</button>
      </form>

      {/* View Tabs + "+" Button */}
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 12, alignItems: "center" }}>
        <button
          onClick={() => setActiveView("tasks")}
          style={{
            padding: "6px 12px",
            background: activeView === "tasks" ? "#222" : "#eee",
            color: activeView === "tasks" ? "#fff" : "#000",
            border: "none",
            borderRadius: 4,
            cursor: "pointer",
          }}
        >
          tasks (table)
        </button>

        {views.map((v) => (
          <div key={v.name} style={{ display: "flex", alignItems: "center" }}>
            <button
              onClick={() => setActiveView(v.name)}
              style={{
                padding: "6px 10px",
                background: activeView === v.name ? "#222" : "#eee",
                color: activeView === v.name ? "#fff" : "#000",
                border: "none",
                borderRadius: "4px 0 0 4px",
                cursor: "pointer",
              }}
            >
              {v.name}
            </button>
            <button
              onClick={() => deleteView(v.name)}
              title="Drop view"
              style={{
                padding: "6px 6px",
                background: "#ddd",
                border: "none",
                borderRadius: "0 4px 4px 0",
                cursor: "pointer",
              }}
            >
              ✕
            </button>
          </div>
        ))}

        <button
          onClick={() => setShowModal(true)}
          title="Create new database view"
          style={{
            padding: "6px 12px",
            fontWeight: "bold",
            border: "1px dashed #666",
            borderRadius: 4,
            background: "#fff",
            cursor: "pointer",
          }}
        >
          +
        </button>
      </div>

      {/* Dynamic Table */}
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
        <thead>
          <tr>
            {columns.map((col) => (
              <th key={col} style={{ textAlign: "left", padding: 8, borderBottom: "2px solid #ccc" }}>
                {col}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, idx) => (
            <tr key={idx}>
              {columns.map((col) => (
                <td key={col} style={{ padding: 8, borderBottom: "1px solid #eee" }}>
                  {String(row[col])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>

      {showModal && (
        <CreateViewModal
          onClose={() => setShowModal(false)}
          onCreated={() => fetchViews()}
        />
      )}
    </div>
  );
}
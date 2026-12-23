import { useEffect, useState } from "react";

const API_BASE = "http://127.0.0.1:8000";
const READ_ONLY_COLUMNS = new Set(["id", "created_at", "updated_at", "parent_task_id"]);
const PRIORITY_OPTIONS = ["low", "medium", "high"];

function ProjectNode({
  project,
  allProjects,
  activeProjectId,
  onSelect,
  onAddSub,
  onDelete,
  depth = 0,
}) {
  const children = allProjects.filter((p) => p.parent_id === project.id);
  const isActive = activeProjectId === project.id;

  return (
    <div style={{ marginLeft: depth * 12 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "5px 8px",
          marginBottom: 2,
          borderRadius: 4,
          background: isActive ? "#222" : "transparent",
          color: isActive ? "#fff" : "#111",
          cursor: "pointer",
        }}
      >
        <span onClick={() => onSelect(project.id)} style={{ flex: 1, fontSize: 14 }}>
          {depth > 0 ? "↳ " : "📁 "}
          {project.name}
        </span>
        <span style={{ display: "flex", gap: 4 }}>
          <button
            type="button"
            title="Add sub-project"
            onClick={(e) => {
              e.stopPropagation();
              onAddSub(project.id);
            }}
            style={{ fontSize: 11, padding: "1px 5px" }}
          >
            +
          </button>
          <button
            type="button"
            title="Delete project & children"
            onClick={(e) => {
              e.stopPropagation();
              onDelete(project.id, project.name);
            }}
            style={{ fontSize: 11, padding: "1px 5px" }}
          >
            ✕
          </button>
        </span>
      </div>
      {children.map((child) => (
        <ProjectNode
          key={child.id}
          project={child}
          allProjects={allProjects}
          activeProjectId={activeProjectId}
          onSelect={onSelect}
          onAddSub={onAddSub}
          onDelete={onDelete}
          depth={depth + 1}
        />
      ))}
    </div>
  );
}

// Flatten tasks tree into ordered rows with a `depth` property for indentation
function buildTaskTreeRows(tasks, parentId = null, depth = 0) {
  return tasks
    .filter((t) => (t.parent_task_id ?? null) === parentId)
    .flatMap((t) => [{ ...t, _depth: depth }, ...buildTaskTreeRows(tasks, t.id, depth + 1)]);
}

export default function App() {
  const [projects, setProjects] = useState([]);
  const [activeProjectId, setActiveProjectId] = useState(null);
  const [tasks, setTasks] = useState([]);
  const [activeView, setActiveView] = useState("tasks");
  const [views, setViews] = useState([]);

  const [newTask, setNewTask] = useState({
    title: "",
    completed: false,
    priority: "medium",
  });

  const [editingCell, setEditingCell] = useState(null);
  const [draftValue, setDraftValue] = useState("");
  const [savingId, setSavingId] = useState(null);
  const [error, setError] = useState("");

  async function loadProjects() {
    const res = await fetch(`${API_BASE}/projects`);
    if (res.ok) {
      const data = await res.json();
      setProjects(data);
      if (activeProjectId === null && data.length > 0) {
        setActiveProjectId(data[0].id);
      }
    }
  }

  async function loadViews() {
    const res = await fetch(`${API_BASE}/views`);
    if (res.ok) {
      const data = await res.json();
      setViews(Array.isArray(data) ? data : data.views ?? []);
    }
  }

  async function loadTasks(source = activeView, projId = activeProjectId) {
    setError("");
    const url =
      source === "tasks"
        ? projId
          ? `${API_BASE}/projects/${projId}/tasks`
          : `${API_BASE}/tasks`
        : `${API_BASE}/views/${encodeURIComponent(source)}/data`;

    const res = await fetch(url);
    if (!res.ok) {
      setError(`Failed to load ${source}`);
      return;
    }
    const data = await res.json();
    setTasks(Array.isArray(data) ? data : data.rows ?? []);
  }

  useEffect(() => {
    loadProjects();
    loadViews();
  }, []);

  useEffect(() => {
    loadTasks(activeView, activeProjectId);
  }, [activeView, activeProjectId]);

  async function handleCreateProject(parentId = null) {
    const name = window.prompt(parentId ? "Sub-project name:" : "Project name:");
    if (!name?.trim()) return;

    const res = await fetch(`${API_BASE}/projects`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: name.trim(), parent_id: parentId }),
    });
    if (!res.ok) {
      setError("Failed to create project");
      return;
    }
    const created = await res.json();
    await loadProjects();
    setActiveProjectId(created.id);
    setActiveView("tasks");
  }

  async function handleDeleteProject(projectId, name) {
    const confirmed = window.confirm(
      `Delete project "${name}"?\n\nThis will cascade-delete all sub-projects and tasks inside it.`
    );
    if (!confirmed) return;

    const res = await fetch(`${API_BASE}/projects/${projectId}`, { method: "DELETE" });
    if (!res.ok) {
      setError("Failed to delete project");
      return;
    }
    if (activeProjectId === projectId) {
      setActiveProjectId(null);
    }
    await loadProjects();
  }

  async function handleCreateTask(e) {
    e.preventDefault();
    const trimmed = newTask.title.trim();
    if (!trimmed || !activeProjectId) return;

    setError("");
    const res = await fetch(`${API_BASE}/tasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: trimmed,
        completed: newTask.completed,
        priority: newTask.priority,
        project_id: activeProjectId,
      }),
    });

    if (!res.ok) {
      setError("Failed to create task");
      return;
    }

    setNewTask({ title: "", completed: false, priority: "medium" });
    await loadTasks(activeView, activeProjectId);
  }

  async function handleAddSubTask(parentTask) {
    const title = window.prompt(`Sub-task for "${parentTask.title}":`);
    if (!title?.trim()) return;

    const res = await fetch(`${API_BASE}/tasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: title.trim(),
        completed: false,
        priority: "medium",
        project_id: parentTask.project_id,
        parent_task_id: parentTask.id,
      }),
    });

    if (!res.ok) {
      setError("Failed to create sub-task");
      return;
    }
    await loadTasks(activeView, activeProjectId);
  }

  async function handleDeleteTask(taskId) {
    if (!window.confirm("Delete this task and any sub-tasks inside it?")) return;
    const res = await fetch(`${API_BASE}/tasks/${taskId}`, { method: "DELETE" });
    if (!res.ok) {
      setError("Failed to delete task");
      return;
    }
    await loadTasks(activeView, activeProjectId);
  }

  async function handleDeleteView(viewName) {
    const confirmed = window.confirm(
      `Delete view "${viewName}"?\n\nThis will permanently run DROP VIEW on PostgreSQL. Your underlying tasks table will NOT be affected.`
    );
    if (!confirmed) return;

    const res = await fetch(`${API_BASE}/views/${encodeURIComponent(viewName)}`, {
      method: "DELETE",
    });
    if (!res.ok) {
      setError(`Failed to delete view "${viewName}"`);
      return;
    }
    if (activeView === viewName) setActiveView("tasks");
    await loadViews();
  }

  function startEdit(task, field) {
    if (READ_ONLY_COLUMNS.has(field) || activeView !== "tasks") return;
    setEditingCell({ taskId: task.id, field });
    setDraftValue(task[field] ?? "");
  }

  function cancelEdit() {
    setEditingCell(null);
    setDraftValue("");
  }

  async function commitEdit(task, field, nextValueOverride) {
    const rawValue = nextValueOverride !== undefined ? nextValueOverride : draftValue;
    const payload = {};

    if (field === "title") {
      const cleaned = String(rawValue).trim();
      if (!cleaned || cleaned === task.title) {
        cancelEdit();
        return;
      }
      payload.title = cleaned;
    } else if (field === "completed") {
      const boolValue = Boolean(rawValue);
      if (boolValue === Boolean(task.completed)) {
        cancelEdit();
        return;
      }
      payload.completed = boolValue;
    } else if (field === "priority") {
      if (rawValue === task.priority) {
        cancelEdit();
        return;
      }
      payload.priority = rawValue;
    } else if (field === "project_id") {
      const projId = Number(rawValue);
      if (projId === task.project_id) {
        cancelEdit();
        return;
      }
      payload.project_id = projId;
      payload.parent_task_id = null; // detach from old project's parent task
    } else {
      cancelEdit();
      return;
    }

    setSavingId(task.id);
    setError("");
    try {
      const res = await fetch(`${API_BASE}/tasks/${task.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        setError(`Failed to update ${field}`);
        return;
      }
      await loadTasks(activeView, activeProjectId);
      cancelEdit();
    } finally {
      setSavingId(null);
    }
  }

  const isReadOnlyView = activeView !== "tasks";
  const displayRows = isReadOnlyView ? tasks : buildTaskTreeRows(tasks);
  const columns =
    tasks.length > 0
      ? Object.keys(tasks[0]).filter((c) => c !== "_depth")
      : [
          "id",
          "title",
          "completed",
          "priority",
          "project_id",
          "created_at",
          "updated_at",
        ];

  const rootProjects = projects.filter((p) => p.parent_id === null);
  const activeProject = projects.find((p) => p.id === activeProjectId);

  function renderCell(task, col) {
    const isReadOnly = READ_ONLY_COLUMNS.has(col) || isReadOnlyView;
    const isEditing = editingCell?.taskId === task.id && editingCell?.field === col;

    if (col === "completed") {
      return (
        <input
          type="checkbox"
          checked={Boolean(task.completed)}
          disabled={isReadOnly || savingId === task.id}
          onChange={(e) => commitEdit(task, "completed", e.target.checked)}
          aria-label={`Completed for task ${task.id}`}
        />
      );
    }

    if (col === "project_id" && !isReadOnlyView) {
      return (
        <select
          value={task.project_id}
          disabled={savingId === task.id}
          onChange={(e) => commitEdit(task, "project_id", e.target.value)}
        >
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      );
    }

    if (isReadOnly) {
      return <span className="readonly-cell">{String(task[col] ?? "")}</span>;
    }

    if (isEditing && col === "priority") {
      return (
        <select
          autoFocus
          value={draftValue}
          onChange={(e) => {
            const val = e.target.value;
            setDraftValue(val);
            commitEdit(task, "priority", val);
          }}
          onBlur={cancelEdit}
        >
          {PRIORITY_OPTIONS.map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>
      );
    }

    if (isEditing) {
      return (
        <input
          autoFocus
          type="text"
          value={draftValue}
          onChange={(e) => setDraftValue(e.target.value)}
          onBlur={() => commitEdit(task, col)}
          onKeyDown={(e) => {
            if (e.key === "Enter") commitEdit(task, col);
            if (e.key === "Escape") cancelEdit();
          }}
        />
      );
    }

    const indent = col === "title" && task._depth > 0 ? task._depth * 18 : 0;

    return (
      <button
        type="button"
        className="cell-edit-btn"
        style={{ paddingLeft: indent }}
        onClick={() => startEdit(task, col)}
        title={`Click to edit ${col}`}
      >
        {col === "title" && task._depth > 0 ? "↳ " : ""}
        {String(task[col] ?? "")}
      </button>
    );
  }

  return (
    <div style={{ display: "flex", minHeight: "100vh", fontFamily: "sans-serif" }}>
      {/* Sidebar: Projects & Sub-Projects */}
      <aside
        style={{
          width: 240,
          borderRight: "1px solid #ddd",
          padding: 12,
          background: "#fafafa",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 10,
          }}
        >
          <strong>Projects</strong>
          <button type="button" onClick={() => handleCreateProject(null)}>
            + New
          </button>
        </div>

        {rootProjects.map((proj) => (
          <ProjectNode
            key={proj.id}
            project={proj}
            allProjects={projects}
            activeProjectId={activeProjectId}
            onSelect={(id) => {
              setActiveProjectId(id);
              setActiveView("tasks");
            }}
            onAddSub={handleCreateProject}
            onDelete={handleDeleteProject}
          />
        ))}
      </aside>

      {/* Main Content */}
      <main className="container" style={{ flex: 1, padding: 20 }}>
        <h1 style={{ marginTop: 0 }}>
          {activeView === "tasks" && activeProject
            ? `Task Tracker — ${activeProject.name}`
            : "Task Tracker"}
        </h1>

        <div className="view-bar" style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 12 }}>
          <button
            type="button"
            className={activeView === "tasks" ? "active" : ""}
            onClick={() => setActiveView("tasks")}
          >
            tasks (table)
          </button>
          {views.map((view) => {
            const name = typeof view === "string" ? view : view.name;
            return (
              <span key={name} style={{ display: "inline-flex", alignItems: "center" }}>
                <button
                  type="button"
                  className={activeView === name ? "active" : ""}
                  onClick={() => setActiveView(name)}
                >
                  {name}
                </button>
                <button
                  type="button"
                  title={`Drop view ${name}`}
                  onClick={() => handleDeleteView(name)}
                  style={{ marginLeft: 2, fontSize: 11 }}
                >
                  ✕
                </button>
              </span>
            );
          })}
        </div>

        {error && <p className="error">{error}</p>}
        {isReadOnlyView && (
          <p className="hint">Viewing a SQL view ({activeView}) — rows are read-only.</p>
        )}

        <form onSubmit={handleCreateTask}>
          <table className="task-table">
            <thead>
              <tr>
                {columns.map((col) => (
                  <th key={col}>
                    {col}
                    {READ_ONLY_COLUMNS.has(col) && (
                      <span className="badge">read-only</span>
                    )}
                  </th>
                ))}
                {!isReadOnlyView && <th>action</th>}
              </tr>
            </thead>
            <tbody>
              {displayRows.map((task) => (
                <tr key={task.id}>
                  {columns.map((col) => (
                    <td key={col}>{renderCell(task, col)}</td>
                  ))}
                  {!isReadOnlyView && (
                    <td style={{ display: "flex", gap: 6, alignItems: "center" }}>
                      {savingId === task.id ? (
                        <span>Saving...</span>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => handleAddSubTask(task)}
                            style={{ fontSize: 12 }}
                          >
                            + Sub
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteTask(task.id)}
                            style={{ fontSize: 12 }}
                          >
                            ✕
                          </button>
                        </>
                      )}
                    </td>
                  )}
                </tr>
              ))}

              {!isReadOnlyView && activeProjectId && (
                <tr className="add-row">
                  {columns.map((col) => {
                    if (
                      col === "id" ||
                      col === "created_at" ||
                      col === "updated_at" ||
                      col === "parent_task_id"
                    ) {
                      return (
                        <td key={col} className="readonly-cell">
                          auto
                        </td>
                      );
                    }
                    if (col === "project_id") {
                      return (
                        <td key={col} className="readonly-cell">
                          {activeProject?.name ?? activeProjectId}
                        </td>
                      );
                    }
                    if (col === "title") {
                      return (
                        <td key={col}>
                          <input
                            type="text"
                            placeholder="Add a new task..."
                            value={newTask.title}
                            onChange={(e) =>
                              setNewTask((prev) => ({ ...prev, title: e.target.value }))
                            }
                          />
                        </td>
                      );
                    }
                    if (col === "completed") {
                      return (
                        <td key={col}>
                          <input
                            type="checkbox"
                            checked={newTask.completed}
                            onChange={(e) =>
                              setNewTask((prev) => ({
                                ...prev,
                                completed: e.target.checked,
                              }))
                            }
                          />
                        </td>
                      );
                    }
                    if (col === "priority") {
                      return (
                        <td key={col}>
                          <select
                            value={newTask.priority}
                            onChange={(e) =>
                              setNewTask((prev) => ({
                                ...prev,
                                priority: e.target.value,
                              }))
                            }
                          >
                            {PRIORITY_OPTIONS.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        </td>
                      );
                    }
                    return <td key={col} />;
                  })}
                  <td>
                    <button type="submit">Add</button>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </form>
      </main>
    </div>
  );
}
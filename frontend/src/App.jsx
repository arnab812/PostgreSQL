import { useEffect, useState } from "react";
import CreateViewModal from "./CreateViewModal";
import AddCustomFieldModal from "./AddCustomFieldModal";
import "./App.css";

const API_BASE = "http://127.0.0.1:8000";
const READ_ONLY_COLUMNS = new Set([
  "id",
  "created_at",
  "updated_at",
  "parent_task_id",
]);
const PRIORITY_OPTIONS = ["low", "medium", "high"];

function formatTimestamp(val) {
  if (!val) return "";
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val);
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatCustomFieldValue(field, rawValue) {
  if (rawValue === null || rawValue === undefined || rawValue === "") return "";
  if (field.data_type === "currency") {
    const num = Number(rawValue);
    if (Number.isNaN(num)) return String(rawValue);
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: field.config?.currency || "INR",
    }).format(num);
  }
  if (field.data_type === "percent") return `${rawValue}%`;
  return String(rawValue);
}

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
        className={`project-row ${isActive ? "active" : ""}`}
        onClick={() => onSelect(project.id)}
      >
        <span className="project-name" title={project.name}>
          <span>{children.length > 0 ? "▾" : "▸"}</span>
          <span>📁</span>
          <span>{project.name}</span>
        </span>
        <span className="project-actions">
          <button
            type="button"
            className="btn-icon"
            title="Add sub-project"
            onClick={(e) => {
              e.stopPropagation();
              onAddSub(project.id);
            }}
          >
            +
          </button>
          <button
            type="button"
            className="btn-icon btn-danger-ghost"
            title="Delete project & children"
            onClick={(e) => {
              e.stopPropagation();
              onDelete(project.id, project.name);
            }}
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

function buildTaskTreeRows(tasks, parentId = null, depth = 0) {
  return tasks
    .filter((t) => (t.parent_task_id ?? null) === parentId)
    .flatMap((t) => [
      { ...t, _depth: depth },
      ...buildTaskTreeRows(tasks, t.id, depth + 1),
    ]);
}

export default function App() {
  const [projects, setProjects] = useState([]);
  const [activeProjectId, setActiveProjectId] = useState(null);
  const [tasks, setTasks] = useState([]);
  const [activeView, setActiveView] = useState("tasks");
  const [views, setViews] = useState([]);
  const [showCreateViewModal, setShowCreateViewModal] = useState(false);

  const [customFields, setCustomFields] = useState([]);
  const [showAddFieldModal, setShowAddFieldModal] = useState(false);
  const [editingField, setEditingField] = useState(null);

  const [searchQuery, setSearchQuery] = useState("");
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
      setProjects(Array.isArray(data) ? data : []);
      if (activeProjectId === null && Array.isArray(data) && data.length > 0) {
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

  async function loadCustomFields(projId = activeProjectId) {
    const url = projId
      ? `${API_BASE}/custom-fields?project_id=${projId}`
      : `${API_BASE}/custom-fields`;
    const res = await fetch(url);
    if (res.ok) {
      const data = await res.json();
      setCustomFields(Array.isArray(data) ? data : data.fields ?? []);
    }
  }

  async function loadTasks(source = activeView, projId = activeProjectId, signal) {
    setError("");
    const url =
      source === "tasks"
        ? projId
          ? `${API_BASE}/projects/${projId}/tasks`
          : `${API_BASE}/tasks`
        : `${API_BASE}/views/${encodeURIComponent(source)}/data`;

    const res = await fetch(url, { signal });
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
    if (activeView === "tasks" && activeProjectId === null) return;

    const controller = new AbortController();
    loadTasks(activeView, activeProjectId, controller.signal).catch((err) => {
      if (err.name !== "AbortError") setError(`Failed to load ${activeView}`);
    });

    return () => controller.abort();
  }, [activeView, activeProjectId]);

  useEffect(() => {
    loadCustomFields(activeProjectId);
  }, [activeProjectId]);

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

    const res = await fetch(`${API_BASE}/projects/${projectId}`, {
      method: "DELETE",
    });
    if (!res.ok) {
      setError("Failed to delete project");
      return;
    }
    if (activeProjectId === projectId) setActiveProjectId(null);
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
    const res = await fetch(`${API_BASE}/tasks/${taskId}`, {
      method: "DELETE",
    });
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

    const res = await fetch(
      `${API_BASE}/views/${encodeURIComponent(viewName)}`,
      { method: "DELETE" }
    );
    if (!res.ok) {
      setError(`Failed to delete view "${viewName}"`);
      return;
    }
    if (activeView === viewName) setActiveView("tasks");
    await loadViews();
  }

  async function handleDeleteCustomField(field) {
    const confirmed = window.confirm(
      `Delete custom field "${field.name}" (${field.id})?\n\nThis removes the column definition from the UI.`
    );
    if (!confirmed) return;

    const res = await fetch(`${API_BASE}/custom-fields/${field.id}`, {
      method: "DELETE",
    });
    if (!res.ok) {
      setError(`Failed to delete ${field.name}`);
      return;
    }
    await loadCustomFields(activeProjectId);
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
    const rawValue =
      nextValueOverride !== undefined ? nextValueOverride : draftValue;
    const payload = {};

    if (field === "title") {
      const cleaned = String(rawValue).trim();
      if (!cleaned || cleaned === task.title) return cancelEdit();
      payload.title = cleaned;
    } else if (field === "completed") {
      const boolValue = Boolean(rawValue);
      if (boolValue === Boolean(task.completed)) return cancelEdit();
      payload.completed = boolValue;
    } else if (field === "priority") {
      if (rawValue === task.priority) return cancelEdit();
      payload.priority = rawValue;
    } else if (field === "project_id") {
      const projId = Number(rawValue);
      if (projId === task.project_id) return cancelEdit();
      payload.project_id = projId;
      payload.parent_task_id = null;
    } else {
      return cancelEdit();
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

  async function commitCustomFieldEdit(task, field, nextValue) {
    setSavingId(task.id);
    setError("");
    try {
      const res = await fetch(`${API_BASE}/tasks/${task.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          custom_fields: { [field.id]: nextValue },
        }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        setError(errData.detail || `Failed to update ${field.name}`);
        return;
      }
      await loadTasks(activeView, activeProjectId);
      cancelEdit();
    } finally {
      setSavingId(null);
    }
  }

  const isReadOnlyView = activeView !== "tasks";
  const allRows = isReadOnlyView ? tasks : buildTaskTreeRows(tasks);
  const displayRows = searchQuery.trim()
    ? allRows.filter((r) =>
      String(r.title || "")
        .toLowerCase()
        .includes(searchQuery.trim().toLowerCase())
    )
    : allRows;

  const columns =
    tasks.length > 0
      ? Object.keys(tasks[0]).filter(
        (c) => c !== "_depth" && c !== "custom_fields"
      )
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
    const isEditing =
      editingCell?.taskId === task.id && editingCell?.field === col;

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
      const display =
        col === "created_at" || col === "updated_at"
          ? formatTimestamp(task[col])
          : String(task[col] ?? "");
      return <span className="readonly-cell">{display}</span>;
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

    if (col === "priority") {
      return (
        <button
          type="button"
          className="cell-edit-btn"
          onClick={() => startEdit(task, col)}
          title="Click to edit priority"
        >
          <span className={`priority-pill priority-${task.priority}`}>
            {task.priority}
          </span>
        </button>
      );
    }

    const indent = col === "title" && task._depth > 0 ? task._depth * 18 : 0;

    return (
      <button
        type="button"
        className="cell-edit-btn"
        style={{ paddingLeft: indent + 6 }}
        onClick={() => startEdit(task, col)}
        title={`Click to edit ${col}`}
      >
        {col === "title" && task._depth > 0 ? "↳ " : ""}
        {String(task[col] ?? "")}
      </button>
    );
  }

  return (
    <div className="app-shell">
      {/* Dark Slate Sidebar */}
      <aside className="sidebar">
        <div className="sidebar-brand">
          <div className="brand-mark">
            <span className="brand-name">Tusk</span>
          </div>
        </div>

        <div className="sidebar-nav">
          <div className="nav-item">
            <span>🔍 Search</span>
            <span className="nav-kbd">⌘K</span>
          </div>
          <div className="nav-item">
            <span>🔔 Inbox</span>
            <span className="nav-badge">{tasks.length}</span>
          </div>
        </div>

        <div className="sidebar-section">
          <div className="sidebar-header">
            <span className="sidebar-title">Projects and folders</span>
            <button
              type="button"
              className="sidebar-add-btn"
              title="New project"
              onClick={() => handleCreateProject(null)}
            >
              +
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
        </div>

        <div className="sidebar-footer">
          <button
            type="button"
            className="invite-btn"
            onClick={() => handleCreateProject(null)}
          >
            + New Space / Project
          </button>
        </div>
      </aside>

      {/* Main Workspace */}
      <main className="main-content">
        <header className="page-header">
          <div className="header-left">
            <h1 className="page-title">
              <span>🗂</span>
              <span>
                {activeView === "tasks" && activeProject
                  ? activeProject.name
                  : "Task Tracker"}
              </span>
            </h1>
            <div className="header-meta">
              <span>Private</span>
              <span>•</span>
              <span>PostgreSQL Workspace</span>
              <span className="meta-pill">✦ Copilot</span>
            </div>
          </div>

          <div className="header-right">
            <button type="button" className="btn-ai">
              🤖 AI agents
            </button>
            <button type="button" className="btn">
              Share
            </button>
            <button
              type="button"
              className="btn btn-primary"
              title="Add custom field"
              onClick={() => {
                setEditingField(null);
                setShowAddFieldModal(true);
              }}
            >
              +
            </button>
          </div>
        </header>

        {/* View Bar & Filter Toolbar */}
        <div className="toolbar-row">
          <div className="view-bar">
            <button
              type="button"
              className={`view-tab ${activeView === "tasks" ? "active" : ""}`}
              onClick={() => setActiveView("tasks")}
            >
              ⊞ Table
            </button>
            {views.map((view) => {
              const name = typeof view === "string" ? view : view.name;
              return (
                <span key={name} className="view-tab-group">
                  <button
                    type="button"
                    className={`view-tab ${activeView === name ? "active" : ""}`}
                    onClick={() => setActiveView(name)}
                  >
                    {name}
                  </button>
                  <button
                    type="button"
                    className="view-close-btn"
                    title={`Drop view ${name}`}
                    onClick={() => handleDeleteView(name)}
                  >
                    ✕
                  </button>
                </span>
              );
            })}
            <button
              type="button"
              className="view-tab"
              title="Create a new SQL view"
              onClick={() => setShowCreateViewModal(true)}
            >
              +
            </button>
          </div>

          <div className="toolbar-actions">
            <input
              type="text"
              className="search-input"
              placeholder="Search tasks..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            {!isReadOnlyView && (
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setEditingField(null);
                  setShowAddFieldModal(true);
                }}
              >
                + Field
              </button>
            )}
          </div>
        </div>

        {error && <p className="error">{error}</p>}
        {isReadOnlyView && (
          <p className="hint">
            Viewing SQL view <strong>{activeView}</strong> — rows are read-only.
          </p>
        )}

        <div className="table-scroll">
          <form onSubmit={handleCreateTask}>
            <div className="table-card">
              <table className="task-table">
                <thead>
                  <tr>
                    <th className="row-num-col">#</th>
                    {columns.map((col) => (
                      <th key={col}>
                        {col}
                        {READ_ONLY_COLUMNS.has(col) && (
                          <span className="badge">read-only</span>
                        )}
                      </th>
                    ))}
                    {!isReadOnlyView &&
                      customFields.map((cf) => (
                        <th key={cf.id} title={`ID: ${cf.id} (${cf.data_type})`}>
                          {cf.name}
                          <button
                            type="button"
                            className="view-close-btn"
                            title={`Edit field ${cf.name}`}
                            onClick={() => {
                              setEditingField(cf);
                              setShowAddFieldModal(true);
                            }}
                            style={{ marginLeft: 4 }}
                          >
                            ✎
                          </button>
                          <button
                            type="button"
                            className="view-close-btn"
                            title={`Delete field ${cf.name}`}
                            onClick={() => handleDeleteCustomField(cf)}
                            style={{ marginLeft: 2 }}
                          >
                            ✕
                          </button>
                        </th>
                      ))}
                    {!isReadOnlyView && <th>action</th>}
                  </tr>
                </thead>
                <tbody>
                  {displayRows.map((task, idx) => (
                    <tr key={task.id}>
                      <td className="row-num-col">{idx + 1}</td>
                      {columns.map((col) => (
                        <td key={col}>{renderCell(task, col)}</td>
                      ))}
                      {!isReadOnlyView &&
                        customFields.map((cf) => {
                          const val = task.custom_fields?.[cf.id];
                          const isEditing =
                            editingCell?.taskId === task.id &&
                            editingCell?.field === cf.id;

                          if (cf.data_type === "checkbox") {
                            return (
                              <td key={cf.id}>
                                <input
                                  type="checkbox"
                                  checked={Boolean(val)}
                                  disabled={savingId === task.id}
                                  onChange={(e) =>
                                    commitCustomFieldEdit(
                                      task,
                                      cf,
                                      e.target.checked
                                    )
                                  }
                                />
                              </td>
                            );
                          }

                          if (isEditing) {
                            const inputType =
                              cf.data_type === "date"
                                ? "date"
                                : cf.data_type === "text"
                                  ? "text"
                                  : "number";
                            return (
                              <td key={cf.id}>
                                <input
                                  autoFocus
                                  type={inputType}
                                  step="any"
                                  value={draftValue}
                                  onChange={(e) => setDraftValue(e.target.value)}
                                  onBlur={() =>
                                    commitCustomFieldEdit(task, cf, draftValue)
                                  }
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                      e.preventDefault();
                                      commitCustomFieldEdit(task, cf, draftValue);
                                    }
                                    if (e.key === "Escape") cancelEdit();
                                  }}
                                />
                              </td>
                            );
                          }

                          return (
                            <td key={cf.id}>
                              <button
                                type="button"
                                className="cell-edit-btn"
                                onClick={() => {
                                  setEditingCell({
                                    taskId: task.id,
                                    field: cf.id,
                                  });
                                  setDraftValue(val ?? "");
                                }}
                                title={`Click to edit ${cf.name}`}
                              >
                                {formatCustomFieldValue(cf, val) || (
                                  <span className="readonly-cell">—</span>
                                )}
                              </button>
                            </td>
                          );
                        })}
                      {!isReadOnlyView && (
                        <td>
                          <div className="action-cell">
                            {savingId === task.id ? (
                              <span className="readonly-cell">Saving...</span>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  className="btn"
                                  onClick={() => handleAddSubTask(task)}
                                >
                                  + Sub
                                </button>
                                <button
                                  type="button"
                                  className="btn-icon btn-danger-ghost"
                                  title="Delete task"
                                  onClick={() => handleDeleteTask(task.id)}
                                >
                                  ✕
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}

                  {!isReadOnlyView && activeProjectId && (
                    <tr className="add-row">
                      <td className="row-num-col">+</td>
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
                                  setNewTask((prev) => ({
                                    ...prev,
                                    title: e.target.value,
                                  }))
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
                      {customFields.map((cf) => (
                        <td key={cf.id} />
                      ))}
                      <td>
                        <button type="submit" className="btn btn-primary">
                          Add
                        </button>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </form>
        </div>
      </main>

      {showCreateViewModal && (
        <CreateViewModal
          customFields={customFields}
          onClose={() => setShowCreateViewModal(false)}
          onCreated={async () => {
            await loadViews();
          }}
        />
      )}

      {showAddFieldModal && (
        <AddCustomFieldModal
          activeProjectId={activeProjectId}
          editingField={editingField}
          onClose={() => {
            setShowAddFieldModal(false);
            setEditingField(null);
          }}
          onCreated={() => loadCustomFields(activeProjectId)}
        />
      )}
    </div>
  );
}
import { useEffect, useRef, useState } from "react";
import CreateViewModal from "./CreateViewModal";
import AddCustomFieldModal from "./AddCustomFieldModal";
import SpaceSettingsModal from "./SpaceSettingsModal";
import "./App.css";

const API_BASE = "http://127.0.0.1:8000";
const PRIORITY_OPTIONS = ["low", "medium", "high"];
const ALLOWED_CHILDREN = {
  space: ["folder", "project", "task"],
  folder: ["folder", "project", "task"],
  project: ["project", "task"],
  task: ["task"],
};

const BUILTIN_HIDEABLE_COLUMNS = [
  { key: "type", label: "Type" },
  { key: "status", label: "Status" },
  { key: "priority", label: "Priority" },
  { key: "created_at", label: "Created" },
];

function formatDateShort(val) {
  if (!val) return "";
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val);
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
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

function flattenWorkItemsFromTree(spaces) {
  const seen = new Set();
  const list = [];
  function walk(items) {
    for (const item of items || []) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      list.push(item);
      walk(item.children);
    }
  }
  for (const s of spaces || []) {
    walk(s.items);
  }
  return list;
}

function getBaseIcon(baseType, citMap, citId) {
  if (citId && citMap[citId]?.icon) return citMap[citId].icon;
  if (baseType === "folder") return "📁";
  if (baseType === "project") return "🗂";
  return "☐";
}

function StatusPill({ status, color }) {
  const label = status || "Active";
  return (
    <span
      className="wrike-status-pill"
      style={
        color
          ? { background: `${color}1f`, color, borderLeftColor: color }
          : undefined
      }
    >
      <span
        className="wrike-status-dot"
        style={color ? { background: color } : undefined}
      />
      {label}
    </span>
  );
}

function SidebarItemNode({
  item,
  citMap,
  activeContext,
  selectedItemId,
  expandedIds,
  onToggleExpand,
  onSelectContext,
  onOpenDetail,
  onAddChild,
  onDelete,
  depth = 0,
}) {
  const hasChildren = (item.children || []).length > 0;
  const isExpanded = expandedIds.has(item.id);
  const isActive =
    selectedItemId === item.id ||
    (activeContext?.type === "item" && activeContext?.id === item.id);
  const allowed = ALLOWED_CHILDREN[item.base_type] || [];
  const cit = item.custom_item_type_id ? citMap[item.custom_item_type_id] : null;

  return (
    <div>
      <div
        className={`wrike-tree-row ${isActive ? "active" : ""}`}
        style={{ paddingLeft: 10 + depth * 14 }}
        onClick={() => {
          onSelectContext({
            type: "item",
            id: item.id,
            spaceId: item.space_id,
            baseType: item.base_type,
            name: item.name,
          });
          onOpenDetail(item.id);
        }}
      >
        <button
          type="button"
          className="wrike-caret-btn"
          style={{ visibility: hasChildren ? "visible" : "hidden" }}
          onClick={(e) => {
            e.stopPropagation();
            onToggleExpand(item.id);
          }}
        >
          {isExpanded ? "▾" : "▸"}
        </button>
        <span className="wrike-tree-icon">
          {getBaseIcon(item.base_type, citMap, item.custom_item_type_id)}
        </span>
        <span
          className="wrike-tree-label"
          title={`${item.name} (${item.id})${cit ? ` • ${cit.name}` : ""}`}
        >
          {item.name}
        </span>
        {cit && (
          <span
            className="wrike-tree-cit"
            style={{ background: cit.color || "rgba(255,255,255,0.16)" }}
          >
            {cit.name}
          </span>
        )}
        <span className="wrike-tree-actions">
          {allowed.includes("folder") && (
            <button
              type="button"
              className="btn-icon"
              title="Add folder"
              onClick={(e) => {
                e.stopPropagation();
                onAddChild(item.space_id, item.id, "folder");
              }}
            >
              +F
            </button>
          )}
          {allowed.includes("project") && (
            <button
              type="button"
              className="btn-icon"
              title="Add project"
              onClick={(e) => {
                e.stopPropagation();
                onAddChild(item.space_id, item.id, "project");
              }}
            >
              +P
            </button>
          )}
          {allowed.includes("task") && (
            <button
              type="button"
              className="btn-icon"
              title="Add task"
              onClick={(e) => {
                e.stopPropagation();
                onAddChild(item.space_id, item.id, "task");
              }}
            >
              +T
            </button>
          )}
          <button
            type="button"
            className="btn-icon btn-danger-ghost"
            title={`Delete ${item.name}`}
            onClick={(e) => {
              e.stopPropagation();
              onDelete(item.id, item.name);
            }}
          >
            ✕
          </button>
        </span>
      </div>

      {hasChildren && isExpanded && (
        <div>
          {item.children.map((child) => (
            <SidebarItemNode
              key={child.id}
              item={child}
              citMap={citMap}
              activeContext={activeContext}
              selectedItemId={selectedItemId}
              expandedIds={expandedIds}
              onToggleExpand={onToggleExpand}
              onSelectContext={onSelectContext}
              onOpenDetail={onOpenDetail}
              onAddChild={onAddChild}
              onDelete={onDelete}
              depth={depth + 1}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function ItemTypePicker({
  allowedBaseTypes,
  customItemTypes,
  blueprints,
  value,
  onSelectType,
  onLaunchBlueprint,
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const ref = useRef(null);

  useEffect(() => {
    function handleOutside(e) {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    }
    if (open) document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [open]);

  const query = q.trim().toLowerCase();
  const baseOptions = allowedBaseTypes
    .map((bt) => ({
      kind: "base",
      id: bt,
      label: bt.charAt(0).toUpperCase() + bt.slice(1),
      icon: bt === "folder" ? "📁" : bt === "project" ? "🗂" : "☐",
    }))
    .filter((o) => o.label.toLowerCase().includes(query));

  const citOptions = customItemTypes
    .filter((c) => allowedBaseTypes.includes(c.base_type))
    .filter((c) => c.name.toLowerCase().includes(query))
    .map((c) => ({
      kind: "cit",
      id: c.id,
      base_type: c.base_type,
      label: c.name,
      icon:
        c.icon ||
        (c.base_type === "folder"
          ? "📁"
          : c.base_type === "project"
            ? "🗂"
            : "☐"),
      color: c.color,
    }));

  const bpOptions = (blueprints || [])
    .filter((b) => b.name.toLowerCase().includes(query))
    .map((b) => ({ kind: "bp", id: b.id, label: b.name, bp: b }));

  const currentLabel =
    value.citName ||
    value.base_type.charAt(0).toUpperCase() + value.base_type.slice(1);

  return (
    <div className="type-picker-wrap" ref={ref}>
      <button
        type="button"
        className="type-picker-trigger"
        onClick={() => setOpen((prev) => !prev)}
      >
        <span>{currentLabel}</span>
        <span className="caret">▾</span>
      </button>

      {open && (
        <div className="type-picker-popover">
          <div className="type-picker-heading">Select an item to create</div>
          <input
            type="text"
            autoFocus
            className="type-picker-search"
            placeholder="Search items and blueprints"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <div className="type-picker-list">
            {baseOptions.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className="type-picker-option"
                onClick={() => {
                  onSelectType({
                    base_type: opt.id,
                    custom_item_type_id: "",
                    citName: "",
                  });
                  setOpen(false);
                }}
              >
                <span>{opt.icon}</span>
                <span>{opt.label}</span>
              </button>
            ))}

            {citOptions.length > 0 && <div className="type-picker-divider" />}
            {citOptions.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className="type-picker-option"
                onClick={() => {
                  onSelectType({
                    base_type: opt.base_type,
                    custom_item_type_id: opt.id,
                    citName: opt.label,
                  });
                  setOpen(false);
                }}
              >
                <span>{opt.icon}</span>
                <span>{opt.label}</span>
                <span className="type-picker-meta">{opt.base_type}</span>
              </button>
            ))}

            {onLaunchBlueprint && bpOptions.length > 0 && (
              <>
                <div className="type-picker-divider" />
                <div className="type-picker-subheading">Blueprints</div>
                {bpOptions.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className="type-picker-option"
                    onClick={() => {
                      setOpen(false);
                      onLaunchBlueprint(opt.bp);
                    }}
                  >
                    <span>⧉</span>
                    <span>{opt.label}</span>
                  </button>
                ))}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  const [tree, setTree] = useState([]);
  const [allItems, setAllItems] = useState([]);
  const [customItemTypes, setCustomItemTypes] = useState([]);
  const [blueprints, setBlueprints] = useState([]);

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(260);
  const isResizingRef = useRef(false);

  const [expandedIds, setExpandedIds] = useState(new Set());
  const [tableExpandedIds, setTableExpandedIds] = useState(new Set());
  const [activeContext, setActiveContext] = useState(null);
  const [selectedItemId, setSelectedItemId] = useState(null);

  const [activeView, setActiveView] = useState("work_items");
  const [viewRows, setViewRows] = useState([]);
  const [views, setViews] = useState([]);
  const [showCreateViewModal, setShowCreateViewModal] = useState(false);

  const [customFields, setCustomFields] = useState([]);
  const [showAddFieldModal, setShowAddFieldModal] = useState(false);
  const [editingField, setEditingField] = useState(null);

  // New: Column visibility, Table Settings (cell borders), Space Settings modal
  const [hiddenColumns, setHiddenColumns] = useState([]);
  const [showCellBorders, setShowCellBorders] = useState(() => {
    try {
      return localStorage.getItem("nexaos_cell_borders") === "true";
    } catch {
      return false;
    }
  });
  const [showColumnMenu, setShowColumnMenu] = useState(false);
  const [showTableSettings, setShowTableSettings] = useState(false);
  const [showSpaceSettings, setShowSpaceSettings] = useState(false);
  const colMenuRef = useRef(null);
  const tableSettingsRef = useRef(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [newItem, setNewItem] = useState({
    name: "",
    base_type: "task",
    custom_item_type_id: "",
    citName: "",
  });
  const [newSubItem, setNewSubItem] = useState({
    name: "",
    base_type: "task",
    custom_item_type_id: "",
    citName: "",
  });

  const [editingCell, setEditingCell] = useState(null);
  const [draftValue, setDraftValue] = useState("");
  const [detailDraftDesc, setDetailDraftDesc] = useState("");
  const [savingId, setSavingId] = useState(null);
  const [error, setError] = useState("");

  const citMap = Object.fromEntries(customItemTypes.map((c) => [c.id, c]));
  const itemsById = Object.fromEntries(allItems.map((i) => [i.id, i]));
  const selectedItem = selectedItemId ? itemsById[selectedItemId] : null;
  const hiddenSet = new Set(hiddenColumns);

  // Load persisted hidden columns per space
  useEffect(() => {
    const key = activeContext?.spaceId
      ? `nexaos_hidden_cols_${activeContext.spaceId}`
      : "nexaos_hidden_cols_default";
    try {
      const saved = JSON.parse(localStorage.getItem(key) || "[]");
      setHiddenColumns(Array.isArray(saved) ? saved : []);
    } catch {
      setHiddenColumns([]);
    }
  }, [activeContext?.spaceId]);

  function updateHiddenColumns(next) {
    setHiddenColumns(next);
    const key = activeContext?.spaceId
      ? `nexaos_hidden_cols_${activeContext.spaceId}`
      : "nexaos_hidden_cols_default";
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }

  function hideColumn(colKey) {
    if (!hiddenSet.has(colKey)) {
      updateHiddenColumns([...hiddenColumns, colKey]);
    }
  }

  function showColumn(colKey) {
    updateHiddenColumns(hiddenColumns.filter((k) => k !== colKey));
  }

  function toggleCellBorders(nextVal) {
    setShowCellBorders(nextVal);
    try {
      localStorage.setItem("nexaos_cell_borders", String(nextVal));
    } catch {
      // ignore
    }
  }

  // Close popovers on outside click
  useEffect(() => {
    function onDocClick(e) {
      if (colMenuRef.current && !colMenuRef.current.contains(e.target)) {
        setShowColumnMenu(false);
      }
      if (
        tableSettingsRef.current &&
        !tableSettingsRef.current.contains(e.target)
      ) {
        setShowTableSettings(false);
      }
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  useEffect(() => {
    setDetailDraftDesc(selectedItem?.description ?? "");
  }, [selectedItemId, selectedItem?.description]);

  // Drag-to-resize sidebar
  useEffect(() => {
    function onMouseMove(e) {
      if (!isResizingRef.current) return;
      const next = Math.min(460, Math.max(180, e.clientX));
      setSidebarWidth(next);
    }
    function onMouseUp() {
      isResizingRef.current = false;
      document.body.style.cursor = "";
    }
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    return () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };
  }, []);

  async function loadWorkspaceTree() {
    const res = await fetch(`${API_BASE}/workspace/tree`);
    if (res.ok) {
      const data = await res.json();
      const spaces = Array.isArray(data) ? data : [];
      setTree(spaces);
      const flat = flattenWorkItemsFromTree(spaces);
      setAllItems(flat);

      if (!activeContext && spaces.length > 0) {
        const sp = spaces[0];
        setActiveContext({
          type: "space",
          id: sp.id,
          spaceId: sp.id,
          baseType: "space",
          name: sp.name,
        });
      }
    }
  }

  async function loadCustomItemTypes() {
    const res = await fetch(`${API_BASE}/custom-item-types`);
    if (res.ok) {
      const data = await res.json();
      setCustomItemTypes(Array.isArray(data) ? data : []);
    }
  }

  async function loadBlueprints() {
    const res = await fetch(`${API_BASE}/blueprints`);
    if (res.ok) {
      const data = await res.json();
      setBlueprints(Array.isArray(data) ? data : []);
    }
  }

  async function loadViews() {
    const res = await fetch(`${API_BASE}/views`);
    if (res.ok) {
      const data = await res.json();
      setViews(Array.isArray(data) ? data : data.views ?? []);
    }
  }

  async function loadCustomFields(
    workItemId = activeContext?.type === "item" ? activeContext.id : null
  ) {
    const url = workItemId
      ? `${API_BASE}/custom-fields?work_item_id=${encodeURIComponent(workItemId)}`
      : `${API_BASE}/custom-fields`;
    const res = await fetch(url);
    if (res.ok) {
      const data = await res.json();
      setCustomFields(Array.isArray(data) ? data : data.fields ?? []);
    }
  }

  async function loadSqlViewData(viewName) {
    setError("");
    const res = await fetch(
      `${API_BASE}/views/${encodeURIComponent(viewName)}/data`
    );
    if (!res.ok) {
      setError(`Failed to load view ${viewName}`);
      return;
    }
    const data = await res.json();
    setViewRows(Array.isArray(data) ? data : data.rows ?? []);
  }

  useEffect(() => {
    loadWorkspaceTree();
    loadCustomItemTypes();
    loadBlueprints();
    loadViews();
  }, []);

  useEffect(() => {
    if (activeView !== "work_items") {
      loadSqlViewData(activeView);
    }
  }, [activeView]);

  useEffect(() => {
    loadCustomFields(activeContext?.type === "item" ? activeContext.id : null);
  }, [activeContext]);

  function toggleSetId(setter, id) {
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleCreateSpace() {
    const name = window.prompt("New Space name:");
    if (!name?.trim()) return;
    const res = await fetch(`${API_BASE}/spaces`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: name.trim(), access_type: "Public" }),
    });
    if (!res.ok) return setError("Failed to create space");
    const created = await res.json();
    await loadWorkspaceTree();
    setActiveContext({
      type: "space",
      id: created.id,
      spaceId: created.id,
      baseType: "space",
      name: created.name,
    });
    setActiveView("work_items");
  }

  async function handleDeleteSpace(spaceId, name) {
    if (!window.confirm(`Delete space "${name}" and all items inside it?`))
      return;
    const res = await fetch(
      `${API_BASE}/spaces/${encodeURIComponent(spaceId)}`,
      { method: "DELETE" }
    );
    if (!res.ok) return setError("Failed to delete space");
    if (activeContext?.spaceId === spaceId) setActiveContext(null);
    if (selectedItem?.space_id === spaceId) setSelectedItemId(null);
    await loadWorkspaceTree();
  }

  async function handleCreateWorkItemQuick(spaceId, parentId, baseType) {
    const name = window.prompt(`New ${baseType} name:`);
    if (!name?.trim()) return;
    const res = await fetch(`${API_BASE}/work-items`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        space_id: spaceId,
        parent_id: parentId,
        base_type: baseType,
        name: name.trim(),
      }),
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      return setError(errData.detail || `Failed to create ${baseType}`);
    }
    if (parentId) {
      setExpandedIds((prev) => new Set(prev).add(parentId));
      setTableExpandedIds((prev) => new Set(prev).add(parentId));
    }
    await loadWorkspaceTree();
  }

  async function handleCreateInlineItem(
    e,
    targetSpaceId,
    targetParentId,
    draft,
    resetFn
  ) {
    e.preventDefault();
    const trimmed = draft.name.trim();
    if (!trimmed || !targetSpaceId) return;

    const payload = {
      space_id: targetSpaceId,
      parent_id: targetParentId,
      name: trimmed,
    };
    if (draft.custom_item_type_id) {
      payload.custom_item_type_id = draft.custom_item_type_id;
    } else {
      payload.base_type = draft.base_type;
    }

    const res = await fetch(`${API_BASE}/work-items`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      return setError(errData.detail || "Failed to create item");
    }
    resetFn({ ...draft, name: "" });
    if (targetParentId) {
      setTableExpandedIds((prev) => new Set(prev).add(targetParentId));
    }
    await loadWorkspaceTree();
  }

  async function handlePatchItem(itemId, payload) {
    setSavingId(itemId);
    setError("");
    try {
      const res = await fetch(
        `${API_BASE}/work-items/${encodeURIComponent(itemId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        setError(errData.detail || "Failed to update item");
        return false;
      }
      await loadWorkspaceTree();
      return true;
    } finally {
      setSavingId(null);
    }
  }

  async function handleConvertItem(item, targetValue) {
    const val = String(targetValue).trim();
    const payload = val.startsWith("CIT-")
      ? {
        target_custom_item_type_id: val,
        child_strategy: "lift",
        auto_reparent: true,
      }
      : {
        target_base_type: val.toLowerCase(),
        child_strategy: "lift",
        auto_reparent: true,
      };

    const res = await fetch(
      `${API_BASE}/work-items/${encodeURIComponent(item.id)}/convert`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }
    );
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      return setError(errData.detail || "Failed to convert item");
    }
    await loadWorkspaceTree();
  }

  async function handleDeleteWorkItem(itemId, name) {
    if (!window.confirm(`Delete "${name}" (${itemId}) and its subitems?`))
      return;
    const res = await fetch(
      `${API_BASE}/work-items/${encodeURIComponent(itemId)}`,
      { method: "DELETE" }
    );
    if (!res.ok) return setError("Failed to delete item");
    if (selectedItemId === itemId) setSelectedItemId(null);
    if (activeContext?.id === itemId) setActiveContext(null);
    await loadWorkspaceTree();
  }

  async function handleSaveAsBlueprint(item) {
    const name = window.prompt(
      `Blueprint name from "${item.name}":`,
      `${item.name} Template`
    );
    if (!name?.trim()) return;
    const res = await fetch(
      `${API_BASE}/work-items/${encodeURIComponent(item.id)}/save-as-blueprint`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), space_id: item.space_id }),
      }
    );
    if (!res.ok) return setError("Failed to save blueprint");
    await loadBlueprints();
  }

  async function handleLaunchBlueprint(bp, targetSpaceId, targetParentId) {
    if (!targetSpaceId) return setError("Select a Space first.");
    const prefix = window.prompt(
      `Launch "${bp.name}" — optional title prefix:`,
      ""
    );
    if (prefix === null) return;
    const res = await fetch(
      `${API_BASE}/blueprints/${encodeURIComponent(bp.id)}/launch`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          target_space_id: targetSpaceId,
          target_parent_id: targetParentId,
          title_prefix: prefix,
        }),
      }
    );
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      return setError(errData.detail || "Failed to launch blueprint");
    }
    await loadWorkspaceTree();
  }

  async function handleDeleteView(viewName) {
    if (!window.confirm(`Drop SQL view "${viewName}"?`)) return;
    const res = await fetch(
      `${API_BASE}/views/${encodeURIComponent(viewName)}`,
      { method: "DELETE" }
    );
    if (!res.ok) return setError(`Failed to drop view ${viewName}`);
    if (activeView === viewName) setActiveView("work_items");
    await loadViews();
  }

  function buildVisibleTableRows() {
    const activeSpace = activeContext?.spaceId
      ? tree.find((s) => s.id === activeContext.spaceId)
      : null;
    if (!activeSpace) return [];

    let rootItems = activeSpace.items || [];
    if (activeContext.type === "item") {
      const findNode = (list) => {
        for (const n of list) {
          if (n.id === activeContext.id) return n;
          const found = findNode(n.children || []);
          if (found) return found;
        }
        return null;
      };
      const node = findNode(activeSpace.items || []);
      rootItems = node ? [node] : [];
    }

    const rows = [];
    const q = searchQuery.trim().toLowerCase();
    function walk(list, depth) {
      for (const item of list || []) {
        const matches = !q || item.name.toLowerCase().includes(q);
        if (matches) rows.push({ item, depth });
        if (item.children?.length > 0 && (tableExpandedIds.has(item.id) || q)) {
          walk(item.children, depth + 1);
        }
      }
    }
    walk(rootItems, 0);
    return rows;
  }

  const isReadOnlyView = activeView !== "work_items";
  const tableRows = isReadOnlyView ? [] : buildVisibleTableRows();
  const activeSpaceObj = tree.find((s) => s.id === activeContext?.spaceId);
  const allowedNewBaseTypes = activeContext
    ? ALLOWED_CHILDREN[activeContext.baseType || "space"] || ["task"]
    : ["folder", "project", "task"];
  const allowedSubBaseTypes = selectedItem
    ? ALLOWED_CHILDREN[selectedItem.base_type] || ["task"]
    : ["task"];
  const selectedChildren = selectedItem
    ? allItems.filter((i) => i.parent_id === selectedItem.id)
    : [];

  const visibleBuiltinCols = BUILTIN_HIDEABLE_COLUMNS.filter(
    (c) => !hiddenSet.has(c.key)
  );
  const visibleCustomFields = customFields.filter((cf) => !hiddenSet.has(cf.id));
  const hiddenBuiltinCols = BUILTIN_HIDEABLE_COLUMNS.filter((c) =>
    hiddenSet.has(c.key)
  );
  const hiddenCustomFields = customFields.filter((cf) => hiddenSet.has(cf.id));
  const totalVisibleCols =
    2 + visibleBuiltinCols.length + visibleCustomFields.length;

  return (
    <div className="app-shell">
      {/* Resizable & Collapsible Dark Sidebar */}
      <aside
        className={`wrike-sidebar ${sidebarCollapsed ? "collapsed" : ""}`}
        style={{ width: sidebarCollapsed ? 0 : sidebarWidth }}
      >
        {!sidebarCollapsed && (
          <>
            <div className="sidebar-brand">
              <div className="brand-mark">
                <span className="brand-name">NexaOS</span>
              </div>
              <button
                type="button"
                className="sidebar-collapse-btn"
                title="Collapse sidebar"
                onClick={() => setSidebarCollapsed(true)}
              >
                ‹
              </button>
            </div>

            <div className="sidebar-nav">
              <div className="nav-item">
                <span>🔍 Search</span>
                <span className="nav-kbd">⌘K</span>
              </div>
              <div className="nav-item">
                <span>🔔 Inbox</span>
                <span className="nav-badge">{allItems.length}</span>
              </div>
            </div>

            <div className="sidebar-section">
              <div className="sidebar-header">
                <span className="sidebar-title">Space</span>
                <button
                  type="button"
                  className="sidebar-add-btn"
                  title="New space"
                  onClick={handleCreateSpace}
                >
                  +
                </button>
              </div>

              {tree.map((space) => {
                const isSpaceActive =
                  activeContext?.type === "space" &&
                  activeContext?.id === space.id;
                return (
                  <div key={space.id} className="space-group">
                    <div
                      className={`wrike-tree-row space-row ${isSpaceActive ? "active" : ""
                        }`}
                      onClick={() => {
                        setActiveContext({
                          type: "space",
                          id: space.id,
                          spaceId: space.id,
                          baseType: "space",
                          name: space.name,
                        });
                        setActiveView("work_items");
                      }}
                    >
                      <span className="wrike-tree-icon">🪐</span>
                      <span
                        className="wrike-tree-label"
                        title={`${space.name} (${space.id})`}
                      >
                        {space.name}
                      </span>
                      <span className="wrike-tree-actions">
                        <button
                          type="button"
                          className="btn-icon"
                          title="Space settings"
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveContext({
                              type: "space",
                              id: space.id,
                              spaceId: space.id,
                              baseType: "space",
                              name: space.name,
                            });
                            setShowSpaceSettings(true);
                          }}
                        >
                          ⚙
                        </button>
                        <button
                          type="button"
                          className="btn-icon"
                          title="Add folder"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleCreateWorkItemQuick(space.id, null, "folder");
                          }}
                        >
                          +F
                        </button>
                        <button
                          type="button"
                          className="btn-icon"
                          title="Add project"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleCreateWorkItemQuick(
                              space.id,
                              null,
                              "project"
                            );
                          }}
                        >
                          +P
                        </button>
                        <button
                          type="button"
                          className="btn-icon"
                          title="Add task"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleCreateWorkItemQuick(space.id, null, "task");
                          }}
                        >
                          +T
                        </button>
                        <button
                          type="button"
                          className="btn-icon btn-danger-ghost"
                          title="Delete space"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteSpace(space.id, space.name);
                          }}
                        >
                          ✕
                        </button>
                      </span>
                    </div>

                    {(space.items || []).map((item) => (
                      <SidebarItemNode
                        key={item.id}
                        item={item}
                        citMap={citMap}
                        activeContext={activeContext}
                        selectedItemId={selectedItemId}
                        expandedIds={expandedIds}
                        onToggleExpand={(id) => toggleSetId(setExpandedIds, id)}
                        onSelectContext={(ctx) => {
                          setActiveContext(ctx);
                          setActiveView("work_items");
                        }}
                        onOpenDetail={(id) => setSelectedItemId(id)}
                        onAddChild={handleCreateWorkItemQuick}
                        onDelete={handleDeleteWorkItem}
                      />
                    ))}
                  </div>
                );
              })}

              <div className="sidebar-header" style={{ marginTop: 14 }}>
                <span className="sidebar-title">Blueprints</span>
              </div>
              {blueprints.length === 0 ? (
                <div className="sidebar-muted-hint">
                  Open an item and click Save as Blueprint
                </div>
              ) : (
                blueprints.map((bp) => (
                  <div
                    key={bp.id}
                    className="wrike-tree-row"
                    title={`Launch ${bp.name} (${bp.id})`}
                    onClick={() =>
                      handleLaunchBlueprint(
                        bp,
                        activeContext?.spaceId,
                        activeContext?.type === "item" ? activeContext.id : null
                      )
                    }
                  >
                    <span className="wrike-tree-icon">⧉</span>
                    <span className="wrike-tree-label">{bp.name}</span>
                  </div>
                ))
              )}
            </div>

            <div className="sidebar-footer" style={{ display: "grid", gap: 6 }}>
              <button
                type="button"
                className="invite-btn"
                onClick={() => setShowSpaceSettings(true)}
              >
                ⚙ Space Settings
              </button>
              <button
                type="button"
                className="invite-btn"
                onClick={handleCreateSpace}
              >
                + New Space
              </button>
            </div>
          </>
        )}
      </aside>

      {/* Drag Resize Handle */}
      {!sidebarCollapsed && (
        <div
          className="sidebar-resizer"
          onMouseDown={() => {
            isResizingRef.current = true;
            document.body.style.cursor = "col-resize";
          }}
        />
      )}

      {/* Main Split Workspace */}
      <div className="main-split">
        <main className="main-content">
          <header className="page-header">
            <div className="header-left">
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                {sidebarCollapsed && (
                  <button
                    type="button"
                    className="btn"
                    title="Expand sidebar"
                    onClick={() => setSidebarCollapsed(false)}
                  >
                    ›
                  </button>
                )}
                <h1 className="page-title">
                  <span>
                    {activeContext?.baseType === "space" ? "🪐" : "📁"}
                  </span>
                  <span>{activeContext ? activeContext.name : "NexaOS"}</span>
                </h1>
              </div>
              <div className="header-meta">
                <span>
                  {activeSpaceObj ? activeSpaceObj.name : "Workspace"}
                  {activeContext ? ` • ${activeContext.id}` : ""}
                </span>
              </div>
            </div>

            <div className="header-right">
              <button
                type="button"
                className="btn"
                onClick={() => setShowSpaceSettings(true)}
              >
                ⚙ Space Settings
              </button>
            </div>
          </header>

          {/* View Bar & Toolbar */}
          <div className="toolbar-row">
            <div className="view-bar">
              <button
                type="button"
                className={`view-tab ${activeView === "work_items" ? "active" : ""
                  }`}
                onClick={() => setActiveView("work_items")}
              >
                ⊞ Table
              </button>
              {views.map((view) => {
                const name = typeof view === "string" ? view : view.name;
                return (
                  <span key={name} className="view-tab-group">
                    <button
                      type="button"
                      className={`view-tab ${activeView === name ? "active" : ""
                        }`}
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
                placeholder="Search..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />

              {/* Table Settings Popover */}
              {!isReadOnlyView && (
                <div className="popover-anchor" ref={tableSettingsRef}>
                  <button
                    type="button"
                    className="btn"
                    title="Table settings"
                    onClick={() => setShowTableSettings((prev) => !prev)}
                  >
                    ⚙ Table
                  </button>
                  {showTableSettings && (
                    <div className="table-popover">
                      <div className="type-picker-heading">Table Settings</div>
                      <label className="popover-checkbox-row">
                        <input
                          type="checkbox"
                          checked={showCellBorders}
                          onChange={(e) => toggleCellBorders(e.target.checked)}
                        />
                        <span>Show cell borders</span>
                      </label>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {error && <p className="error">{error}</p>}

          <div className="table-scroll">
            {isReadOnlyView ? (
              <table
                className={`wrike-table ${showCellBorders ? "with-borders" : ""
                  }`}
              >
                <thead>
                  <tr>
                    <th className="row-num-col">#</th>
                    {(viewRows[0]
                      ? Object.keys(viewRows[0])
                      : ["id", "name"]
                    ).map((c) => (
                      <th key={c}>{c}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {viewRows.map((row, idx) => (
                    <tr key={row.id || idx}>
                      <td className="row-num-col">{idx + 1}</td>
                      {Object.keys(row).map((c) => (
                        <td key={c} className="readonly-cell">
                          {String(row[c] ?? "")}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <form
                onSubmit={(e) =>
                  handleCreateInlineItem(
                    e,
                    activeContext?.spaceId,
                    activeContext?.type === "item" ? activeContext.id : null,
                    newItem,
                    setNewItem
                  )
                }
              >
                <table
                  className={`wrike-table ${showCellBorders ? "with-borders" : ""
                    }`}
                >
                  <thead>
                    <tr>
                      <th className="row-num-col">#</th>
                      <th style={{ minWidth: 260 }}>Name</th>

                      {visibleBuiltinCols.map((col) => (
                        <th key={col.key} className="col-header-with-hide">
                          <span>{col.label}</span>
                          <button
                            type="button"
                            className="col-hide-btn"
                            title={`Hide ${col.label} column`}
                            onClick={() => hideColumn(col.key)}
                          >
                            ✕
                          </button>
                        </th>
                      ))}

                      {visibleCustomFields.map((cf) => (
                        <th
                          key={cf.id}
                          className="col-header-with-hide"
                          title={`${cf.id} (${cf.data_type})`}
                        >
                          <span>{cf.name}</span>
                          <button
                            type="button"
                            className="col-hide-btn"
                            title={`Hide ${cf.name} column`}
                            onClick={() => hideColumn(cf.id)}
                          >
                            ✕
                          </button>
                        </th>
                      ))}

                      <th className="col-add-th">
                        <div className="popover-anchor" ref={colMenuRef}>
                          <button
                            type="button"
                            className="btn-icon"
                            title="Add or show columns"
                            onClick={() => setShowColumnMenu((prev) => !prev)}
                          >
                            +
                          </button>

                          {showColumnMenu && (
                            <div className="table-popover col-add-popover">
                              <div className="type-picker-heading">
                                Columns
                              </div>

                              {hiddenBuiltinCols.length === 0 &&
                                hiddenCustomFields.length === 0 ? (
                                <div className="popover-empty">
                                  All columns are visible
                                </div>
                              ) : (
                                <div className="type-picker-list">
                                  {hiddenBuiltinCols.map((col) => (
                                    <button
                                      key={col.key}
                                      type="button"
                                      className="type-picker-option"
                                      onClick={() => showColumn(col.key)}
                                    >
                                      <span>+</span>
                                      <span>{col.label}</span>
                                    </button>
                                  ))}
                                  {hiddenCustomFields.map((cf) => (
                                    <button
                                      key={cf.id}
                                      type="button"
                                      className="type-picker-option"
                                      onClick={() => showColumn(cf.id)}
                                    >
                                      <span>+</span>
                                      <span>{cf.name}</span>
                                      <span className="type-picker-meta">
                                        {cf.data_type}
                                      </span>
                                    </button>
                                  ))}
                                </div>
                              )}

                              <div className="type-picker-divider" />
                              <button
                                type="button"
                                className="type-picker-option"
                                style={{ width: "100%", fontWeight: 500 }}
                                onClick={() => {
                                  setShowColumnMenu(false);
                                  setEditingField(null);
                                  setShowAddFieldModal(true);
                                }}
                              >
                                <span>＋</span>
                                <span>Create new custom field</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {tableRows.map(({ item, depth }, idx) => {
                      const hasChildren = (item.children || []).length > 0;
                      const isExpanded = tableExpandedIds.has(item.id);
                      const isSelected = selectedItemId === item.id;
                      const cit = item.custom_item_type_id
                        ? citMap[item.custom_item_type_id]
                        : null;

                      return (
                        <tr
                          key={item.id}
                          className={isSelected ? "wrike-row-selected" : ""}
                          onClick={() => setSelectedItemId(item.id)}
                        >
                          <td className="row-num-col">{idx + 1}</td>
                          <td>
                            <div
                              className="wrike-name-cell"
                              style={{ paddingLeft: depth * 22 }}
                            >
                              <button
                                type="button"
                                className="wrike-caret-btn dark"
                                style={{
                                  visibility: hasChildren
                                    ? "visible"
                                    : "hidden",
                                }}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleSetId(setTableExpandedIds, item.id);
                                }}
                              >
                                {isExpanded ? "▾" : "▸"}
                              </button>
                              <span>
                                {getBaseIcon(
                                  item.base_type,
                                  citMap,
                                  item.custom_item_type_id
                                )}
                              </span>
                              <span
                                className={`wrike-item-title ${item.base_type !== "task" ? "bold" : ""
                                  }`}
                              >
                                {item.name}
                              </span>
                            </div>
                          </td>

                          {visibleBuiltinCols.map((col) => {
                            if (col.key === "type") {
                              return (
                                <td key="type" className="readonly-cell">
                                  {cit ? cit.name : item.base_type}
                                </td>
                              );
                            }
                            if (col.key === "status") {
                              return (
                                <td key="status">
                                  <StatusPill
                                    status={item.status}
                                    color={cit?.color}
                                  />
                                </td>
                              );
                            }
                            if (col.key === "priority") {
                              return (
                                <td key="priority">
                                  <span
                                    className={`priority-pill priority-${item.priority}`}
                                  >
                                    {item.priority}
                                  </span>
                                </td>
                              );
                            }
                            return (
                              <td key="created_at" className="readonly-cell">
                                {formatDateShort(item.created_at)}
                              </td>
                            );
                          })}

                          {visibleCustomFields.map((cf) => {
                            const val = item.custom_fields?.[cf.id];
                            const isEditing =
                              editingCell?.itemId === item.id &&
                              editingCell?.field === cf.id;
                            if (cf.data_type === "checkbox") {
                              return (
                                <td
                                  key={cf.id}
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <input
                                    type="checkbox"
                                    checked={Boolean(val)}
                                    disabled={savingId === item.id}
                                    onChange={(e) =>
                                      handlePatchItem(item.id, {
                                        custom_fields: {
                                          [cf.id]: e.target.checked,
                                        },
                                      })
                                    }
                                  />
                                </td>
                              );
                            }
                            if (isEditing) {
                              return (
                                <td
                                  key={cf.id}
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <input
                                    autoFocus
                                    type={
                                      cf.data_type === "date"
                                        ? "date"
                                        : cf.data_type === "text"
                                          ? "text"
                                          : "number"
                                    }
                                    step="any"
                                    value={draftValue}
                                    onChange={(e) =>
                                      setDraftValue(e.target.value)
                                    }
                                    onBlur={async () => {
                                      await handlePatchItem(item.id, {
                                        custom_fields: { [cf.id]: draftValue },
                                      });
                                      setEditingCell(null);
                                    }}
                                    onKeyDown={async (e) => {
                                      if (e.key === "Enter") {
                                        e.preventDefault();
                                        await handlePatchItem(item.id, {
                                          custom_fields: {
                                            [cf.id]: draftValue,
                                          },
                                        });
                                        setEditingCell(null);
                                      }
                                      if (e.key === "Escape")
                                        setEditingCell(null);
                                    }}
                                  />
                                </td>
                              );
                            }
                            return (
                              <td
                                key={cf.id}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setEditingCell({
                                    itemId: item.id,
                                    field: cf.id,
                                  });
                                  setDraftValue(val ?? "");
                                }}
                              >
                                <span className="cell-edit-inline">
                                  {formatCustomFieldValue(cf, val) || "—"}
                                </span>
                              </td>
                            );
                          })}
                          <td />
                        </tr>
                      );
                    })}

                    {activeContext?.spaceId && (
                      <tr className="wrike-add-row">
                        <td className="row-num-col">+</td>
                        <td colSpan={totalVisibleCols}>
                          <div className="inline-create-bar">
                            <input
                              type="text"
                              className="inline-create-input"
                              placeholder="Enter name..."
                              value={newItem.name}
                              onChange={(e) =>
                                setNewItem((prev) => ({
                                  ...prev,
                                  name: e.target.value,
                                }))
                              }
                            />
                            <ItemTypePicker
                              allowedBaseTypes={allowedNewBaseTypes}
                              customItemTypes={customItemTypes}
                              blueprints={blueprints}
                              value={newItem}
                              onSelectType={(picked) =>
                                setNewItem((prev) => ({ ...prev, ...picked }))
                              }
                              onLaunchBlueprint={(bp) =>
                                handleLaunchBlueprint(
                                  bp,
                                  activeContext?.spaceId,
                                  activeContext?.type === "item"
                                    ? activeContext.id
                                    : null
                                )
                              }
                            />
                            <button type="submit" className="btn btn-primary">
                              Add
                            </button>
                          </div>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </form>
            )}
          </div>
        </main>

        {/* Right-Hand Item Detail Drawer */}
        {selectedItem && (
          <aside className="detail-drawer">
            <div className="detail-header">
              <div className="detail-title-row">
                <span>
                  {getBaseIcon(
                    selectedItem.base_type,
                    citMap,
                    selectedItem.custom_item_type_id
                  )}
                </span>
                <input
                  key={selectedItem.id}
                  className="detail-title-input"
                  defaultValue={selectedItem.name}
                  onBlur={(e) => {
                    const next = e.target.value.trim();
                    if (next && next !== selectedItem.name) {
                      handlePatchItem(selectedItem.id, { name: next });
                    }
                  }}
                />
              </div>
              <div className="detail-header-actions">
                <button
                  type="button"
                  className="btn-icon"
                  title="Save as Blueprint"
                  onClick={() => handleSaveAsBlueprint(selectedItem)}
                >
                  ⧉
                </button>
                <button
                  type="button"
                  className="btn-icon btn-danger-ghost"
                  title="Delete item"
                  onClick={() =>
                    handleDeleteWorkItem(selectedItem.id, selectedItem.name)
                  }
                >
                  🗑
                </button>
                <button
                  type="button"
                  className="btn-icon"
                  title="Close panel"
                  onClick={() => setSelectedItemId(null)}
                >
                  ✕
                </button>
              </div>
            </div>

            <div className="detail-meta-bar">
              <div className="detail-meta-cell">
                <span className="detail-label">Created date</span>
                <span>{formatDateShort(selectedItem.created_at)}</span>
              </div>
              <div className="detail-meta-cell">
                <span className="detail-label">ID</span>
                <span className="detail-id">{selectedItem.id}</span>
              </div>
            </div>

            <div className="detail-fields">
              <div className="detail-field-row">
                <span className="detail-label">Item type</span>
                <select
                  value={
                    selectedItem.custom_item_type_id || selectedItem.base_type
                  }
                  onChange={(e) =>
                    handleConvertItem(selectedItem, e.target.value)
                  }
                >
                  <option value="folder">Folder</option>
                  <option value="project">Project</option>
                  <option value="task">Task</option>
                  {customItemTypes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.base_type})
                    </option>
                  ))}
                </select>
              </div>

              <div className="detail-field-row">
                <span className="detail-label">Status</span>
                <input
                  key={`${selectedItem.id}-status`}
                  type="text"
                  defaultValue={selectedItem.status}
                  onBlur={(e) => {
                    const next = e.target.value.trim();
                    if (next && next !== selectedItem.status) {
                      handlePatchItem(selectedItem.id, { status: next });
                    }
                  }}
                />
              </div>

              <div className="detail-field-row">
                <span className="detail-label">Priority</span>
                <select
                  value={selectedItem.priority}
                  onChange={(e) =>
                    handlePatchItem(selectedItem.id, {
                      priority: e.target.value,
                    })
                  }
                >
                  {PRIORITY_OPTIONS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>

              {customFields.map((cf) => {
                const val = selectedItem.custom_fields?.[cf.id] ?? "";
                return (
                  <div key={cf.id} className="detail-field-row">
                    <span className="detail-label">{cf.name}</span>
                    {cf.data_type === "checkbox" ? (
                      <input
                        type="checkbox"
                        checked={Boolean(val)}
                        onChange={(e) =>
                          handlePatchItem(selectedItem.id, {
                            custom_fields: { [cf.id]: e.target.checked },
                          })
                        }
                      />
                    ) : (
                      <input
                        key={`${selectedItem.id}-${cf.id}`}
                        type={
                          cf.data_type === "date"
                            ? "date"
                            : cf.data_type === "text"
                              ? "text"
                              : "number"
                        }
                        defaultValue={val}
                        onBlur={(e) =>
                          handlePatchItem(selectedItem.id, {
                            custom_fields: { [cf.id]: e.target.value },
                          })
                        }
                      />
                    )}
                  </div>
                );
              })}
            </div>

            <div className="detail-section">
              <div className="detail-section-title">Description</div>
              <textarea
                className="detail-desc"
                placeholder="Add a description..."
                value={detailDraftDesc}
                onChange={(e) => setDetailDraftDesc(e.target.value)}
                onBlur={() => {
                  if (detailDraftDesc !== (selectedItem.description ?? "")) {
                    handlePatchItem(selectedItem.id, {
                      description: detailDraftDesc,
                    });
                  }
                }}
              />
            </div>

            <div className="detail-section">
              <div className="detail-section-title">
                {selectedChildren.length} subitems
              </div>
              <table
                className={`wrike-table compact ${showCellBorders ? "with-borders" : ""
                  }`}
              >
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Status</th>
                    <th>Due date</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedChildren.map((child) => (
                    <tr
                      key={child.id}
                      onClick={() => setSelectedItemId(child.id)}
                    >
                      <td>
                        <div className="wrike-name-cell">
                          <span>
                            {getBaseIcon(
                              child.base_type,
                              citMap,
                              child.custom_item_type_id
                            )}
                          </span>
                          <span
                            className={child.base_type !== "task" ? "bold" : ""}
                          >
                            {child.name}
                          </span>
                        </div>
                      </td>
                      <td>
                        <StatusPill status={child.status} />
                      </td>
                      <td className="readonly-cell">
                        {formatDateShort(child.due_date)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <form
                className="inline-create-bar"
                style={{ marginTop: 8 }}
                onSubmit={(e) =>
                  handleCreateInlineItem(
                    e,
                    selectedItem.space_id,
                    selectedItem.id,
                    newSubItem,
                    setNewSubItem
                  )
                }
              >
                <input
                  type="text"
                  className="inline-create-input"
                  placeholder="+ Item"
                  value={newSubItem.name}
                  onChange={(e) =>
                    setNewSubItem((prev) => ({ ...prev, name: e.target.value }))
                  }
                />
                <ItemTypePicker
                  allowedBaseTypes={allowedSubBaseTypes}
                  customItemTypes={customItemTypes}
                  blueprints={blueprints}
                  value={newSubItem}
                  onSelectType={(picked) =>
                    setNewSubItem((prev) => ({ ...prev, ...picked }))
                  }
                  onLaunchBlueprint={(bp) =>
                    handleLaunchBlueprint(
                      bp,
                      selectedItem.space_id,
                      selectedItem.id
                    )
                  }
                />
                <button type="submit" className="btn btn-primary">
                  Add
                </button>
              </form>
            </div>
          </aside>
        )}
      </div>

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
          activeWorkItemId={
            selectedItemId ||
            (activeContext?.type === "item" ? activeContext.id : null)
          }
          editingField={editingField}
          onClose={() => {
            setShowAddFieldModal(false);
            setEditingField(null);
          }}
          onCreated={() => loadCustomFields()}
        />
      )}

      {showSpaceSettings && (
        <SpaceSettingsModal
          space={activeSpaceObj}
          customFields={customFields}
          customItemTypes={customItemTypes}
          onClose={() => setShowSpaceSettings(false)}
          onRefreshCustomFields={() => loadCustomFields()}
          onRefreshCustomItemTypes={() => loadCustomItemTypes()}
          onOpenAddCustomField={() => {
            setEditingField(null);
            setShowAddFieldModal(true);
          }}
          onEditCustomField={(cf) => {
            setEditingField(cf);
            setShowAddFieldModal(true);
          }}
        />
      )}
    </div>
  );
}
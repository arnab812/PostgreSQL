import { useState } from "react";

const API_BASE = "http://127.0.0.1:8000";
const BASE_TYPES = ["folder", "project", "task"];

export default function SpaceSettingsModal({
    space,
    customFields,
    customItemTypes,
    onClose,
    onRefreshCustomFields,
    onRefreshCustomItemTypes,
    onOpenAddCustomField,
    onEditCustomField,
}) {
    const [tab, setTab] = useState("fields"); // "fields" | "types"
    const [error, setError] = useState("");
    const [saving, setSaving] = useState(false);

    // Custom Item Type form state (create or edit)
    const [editingCitId, setEditingCitId] = useState(null);
    const [citForm, setCitForm] = useState({
        name: "",
        base_type: "project",
        icon: "",
        color: "#0d9488",
        default_status: "",
        scope: "global",
    });

    function startCreateCit() {
        setEditingCitId(null);
        setCitForm({
            name: "",
            base_type: "project",
            icon: "",
            color: "#0d9488",
            default_status: "",
            scope: space?.id ? "space" : "global",
        });
        setError("");
    }

    function startEditCit(cit) {
        setEditingCitId(cit.id);
        setCitForm({
            name: cit.name || "",
            base_type: cit.base_type || "project",
            icon: cit.icon || "",
            color: cit.color || "#0d9488",
            default_status: cit.default_status || "",
            scope: cit.space_id ? "space" : "global",
        });
        setError("");
    }

    async function handleSaveCit(e) {
        e.preventDefault();
        const trimmed = citForm.name.trim();
        if (!trimmed) {
            setError("Custom item type name is required.");
            return;
        }

        setSaving(true);
        setError("");
        try {
            const url = editingCitId
                ? `${API_BASE}/custom-item-types/${encodeURIComponent(editingCitId)}`
                : `${API_BASE}/custom-item-types`;

            const payload = editingCitId
                ? {
                    name: trimmed,
                    icon: citForm.icon.trim() || null,
                    color: citForm.color.trim() || null,
                    default_status: citForm.default_status.trim() || null,
                }
                : {
                    name: trimmed,
                    base_type: citForm.base_type,
                    space_id: citForm.scope === "space" && space?.id ? space.id : null,
                    icon: citForm.icon.trim() || null,
                    color: citForm.color.trim() || null,
                    default_status: citForm.default_status.trim() || null,
                };

            const res = await fetch(url, {
                method: editingCitId ? "PATCH" : "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
            });
            if (!res.ok) {
                const errData = await res.json().catch(() => ({}));
                setError(errData.detail || "Failed to save custom item type.");
                return;
            }
            await onRefreshCustomItemTypes();
            startCreateCit();
        } catch {
            setError("Network error while saving custom item type.");
        } finally {
            setSaving(false);
        }
    }

    async function handleDeleteCit(cit) {
        if (
            !window.confirm(
                `Delete custom item type "${cit.name}" (${cit.id})?\n\nExisting items using it will revert to standard "${cit.base_type}".`
            )
        ) {
            return;
        }
        setError("");
        const res = await fetch(
            `${API_BASE}/custom-item-types/${encodeURIComponent(cit.id)}`,
            { method: "DELETE" }
        );
        if (!res.ok) {
            setError(`Failed to delete "${cit.name}".`);
            return;
        }
        if (editingCitId === cit.id) startCreateCit();
        await onRefreshCustomItemTypes();
    }

    async function handleDeleteField(cf) {
        if (
            !window.confirm(
                `Delete custom field "${cf.name}" (${cf.id})?\n\nThis removes the column definition from the workspace.`
            )
        ) {
            return;
        }
        setError("");
        const res = await fetch(
            `${API_BASE}/custom-fields/${encodeURIComponent(cf.id)}`,
            { method: "DELETE" }
        );
        if (!res.ok) {
            setError(`Failed to delete "${cf.name}".`);
            return;
        }
        await onRefreshCustomFields();
    }

    return (
        <div className="modal-backdrop" onClick={onClose}>
            <div
                className="settings-modal"
                role="dialog"
                aria-label="Space Settings"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="settings-modal-header">
                    <div>
                        <h2 className="settings-modal-title">
                            ⚙ Space Settings {space ? `— ${space.name}` : ""}
                        </h2>
                        {space && (
                            <div className="detail-label">
                                {space.id} • Manage custom fields and custom item types
                            </div>
                        )}
                    </div>
                    <button type="button" className="btn-icon" onClick={onClose}>
                        ✕
                    </button>
                </div>

                <div className="settings-tabs">
                    <button
                        type="button"
                        className={`settings-tab ${tab === "fields" ? "active" : ""}`}
                        onClick={() => {
                            setTab("fields");
                            setError("");
                        }}
                    >
                        Custom Fields ({customFields.length})
                    </button>
                    <button
                        type="button"
                        className={`settings-tab ${tab === "types" ? "active" : ""}`}
                        onClick={() => {
                            setTab("types");
                            setError("");
                        }}
                    >
                        Custom Item Types ({customItemTypes.length})
                    </button>
                </div>

                {error && <p className="error" style={{ margin: "10px 0 0" }}>{error}</p>}

                <div className="settings-body">
                    {tab === "fields" ? (
                        <div>
                            <div className="settings-toolbar">
                                <span className="detail-label">
                                    All global and scoped custom fields
                                </span>
                                <button
                                    type="button"
                                    className="btn btn-primary"
                                    onClick={onOpenAddCustomField}
                                >
                                    + New Custom Field
                                </button>
                            </div>

                            {customFields.length === 0 ? (
                                <div className="settings-empty">
                                    No custom fields yet. Click &ldquo;+ New Custom Field&rdquo; to create one.
                                </div>
                            ) : (
                                <table className="wrike-table compact">
                                    <thead>
                                        <tr>
                                            <th>Name</th>
                                            <th>ID</th>
                                            <th>Type</th>
                                            <th>Scope</th>
                                            <th style={{ textAlign: "right" }}>Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {customFields.map((cf) => (
                                            <tr key={cf.id}>
                                                <td className="bold">{cf.name}</td>
                                                <td className="readonly-cell detail-id">{cf.id}</td>
                                                <td className="readonly-cell">{cf.data_type}</td>
                                                <td className="readonly-cell">
                                                    {cf.work_item_id ? cf.work_item_id : "Global"}
                                                </td>
                                                <td style={{ textAlign: "right" }}>
                                                    <div className="action-cell" style={{ justifyContent: "flex-end" }}>
                                                        <button
                                                            type="button"
                                                            className="btn"
                                                            onClick={() => onEditCustomField(cf)}
                                                        >
                                                            Edit
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className="btn-icon btn-danger-ghost"
                                                            title={`Delete ${cf.name}`}
                                                            onClick={() => handleDeleteField(cf)}
                                                        >
                                                            🗑
                                                        </button>
                                                    </div>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            )}
                        </div>
                    ) : (
                        <div className="settings-split">
                            <form className="settings-form-card" onSubmit={handleSaveCit}>
                                <div className="settings-form-title">
                                    {editingCitId
                                        ? `Edit Item Type (${editingCitId})`
                                        : "Create Custom Item Type"}
                                </div>

                                <label className="settings-field">
                                    <span>Name</span>
                                    <input
                                        type="text"
                                        placeholder="e.g. Campaign, Bug, Client"
                                        value={citForm.name}
                                        onChange={(e) =>
                                            setCitForm((p) => ({ ...p, name: e.target.value }))
                                        }
                                    />
                                </label>

                                <label className="settings-field">
                                    <span>Base type</span>
                                    <select
                                        value={citForm.base_type}
                                        disabled={Boolean(editingCitId)}
                                        onChange={(e) =>
                                            setCitForm((p) => ({ ...p, base_type: e.target.value }))
                                        }
                                    >
                                        {BASE_TYPES.map((bt) => (
                                            <option key={bt} value={bt}>
                                                {bt}
                                            </option>
                                        ))}
                                    </select>
                                </label>

                                <div className="settings-row-2">
                                    <label className="settings-field">
                                        <span>Icon (emoji)</span>
                                        <input
                                            type="text"
                                            placeholder="e.g. 🚀"
                                            value={citForm.icon}
                                            onChange={(e) =>
                                                setCitForm((p) => ({ ...p, icon: e.target.value }))
                                            }
                                        />
                                    </label>
                                    <label className="settings-field">
                                        <span>Color</span>
                                        <input
                                            type="color"
                                            value={citForm.color || "#0d9488"}
                                            onChange={(e) =>
                                                setCitForm((p) => ({ ...p, color: e.target.value }))
                                            }
                                            style={{ height: 31, padding: 2 }}
                                        />
                                    </label>
                                </div>

                                <label className="settings-field">
                                    <span>Default status (optional)</span>
                                    <input
                                        type="text"
                                        placeholder="e.g. Active, Open"
                                        value={citForm.default_status}
                                        onChange={(e) =>
                                            setCitForm((p) => ({
                                                ...p,
                                                default_status: e.target.value,
                                            }))
                                        }
                                    />
                                </label>

                                {!editingCitId && (
                                    <label className="settings-field">
                                        <span>Scope</span>
                                        <select
                                            value={citForm.scope}
                                            onChange={(e) =>
                                                setCitForm((p) => ({ ...p, scope: e.target.value }))
                                            }
                                        >
                                            <option value="global">Global (all spaces)</option>
                                            {space?.id && (
                                                <option value="space">This space ({space.name})</option>
                                            )}
                                        </select>
                                    </label>
                                )}

                                <div style={{ display: "flex", gap: 6, marginTop: 4 }}>
                                    <button
                                        type="submit"
                                        className="btn btn-primary"
                                        disabled={saving}
                                    >
                                        {saving
                                            ? "Saving..."
                                            : editingCitId
                                                ? "Save Changes"
                                                : "Create Type"}
                                    </button>
                                    {editingCitId && (
                                        <button
                                            type="button"
                                            className="btn"
                                            onClick={startCreateCit}
                                        >
                                            Cancel
                                        </button>
                                    )}
                                </div>
                            </form>

                            <div>
                                {customItemTypes.length === 0 ? (
                                    <div className="settings-empty">
                                        No custom item types defined yet.
                                    </div>
                                ) : (
                                    <table className="wrike-table compact">
                                        <thead>
                                            <tr>
                                                <th>Name</th>
                                                <th>ID</th>
                                                <th>Base</th>
                                                <th style={{ textAlign: "right" }}>Actions</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {customItemTypes.map((cit) => (
                                                <tr key={cit.id}>
                                                    <td>
                                                        <div className="wrike-name-cell">
                                                            <span>{cit.icon || "🏷"}</span>
                                                            <span
                                                                className="wrike-tree-cit"
                                                                style={{
                                                                    background: cit.color || "#0d9488",
                                                                    fontSize: 11,
                                                                    padding: "2px 7px",
                                                                }}
                                                            >
                                                                {cit.name}
                                                            </span>
                                                        </div>
                                                    </td>
                                                    <td className="readonly-cell detail-id">{cit.id}</td>
                                                    <td className="readonly-cell">{cit.base_type}</td>
                                                    <td style={{ textAlign: "right" }}>
                                                        <div className="action-cell" style={{ justifyContent: "flex-end" }}>
                                                            <button
                                                                type="button"
                                                                className="btn"
                                                                onClick={() => startEditCit(cit)}
                                                            >
                                                                Edit
                                                            </button>
                                                            <button
                                                                type="button"
                                                                className="btn-icon btn-danger-ghost"
                                                                title={`Delete ${cit.name}`}
                                                                onClick={() => handleDeleteCit(cit)}
                                                            >
                                                                🗑
                                                            </button>
                                                        </div>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                )}
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
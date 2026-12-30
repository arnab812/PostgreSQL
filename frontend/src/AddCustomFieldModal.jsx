import { useState } from "react";

const API_BASE = "http://127.0.0.1:8000";
const FIELD_TYPES = [
  { value: "text", label: "Text" },
  { value: "number", label: "Number" },
  { value: "currency", label: "Currency" },
  { value: "percent", label: "Percent" },
  { value: "date", label: "Date" },
  { value: "checkbox", label: "Checkbox" },
];

export default function AddCustomFieldModal({
  activeWorkItemId,
  editingField = null,
  onClose,
  onCreated,
}) {
  const isEditing = Boolean(editingField);

  const [name, setName] = useState(editingField?.name ?? "");
  const [dataType, setDataType] = useState(editingField?.data_type ?? "text");
  const [scope, setScope] = useState(
    editingField
      ? editingField.work_item_id === null
        ? "global"
        : "work_item"
      : activeWorkItemId
        ? "work_item"
        : "global"
  );
  const [currency, setCurrency] = useState(
    editingField?.config?.currency ?? "INR"
  );
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError("Field name is required.");
      return;
    }

    const workItemId =
      scope === "global"
        ? null
        : editingField?.work_item_id ?? activeWorkItemId;

    if (scope === "work_item" && !workItemId) {
      setError("Select a folder, project, or task first, or choose Global scope.");
      return;
    }

    const payload = isEditing
      ? {
        name: trimmedName,
        work_item_id: workItemId,
        config: dataType === "currency" ? { currency } : {},
      }
      : {
        name: trimmedName,
        data_type: dataType,
        work_item_id: workItemId,
        config: dataType === "currency" ? { currency } : {},
      };

    setSubmitting(true);
    setError("");
    try {
      const url = isEditing
        ? `${API_BASE}/custom-fields/${encodeURIComponent(editingField.id)}`
        : `${API_BASE}/custom-fields`;

      const res = await fetch(url, {
        method: isEditing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        setError(
          errData.detail ||
          `Failed to ${isEditing ? "update" : "create"} custom field.`
        );
        return;
      }
      await onCreated();
      onClose();
    } catch {
      setError("Network error while saving custom field.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(17, 24, 39, 0.45)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 1000,
      }}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label={isEditing ? "Edit Custom Field" : "Add Custom Field"}
        style={{
          background: "#fff",
          border: "1px solid #e5e7eb",
          borderRadius: 10,
          padding: 20,
          width: 380,
          boxShadow: "0 10px 25px rgba(0, 0, 0, 0.12)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <h2 style={{ margin: "0 0 14px", fontSize: 16 }}>
          {isEditing ? `Edit field (${editingField.id})` : "New custom field"}
        </h2>
        {error && <p className="error">{error}</p>}

        <form onSubmit={handleSubmit} style={{ display: "grid", gap: 12 }}>
          <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
            <span>Field name</span>
            <input
              type="text"
              placeholder="e.g. Budget, Due Date, Approved"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoFocus
            />
          </label>

          <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
            <span>Data type</span>
            <select
              value={dataType}
              onChange={(e) => setDataType(e.target.value)}
              disabled={isEditing}
            >
              {FIELD_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
            {isEditing && (
              <span style={{ fontSize: 11, color: "#6b7280" }}>
                Data type cannot be changed after creation.
              </span>
            )}
          </label>

          {dataType === "currency" && (
            <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
              <span>Currency code</span>
              <select value={currency} onChange={(e) => setCurrency(e.target.value)}>
                <option value="INR">INR (₹)</option>
                <option value="USD">USD ($)</option>
                <option value="EUR">EUR (€)</option>
              </select>
            </label>
          )}

          <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
            <span>Scope</span>
            <select value={scope} onChange={(e) => setScope(e.target.value)}>
              <option value="work_item" disabled={!activeWorkItemId && !editingField?.work_item_id}>
                Current item only
              </option>
              <option value="global">Global (all work items)</option>
            </select>
          </label>

          <div
            style={{
              display: "flex",
              justifyContent: "flex-end",
              gap: 8,
              marginTop: 6,
            }}
          >
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting
                ? "Saving..."
                : isEditing
                  ? "Save changes"
                  : "Create field"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
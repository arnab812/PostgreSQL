import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import AddCustomFieldModal from "./AddCustomFieldModal";
import CreateViewModal from "./CreateViewModal";
import App from "./App";

describe("AddCustomFieldModal", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("creates a custom field without any custom ID input", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: "CF-ABC123", name: "Budget", data_type: "currency" }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const onCreated = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();

    render(
      <AddCustomFieldModal
        activeWorkItemId="PR-0001"
        onClose={onClose}
        onCreated={onCreated}
      />
    );

    expect(screen.queryByPlaceholderText(/CF-BUDGET/i)).toBeNull();

    fireEvent.change(screen.getByPlaceholderText(/Budget/i), {
      target: { value: "Budget" },
    });
    fireEvent.click(screen.getByRole("button", { name: /create field/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "http://127.0.0.1:8000/custom-fields",
        expect.objectContaining({ method: "POST" })
      );
    });
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.id).toBeUndefined();
    expect(body.work_item_id).toBe("PR-0001");
    expect(onCreated).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it("edits an existing custom field via PATCH", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <AddCustomFieldModal
        activeWorkItemId="PR-0001"
        editingField={{
          id: "CF-999",
          name: "Budget",
          data_type: "currency",
          work_item_id: "PR-0001",
          config: { currency: "INR" },
        }}
        onClose={vi.fn()}
        onCreated={vi.fn().mockResolvedValue(undefined)}
      />
    );

    fireEvent.change(screen.getByDisplayValue("Budget"), {
      target: { value: "Approved Budget" },
    });
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "http://127.0.0.1:8000/custom-fields/CF-999",
        expect.objectContaining({ method: "PATCH" })
      );
    });
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.work_item_id).toBe("PR-0001");
  });
});

describe("CreateViewModal", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("supports custom fields and column-to-column filters", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) });
    vi.stubGlobal("fetch", fetchMock);

    const fields = [
      { id: "CF-BUDGET", name: "Budget", data_type: "currency" },
      { id: "CF-APPR", name: "Approved Budget", data_type: "currency" },
    ];

    render(
      <CreateViewModal customFields={fields} onClose={vi.fn()} onCreated={vi.fn()} />
    );

    fireEvent.change(screen.getByPlaceholderText(/high_priority_pending/i), {
      target: { value: "under_budget" },
    });

    const combos = screen.getAllByRole("combobox");
    // combos: [filterCol, filterOp, filterValueType, filterRhsInput, orderBy, orderDir]
    const modeSelect = combos[2];
    expect(modeSelect.value).toBe("literal");
    fireEvent.change(modeSelect, { target: { value: "column" } });

    const updatedCombos = screen.getAllByRole("combobox");
    // updatedCombos: [filterCol, filterOp, filterValueType, filterRhsCol, orderBy, orderDir]
    fireEvent.change(updatedCombos[0], { target: { value: "CF-APPR" } });
    fireEvent.change(updatedCombos[1], { target: { value: "<" } });
    fireEvent.change(updatedCombos[3], { target: { value: "CF-BUDGET" } });

    fireEvent.click(screen.getByRole("button", { name: /create view/i }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const payload = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(payload.filters[0]).toEqual({
      column: "CF-APPR",
      operator: "<",
      value: "CF-BUDGET",
      value_type: "column",
    });
  });
});

describe("App race-condition guard", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("does not request unfiltered /tasks while loading the workspace tree", async () => {
    const urls = [];
    const fetchMock = vi.fn(async (url) => {
      const u = String(url);
      urls.push(u);
      if (new URL(u).pathname === "/workspace/tree") {
        return {
          ok: true,
          json: async () => [
            {
              id: "SP-0001",
              name: "Personal",
              items: [
                {
                  id: "PR-0001",
                  name: "Personal Tasks",
                  base_type: "project",
                  space_id: "SP-0001",
                  parent_id: null,
                  children: [],
                },
              ],
            },
          ],
        };
      }
      return { ok: true, json: async () => [] };
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<App />);

    await waitFor(() => {
      expect(urls.some((u) => new URL(u).pathname === "/workspace/tree")).toBe(true);
    });
    // Wait for the tree response and dependent effects to settle.
    expect(await screen.findByTitle("Personal (SP-0001)")).toBeTruthy();
    expect(urls.some((u) => new URL(u).pathname === "/tasks")).toBe(false);
    expect(
      urls.some((u) => /^\/projects\/[^/]+\/tasks$/.test(new URL(u).pathname))
    ).toBe(false);
  });
});
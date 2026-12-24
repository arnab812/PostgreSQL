import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import App from "./App";

vi.mock("./CreateViewModal", () => ({
  default: ({ onClose }) => (
    <div role="dialog" aria-label="Create View Modal">
      <button type="button" onClick={onClose}>
        Close Modal
      </button>
    </div>
  ),
}));

const projectsFixture = [{ id: 1, name: "Personal", parent_id: null }];
const viewsFixture = [{ name: "pending_tasks_view" }];
const customFieldsFixture = [];
const tasksFixture = [
  {
    id: 10,
    title: "Ship tests",
    completed: false,
    priority: "high",
    project_id: 1,
    parent_task_id: null,
    custom_fields: {},
    created_at: "2026-12-23T10:00:00+05:30",
    updated_at: "2026-12-23T10:00:00+05:30",
  },
];

describe("App regressions", () => {
  let fetchMock;

  beforeEach(() => {
    fetchMock = vi.fn(async (url, init) => {
      const u = String(url);
      const pathname = new URL(u).pathname;

      if (pathname === "/projects") {
        return { ok: true, json: async () => projectsFixture };
      }
      if (pathname === "/views") {
        return { ok: true, json: async () => viewsFixture };
      }
      if (pathname === "/custom-fields") {
        return { ok: true, json: async () => customFieldsFixture };
      }
      if (pathname === "/projects/1/tasks") {
        return { ok: true, json: async () => tasksFixture };
      }
      if (pathname === "/views/pending_tasks_view/data") {
        return {
          ok: true,
          json: async () => ({ columns: ["id", "title"], rows: [] }),
        };
      }
      if (init?.method === "DELETE") {
        return { ok: true, status: 204, json: async () => ({}) };
      }
      return { ok: true, json: async () => [] };
    });
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("opens CreateViewModal from the + button", async () => {
    const { container } = render(<App />);
    const viewBar = container.querySelector(".view-bar");
    const addViewBtn = await within(viewBar).findByTitle("Create a new SQL view");
    fireEvent.click(addViewBtn);
    expect(screen.getByRole("dialog", { name: "Create View Modal" })).toBeTruthy();
  });

  it("does not delete a view when confirmation is cancelled", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(false);
    const { container } = render(<App />);
    const viewBar = container.querySelector(".view-bar");

    const dropBtn = await within(viewBar).findByTitle("Drop view pending_tasks_view");
    fireEvent.click(dropBtn);

    const deleteCalls = fetchMock.mock.calls.filter(
      ([, init]) => init?.method === "DELETE"
    );
    expect(deleteCalls).toHaveLength(0);
  });

  it("switches to read-only SQL view and hides Add row", async () => {
    const { container } = render(<App />);
    const viewBar = container.querySelector(".view-bar");
    const viewTab = await within(viewBar).findByRole("button", {
      name: "pending_tasks_view",
    });
    fireEvent.click(viewTab);

    await waitFor(() => {
      expect(screen.queryByPlaceholderText("Add a new task...")).toBeNull();
    });
  });
});
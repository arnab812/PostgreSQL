import re
import pytest


def test_custom_field_lifecycle_and_strict_system_id(client):
    # 1. Create a project
    proj_res = client.post("/projects", json={"name": "Test Budget Project"})
    assert proj_res.status_code == 201, proj_res.text
    project_id = proj_res.json()["id"]

    field_id = None
    task_id = None
    try:
        # 2. Create custom field (system-generated CF- ID; caller-supplied ID ignored)
        cf_res = client.post(
            "/custom-fields",
            json={
                "id": "CF-MANUAL123",
                "name": "Budget",
                "data_type": "currency",
                "project_id": project_id,
                "config": {"currency": "INR"},
            },
        )
        assert cf_res.status_code == 201, cf_res.text
        field = cf_res.json()
        assert re.match(r"^CF-[A-Za-z0-9]{1,20}$", field["id"])
        assert field["id"] != "CF-MANUAL123"
        field_id = field["id"]

        # 3. Edit custom field settings (name, scope, currency)
        patch_res = client.patch(
            f"/custom-fields/{field_id}",
            json={
                "name": "Planned Budget",
                "project_id": None,
                "config": {"currency": "USD"},
            },
        )
        assert patch_res.status_code == 200, patch_res.text
        assert patch_res.json()["name"] == "Planned Budget"
        assert patch_res.json()["project_id"] is None
        assert patch_res.json()["config"]["currency"] == "USD"

        # 4. Create task & validate custom_fields merge + type checking
        task_res = client.post(
            "/tasks",
            json={
                "title": "Buy servers",
                "project_id": project_id,
                "custom_fields": {field_id: "12500"},
            },
        )
        assert task_res.status_code == 201, task_res.text
        task_id = task_res.json()["id"]
        assert task_res.json()["custom_fields"][field_id] == 12500.0

        bad_res = client.patch(
            f"/tasks/{task_id}",
            json={"custom_fields": {field_id: "not-a-number"}},
        )
        assert bad_res.status_code == 400, bad_res.text
    finally:
        if task_id is not None:
            client.delete(f"/tasks/{task_id}")
        if field_id is not None:
            client.delete(f"/custom-fields/{field_id}")
        client.delete(f"/projects/{project_id}")


def test_view_builder_supports_custom_fields_and_column_comparisons(client, db_dialect):
    if db_dialect != "postgresql":
        pytest.skip("PostgreSQL JSONB extraction and CREATE VIEW required")

    proj_res = client.post("/projects", json={"name": "View Test Project"})
    assert proj_res.status_code == 201, proj_res.text
    project_id = proj_res.json()["id"]

    view_name = "test_approved_lt_budget"
    budget_id = None
    approved_id = None
    t1 = None
    t2 = None
    try:
        budget_res = client.post(
            "/custom-fields",
            json={"name": "Budget", "data_type": "currency", "project_id": project_id},
        )
        assert budget_res.status_code == 201, budget_res.text
        budget_id = budget_res.json()["id"]

        approved_res = client.post(
            "/custom-fields",
            json={
                "name": "Approved Budget",
                "data_type": "currency",
                "project_id": project_id,
            },
        )
        assert approved_res.status_code == 201, approved_res.text
        approved_id = approved_res.json()["id"]

        t1_res = client.post(
            "/tasks",
            json={
                "title": "Under budget",
                "project_id": project_id,
                "custom_fields": {budget_id: 500, approved_id: 300},
            },
        )
        assert t1_res.status_code == 201, t1_res.text
        t1 = t1_res.json()["id"]

        t2_res = client.post(
            "/tasks",
            json={
                "title": "At budget",
                "project_id": project_id,
                "custom_fields": {budget_id: 500, approved_id: 500},
            },
        )
        assert t2_res.status_code == 201, t2_res.text
        t2 = t2_res.json()["id"]

        client.delete(f"/views/{view_name}")
        view_res = client.post(
            "/views/builder",
            json={
                "name": view_name,
                "columns": ["id", "title", budget_id, approved_id],
                "filters": [
                    {
                        "column": approved_id,
                        "operator": "<",
                        "value": budget_id,
                        "value_type": "column",
                    }
                ],
                "order_by": budget_id,
                "order_dir": "DESC",
            },
        )
        assert view_res.status_code == 201, view_res.text

        data_res = client.get(f"/views/{view_name}/data")
        assert data_res.status_code == 200, data_res.text
        rows = data_res.json()["rows"]
        titles = [r["title"] for r in rows]
        assert "Under budget" in titles
        assert "At budget" not in titles
    finally:
        client.delete(f"/views/{view_name}")
        if t1 is not None:
            client.delete(f"/tasks/{t1}")
        if t2 is not None:
            client.delete(f"/tasks/{t2}")
        if budget_id is not None:
            client.delete(f"/custom-fields/{budget_id}")
        if approved_id is not None:
            client.delete(f"/custom-fields/{approved_id}")
        client.delete(f"/projects/{project_id}")
import re
from fastapi.testclient import TestClient
from main import app

client = TestClient(app)


def test_custom_field_lifecycle_and_strict_system_id():
    # 1. Create a project
    proj_res = client.post("/projects", json={"name": "Test Budget Project"})
    assert proj_res.status_code == 201
    project_id = proj_res.json()["id"]

    # 2. Create custom field (system-generated CF- ID; caller-supplied ID ignored/rejected)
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
    assert cf_res.status_code == 201
    field = cf_res.json()
    assert re.match(r"^CF-[A-Za-z0-9]{1,20}$", field["id"])
    assert field["id"] != "CF-MANUAL123"
    field_id = field["id"]

    # 3. Edit custom field settings (name, scope, currency)
    patch_res = client.patch(
        f"/custom-fields/{field_id}",
        json={"name": "Planned Budget", "project_id": None, "config": {"currency": "USD"}},
    )
    assert patch_res.status_code == 200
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
    assert task_res.status_code == 201
    task_id = task_res.json()["id"]
    assert task_res.json()["custom_fields"][field_id] == 12500.0

    bad_res = client.patch(
        f"/tasks/{task_id}",
        json={"custom_fields": {field_id: "not-a-number"}},
    )
    assert bad_res.status_code == 400

    # 5. Cleanup
    assert client.delete(f"/tasks/{task_id}").status_code == 204
    assert client.delete(f"/custom-fields/{field_id}").status_code == 204
    assert client.delete(f"/projects/{project_id}").status_code == 204


def test_view_builder_supports_custom_fields_and_column_comparisons():
    proj_res = client.post("/projects", json={"name": "View Test Project"})
    assert proj_res.status_code == 201
    project_id = proj_res.json()["id"]

    budget_id = client.post(
        "/custom-fields",
        json={"name": "Budget", "data_type": "currency", "project_id": project_id},
    ).json()["id"]
    approved_id = client.post(
        "/custom-fields",
        json={"name": "Approved Budget", "data_type": "currency", "project_id": project_id},
    ).json()["id"]

    t1 = client.post(
        "/tasks",
        json={
            "title": "Under budget",
            "project_id": project_id,
            "custom_fields": {budget_id: 500, approved_id: 300},
        },
    ).json()["id"]
    t2 = client.post(
        "/tasks",
        json={
            "title": "At budget",
            "project_id": project_id,
            "custom_fields": {budget_id: 500, approved_id: 500},
        },
    ).json()["id"]

    view_name = "test_approved_lt_budget"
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
    assert view_res.status_code == 201

    data_res = client.get(f"/views/{view_name}/data")
    assert data_res.status_code == 200
    rows = data_res.json()["rows"]
    titles = [r["title"] for r in rows]
    assert "Under budget" in titles
    assert "At budget" not in titles

    # Cleanup
    assert client.delete(f"/views/{view_name}").status_code == 204
    assert client.delete(f"/tasks/{t1}").status_code == 204
    assert client.delete(f"/tasks/{t2}").status_code == 204
    assert client.delete(f"/custom-fields/{budget_id}").status_code == 204
    assert client.delete(f"/custom-fields/{approved_id}").status_code == 204
    assert client.delete(f"/projects/{project_id}").status_code == 204
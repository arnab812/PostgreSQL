# backend/tests/test_app_regressions.py
import models
import schemas


def test_imports_and_taskout_alias():
    assert models.Task.__tablename__ == "tasks"
    assert models.Project.__tablename__ == "projects"
    assert schemas.TaskOut is schemas.TaskResponse


def test_project_and_task_hierarchy_and_guards(client):
    p1 = client.post("/projects", json={"name": "Personal"}).json()
    p2 = client.post("/projects", json={"name": "Work"}).json()
    sub_p = client.post(
        "/projects", json={"name": "Taxes", "parent_id": p1["id"]}
    ).json()
    assert sub_p["parent_id"] == p1["id"]

    t1 = client.post(
        "/tasks", json={"title": "Parent task", "project_id": p1["id"]}
    ).json()
    sub_t = client.post(
        "/tasks",
        json={
            "title": "Child task",
            "project_id": p1["id"],
            "parent_task_id": t1["id"],
        },
    )
    assert sub_t.status_code == 201

    # Cross-project sub-task must be rejected
    bad_sub = client.post(
        "/tasks",
        json={
            "title": "Mismatch",
            "project_id": p2["id"],
            "parent_task_id": t1["id"],
        },
    )
    assert bad_sub.status_code == 400

    # Self-parenting must be rejected
    self_parent = client.patch(
        f"/tasks/{t1['id']}", json={"parent_task_id": t1["id"]}
    )
    assert self_parent.status_code == 400


def test_cascade_delete_project_and_task(client):
    p = client.post("/projects", json={"name": "Temp"}).json()
    t = client.post(
        "/tasks", json={"title": "Root", "project_id": p["id"]}
    ).json()
    client.post(
        "/tasks",
        json={"title": "Leaf", "project_id": p["id"], "parent_task_id": t["id"]},
    )

    del_task = client.delete(f"/tasks/{t['id']}")
    assert del_task.status_code == 204
    assert client.get(f"/projects/{p['id']}/tasks").json() == []

    del_proj = client.delete(f"/projects/{p['id']}")
    assert del_proj.status_code == 204


def test_view_name_validation_and_sql_guardrail(client):
    assert client.get("/views/tasks;drop/data").status_code == 400
    assert client.delete("/views/tasks").status_code == 400

    bad_sql = client.post("/views/sql", json={"sql": "DROP TABLE tasks;"})
    assert bad_sql.status_code == 400
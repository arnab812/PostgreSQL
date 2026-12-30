import models
import schemas


def test_imports_and_unified_models():
    assert models.Space.__tablename__ == "spaces"
    assert models.CustomItemType.__tablename__ == "custom_item_types"
    assert models.WorkItem.__tablename__ == "work_items"
    assert models.Blueprint.__tablename__ == "blueprints"
    assert models.BlueprintNode.__tablename__ == "blueprint_nodes"
    assert models.CustomField.__tablename__ == "custom_fields"
    assert schemas.WorkItemResponse is not None


def test_work_item_hierarchy_and_guards(client):
    s1 = client.post("/spaces", json={"name": "Personal"}).json()
    s2 = client.post("/spaces", json={"name": "Work"}).json()
    assert s1["id"].startswith("SP-")
    assert s2["id"].startswith("SP-")

    # Space -> Project -> Sub-project
    p1 = client.post(
        "/work-items",
        json={"space_id": s1["id"], "name": "Finances", "base_type": "project"},
    ).json()
    assert p1["id"].startswith("PR-")

    sub_p = client.post(
        "/work-items",
        json={
            "space_id": s1["id"],
            "name": "Taxes",
            "base_type": "project",
            "parent_id": p1["id"],
        },
    )
    assert sub_p.status_code == 201
    assert sub_p.json()["parent_id"] == p1["id"]

    # Project -> Task -> Sub-task
    t1 = client.post(
        "/work-items",
        json={
            "space_id": s1["id"],
            "name": "Parent task",
            "base_type": "task",
            "parent_id": p1["id"],
        },
    ).json()
    assert t1["id"].startswith("TK-")

    sub_t = client.post(
        "/work-items",
        json={
            "space_id": s1["id"],
            "name": "Child task",
            "base_type": "task",
            "parent_id": t1["id"],
        },
    )
    assert sub_t.status_code == 201

    # Cross-space parenting must be rejected
    bad_space = client.post(
        "/work-items",
        json={
            "space_id": s2["id"],
            "name": "Mismatch",
            "base_type": "task",
            "parent_id": t1["id"],
        },
    )
    assert bad_space.status_code == 400

    # Invalid containment (task cannot hold a project) must be rejected
    bad_containment = client.post(
        "/work-items",
        json={
            "space_id": s1["id"],
            "name": "Invalid child",
            "base_type": "project",
            "parent_id": t1["id"],
        },
    )
    assert bad_containment.status_code == 400

    # Self-parenting must be rejected
    self_parent = client.patch(
        f"/work-items/{t1['id']}", json={"parent_id": t1["id"]}
    )
    assert self_parent.status_code == 400


def test_cascade_delete_space_and_work_item(client):
    s = client.post("/spaces", json={"name": "Temp Space"}).json()
    p = client.post(
        "/work-items",
        json={"space_id": s["id"], "name": "Temp Project", "base_type": "project"},
    ).json()
    t = client.post(
        "/work-items",
        json={
            "space_id": s["id"],
            "name": "Root",
            "base_type": "task",
            "parent_id": p["id"],
        },
    ).json()
    client.post(
        "/work-items",
        json={
            "space_id": s["id"],
            "name": "Leaf",
            "base_type": "task",
            "parent_id": t["id"],
        },
    )

    del_task = client.delete(f"/work-items/{t['id']}")
    assert del_task.status_code == 204
    assert client.get(f"/work-items?parent_id={p['id']}").json() == []

    del_proj = client.delete(f"/work-items/{p['id']}")
    assert del_proj.status_code == 204

    del_space = client.delete(f"/spaces/{s['id']}")
    assert del_space.status_code == 204


def test_view_name_validation_and_sql_guardrail(client):
    assert client.get("/views/work_items;drop/data").status_code == 400
    assert client.delete("/views/work_items").status_code == 400

    bad_sql = client.post("/views/sql", json={"sql": "DROP TABLE work_items;"})
    assert bad_sql.status_code == 400
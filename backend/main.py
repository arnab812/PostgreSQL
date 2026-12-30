import re
from datetime import timedelta
from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlalchemy.orm import Session, selectinload

import models
import schemas
from database import engine, get_db

models.Base.metadata.create_all(bind=engine)

app = FastAPI(title="NexaOS API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Declarative Wrike-style containment matrix
ALLOWED_CHILDREN = {
    "space": {"folder", "project", "task"},
    "folder": {"folder", "project", "task"},
    "project": {"project", "task"},
    "task": {"task"},
}


# --------------------
# Helpers
# --------------------
def validate_custom_field_value(data_type: str, value):
    if value is None or value == "":
        return None
    if data_type == "text":
        return str(value)
    if data_type in ("number", "currency", "percent"):
        try:
            return float(value)
        except (TypeError, ValueError):
            raise HTTPException(
                status_code=400, detail=f"Expected a numeric value for {data_type}"
            )
    if data_type == "checkbox":
        return bool(value)
    if data_type == "date":
        return str(value)
    return value


def validate_and_merge_custom_fields(
    db: Session, existing: dict | None, incoming: dict
) -> dict:
    if not incoming:
        return dict(existing or {})

    field_ids = list(incoming.keys())
    defs = {
        f.id: f
        for f in db.query(models.CustomField)
        .filter(models.CustomField.id.in_(field_ids))
        .all()
    }
    merged = dict(existing or {})
    for key, raw_val in incoming.items():
        if key not in defs:
            raise HTTPException(
                status_code=404, detail=f"Custom field {key} not found"
            )
        merged[key] = validate_custom_field_value(defs[key].data_type, raw_val)
    return merged


def cf_sql_expr(field: models.CustomField) -> str:
    base = f"(custom_fields->>'{field.id}')"
    if field.data_type in ("number", "currency", "percent"):
        return f"NULLIF({base}, '')::numeric"
    if field.data_type == "checkbox":
        return f"NULLIF({base}, '')::boolean"
    if field.data_type == "date":
        return f"NULLIF({base}, '')::date"
    return base


def _assert_can_contain(parent_base_type: str, child_base_type: str) -> None:
    allowed = ALLOWED_CHILDREN.get(parent_base_type, set())
    if child_base_type not in allowed:
        raise HTTPException(
            status_code=400,
            detail=f"A '{parent_base_type}' cannot contain a '{child_base_type}'.",
        )


def _is_descendant(db: Session, item_id: str, candidate_parent_id: str) -> bool:
    current_id = candidate_parent_id
    visited = set()
    while current_id is not None:
        if current_id == item_id or current_id in visited:
            return True
        visited.add(current_id)
        row = (
            db.query(models.WorkItem.parent_id)
            .filter(models.WorkItem.id == current_id)
            .first()
        )
        current_id = row[0] if row else None
    return False


def _resolve_base_type_and_cit(
    db: Session,
    base_type: str | None,
    cit_id: str | None,
) -> tuple[str, models.CustomItemType | None]:
    if cit_id is not None:
        cit = (
            db.query(models.CustomItemType)
            .filter(models.CustomItemType.id == cit_id)
            .first()
        )
        if not cit:
            raise HTTPException(status_code=404, detail="Custom item type not found")
        if base_type and base_type != cit.base_type:
            raise HTTPException(
                status_code=400,
                detail=f"Custom item type '{cit.name}' has base_type '{cit.base_type}', not '{base_type}'.",
            )
        return cit.base_type, cit
    if not base_type:
        raise HTTPException(
            status_code=400,
            detail="Provide either base_type ('folder'|'project'|'task') or custom_item_type_id.",
        )
    return base_type, None


def _convert_descendants_to_tasks(db: Session, parent_id: str) -> None:
    children = (
        db.query(models.WorkItem)
        .filter(models.WorkItem.parent_id == parent_id)
        .all()
    )
    for child in children:
        if child.base_type != "task":
            child.base_type = "task"
            child.custom_item_type_id = None
        _convert_descendants_to_tasks(db, child.id)


# --------------------
# Workspace Tree
# --------------------
@app.get("/workspace/tree", response_model=list[schemas.SpaceTreeResponse])
def get_workspace_tree(with_archived: bool = False, db: Session = Depends(get_db)):
    space_q = db.query(models.Space)
    if not with_archived:
        space_q = space_q.filter(models.Space.is_archived == False)  # noqa: E712
    spaces = space_q.order_by(models.Space.created_at.asc()).all()

    # Fetch all work items in a single flat query (no eager-load duplication)
    all_items = (
        db.query(models.WorkItem)
        .order_by(
            models.WorkItem.sort_order.asc(),
            models.WorkItem.created_at.asc(),
            models.WorkItem.name.asc(),
        )
        .all()
    )

    items_by_space: dict[str, dict[str, models.WorkItem]] = {}
    for item in all_items:
        items_by_space.setdefault(item.space_id, {})[item.id] = item

    result: list[schemas.SpaceTreeResponse] = []
    for sp in spaces:
        unique_items = list(items_by_space.get(sp.id, {}).values())
        nodes = {
            item.id: schemas.WorkItemTreeResponse.model_validate(item)
            for item in unique_items
        }
        roots: list[schemas.WorkItemTreeResponse] = []
        for item in unique_items:
            node = nodes[item.id]
            if item.parent_id and item.parent_id in nodes:
                nodes[item.parent_id].children.append(node)
            else:
                roots.append(node)

        sp_node = schemas.SpaceTreeResponse.model_validate(sp)
        sp_node.items = roots
        result.append(sp_node)

    return result


# --------------------
# Spaces (SP-)
# --------------------
@app.get("/spaces", response_model=list[schemas.SpaceResponse])
def list_spaces(with_archived: bool = False, db: Session = Depends(get_db)):
    query = db.query(models.Space)
    if not with_archived:
        query = query.filter(models.Space.is_archived == False)  # noqa: E712
    return query.order_by(models.Space.created_at.asc()).all()


@app.get("/spaces/{space_id}", response_model=schemas.SpaceResponse)
def get_space(space_id: str, db: Session = Depends(get_db)):
    space = db.query(models.Space).filter(models.Space.id == space_id).first()
    if not space:
        raise HTTPException(status_code=404, detail="Space not found")
    return space


@app.post("/spaces", response_model=schemas.SpaceResponse, status_code=201)
def create_space(payload: schemas.SpaceCreate, db: Session = Depends(get_db)):
    space = models.Space(
        name=payload.name.strip(),
        description=payload.description,
        access_type=payload.access_type,
        icon=payload.icon,
        color=payload.color,
        is_archived=payload.is_archived,
        meta=payload.meta,
    )
    db.add(space)
    db.commit()
    db.refresh(space)
    return space


@app.patch("/spaces/{space_id}", response_model=schemas.SpaceResponse)
def update_space(
    space_id: str, payload: schemas.SpaceUpdate, db: Session = Depends(get_db)
):
    space = db.query(models.Space).filter(models.Space.id == space_id).first()
    if not space:
        raise HTTPException(status_code=404, detail="Space not found")
    for field, value in payload.model_dump(exclude_unset=True).items():
        if field == "name" and value is not None:
            value = value.strip()
        setattr(space, field, value)
    db.commit()
    db.refresh(space)
    return space


@app.delete("/spaces/{space_id}", status_code=204)
def delete_space(space_id: str, db: Session = Depends(get_db)):
    space = db.query(models.Space).filter(models.Space.id == space_id).first()
    if not space:
        raise HTTPException(status_code=404, detail="Space not found")
    db.delete(space)
    db.commit()


# --------------------
# Custom Item Types (CIT-)
# --------------------
@app.get("/custom-item-types", response_model=list[schemas.CustomItemTypeResponse])
def list_custom_item_types(
    space_id: str | None = None,
    base_type: str | None = None,
    db: Session = Depends(get_db),
):
    query = db.query(models.CustomItemType)
    if space_id is not None:
        query = query.filter(
            (models.CustomItemType.space_id == None)  # noqa: E711
            | (models.CustomItemType.space_id == space_id)
        )
    if base_type is not None:
        query = query.filter(models.CustomItemType.base_type == base_type)
    return query.order_by(models.CustomItemType.created_at.asc()).all()


@app.get(
    "/spaces/{space_id}/custom-item-types",
    response_model=list[schemas.CustomItemTypeResponse],
)
def list_space_custom_item_types(space_id: str, db: Session = Depends(get_db)):
    return list_custom_item_types(space_id=space_id, db=db)


@app.post(
    "/custom-item-types",
    response_model=schemas.CustomItemTypeResponse,
    status_code=201,
)
def create_custom_item_type(
    payload: schemas.CustomItemTypeCreate, db: Session = Depends(get_db)
):
    if payload.space_id is not None:
        space = db.query(models.Space).filter(models.Space.id == payload.space_id).first()
        if not space:
            raise HTTPException(status_code=404, detail="Space not found")
    cit = models.CustomItemType(
        name=payload.name.strip(),
        base_type=payload.base_type,
        space_id=payload.space_id,
        description=payload.description,
        icon=payload.icon,
        color=payload.color,
        default_status=payload.default_status,
        default_fields=payload.default_fields,
        allowed_child_types=payload.allowed_child_types,
    )
    db.add(cit)
    db.commit()
    db.refresh(cit)
    return cit


@app.patch(
    "/custom-item-types/{cit_id}",
    response_model=schemas.CustomItemTypeResponse,
)
def update_custom_item_type(
    cit_id: str,
    payload: schemas.CustomItemTypeUpdate,
    db: Session = Depends(get_db),
):
    cit = (
        db.query(models.CustomItemType)
        .filter(models.CustomItemType.id == cit_id)
        .first()
    )
    if not cit:
        raise HTTPException(status_code=404, detail="Custom item type not found")
    for field, value in payload.model_dump(exclude_unset=True).items():
        if field == "name" and value is not None:
            value = value.strip()
        setattr(cit, field, value)
    db.commit()
    db.refresh(cit)
    return cit


@app.delete("/custom-item-types/{cit_id}", status_code=204)
def delete_custom_item_type(cit_id: str, db: Session = Depends(get_db)):
    cit = (
        db.query(models.CustomItemType)
        .filter(models.CustomItemType.id == cit_id)
        .first()
    )
    if not cit:
        raise HTTPException(status_code=404, detail="Custom item type not found")
    db.delete(cit)
    db.commit()


@app.post(
    "/custom-item-types/{cit_id}/instantiate",
    response_model=schemas.WorkItemResponse,
    status_code=201,
)
def instantiate_custom_item_type(
    cit_id: str,
    payload: schemas.CustomItemTypeInstantiateRequest,
    db: Session = Depends(get_db),
):
    cit = (
        db.query(models.CustomItemType)
        .filter(models.CustomItemType.id == cit_id)
        .first()
    )
    if not cit:
        raise HTTPException(status_code=404, detail="Custom item type not found")

    merged_cf = dict(cit.default_fields or {})
    merged_cf.update(payload.custom_fields or {})

    return create_work_item(
        schemas.WorkItemCreate(
            space_id=payload.space_id,
            parent_id=payload.parent_id,
            name=payload.name,
            base_type=cit.base_type,
            custom_item_type_id=cit.id,
            description=payload.description,
            status=cit.default_status or "Active",
            color=cit.color,
            priority=payload.priority,
            due_date=payload.due_date,
            start_date=payload.start_date,
            end_date=payload.end_date,
            custom_fields=merged_cf,
            meta=payload.meta,
        ),
        db=db,
    )


# --------------------
# Work Items (FL- / PR- / TK-)
# --------------------
@app.get("/work-items", response_model=list[schemas.WorkItemResponse])
def list_work_items(
    space_id: str | None = None,
    parent_id: str | None = None,
    base_type: str | None = None,
    custom_item_type_id: str | None = None,
    db: Session = Depends(get_db),
):
    query = db.query(models.WorkItem)
    if space_id is not None:
        query = query.filter(models.WorkItem.space_id == space_id)
    if parent_id is not None:
        query = query.filter(models.WorkItem.parent_id == parent_id)
    if base_type is not None:
        query = query.filter(models.WorkItem.base_type == base_type)
    if custom_item_type_id is not None:
        query = query.filter(models.WorkItem.custom_item_type_id == custom_item_type_id)
    return query.order_by(
        models.WorkItem.sort_order.asc(), models.WorkItem.created_at.asc()
    ).all()


@app.get("/work-items/{item_id}", response_model=schemas.WorkItemResponse)
def get_work_item(item_id: str, db: Session = Depends(get_db)):
    item = db.query(models.WorkItem).filter(models.WorkItem.id == item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Work item not found")
    return item


@app.post("/work-items", response_model=schemas.WorkItemResponse, status_code=201)
def create_work_item(payload: schemas.WorkItemCreate, db: Session = Depends(get_db)):
    resolved_base_type, cit = _resolve_base_type_and_cit(
        db, payload.base_type, payload.custom_item_type_id
    )

    space = db.query(models.Space).filter(models.Space.id == payload.space_id).first()
    if not space:
        raise HTTPException(status_code=404, detail="Space not found")

    if payload.parent_id is not None:
        parent = (
            db.query(models.WorkItem)
            .filter(models.WorkItem.id == payload.parent_id)
            .first()
        )
        if not parent:
            raise HTTPException(status_code=404, detail="Parent work item not found")
        if parent.space_id != payload.space_id:
            raise HTTPException(
                status_code=400, detail="Parent item belongs to a different space"
            )
        _assert_can_contain(parent.base_type, resolved_base_type)
    else:
        _assert_can_contain("space", resolved_base_type)

    validated_cf = validate_and_merge_custom_fields(db, {}, payload.custom_fields)
    prefix = models.PREFIX_BY_BASE_TYPE[resolved_base_type]

    item = models.WorkItem(
        id=models.generate_id(prefix),
        space_id=payload.space_id,
        parent_id=payload.parent_id,
        base_type=resolved_base_type,
        custom_item_type_id=cit.id if cit else None,
        blueprint_id=payload.blueprint_id,
        name=payload.name.strip(),
        description=payload.description,
        status=payload.status,
        color=payload.color or (cit.color if cit else None),
        sort_order=payload.sort_order,
        completed=payload.completed,
        priority=payload.priority,
        due_date=payload.due_date,
        start_date=payload.start_date,
        end_date=payload.end_date,
        custom_fields=validated_cf,
        meta=payload.meta,
    )
    db.add(item)
    db.commit()
    db.refresh(item)
    return item


@app.patch("/work-items/{item_id}", response_model=schemas.WorkItemResponse)
def update_work_item(
    item_id: str, payload: schemas.WorkItemUpdate, db: Session = Depends(get_db)
):
    item = db.query(models.WorkItem).filter(models.WorkItem.id == item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Work item not found")

    updates = payload.model_dump(exclude_unset=True)
    target_space_id = updates.get("space_id", item.space_id)

    if "space_id" in updates:
        space = db.query(models.Space).filter(models.Space.id == target_space_id).first()
        if not space:
            raise HTTPException(status_code=404, detail="Target space not found")

    if "parent_id" in updates:
        new_parent_id = updates["parent_id"]
        if new_parent_id is not None:
            if new_parent_id == item_id:
                raise HTTPException(
                    status_code=400, detail="Work item cannot be its own parent"
                )
            if _is_descendant(db, item_id, new_parent_id):
                raise HTTPException(
                    status_code=400,
                    detail="Cannot move work item into its own descendant",
                )
            parent = (
                db.query(models.WorkItem)
                .filter(models.WorkItem.id == new_parent_id)
                .first()
            )
            if not parent:
                raise HTTPException(status_code=404, detail="Target parent not found")
            if parent.space_id != target_space_id:
                raise HTTPException(
                    status_code=400, detail="Target parent belongs to a different space"
                )
            _assert_can_contain(parent.base_type, item.base_type)

    if "custom_fields" in updates and updates["custom_fields"] is not None:
        incoming = updates.pop("custom_fields")
        item.custom_fields = validate_and_merge_custom_fields(
            db, item.custom_fields, incoming
        )

    for field, value in updates.items():
        if field == "name" and value is not None:
            value = value.strip()
        setattr(item, field, value)

    db.commit()
    db.refresh(item)
    return item


@app.post("/work-items/{item_id}/convert", response_model=schemas.WorkItemResponse)
def convert_work_item(
    item_id: str,
    payload: schemas.WorkItemConvertRequest,
    db: Session = Depends(get_db),
):
    item = db.query(models.WorkItem).filter(models.WorkItem.id == item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Work item not found")

    target_base_type, cit = _resolve_base_type_and_cit(
        db, payload.target_base_type, payload.target_custom_item_type_id
    )

    # 1. Parent compatibility check
    if item.parent_id is not None:
        parent = (
            db.query(models.WorkItem)
            .filter(models.WorkItem.id == item.parent_id)
            .first()
        )
        if parent and target_base_type not in ALLOWED_CHILDREN.get(parent.base_type, set()):
            if payload.auto_reparent:
                item.parent_id = None  # lift to Space root
            else:
                raise HTTPException(
                    status_code=400,
                    detail=(
                        f"Cannot convert to '{target_base_type}' under parent '{parent.base_type}' ({parent.id}). "
                        "Pass auto_reparent=true to lift it to the Space root."
                    ),
                )

    # 2. Children compatibility check
    children = (
        db.query(models.WorkItem).filter(models.WorkItem.parent_id == item.id).all()
    )
    allowed_for_target = ALLOWED_CHILDREN.get(target_base_type, set())
    incompatible = [c for c in children if c.base_type not in allowed_for_target]

    if incompatible:
        if payload.child_strategy == "reject":
            bad_ids = [f"{c.id} ({c.base_type})" for c in incompatible]
            raise HTTPException(
                status_code=400,
                detail=(
                    f"Cannot convert to '{target_base_type}' because children are incompatible: "
                    f"{', '.join(bad_ids)}. Use child_strategy='lift' or 'convert_to_tasks'."
                ),
            )
        if payload.child_strategy == "lift":
            for c in incompatible:
                c.parent_id = item.parent_id
        elif payload.child_strategy == "convert_to_tasks":
            _convert_descendants_to_tasks(db, item.id)

    item.base_type = target_base_type
    item.custom_item_type_id = cit.id if cit else None
    db.commit()
    db.refresh(item)
    return item


@app.delete("/work-items/{item_id}", status_code=204)
def delete_work_item(item_id: str, db: Session = Depends(get_db)):
    item = db.query(models.WorkItem).filter(models.WorkItem.id == item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Work item not found")
    db.delete(item)
    db.commit()


# --------------------
# Blueprints (BP- / BPN-)
# --------------------
@app.get("/blueprints", response_model=list[schemas.BlueprintResponse])
def list_blueprints(space_id: str | None = None, db: Session = Depends(get_db)):
    query = db.query(models.Blueprint).options(selectinload(models.Blueprint.nodes))
    if space_id is not None:
        query = query.filter(
            (models.Blueprint.space_id == None)  # noqa: E711
            | (models.Blueprint.space_id == space_id)
        )
    return query.order_by(models.Blueprint.created_at.asc()).all()


@app.post("/blueprints", response_model=schemas.BlueprintResponse, status_code=201)
def create_blueprint(payload: schemas.BlueprintCreate, db: Session = Depends(get_db)):
    if payload.space_id is not None:
        space = db.query(models.Space).filter(models.Space.id == payload.space_id).first()
        if not space:
            raise HTTPException(status_code=404, detail="Space not found")
    bp = models.Blueprint(
        name=payload.name.strip(),
        space_id=payload.space_id,
        description=payload.description,
        meta=payload.meta,
    )
    db.add(bp)
    db.commit()
    db.refresh(bp)
    return bp


@app.post(
    "/blueprints/{bp_id}/nodes",
    response_model=schemas.BlueprintNodeResponse,
    status_code=201,
)
def add_blueprint_node(
    bp_id: str, payload: schemas.BlueprintNodeCreate, db: Session = Depends(get_db)
):
    bp = db.query(models.Blueprint).filter(models.Blueprint.id == bp_id).first()
    if not bp:
        raise HTTPException(status_code=404, detail="Blueprint not found")

    resolved_base_type, cit = _resolve_base_type_and_cit(
        db, payload.base_type, payload.custom_item_type_id
    )

    if payload.parent_node_id is not None:
        parent_node = (
            db.query(models.BlueprintNode)
            .filter(
                models.BlueprintNode.id == payload.parent_node_id,
                models.BlueprintNode.blueprint_id == bp_id,
            )
            .first()
        )
        if not parent_node:
            raise HTTPException(status_code=404, detail="Parent blueprint node not found")
        _assert_can_contain(parent_node.base_type, resolved_base_type)

    node = models.BlueprintNode(
        blueprint_id=bp_id,
        parent_node_id=payload.parent_node_id,
        base_type=resolved_base_type,
        custom_item_type_id=cit.id if cit else None,
        name=payload.name.strip(),
        description=payload.description,
        priority=payload.priority,
        start_offset_days=payload.start_offset_days,
        due_offset_days=payload.due_offset_days,
        sort_order=payload.sort_order,
        custom_fields=payload.custom_fields,
        meta=payload.meta,
    )
    db.add(node)
    db.commit()
    db.refresh(node)
    return node


@app.post(
    "/work-items/{item_id}/save-as-blueprint",
    response_model=schemas.BlueprintResponse,
    status_code=201,
)
def save_as_blueprint(
    item_id: str,
    payload: schemas.SaveAsBlueprintRequest,
    db: Session = Depends(get_db),
):
    root_item = db.query(models.WorkItem).filter(models.WorkItem.id == item_id).first()
    if not root_item:
        raise HTTPException(status_code=404, detail="Work item not found")

    bp = models.Blueprint(
        name=payload.name.strip(),
        space_id=payload.space_id,
        description=payload.description,
    )
    db.add(bp)
    db.flush()

    def clone_to_node(wi: models.WorkItem, parent_node_id: str | None) -> None:
        node = models.BlueprintNode(
            blueprint_id=bp.id,
            parent_node_id=parent_node_id,
            base_type=wi.base_type,
            custom_item_type_id=wi.custom_item_type_id,
            name=wi.name,
            description=wi.description,
            priority=wi.priority,
            sort_order=wi.sort_order,
            custom_fields=dict(wi.custom_fields or {}),
            meta=list(wi.meta or []),
        )
        db.add(node)
        db.flush()
        children = (
            db.query(models.WorkItem)
            .filter(models.WorkItem.parent_id == wi.id)
            .order_by(models.WorkItem.sort_order.asc(), models.WorkItem.created_at.asc())
            .all()
        )
        for child in children:
            clone_to_node(child, node.id)

    clone_to_node(root_item, None)
    db.commit()
    return (
        db.query(models.Blueprint)
        .options(selectinload(models.Blueprint.nodes))
        .filter(models.Blueprint.id == bp.id)
        .first()
    )


@app.post(
    "/blueprints/{bp_id}/launch",
    response_model=list[schemas.WorkItemResponse],
    status_code=201,
)
def launch_blueprint(
    bp_id: str,
    payload: schemas.BlueprintLaunchRequest,
    db: Session = Depends(get_db),
):
    bp = (
        db.query(models.Blueprint)
        .options(selectinload(models.Blueprint.nodes))
        .filter(models.Blueprint.id == bp_id)
        .first()
    )
    if not bp:
        raise HTTPException(status_code=404, detail="Blueprint not found")

    space = (
        db.query(models.Space).filter(models.Space.id == payload.target_space_id).first()
    )
    if not space:
        raise HTTPException(status_code=404, detail="Target space not found")

    target_parent = None
    if payload.target_parent_id is not None:
        target_parent = (
            db.query(models.WorkItem)
            .filter(models.WorkItem.id == payload.target_parent_id)
            .first()
        )
        if not target_parent:
            raise HTTPException(status_code=404, detail="Target parent not found")
        if target_parent.space_id != payload.target_space_id:
            raise HTTPException(
                status_code=400, detail="Target parent belongs to a different space"
            )

    nodes_by_parent: dict[str | None, list[models.BlueprintNode]] = {}
    for n in sorted(bp.nodes, key=lambda x: (x.sort_order, x.name)):
        nodes_by_parent.setdefault(n.parent_node_id, []).append(n)

    created_items: list[models.WorkItem] = []

    def spawn(node: models.BlueprintNode, parent_id: str | None) -> None:
        parent_base = (
            target_parent.base_type
            if (parent_id == payload.target_parent_id and target_parent is not None)
            else "space"
        )
        if parent_id == payload.target_parent_id:
            _assert_can_contain(parent_base, node.base_type)

        prefix = models.PREFIX_BY_BASE_TYPE[node.base_type]
        title = f"{payload.title_prefix}{node.name}" if payload.title_prefix else node.name

        due_dt = (
            payload.reschedule_date + timedelta(days=node.due_offset_days)
            if payload.reschedule_date and node.due_offset_days is not None
            else None
        )
        start_dt = (
            payload.reschedule_date + timedelta(days=node.start_offset_days)
            if payload.reschedule_date and node.start_offset_days is not None
            else None
        )

        wi = models.WorkItem(
            id=models.generate_id(prefix),
            space_id=payload.target_space_id,
            parent_id=parent_id,
            base_type=node.base_type,
            custom_item_type_id=node.custom_item_type_id,
            blueprint_id=bp.id,
            name=title,
            description=node.description,
            priority=node.priority,
            sort_order=node.sort_order,
            start_date=start_dt,
            due_date=due_dt,
            custom_fields=dict(node.custom_fields or {}),
            meta=list(node.meta or []),
        )
        db.add(wi)
        db.flush()
        created_items.append(wi)

        for child_node in nodes_by_parent.get(node.id, []):
            spawn(child_node, wi.id)

    for root_node in nodes_by_parent.get(None, []):
        spawn(root_node, payload.target_parent_id)

    db.commit()
    for wi in created_items:
        db.refresh(wi)
    return created_items


@app.delete("/blueprints/{bp_id}", status_code=204)
def delete_blueprint(bp_id: str, db: Session = Depends(get_db)):
    bp = db.query(models.Blueprint).filter(models.Blueprint.id == bp_id).first()
    if not bp:
        raise HTTPException(status_code=404, detail="Blueprint not found")
    db.delete(bp)
    db.commit()


# --------------------
# Backward-compatible thin wrappers (/folders, /projects, /tasks)
# --------------------
@app.get("/folders", response_model=list[schemas.WorkItemResponse])
def list_folders(space_id: str | None = None, db: Session = Depends(get_db)):
    return list_work_items(space_id=space_id, base_type="folder", db=db)


@app.get("/projects", response_model=list[schemas.WorkItemResponse])
def list_projects(space_id: str | None = None, db: Session = Depends(get_db)):
    return list_work_items(space_id=space_id, base_type="project", db=db)


@app.get("/tasks", response_model=list[schemas.WorkItemResponse])
def list_tasks(
    space_id: str | None = None,
    parent_id: str | None = None,
    db: Session = Depends(get_db),
):
    return list_work_items(space_id=space_id, parent_id=parent_id, base_type="task", db=db)


@app.get("/spaces/{space_id}/tasks", response_model=list[schemas.WorkItemResponse])
def get_space_tasks(space_id: str, db: Session = Depends(get_db)):
    return list_work_items(space_id=space_id, base_type="task", db=db)


# --------------------
# Custom Fields (CF-)
# --------------------
@app.get("/custom-fields", response_model=list[schemas.CustomFieldResponse])
def list_custom_fields(
    work_item_id: str | None = None, db: Session = Depends(get_db)
):
    query = db.query(models.CustomField)
    if work_item_id is not None:
        query = query.filter(
            (models.CustomField.work_item_id == None)  # noqa: E711
            | (models.CustomField.work_item_id == work_item_id)
        )
    return query.order_by(models.CustomField.created_at.asc()).all()


@app.post(
    "/custom-fields", response_model=schemas.CustomFieldResponse, status_code=201
)
def create_custom_field(
    payload: schemas.CustomFieldCreate, db: Session = Depends(get_db)
):
    if payload.work_item_id is not None:
        wi = (
            db.query(models.WorkItem)
            .filter(models.WorkItem.id == payload.work_item_id)
            .first()
        )
        if not wi:
            raise HTTPException(status_code=404, detail="Work item not found")

    field = models.CustomField(
        id=models.generate_custom_field_id(),
        name=payload.name.strip(),
        data_type=payload.data_type,
        work_item_id=payload.work_item_id,
        config=payload.config,
    )
    db.add(field)
    db.commit()
    db.refresh(field)
    return field


@app.patch("/custom-fields/{field_id}", response_model=schemas.CustomFieldResponse)
def update_custom_field(
    field_id: str,
    payload: schemas.CustomFieldUpdate,
    db: Session = Depends(get_db),
):
    field = (
        db.query(models.CustomField)
        .filter(models.CustomField.id == field_id)
        .first()
    )
    if not field:
        raise HTTPException(status_code=404, detail="Custom field not found")

    updates = payload.model_dump(exclude_unset=True)
    if "name" in updates and updates["name"] is not None:
        cleaned = updates["name"].strip()
        if not cleaned:
            raise HTTPException(status_code=400, detail="Field name cannot be empty")
        field.name = cleaned
    if "work_item_id" in updates:
        wi_id = updates["work_item_id"]
        if wi_id is not None:
            wi = db.query(models.WorkItem).filter(models.WorkItem.id == wi_id).first()
            if not wi:
                raise HTTPException(status_code=404, detail="Work item not found")
        field.work_item_id = wi_id
    if "config" in updates and updates["config"] is not None:
        field.config = updates["config"]

    db.commit()
    db.refresh(field)
    return field


@app.delete("/custom-fields/{field_id}", status_code=204)
def delete_custom_field(field_id: str, db: Session = Depends(get_db)):
    field = (
        db.query(models.CustomField)
        .filter(models.CustomField.id == field_id)
        .first()
    )
    if not field:
        raise HTTPException(status_code=404, detail="Custom field not found")
    db.delete(field)
    db.commit()


# --------------------
# Views
# --------------------
@app.get("/views")
def list_views(db: Session = Depends(get_db)):
    rows = db.execute(
        text(
            """
            SELECT table_name
            FROM information_schema.views
            WHERE table_schema = 'public'
            ORDER BY table_name;
            """
        )
    ).fetchall()
    return [{"name": r[0]} for r in rows]


@app.get("/views/{view_name}/data")
def get_view_data(view_name: str, db: Session = Depends(get_db)):
    if not re.match(r"^[a-zA-Z_][a-zA-Z0-9_]*$", view_name):
        raise HTTPException(status_code=400, detail="Invalid view name")

    exists = db.execute(
        text(
            """
            SELECT 1 FROM information_schema.tables
            WHERE table_schema = 'public' AND table_name = :name
            """
        ),
        {"name": view_name},
    ).fetchone()
    if not exists:
        raise HTTPException(status_code=404, detail="View or table not found")

    result = db.execute(text(f'SELECT * FROM public."{view_name}"'))
    columns = list(result.keys())
    rows = [dict(zip(columns, row)) for row in result.fetchall()]
    return {"columns": columns, "rows": rows}


@app.post("/views/builder", status_code=201)
def create_view_builder(
    payload: schemas.ViewBuilderCreate, db: Session = Depends(get_db)
):
    if not re.match(r"^[a-zA-Z_][a-zA-Z0-9_]*$", payload.name):
        raise HTTPException(
            status_code=400, detail="View name must be alphanumeric/underscores"
        )
    if not payload.columns:
        raise HTTPException(status_code=400, detail="Select at least one column")

    cf_defs = {f.id: f for f in db.query(models.CustomField).all()}

    select_parts = []
    for col in payload.columns:
        if col in schemas.ALLOWED_COLUMNS:
            select_parts.append(f'"{col}"')
        elif col in cf_defs:
            f = cf_defs[col]
            safe_alias = f.name.replace('"', '""')
            select_parts.append(f'{cf_sql_expr(f)} AS "{safe_alias}"')
        else:
            raise HTTPException(status_code=400, detail=f"Invalid column: {col}")

    sql = f'CREATE VIEW public."{payload.name}" AS SELECT {", ".join(select_parts)} FROM public.work_items'

    where_clauses = []
    for flt in payload.filters:
        if flt.column in schemas.ALLOWED_COLUMNS:
            col_expr = f'"{flt.column}"'
            is_bool = flt.column == "completed"
            is_num = False
        elif flt.column in cf_defs:
            f = cf_defs[flt.column]
            col_expr = cf_sql_expr(f)
            is_bool = f.data_type == "checkbox"
            is_num = f.data_type in ("number", "currency", "percent")
        else:
            raise HTTPException(
                status_code=400, detail=f"Invalid filter column: {flt.column}"
            )

        if flt.value_type == "column":
            rhs_col = str(flt.value)
            if rhs_col in schemas.ALLOWED_COLUMNS:
                rhs_expr = f'"{rhs_col}"'
            elif rhs_col in cf_defs:
                rhs_expr = cf_sql_expr(cf_defs[rhs_col])
            else:
                raise HTTPException(
                    status_code=400,
                    detail=f"Invalid comparison column: {rhs_col}",
                )
            where_clauses.append(f"{col_expr} {flt.operator} {rhs_expr}")
            continue

        if is_bool:
            val = "true" if str(flt.value).lower() == "true" else "false"
            where_clauses.append(f"{col_expr} {flt.operator} {val}")
        elif is_num:
            try:
                num_val = float(flt.value)
            except (TypeError, ValueError):
                raise HTTPException(
                    status_code=400,
                    detail=f"Numeric filter required for column '{flt.column}'",
                )
            where_clauses.append(f"{col_expr} {flt.operator} {num_val}")
        else:
            safe_val = str(flt.value).replace("'", "''")
            if flt.operator == "ILIKE":
                safe_val = f"%{safe_val}%"
            where_clauses.append(f"{col_expr} {flt.operator} '{safe_val}'")

    if where_clauses:
        sql += " WHERE " + " AND ".join(where_clauses)

    if payload.order_by:
        if payload.order_by in schemas.ALLOWED_COLUMNS:
            sql += f' ORDER BY "{payload.order_by}" {payload.order_dir}'
        elif payload.order_by in cf_defs:
            sql += (
                f" ORDER BY {cf_sql_expr(cf_defs[payload.order_by])} "
                f"{payload.order_dir}"
            )

    try:
        db.execute(text(sql))
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=400, detail=str(e))

    return {"message": f"View '{payload.name}' created", "sql": sql}


@app.post("/views/sql", status_code=201)
def create_view_sql(payload: schemas.ViewSQLCreate, db: Session = Depends(get_db)):
    raw = payload.sql.strip().rstrip(";")
    if not re.match(r"^CREATE\s+(OR\s+REPLACE\s+)?VIEW\s+", raw, re.IGNORECASE):
        raise HTTPException(
            status_code=400,
            detail="Only 'CREATE [OR REPLACE] VIEW ...' statements are allowed here.",
        )
    try:
        db.execute(text(raw))
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=400, detail=str(e))
    return {"message": "View created successfully", "sql": raw}


@app.delete("/views/{view_name}", status_code=204)
def delete_view(view_name: str, db: Session = Depends(get_db)):
    if view_name == "work_items" or not re.match(r"^[a-zA-Z_][a-zA-Z0-9_]*$", view_name):
        raise HTTPException(status_code=400, detail="Cannot drop this object")
    db.execute(text(f'DROP VIEW IF EXISTS public."{view_name}"'))
    db.commit()
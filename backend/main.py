import re
from fastapi import FastAPI, Depends, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlalchemy.orm import Session

import models
import schemas
from database import engine, get_db

models.Base.metadata.create_all(bind=engine)

app = FastAPI(title="Task CRUD API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# --------------------
# Custom field helpers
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
        return str(value)  # ISO YYYY-MM-DD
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
    """Return a safe PostgreSQL JSONB extraction expression typed by data_type."""
    base = f"(custom_fields->>'{field.id}')"
    if field.data_type in ("number", "currency", "percent"):
        return f"NULLIF({base}, '')::numeric"
    if field.data_type == "checkbox":
        return f"NULLIF({base}, '')::boolean"
    if field.data_type == "date":
        return f"NULLIF({base}, '')::date"
    return base


# --------------------
# Custom Fields
# --------------------
@app.get("/custom-fields", response_model=list[schemas.CustomFieldResponse])
def list_custom_fields(project_id: int | None = None, db: Session = Depends(get_db)):
    query = db.query(models.CustomField)
    if project_id is not None:
        query = query.filter(
            (models.CustomField.project_id == None)
            | (models.CustomField.project_id == project_id)
        )
    return query.order_by(models.CustomField.created_at.asc()).all()


@app.post(
    "/custom-fields", response_model=schemas.CustomFieldResponse, status_code=201
)
def create_custom_field(
    payload: schemas.CustomFieldCreate, db: Session = Depends(get_db)
):
    if payload.project_id is not None:
        project = (
            db.query(models.Project)
            .filter(models.Project.id == payload.project_id)
            .first()
        )
        if not project:
            raise HTTPException(status_code=404, detail="Project not found")

    field = models.CustomField(
        id=models.generate_custom_field_id(),
        name=payload.name.strip(),
        data_type=payload.data_type,
        project_id=payload.project_id,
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

    if "project_id" in updates:
        proj_id = updates["project_id"]
        if proj_id is not None:
            project = (
                db.query(models.Project)
                .filter(models.Project.id == proj_id)
                .first()
            )
            if not project:
                raise HTTPException(status_code=404, detail="Project not found")
        field.project_id = proj_id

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
# Projects (with sub-projects)
# --------------------
@app.get("/projects", response_model=list[schemas.ProjectResponse])
def list_projects(db: Session = Depends(get_db)):
    return db.query(models.Project).order_by(models.Project.id.asc()).all()


@app.post("/projects", response_model=schemas.ProjectResponse, status_code=201)
def create_project(payload: schemas.ProjectCreate, db: Session = Depends(get_db)):
    if payload.parent_id is not None:
        parent = (
            db.query(models.Project)
            .filter(models.Project.id == payload.parent_id)
            .first()
        )
        if not parent:
            raise HTTPException(status_code=404, detail="Parent project not found")

    validated_cf = validate_and_merge_custom_fields(db, {}, payload.custom_fields)
    project = models.Project(
        name=payload.name.strip(),
        parent_id=payload.parent_id,
        custom_fields=validated_cf,
    )
    db.add(project)
    db.commit()
    db.refresh(project)
    return project


@app.patch("/projects/{project_id}", response_model=schemas.ProjectResponse)
def update_project(
    project_id: int, payload: schemas.ProjectUpdate, db: Session = Depends(get_db)
):
    project = (
        db.query(models.Project).filter(models.Project.id == project_id).first()
    )
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    updates = payload.model_dump(exclude_unset=True)

    if "parent_id" in updates and updates["parent_id"] == project_id:
        raise HTTPException(
            status_code=400, detail="Project cannot be its own parent"
        )

    if "custom_fields" in updates and updates["custom_fields"] is not None:
        incoming = updates.pop("custom_fields")
        project.custom_fields = validate_and_merge_custom_fields(
            db, project.custom_fields, incoming
        )

    for field, value in updates.items():
        setattr(project, field, value)

    db.commit()
    db.refresh(project)
    return project


@app.get("/projects/{project_id}/tasks", response_model=list[schemas.TaskResponse])
def get_project_tasks(project_id: int, db: Session = Depends(get_db)):
    project = (
        db.query(models.Project).filter(models.Project.id == project_id).first()
    )
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    return (
        db.query(models.Task)
        .filter(models.Task.project_id == project_id)
        .order_by(models.Task.id.asc())
        .all()
    )


@app.delete("/projects/{project_id}", status_code=204)
def delete_project(project_id: int, db: Session = Depends(get_db)):
    project = (
        db.query(models.Project).filter(models.Project.id == project_id).first()
    )
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    db.delete(project)  # Cascades to sub-projects and tasks
    db.commit()


# --------------------
# Tasks (with sub-tasks)
# --------------------
@app.get("/tasks", response_model=list[schemas.TaskResponse])
def get_tasks(project_id: int | None = None, db: Session = Depends(get_db)):
    query = db.query(models.Task)
    if project_id is not None:
        query = query.filter(models.Task.project_id == project_id)
    return query.order_by(models.Task.id.asc()).all()


@app.post("/tasks", response_model=schemas.TaskResponse, status_code=201)
def create_task(task: schemas.TaskCreate, db: Session = Depends(get_db)):
    project = (
        db.query(models.Project).filter(models.Project.id == task.project_id).first()
    )
    if not project:
        raise HTTPException(status_code=404, detail="Parent project not found")

    if task.parent_task_id is not None:
        parent_task = (
            db.query(models.Task)
            .filter(models.Task.id == task.parent_task_id)
            .first()
        )
        if not parent_task:
            raise HTTPException(status_code=404, detail="Parent task not found")
        if parent_task.project_id != task.project_id:
            raise HTTPException(
                status_code=400, detail="Sub-task must belong to the same project"
            )

    validated_cf = validate_and_merge_custom_fields(db, {}, task.custom_fields)
    db_task = models.Task(
        title=task.title,
        completed=task.completed,
        priority=task.priority,
        project_id=task.project_id,
        parent_task_id=task.parent_task_id,
        custom_fields=validated_cf,
    )
    db.add(db_task)
    db.commit()
    db.refresh(db_task)
    return db_task


@app.patch("/tasks/{task_id}", response_model=schemas.TaskResponse)
def update_task(
    task_id: int, payload: schemas.TaskUpdate, db: Session = Depends(get_db)
):
    task = db.query(models.Task).filter(models.Task.id == task_id).first()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")

    updates = payload.model_dump(exclude_unset=True)

    if "project_id" in updates:
        project = (
            db.query(models.Project)
            .filter(models.Project.id == updates["project_id"])
            .first()
        )
        if not project:
            raise HTTPException(status_code=404, detail="Target project not found")

    if "parent_task_id" in updates and updates["parent_task_id"] is not None:
        if updates["parent_task_id"] == task_id:
            raise HTTPException(
                status_code=400, detail="Task cannot be its own parent"
            )
        parent_task = (
            db.query(models.Task)
            .filter(models.Task.id == updates["parent_task_id"])
            .first()
        )
        if not parent_task:
            raise HTTPException(status_code=404, detail="Parent task not found")

    if "custom_fields" in updates and updates["custom_fields"] is not None:
        incoming = updates.pop("custom_fields")
        task.custom_fields = validate_and_merge_custom_fields(
            db, task.custom_fields, incoming
        )

    for field, value in updates.items():
        setattr(task, field, value)

    db.commit()
    db.refresh(task)
    return task


@app.delete("/tasks/{task_id}", status_code=204)
def delete_task(task_id: int, db: Session = Depends(get_db)):
    db_task = db.query(models.Task).filter(models.Task.id == task_id).first()
    if not db_task:
        raise HTTPException(status_code=404, detail="Task not found")
    db.delete(db_task)  # Cascades to sub-tasks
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

    sql = f'CREATE VIEW public."{payload.name}" AS SELECT {", ".join(select_parts)} FROM public.tasks'

    where_clauses = []
    for flt in payload.filters:
        if flt.column in schemas.ALLOWED_COLUMNS:
            col_expr = f'"{flt.column}"'
            is_bool = flt.column == "completed"
            is_num = flt.column in {"id", "project_id", "parent_task_id"}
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
    if view_name == "tasks" or not re.match(r"^[a-zA-Z_][a-zA-Z0-9_]*$", view_name):
        raise HTTPException(status_code=400, detail="Cannot drop this object")
    db.execute(text(f'DROP VIEW IF EXISTS public."{view_name}"'))
    db.commit()
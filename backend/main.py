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

    project = models.Project(name=payload.name.strip(), parent_id=payload.parent_id)
    db.add(project)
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

    db_task = models.Task(
        title=task.title,
        completed=task.completed,
        priority=task.priority,
        project_id=task.project_id,
        parent_task_id=task.parent_task_id,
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

    if not payload.columns or not set(payload.columns).issubset(schemas.ALLOWED_COLUMNS):
        raise HTTPException(status_code=400, detail="Invalid columns selected")

    cols_sql = ", ".join(f'"{c}"' for c in payload.columns)
    sql = f'CREATE VIEW public."{payload.name}" AS SELECT {cols_sql} FROM public.tasks'

    where_clauses = []
    for f in payload.filters:
        if f.column not in schemas.ALLOWED_COLUMNS:
            raise HTTPException(
                status_code=400, detail=f"Invalid filter column: {f.column}"
            )
        if f.column == "completed":
            val = "true" if str(f.value).lower() == "true" else "false"
            where_clauses.append(f'"{f.column}" {f.operator} {val}')
        elif f.column in {"id", "project_id", "parent_task_id"}:
            where_clauses.append(f'"{f.column}" {f.operator} {int(f.value)}')
        else:
            safe_val = str(f.value).replace("'", "''")
            if f.operator == "ILIKE":
                safe_val = f"%{safe_val}%"
            where_clauses.append(f'"{f.column}" {f.operator} \'{safe_val}\'')

    if where_clauses:
        sql += " WHERE " + " AND ".join(where_clauses)

    if payload.order_by and payload.order_by in schemas.ALLOWED_COLUMNS:
        sql += f' ORDER BY "{payload.order_by}" {payload.order_dir}'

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
import re
from fastapi import FastAPI, Depends, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlalchemy.orm import Session

import models
import schemas
from database import engine, get_db

# Auto-create tables on startup (fine for learning/prototyping)
models.Base.metadata.create_all(bind=engine)

app = FastAPI(title="Task CRUD API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/tasks", response_model=list[schemas.TaskResponse])
def get_tasks(db: Session = Depends(get_db)):
    return db.query(models.Task).order_by(models.Task.id.desc()).all()


@app.post("/tasks", response_model=schemas.TaskResponse, status_code=201)
def create_task(task: schemas.TaskCreate, db: Session = Depends(get_db)):
    db_task = models.Task(title=task.title)
    db.add(db_task)
    db.commit()
    db.refresh(db_task)
    return db_task


@app.patch("/tasks/{task_id}", response_model=schemas.TaskResponse)
def update_task(task_id: int, updates: schemas.TaskUpdate, db: Session = Depends(get_db)):
    db_task = db.query(models.Task).filter(models.Task.id == task_id).first()
    if not db_task:
        raise HTTPException(status_code=404, detail="Task not found")
    if updates.title is not None:
        db_task.title = updates.title
    if updates.completed is not None:
        db_task.completed = updates.completed
    db.commit()
    db.refresh(db_task)
    return db_task


@app.delete("/tasks/{task_id}", status_code=204)
def delete_task(task_id: int, db: Session = Depends(get_db)):
    db_task = db.query(models.Task).filter(models.Task.id == task_id).first()
    if not db_task:
        raise HTTPException(status_code=404, detail="Task not found")
    db.delete(db_task)
    db.commit()


# 1. List all views in the public schema
@app.get("/views")
def list_views(db: Session = Depends(get_db)):
    rows = db.execute(text("""
        SELECT table_name
        FROM information_schema.views
        WHERE table_schema = 'public'
        ORDER BY table_name;
    """)).fetchall()
    return [{"name": r[0]} for r in rows]


# 2. Fetch data from a specific view (or the base 'tasks' table)
@app.get("/views/{view_name}/data")
def get_view_data(view_name: str, db: Session = Depends(get_db)):
    if not re.match(r"^[a-zA-Z_][a-zA-Z0-9_]*$", view_name):
        raise HTTPException(status_code=400, detail="Invalid view name")

    # Verify it exists in public schema
    exists = db.execute(text("""
        SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = :name
    """), {"name": view_name}).fetchone()
    if not exists:
        raise HTTPException(status_code=404, detail="View or table not found")

    result = db.execute(text(f'SELECT * FROM public."{view_name}"'))
    columns = list(result.keys())
    rows = [dict(zip(columns, row)) for row in result.fetchall()]
    return {"columns": columns, "rows": rows}


# 3. Create a view via UI Builder (Columns + Filters + Sort)
@app.post("/views/builder", status_code=201)
def create_view_builder(payload: schemas.ViewBuilderCreate, db: Session = Depends(get_db)):
    if not re.match(r"^[a-zA-Z_][a-zA-Z0-9_]*$", payload.name):
        raise HTTPException(status_code=400, detail="View name must be alphanumeric/underscores")

    if not payload.columns or not set(payload.columns).issubset(schemas.ALLOWED_COLUMNS):
        raise HTTPException(status_code=400, detail="Invalid columns selected")

    cols_sql = ", ".join(f'"{c}"' for c in payload.columns)
    sql = f'CREATE VIEW public."{payload.name}" AS SELECT {cols_sql} FROM public.tasks'

    where_clauses = []
    for f in payload.filters:
        if f.column not in schemas.ALLOWED_COLUMNS:
            raise HTTPException(status_code=400, detail=f"Invalid filter column: {f.column}")
        if f.column == "completed":
            val = "true" if str(f.value).lower() == "true" else "false"
            where_clauses.append(f'"{f.column}" {f.operator} {val}')
        elif f.column == "id":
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


# 4. Create a view via Raw SQL
@app.post("/views/sql", status_code=201)
def create_view_sql(payload: schemas.ViewSQLCreate, db: Session = Depends(get_db)):
    raw = payload.sql.strip().rstrip(";")

    # Basic guardrail: only allow CREATE [OR REPLACE] VIEW statements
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


# 5. Delete a view
@app.delete("/views/{view_name}", status_code=204)
def delete_view(view_name: str, db: Session = Depends(get_db)):
    if view_name == "tasks" or not re.match(r"^[a-zA-Z_][a-zA-Z0-9_]*$", view_name):
        raise HTTPException(status_code=400, detail="Cannot drop this object")
    db.execute(text(f'DROP VIEW IF EXISTS public."{view_name}"'))
    db.commit()
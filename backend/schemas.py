from pydantic import BaseModel, ConfigDict

class TaskCreate(BaseModel):
    title: str

class TaskUpdate(BaseModel):
    title: str | None = None
    completed: bool | None = None

class TaskResponse(BaseModel):
    id: int
    title: str
    completed: bool

    model_config = ConfigDict(from_attributes=True)
    
from typing import Literal, Any

ALLOWED_COLUMNS = {"id", "title", "completed", "priority", "created_at", "updated_at"}
ALLOWED_OPERATORS = {"=", "!=", ">", "<", ">=", "<=", "ILIKE"}

class FilterRule(BaseModel):
    column: str
    operator: Literal["=", "!=", ">", "<", ">=", "<=", "ILIKE"]
    value: Any

class ViewBuilderCreate(BaseModel):
    name: str
    columns: list[str]
    filters: list[FilterRule] = []
    order_by: str | None = None
    order_dir: Literal["ASC", "DESC"] = "DESC"

class ViewSQLCreate(BaseModel):
    sql: str
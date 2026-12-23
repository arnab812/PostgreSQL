from datetime import datetime
from typing import Literal, Any
from pydantic import BaseModel, ConfigDict


class ProjectCreate(BaseModel):
    name: str
    parent_id: int | None = None


class ProjectResponse(BaseModel):
    id: int
    name: str
    parent_id: int | None = None
    created_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)


class TaskCreate(BaseModel):
    title: str
    completed: bool = False
    priority: Literal["low", "medium", "high"] = "medium"
    project_id: int
    parent_task_id: int | None = None


class TaskUpdate(BaseModel):
    title: str | None = None
    completed: bool | None = None
    priority: Literal["low", "medium", "high"] | None = None
    project_id: int | None = None
    parent_task_id: int | None = None


class TaskResponse(BaseModel):
    id: int
    title: str
    completed: bool
    priority: str = "medium"
    project_id: int
    parent_task_id: int | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)


# Alias for compatibility if anything imports TaskOut
TaskOut = TaskResponse

ALLOWED_COLUMNS = {
    "id",
    "title",
    "completed",
    "priority",
    "project_id",
    "parent_task_id",
    "created_at",
    "updated_at",
}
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
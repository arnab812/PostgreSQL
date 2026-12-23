from datetime import datetime
from typing import Literal, Any
from pydantic import BaseModel, ConfigDict, Field

CUSTOM_FIELD_TYPES = Literal[
    "text", "number", "currency", "percent", "date", "checkbox"
]
CUSTOM_FIELD_ID_PATTERN = r"^CF-[A-Za-z0-9]{1,20}$"


class CustomFieldCreate(BaseModel):
    # Remove the id field from CustomFieldCreate (so callers cannot pass one in the request body):
    # id: str | None = Field(default=None, pattern=CUSTOM_FIELD_ID_PATTERN)
    name: str
    data_type: CUSTOM_FIELD_TYPES
    project_id: int | None = None
    config: dict[str, Any] = {}

class CustomFieldUpdate(BaseModel):
    name: str | None = None
    project_id: int | None = None
    config: dict[str, Any] | None = None

class CustomFieldResponse(BaseModel):
    id: str
    name: str
    data_type: CUSTOM_FIELD_TYPES
    project_id: int | None = None
    config: dict[str, Any] = {}
    created_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)


class ProjectCreate(BaseModel):
    name: str
    parent_id: int | None = None
    custom_fields: dict[str, Any] = {}


class ProjectUpdate(BaseModel):
    name: str | None = None
    parent_id: int | None = None
    custom_fields: dict[str, Any] | None = None


class ProjectResponse(BaseModel):
    id: int
    name: str
    parent_id: int | None = None
    custom_fields: dict[str, Any] = {}
    created_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)


class TaskCreate(BaseModel):
    title: str
    completed: bool = False
    priority: Literal["low", "medium", "high"] = "medium"
    project_id: int
    parent_task_id: int | None = None
    custom_fields: dict[str, Any] = {}


class TaskUpdate(BaseModel):
    title: str | None = None
    completed: bool | None = None
    priority: Literal["low", "medium", "high"] | None = None
    project_id: int | None = None
    parent_task_id: int | None = None
    custom_fields: dict[str, Any] | None = None


class TaskResponse(BaseModel):
    id: int
    title: str
    completed: bool
    priority: str = "medium"
    project_id: int
    parent_task_id: int | None = None
    custom_fields: dict[str, Any] = {}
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
    "custom_fields",
    "created_at",
    "updated_at",
}
ALLOWED_OPERATORS = {"=", "!=", ">", "<", ">=", "<=", "ILIKE"}

# This is used to build the view builder (comparison).
class FilterRule(BaseModel):
    column: str
    operator: Literal["=", "!=", ">", "<", ">=", "<=", "ILIKE"]
    value: Any
    value_type: Literal["literal", "column"] = "literal"


class ViewBuilderCreate(BaseModel):
    name: str
    columns: list[str]
    filters: list[FilterRule] = []
    order_by: str | None = None
    order_dir: Literal["ASC", "DESC"] = "DESC"


class ViewSQLCreate(BaseModel):
    sql: str
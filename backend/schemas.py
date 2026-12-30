from datetime import date, datetime
from typing import Any, Literal
from pydantic import BaseModel, ConfigDict

BASE_TYPES = Literal["folder", "project", "task"]
PRIORITY_TYPES = Literal["low", "medium", "high"]
CUSTOM_FIELD_TYPES = Literal[
    "text", "number", "currency", "percent", "date", "checkbox"
]
CHILD_STRATEGIES = Literal["reject", "lift", "convert_to_tasks"]


# --------------------
# Spaces (SP-)
# --------------------
class SpaceCreate(BaseModel):
    name: str
    description: str | None = None
    access_type: Literal["Public", "Private", "Personal"] = "Public"
    icon: str | None = None
    color: str | None = None
    is_archived: bool = False
    meta: list[dict[str, Any]] = []


class SpaceUpdate(BaseModel):
    name: str | None = None
    description: str | None = None
    access_type: Literal["Public", "Private", "Personal"] | None = None
    icon: str | None = None
    color: str | None = None
    is_archived: bool | None = None
    meta: list[dict[str, Any]] | None = None


class SpaceResponse(BaseModel):
    id: str
    name: str
    description: str | None = None
    access_type: str = "Public"
    icon: str | None = None
    color: str | None = None
    is_archived: bool = False
    meta: list[dict[str, Any]] = []
    created_at: datetime | None = None
    updated_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)


# --------------------
# Custom Item Types (CIT-)
# --------------------
class CustomItemTypeCreate(BaseModel):
    name: str
    base_type: BASE_TYPES
    space_id: str | None = None
    description: str | None = None
    icon: str | None = None
    color: str | None = None
    default_status: str | None = None
    default_fields: dict[str, Any] = {}
    allowed_child_types: list[str] | None = None


class CustomItemTypeUpdate(BaseModel):
    name: str | None = None
    description: str | None = None
    icon: str | None = None
    color: str | None = None
    default_status: str | None = None
    default_fields: dict[str, Any] | None = None
    allowed_child_types: list[str] | None = None
    is_archived: bool | None = None


class CustomItemTypeResponse(BaseModel):
    id: str
    space_id: str | None = None
    name: str
    description: str | None = None
    base_type: BASE_TYPES
    icon: str | None = None
    color: str | None = None
    default_status: str | None = None
    default_fields: dict[str, Any] = {}
    allowed_child_types: list[str] | None = None
    is_archived: bool = False
    created_at: datetime | None = None
    updated_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)


class CustomItemTypeInstantiateRequest(BaseModel):
    space_id: str
    name: str
    parent_id: str | None = None
    description: str | None = None
    priority: PRIORITY_TYPES = "medium"
    due_date: date | None = None
    start_date: date | None = None
    end_date: date | None = None
    custom_fields: dict[str, Any] = {}
    meta: list[dict[str, Any]] = []


# --------------------
# Work Items (FL- / PR- / TK-)
# --------------------
class WorkItemCreate(BaseModel):
    space_id: str
    name: str
    base_type: BASE_TYPES | None = None  # Optional if custom_item_type_id is provided
    parent_id: str | None = None
    custom_item_type_id: str | None = None
    blueprint_id: str | None = None
    description: str | None = None
    status: str = "Active"
    color: str | None = None
    sort_order: int = 0
    completed: bool = False
    priority: PRIORITY_TYPES = "medium"
    due_date: date | None = None
    start_date: date | None = None
    end_date: date | None = None
    custom_fields: dict[str, Any] = {}
    meta: list[dict[str, Any]] = []


class WorkItemUpdate(BaseModel):
    space_id: str | None = None
    parent_id: str | None = None
    name: str | None = None
    description: str | None = None
    status: str | None = None
    color: str | None = None
    sort_order: int | None = None
    completed: bool | None = None
    priority: PRIORITY_TYPES | None = None
    due_date: date | None = None
    start_date: date | None = None
    end_date: date | None = None
    custom_fields: dict[str, Any] | None = None
    meta: list[dict[str, Any]] | None = None


class WorkItemResponse(BaseModel):
    id: str
    space_id: str
    parent_id: str | None = None
    base_type: BASE_TYPES
    custom_item_type_id: str | None = None
    blueprint_id: str | None = None
    name: str
    description: str | None = None
    status: str = "Active"
    color: str | None = None
    sort_order: int = 0
    completed: bool = False
    priority: str = "medium"
    due_date: date | None = None
    start_date: date | None = None
    end_date: date | None = None
    custom_fields: dict[str, Any] = {}
    meta: list[dict[str, Any]] = []
    created_at: datetime | None = None
    updated_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)


class WorkItemConvertRequest(BaseModel):
    target_base_type: BASE_TYPES | None = None
    target_custom_item_type_id: str | None = None
    child_strategy: CHILD_STRATEGIES = "reject"
    auto_reparent: bool = False


class WorkItemTreeResponse(WorkItemResponse):
    children: list["WorkItemTreeResponse"] = []


class SpaceTreeResponse(SpaceResponse):
    items: list[WorkItemTreeResponse] = []


WorkItemTreeResponse.model_rebuild()


# --------------------
# Blueprints (BP- / BPN-)
# --------------------
class BlueprintNodeCreate(BaseModel):
    name: str
    base_type: BASE_TYPES | None = None
    parent_node_id: str | None = None
    custom_item_type_id: str | None = None
    description: str | None = None
    priority: PRIORITY_TYPES = "medium"
    start_offset_days: int | None = None
    due_offset_days: int | None = None
    sort_order: int = 0
    custom_fields: dict[str, Any] = {}
    meta: list[dict[str, Any]] = []


class BlueprintNodeResponse(BaseModel):
    id: str
    blueprint_id: str
    parent_node_id: str | None = None
    base_type: BASE_TYPES
    custom_item_type_id: str | None = None
    name: str
    description: str | None = None
    priority: str = "medium"
    start_offset_days: int | None = None
    due_offset_days: int | None = None
    sort_order: int = 0
    custom_fields: dict[str, Any] = {}
    meta: list[dict[str, Any]] = []

    model_config = ConfigDict(from_attributes=True)


class BlueprintCreate(BaseModel):
    name: str
    space_id: str | None = None
    description: str | None = None
    meta: list[dict[str, Any]] = []


class BlueprintResponse(BaseModel):
    id: str
    space_id: str | None = None
    name: str
    description: str | None = None
    meta: list[dict[str, Any]] = []
    created_at: datetime | None = None
    updated_at: datetime | None = None
    nodes: list[BlueprintNodeResponse] = []

    model_config = ConfigDict(from_attributes=True)


class BlueprintLaunchRequest(BaseModel):
    target_space_id: str
    target_parent_id: str | None = None
    title_prefix: str = ""
    reschedule_date: date | None = None


class SaveAsBlueprintRequest(BaseModel):
    name: str
    space_id: str | None = None
    description: str | None = None


# --------------------
# Custom Fields (CF-)
# --------------------
class CustomFieldCreate(BaseModel):
    name: str
    data_type: CUSTOM_FIELD_TYPES
    work_item_id: str | None = None
    config: dict[str, Any] = {}


class CustomFieldUpdate(BaseModel):
    name: str | None = None
    work_item_id: str | None = None
    config: dict[str, Any] | None = None


class CustomFieldResponse(BaseModel):
    id: str
    name: str
    data_type: CUSTOM_FIELD_TYPES
    work_item_id: str | None = None
    config: dict[str, Any] = {}
    created_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)


# --------------------
# Views
# --------------------
ALLOWED_COLUMNS = {
    "id",
    "space_id",
    "parent_id",
    "base_type",
    "custom_item_type_id",
    "blueprint_id",
    "name",
    "description",
    "status",
    "completed",
    "priority",
    "due_date",
    "start_date",
    "end_date",
    "custom_fields",
    "created_at",
    "updated_at",
}
ALLOWED_OPERATORS = {"=", "!=", ">", "<", ">=", "<=", "ILIKE"}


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
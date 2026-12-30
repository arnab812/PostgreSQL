import secrets
import string
from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Column,
    Date,
    DateTime,
    DDL,
    ForeignKey,
    Integer,
    JSON,
    String,
    Text,
    event,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import relationship
from database import Base

ALPHANUM = string.ascii_uppercase + string.digits
JSONBType = JSON().with_variant(JSONB(), "postgresql")

PREFIX_BY_BASE_TYPE = {
    "folder": "FL",
    "project": "PR",
    "task": "TK",
}


def generate_id(prefix: str, length: int = 12) -> str:
    """Generates e.g. 'CIT-9K2M7X4P1Q8R' (12 alphanumeric chars after prefix)."""
    suffix = "".join(secrets.choice(ALPHANUM) for _ in range(length))
    return f"{prefix}-{suffix}"


def generate_custom_field_id(length: int = 12) -> str:
    return generate_id("CF", length)


class Space(Base):
    __tablename__ = "spaces"

    id = Column(String(24), primary_key=True, default=lambda: generate_id("SP"))
    name = Column(String(120), nullable=False)
    description = Column(Text, nullable=True)
    access_type = Column(String(20), nullable=False, server_default="Public")
    icon = Column(String(50), nullable=True)
    color = Column(String(20), nullable=True)
    is_archived = Column(Boolean, nullable=False, default=False)
    meta = Column("metadata", JSONBType, nullable=False, server_default="[]")
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    work_items = relationship(
        "WorkItem", back_populates="space", cascade="all, delete-orphan"
    )
    custom_item_types = relationship(
        "CustomItemType", back_populates="space", cascade="all, delete-orphan"
    )
    blueprints = relationship(
        "Blueprint", back_populates="space", cascade="all, delete-orphan"
    )


class CustomItemType(Base):
    __tablename__ = "custom_item_types"
    __table_args__ = (
        CheckConstraint(
            "base_type IN ('folder', 'project', 'task')",
            name="valid_cit_base_type",
        ),
    )

    id = Column(String(24), primary_key=True, default=lambda: generate_id("CIT"))
    space_id = Column(
        String(24),
        ForeignKey("spaces.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )  # NULL = account-wide
    name = Column(String(120), nullable=False)
    description = Column(Text, nullable=True)
    base_type = Column(String(20), nullable=False, index=True)
    icon = Column(String(50), nullable=True)
    color = Column(String(20), nullable=True)
    default_status = Column(String(30), nullable=True)
    default_fields = Column(JSONBType, nullable=False, server_default="{}")
    allowed_child_types = Column(JSONBType, nullable=True)  # optional override list
    is_archived = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    space = relationship("Space", back_populates="custom_item_types")
    work_items = relationship("WorkItem", back_populates="custom_item_type")


class WorkItem(Base):
    """Unified table for Folders (FL-), Projects (PR-), Tasks (TK-), and Custom Item Types."""

    __tablename__ = "work_items"
    __table_args__ = (
        CheckConstraint(
            "base_type IN ('folder', 'project', 'task')",
            name="valid_work_item_base_type",
        ),
        CheckConstraint(
            "priority IN ('low', 'medium', 'high')",
            name="valid_work_item_priority",
        ),
    )

    id = Column(String(24), primary_key=True)
    space_id = Column(
        String(24),
        ForeignKey("spaces.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    parent_id = Column(
        String(24),
        ForeignKey("work_items.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )  # NULL = direct child of Space
    base_type = Column(String(20), nullable=False, index=True)
    custom_item_type_id = Column(
        String(24),
        ForeignKey("custom_item_types.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    blueprint_id = Column(String(24), nullable=True, index=True)

    # Shared fields
    name = Column(String(200), nullable=False)
    description = Column(Text, nullable=True)
    status = Column(String(30), nullable=False, server_default="Active")
    color = Column(String(20), nullable=True)
    sort_order = Column(Integer, nullable=False, server_default="0")

    # Task-specific (still present on all rows for seamless conversion)
    completed = Column(Boolean, nullable=False, default=False, index=True)
    priority = Column(String(10), nullable=False, server_default="medium")
    due_date = Column(Date, nullable=True)

    # Project-specific
    start_date = Column(Date, nullable=True)
    end_date = Column(Date, nullable=True)

    # Extensibility
    custom_fields = Column(JSONBType, nullable=False, server_default="{}")
    meta = Column("metadata", JSONBType, nullable=False, server_default="[]")
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    space = relationship("Space", back_populates="work_items")
    custom_item_type = relationship("CustomItemType", back_populates="work_items")
    parent = relationship("WorkItem", remote_side=[id], back_populates="children")
    children = relationship(
        "WorkItem", back_populates="parent", cascade="all, delete-orphan"
    )


class Blueprint(Base):
    __tablename__ = "blueprints"

    id = Column(String(24), primary_key=True, default=lambda: generate_id("BP"))
    space_id = Column(
        String(24),
        ForeignKey("spaces.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )  # NULL = account-wide
    name = Column(String(150), nullable=False)
    description = Column(Text, nullable=True)
    meta = Column("metadata", JSONBType, nullable=False, server_default="[]")
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    space = relationship("Space", back_populates="blueprints")
    nodes = relationship(
        "BlueprintNode", back_populates="blueprint", cascade="all, delete-orphan"
    )


class BlueprintNode(Base):
    __tablename__ = "blueprint_nodes"
    __table_args__ = (
        CheckConstraint(
            "base_type IN ('folder', 'project', 'task')",
            name="valid_bpn_base_type",
        ),
        CheckConstraint(
            "priority IN ('low', 'medium', 'high')",
            name="valid_bpn_priority",
        ),
    )

    id = Column(String(24), primary_key=True, default=lambda: generate_id("BPN"))
    blueprint_id = Column(
        String(24),
        ForeignKey("blueprints.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    parent_node_id = Column(
        String(24),
        ForeignKey("blueprint_nodes.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    base_type = Column(String(20), nullable=False)
    custom_item_type_id = Column(
        String(24),
        ForeignKey("custom_item_types.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    name = Column(String(200), nullable=False)
    description = Column(Text, nullable=True)
    priority = Column(String(10), nullable=False, server_default="medium")
    start_offset_days = Column(Integer, nullable=True)
    due_offset_days = Column(Integer, nullable=True)
    sort_order = Column(Integer, nullable=False, server_default="0")
    custom_fields = Column(JSONBType, nullable=False, server_default="{}")
    meta = Column("metadata", JSONBType, nullable=False, server_default="[]")

    blueprint = relationship("Blueprint", back_populates="nodes")
    parent_node = relationship(
        "BlueprintNode", remote_side=[id], back_populates="child_nodes"
    )
    child_nodes = relationship(
        "BlueprintNode", back_populates="parent_node", cascade="all, delete-orphan"
    )


class CustomField(Base):
    __tablename__ = "custom_fields"
    __table_args__ = (
        CheckConstraint(
            "data_type IN ('text', 'number', 'currency', 'percent', 'date', 'checkbox')",
            name="valid_custom_field_type",
        ),
    )

    id = Column(String(24), primary_key=True, default=generate_custom_field_id)
    name = Column(String(100), nullable=False)
    data_type = Column(String(20), nullable=False)
    work_item_id = Column(
        String(24),
        ForeignKey("work_items.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )  # NULL = global field
    config = Column(JSONBType, nullable=False, server_default="{}")
    created_at = Column(DateTime(timezone=True), server_default=func.now())


# PostgreSQL regex CHECK constraints for every prefixed ID
for model_cls, regex, constraint_name in [
    (Space, r"^SP-[A-Za-z0-9]{1,20}$", "valid_space_id"),
    (CustomItemType, r"^CIT-[A-Za-z0-9]{1,20}$", "valid_cit_id"),
    (WorkItem, r"^(FL|PR|TK)-[A-Za-z0-9]{1,20}$", "valid_work_item_id"),
    (Blueprint, r"^BP-[A-Za-z0-9]{1,20}$", "valid_blueprint_id"),
    (BlueprintNode, r"^BPN-[A-Za-z0-9]{1,20}$", "valid_blueprint_node_id"),
    (CustomField, r"^CF-[A-Za-z0-9]{1,20}$", "valid_custom_field_id"),
]:
    event.listen(
        model_cls.__table__,
        "after_create",
        DDL(
            f"ALTER TABLE {model_cls.__tablename__} "
            f"ADD CONSTRAINT {constraint_name} "
            f"CHECK (id ~ '{regex}')"
        ).execute_if(dialect="postgresql"),
    )
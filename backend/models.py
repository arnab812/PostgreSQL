import secrets
import string
from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Column,
    DateTime,
    DDL,
    ForeignKey,
    Integer,
    JSON,
    String,
    event,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import relationship
from database import Base

ALPHANUM = string.ascii_uppercase + string.digits

JSONBType = JSON().with_variant(JSONB(), "postgresql")


def generate_custom_field_id(length: int = 12) -> str:
    """Generates e.g. 'CF-9K2M7X4P1Q8R' (12 alphanumeric chars after 'CF-')."""
    suffix = "".join(secrets.choice(ALPHANUM) for _ in range(length))
    return f"CF-{suffix}"


class Project(Base):
    __tablename__ = "projects"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(100), nullable=False)
    parent_id = Column(
        Integer, ForeignKey("projects.id", ondelete="CASCADE"), nullable=True, index=True
    )
    custom_fields = Column(JSONBType, nullable=False, server_default="{}")
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    parent = relationship("Project", remote_side=[id], back_populates="sub_projects")
    sub_projects = relationship(
        "Project", back_populates="parent", cascade="all, delete-orphan"
    )
    tasks = relationship(
        "Task", back_populates="project", cascade="all, delete-orphan"
    )


class Task(Base):
    __tablename__ = "tasks"
    __table_args__ = (
        CheckConstraint("priority IN ('low', 'medium', 'high')", name="valid_priority"),
    )

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(200), nullable=False)
    completed = Column(Boolean, default=False, index=True)
    priority = Column(String(10), server_default="medium", nullable=False)
    project_id = Column(
        Integer, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True
    )
    parent_task_id = Column(
        Integer, ForeignKey("tasks.id", ondelete="CASCADE"), nullable=True, index=True
    )
    custom_fields = Column(JSONBType, nullable=False, server_default="{}")
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    project = relationship("Project", back_populates="tasks")
    parent_task = relationship("Task", remote_side=[id], back_populates="sub_tasks")
    sub_tasks = relationship(
        "Task", back_populates="parent_task", cascade="all, delete-orphan"
    )


class CustomField(Base):
    __tablename__ = "custom_fields"
    __table_args__ = (
        CheckConstraint(
            "data_type IN ('text', 'number', 'currency', 'percent', 'date', 'checkbox')",
            name="valid_custom_field_type",
        ),
    )

    id = Column(String(23), primary_key=True, default=generate_custom_field_id)
    name = Column(String(100), nullable=False)
    data_type = Column(String(20), nullable=False)
    project_id = Column(
        Integer, ForeignKey("projects.id", ondelete="CASCADE"), nullable=True, index=True
    )
    config = Column(JSONBType, nullable=False, server_default="{}")
    created_at = Column(DateTime(timezone=True), server_default=func.now())


event.listen(
    CustomField.__table__,
    "after_create",
    DDL(
        "ALTER TABLE custom_fields "
        "ADD CONSTRAINT valid_custom_field_id "
        "CHECK (id ~ '^CF-[A-Za-z0-9]{1,20}$')"
    ).execute_if(dialect="postgresql"),
)
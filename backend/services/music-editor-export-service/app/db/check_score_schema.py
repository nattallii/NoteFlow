import asyncio
import selectors
import sys

from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext

from app.db.base import Base
from app.db.session import engine
from app.models import export, score  # noqa: F401


def score_schema_differences(connection):
    def include_name(name, type_, parent_names):
        return type_ != "table" or name == "scores"

    def include_object(object_, name, type_, reflected, compare_to):
        if type_ == "table":
            return name == "scores"
        if type_ == "column":
            return object_.table.name == "scores"
        return False

    context = MigrationContext.configure(
        connection,
        opts={
            "include_name": include_name,
            "include_object": include_object,
            "compare_type": True,
            "compare_server_default": True,
        },
    )
    return compare_metadata(context, Base.metadata)


async def check_score_schema():
    try:
        async with engine.connect() as connection:
            differences = await connection.run_sync(score_schema_differences)
        if differences:
            raise RuntimeError(f"Score schema differences: {differences}")
        print("Score columns match the database.")
    finally:
        await engine.dispose()


if __name__ == "__main__":
    if sys.platform == "win32":
        asyncio.run(
            check_score_schema(),
            loop_factory=lambda: asyncio.SelectorEventLoop(selectors.SelectSelector()),
        )
    else:
        asyncio.run(check_score_schema())

from pathlib import Path

from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import create_engine, text

from app.db.base import Base
from app.db.check_score_schema import score_schema_differences


def test_score_schema_check_detects_missing_column():
    engine = create_engine("sqlite://")
    try:
        with engine.begin() as connection:
            Base.metadata.create_all(connection)
            assert not any(
                diff[0] == "add_column" and diff[2] == "scores"
                and diff[3].name == "expires_at"
                for diff in score_schema_differences(connection)
            )
            connection.execute(text("ALTER TABLE scores DROP COLUMN expires_at"))
            differences = score_schema_differences(connection)
            assert any(
                diff[0] == "add_column" and diff[2] == "scores"
                and diff[3].name == "expires_at"
                for diff in differences
            )
    finally:
        engine.dispose()


def test_migration_graph_has_one_head_including_guest_expiry():
    config = Config()
    config.set_main_option(
        "script_location", str(Path(__file__).resolve().parents[1] / "alembic")
    )
    scripts = ScriptDirectory.from_config(config)
    heads = scripts.get_heads()
    assert len(heads) == 1
    revisions = {rev.revision for rev in scripts.walk_revisions("base", heads[0])}
    assert {"20261215_0003", "20261215_0004", "20261218_0004"} <= revisions

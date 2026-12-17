
from logging.config import fileConfig

from alembic import context
from sqlalchemy import engine_from_config, pool

from app.core.config import settings
from app.db.base import Base
from app.models import MusicProject, UploadedFile, RecognitionRequest

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

# Convert asyncpg URL to synchronous psycopg URL for Alembic
sync_url = (
    settings.PROJECT_DATABASE_URL
    .replace(
        "postgresql+asyncpg://",
        "postgresql+psycopg://",
    )
    .replace(
        "postgresql://",
        "postgresql+psycopg://",
        1,
    )
    .replace("ssl=require", "sslmode=require")
)

config.set_main_option(
    "sqlalchemy.url",
    sync_url.replace("%", "%%"),
)

target_metadata = Base.metadata


def run_migrations_offline():
    context.configure(
        url=config.get_main_option("sqlalchemy.url"),
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
    )

    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online():
    connectable = engine_from_config(
        config.get_section(config.config_ini_section),
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )

    with connectable.connect() as connection:
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
        )

        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()

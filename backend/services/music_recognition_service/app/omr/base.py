from abc import ABC, abstractmethod
from pathlib import Path


class OMREngine(ABC):
    @abstractmethod
    def recognize(self, input_paths: list[Path], output_dir: Path) -> list[Path]:
        raise NotImplementedError

    @abstractmethod
    def get_engine_info(self) -> dict[str, str]:
        raise NotImplementedError

    @abstractmethod
    def is_available(self) -> bool:
        raise NotImplementedError

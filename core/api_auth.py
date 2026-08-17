"""
Xác thực cho REST API bằng bearer token.

Token được sinh ngẫu nhiên trong lần chạy đầu tiên và lưu ở thư mục home của
người dùng (không nằm trong repo, nên không có nguy cơ commit nhầm). Frontend
Tauri đọc đúng file này để lấy token, nên người dùng không phải cấu hình gì.

Thứ tự ưu tiên khi lấy token:
    1. Biến môi trường TINIX_API_TOKEN  (dùng cho Docker/CI)
    2. File trỏ bởi TINIX_API_TOKEN_FILE
    3. ~/.tinix-story/api_token          (mặc định, tự sinh nếu chưa có)
"""
import os
import logging
import secrets
from pathlib import Path

from starlette.requests import Request

logger = logging.getLogger(__name__)

DEFAULT_TOKEN_FILE = Path.home() / ".tinix-story" / "api_token"

# Những đường dẫn không cần xác thực. Chỉ /health — endpoint này không trả về
# dữ liệu gì của người dùng và cần cho healthcheck của Docker.
PUBLIC_PATHS = frozenset({"/health"})


def get_token_file() -> Path:
    """Đường dẫn file token đang dùng."""
    override = os.getenv("TINIX_API_TOKEN_FILE", "").strip()
    if override:
        return Path(override).expanduser()
    return DEFAULT_TOKEN_FILE


def _write_token_securely(path: Path, token: str) -> None:
    """Ghi token với quyền 0600, thư mục cha 0700 (best-effort trên Windows)."""
    path.parent.mkdir(parents=True, exist_ok=True)
    try:
        os.chmod(path.parent, 0o700)
    except OSError as e:
        logger.warning(f"Không đặt được quyền 0700 cho {path.parent}: {e}")

    # Mở bằng os.open để file được tạo với quyền 0600 ngay từ đầu, tránh
    # khoảng thời gian ngắn token nằm ở quyền mặc định.
    fd = os.open(str(path), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(token)


def load_or_create_token() -> str:
    """Lấy token hiện có, hoặc sinh mới và lưu lại nếu chưa có."""
    env_token = os.getenv("TINIX_API_TOKEN", "").strip()
    if env_token:
        logger.info("API token lấy từ biến môi trường TINIX_API_TOKEN")
        return env_token

    path = get_token_file()
    if path.exists():
        try:
            existing = path.read_text(encoding="utf-8").strip()
            if existing:
                logger.info(f"API token đọc từ {path}")
                return existing
        except OSError as e:
            logger.warning(f"Không đọc được token tại {path}: {e}")

    token = secrets.token_urlsafe(32)
    try:
        _write_token_securely(path, token)
        logger.info(f"Đã sinh API token mới và lưu tại {path}")
    except OSError as e:
        # Vẫn chạy được trong phiên này, nhưng token sẽ đổi sau mỗi lần khởi
        # động — cảnh báo để người dùng biết mà đặt TINIX_API_TOKEN.
        logger.error(
            f"Không lưu được token vào {path}: {e}. "
            "Token sẽ thay đổi mỗi lần khởi động; hãy đặt TINIX_API_TOKEN."
        )
    return token


def verify_bearer_token(request: Request, expected: str) -> bool:
    """Kiểm tra header Authorization: Bearer <token>, so sánh thời gian hằng số."""
    header = request.headers.get("authorization", "")
    scheme, _, value = header.partition(" ")
    if scheme.lower() != "bearer":
        return False
    return secrets.compare_digest(value.strip(), expected)


def is_public_path(path: str) -> bool:
    """Đường dẫn có được miễn xác thực hay không."""
    return path in PUBLIC_PATHS

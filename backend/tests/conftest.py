import os
import tempfile

_tmp = tempfile.mkdtemp()
os.environ["DATABASE_URL"] = f"sqlite:///{_tmp}/test.db"
os.environ["AI_PROVIDER"] = "none"
os.environ["SCHEDULER_ENABLED"] = "false"
os.environ["MEDIA_DIR"] = os.path.join(_tmp, "media")

import pytest
from fastapi.testclient import TestClient

from app.api import deps
from app.core.db import Base, engine
from app.main import app


@pytest.fixture()
def client():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    deps._hits.clear()
    with TestClient(app) as c:
        yield c


def signup(client: TestClient, email: str = "a@example.com") -> dict:
    r = client.post(
        "/api/auth/register",
        json={"email": email, "password": "correct-horse-battery", "display_name": "Test User"},
    )
    assert r.status_code == 201, r.text
    return {"X-CSRF-Token": client.cookies.get("bp_csrf")}

from fastapi.testclient import TestClient

from app.main import app


client = TestClient(app)


def test_allowed_origin_and_preflight():
    response = client.options(
        "/api/v1/recognition/tasks",
        headers={
            "Origin": "http://localhost:5173",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "authorization,content-type",
        },
    )

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "http://localhost:5173"
    assert "authorization" in response.headers["access-control-allow-headers"].lower()


def test_disallowed_origin():
    response = client.get(
        "/health",
        headers={"Origin": "https://example.com"},
    )

    assert "access-control-allow-origin" not in response.headers

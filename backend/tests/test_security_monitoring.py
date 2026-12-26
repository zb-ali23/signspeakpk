import json
import logging
import re
from dataclasses import replace

from fastapi.testclient import TestClient

from backend import security_audit
from test_workflows import ORIGIN, ROOT, application, login, register


def events(caplog):
    return [json.loads(record.getMessage()) for record in caplog.records
            if record.name == security_audit.logger.name and record.getMessage().startswith("{")]


def test_login_and_authorization_events_and_threshold_alert(database, account_mail_sender, caplog):
    app = application(database, login_limit=2)
    app.state.config = replace(app.state.config, security_alert_email="alerts@example.org")
    marker = "sensitive-fixture-value"
    with caplog.at_level(logging.INFO, logger=security_audit.logger.name), TestClient(
        app, headers={"Origin": ORIGIN}
    ) as client:
        assert register(client, "monitor-fixture@example.org").is_success
        assert login(client, "monitor-fixture@example.org").is_success
        denied = client.get(ROOT + "/admin/audit")
        assert denied.status_code == 403
        account_mail_sender.reset_mock()
        for expected in (401, 401, 429):
            failure = client.post(ROOT + "/auth/login", json={"email": "monitor-fixture@example.org", "password": marker})
            assert failure.status_code == expected
        assert account_mail_sender.call_count == 1

    names = [row["event"] for row in events(caplog)]
    assert names.count("password_authentication_failed") == 2
    assert names.count("repeated_password_failures_alert") == 1
    assert "authentication_succeeded" in names
    assert {"event": "administrator_access_denied", "request_id": denied.headers["X-Request-ID"],
            "http_status": 403} in events(caplog)
    for sensitive in (marker, "monitor-fixture@example.org"):
        assert sensitive not in caplog.text
        assert sensitive not in repr(account_mail_sender.call_args)


def test_correlated_safe_errors_and_shared_abnormal_usage_alert(database, account_mail_sender, caplog):
    first = application(database, api_body_limit=1024)
    second = application(database, api_body_limit=1024)
    for app in (first, second):
        app.state.config = replace(app.state.config, security_alert_email="alerts@example.org")
    secret = "fixture-translation-and-credential"

    @first.get("/api/fixture/{record}")
    def broken(record: str):
        raise RuntimeError(record)

    with caplog.at_level(logging.INFO, logger=security_audit.logger.name), TestClient(first) as a, TestClient(second) as b:
        error = a.get(f"/api/fixture/{secret}", params={"access_token": secret},
                      headers={"X-Request-ID": secret, "Cookie": f"fixture={secret}"})
        assert error.status_code == 500
        identifier = error.headers["X-Request-ID"]
        assert re.fullmatch(r"[0-9a-f]{32}", identifier)
        assert secret not in error.text
        ids = set()
        for index in range(22):
            client = (a, b)[index % 2]
            limit = client.post(ROOT + "/feedback", json={"message": secret * 80})
            assert limit.status_code == 413
            ids.add(limit.headers["X-Request-ID"])
        assert len(ids) == 22 and identifier not in ids
    assert {"event": "api_server_failure", "request_id": identifier, "http_status": 500} in events(caplog)
    assert sum(row["event"] == "abnormal_api_usage_alert" for row in events(caplog)) == 1
    assert account_mail_sender.call_count == 2
    assert secret not in caplog.text
    assert secret not in repr(account_mail_sender.call_args_list)

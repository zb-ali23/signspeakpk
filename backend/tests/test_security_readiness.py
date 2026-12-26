from dataclasses import replace
import ssl
from unittest.mock import MagicMock, Mock

from cryptography.fernet import Fernet
import pyotp

from backend import account_mail, mfa, security_audit
from backend.core import Config, EXPIRING_COLLECTIONS, now
from backend.db_maintenance import runtime_role


SMTP_SEND = account_mail.send


def test_runtime_role_is_collection_scoped_and_audit_is_append_only():
    definition = runtime_role("isolated_fixture")
    assert definition["roles"] == []
    actions = {}
    for privilege in definition["privileges"]:
        resource = privilege["resource"]
        assert resource["db"] == "isolated_fixture" and resource["collection"]
        actions[resource["collection"]] = set(privilege["actions"])
    assert actions["audit"] == {"find", "insert"}
    assert actions["feedback"] == {"insert", "remove"}
    assert {name for name, permissions in actions.items() if "listIndexes" in permissions} == {
        "users", *EXPIRING_COLLECTIONS,
    }


def test_admin_readiness_detects_missing_and_unreadable_factors(database):
    previous = Fernet.generate_key()
    current = Fernet.generate_key()
    secret = pyotp.random_base32()
    encrypted = Fernet(previous).encrypt(f"enrolled:{secret}".encode()).decode()
    database.users.insert_many([
        {"_id": "enrolled", "role": "admin", "mfa": {"secret": encrypted}},
        {"_id": "copied", "role": "admin", "mfa": {"secret": encrypted}},
        {"_id": "missing", "role": "admin"},
        {"_id": "suspended", "role": "admin", "suspendedAt": now()},
        {"_id": "member", "role": "user"},
    ])
    config = Config(mfa_encryption_keys=(current + b"," + previous).decode())
    assert mfa.admin_readiness(config, database) == {"enrolled": 1, "enrollment_required": 1, "unreadable": 1}
    assert mfa.admin_readiness(replace(config, mfa_encryption_keys=current.decode()), database) == {
        "enrolled": 0, "enrollment_required": 1, "unreadable": 2,
    }
    assert database.users.find_one({"_id": "enrolled"})["mfa"]["secret"] == encrypted


def test_audit_key_rotation_preserves_old_records_and_redacts_unverifiable_records(database):
    old_key = Fernet.generate_key().decode()
    new_key = Fernet.generate_key().decode()
    old = Config(audit_signing_keys=old_key)
    rotated = replace(old, audit_signing_keys=f"{new_key},{old_key}")
    current = replace(old, audit_signing_keys=new_key)
    security_audit.audit(old, database, "fixture", "old", "old action")
    security_audit.audit(rotated, database, "fixture", "new", "new action")
    before = database.audit.find_one({"target": "old"})
    after = database.audit.find_one({"target": "new"})
    assert security_audit.view_record(rotated, before)["integrity"] == "verified"
    assert security_audit.view_record(current, after)["integrity"] == "verified"
    invalid = security_audit.view_record(current, before)
    assert invalid["integrity"] == "invalid" and invalid["actor"] is None and invalid["target"] is None


def test_account_smtp_uses_verified_tls_and_redacts_transport_errors(monkeypatch, caplog):
    monkeypatch.setattr(account_mail, "send", SMTP_SEND)
    server = MagicMock()
    smtp = Mock(return_value=server)
    monkeypatch.setattr(account_mail.smtplib, "SMTP_SSL", smtp)
    config = Config(smtp_username="fixture", smtp_password="synthetic-password")
    account_mail.send(config, "member@example.org", "Fixture notice", "Synthetic content")
    context = smtp.call_args.kwargs["context"]
    assert context.check_hostname and context.verify_mode == ssl.CERT_REQUIRED
    assert smtp.call_args.kwargs["timeout"] == 10
    connection = server.__enter__.return_value
    connection.login.assert_called_once_with("fixture", "synthetic-password")
    assert connection.send_message.call_args.args[0]["To"] == "member@example.org"
    smtp.side_effect = OSError("synthetic-password")
    account_mail.notify(config, "member@example.org", "Test event.")
    assert "Account security notification delivery failed." in caplog.text
    assert "synthetic-password" not in caplog.text and "member@example.org" not in caplog.text

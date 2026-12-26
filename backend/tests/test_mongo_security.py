from unittest.mock import MagicMock

import pytest
from pymongo.errors import DuplicateKeyError, OperationFailure

from backend import core


@pytest.mark.parametrize("option", [
    "tls=false", "ssl=false", "tlsInsecure=true", "TLSAllowInvalidCertificates=true",
    "tlsAllowInvalidHostnames=true", "tlsDisableOCSPEndpointCheck=true",
])
def test_production_rejects_tls_bypasses_before_connecting(monkeypatch, option):
    mongo = MagicMock()
    monkeypatch.setattr(core, "MongoClient", mongo)
    config = core.Config(mongo_uri=f"mongodb://fixture:synthetic@example.test/?{option}")
    with pytest.raises(RuntimeError, match="MongoDB connection configuration or authentication failed") as error:
        core.db_client(config)
    mongo.assert_not_called()
    assert "synthetic" not in str(error.value)
    assert "synthetic" not in repr(config)


def test_production_forces_tls_and_checks_server_authenticated_identity(monkeypatch):
    mongo = MagicMock()
    monkeypatch.setattr(core, "MongoClient", mongo)
    client = mongo.return_value
    command = client.__getitem__.return_value.command
    command.return_value = {"authInfo": {"authenticatedUsers": [{"user": "fixture", "db": "admin"}]}}
    config = core.Config(mongo_uri="mongodb://fixture:synthetic@example.test/?replicaSet=rs0")
    assert core.db_client(config) is client
    mongo.assert_called_once_with(config.mongo_uri, tls=True, tz_aware=True, serverSelectionTimeoutMS=4000, timeoutMS=10000)
    command.assert_called_once_with("connectionStatus")

    command.return_value = {"authInfo": {"authenticatedUsers": []}}
    with pytest.raises(RuntimeError, match="authentication failed"):
        core.db_client(config)
    client.close.assert_called_once()

    command.side_effect = OperationFailure("synthetic credential must not appear in logs")
    with pytest.raises(RuntimeError) as error:
        core.db_client(config)
    assert "synthetic" not in str(error.value)
    assert error.value.__suppress_context__


def test_development_preserves_local_replica_set_configuration(monkeypatch):
    mongo = MagicMock()
    monkeypatch.setattr(core, "MongoClient", mongo)
    uri = "mongodb://127.0.0.1:27017/?replicaSet=rs0"
    assert core.db_client(core.Config(environment="development", mongo_uri=uri)) is mongo.return_value
    mongo.assert_called_once_with(uri, tz_aware=True, serverSelectionTimeoutMS=4000, timeoutMS=10000)
    mongo.return_value.__getitem__.assert_not_called()


def test_read_only_preflight_reports_normalized_duplicates_without_changing_records(database):
    original = [
        {"_id": "one", "email": "User@example.org"},
        {"_id": "two", "email": "user@example.org"},
        {"_id": "three", "email": "invalid"},
    ]
    database.users.insert_many(original)
    assert core.email_preflight(database) == {"invalid": 1, "noncanonical": 1, "duplicate_groups": 1}
    with pytest.raises(RuntimeError, match="email preflight"):
        core.create_indexes(database)
    assert list(database.users.find().sort("_id", 1)) == sorted(original, key=lambda row: row["_id"])
    assert not core.has_unique_email_index(database)


def test_index_provisioning_preserves_existing_indexes_and_supports_read_only_startup(database):
    database.users.insert_one({"_id": "one", "email": "example@example.org"})
    existing = database.users.create_index("name")
    with pytest.raises(RuntimeError, match="unique email index"):
        core.verify_privacy_indexes(database)

    core.create_indexes(database)
    before = database.users.index_information()
    assert existing in before
    core.verify_privacy_indexes(database)
    core.create_indexes(database)
    assert database.users.index_information() == before
    assert core.email_preflight(database) == {"invalid": 0, "noncanonical": 0, "duplicate_groups": 0}
    with pytest.raises(DuplicateKeyError):
        database.users.insert_one({"_id": "two", "email": "example@example.org"})

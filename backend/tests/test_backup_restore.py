"""A local encrypted BSON round trip with isolated synthetic account and history records."""
import os
from datetime import datetime, timedelta, timezone

from bson import BSON
from bson.codec_options import CodecOptions
from cryptography.fernet import Fernet, InvalidToken
import pyotp
import pytest
from pymongo.errors import DuplicateKeyError

from backend import mfa, security_audit
from backend.core import Config, now


@pytest.mark.skipif(not os.getenv("SSP_TEST_MONGO_URI"), reason="Requires an isolated MongoDB database.")
def test_encrypted_synthetic_restore_preserves_ownership_and_indexes(database, tmp_path):
    users = database.backup_fixture_users
    history = database.backup_fixture_history
    receipts = database.backup_fixture_receipts
    config = Config(mfa_encryption_keys=Fernet.generate_key().decode(), audit_signing_keys=Fernet.generate_key().decode())
    secret = pyotp.random_base32()
    encrypted = mfa.cipher(config).encrypt(f"alice:{secret}".encode()).decode()
    users.create_index("email", unique=True)
    history.create_index([("userId", 1), ("createdAt", -1)])
    receipts.create_index("expiresAt", expireAfterSeconds=0)
    receipts.insert_one({"_id": "alice:receipt", "expiresAt": now() + timedelta(hours=1)})
    security_audit.audit(config, database, "fixture", "alice", "enrollment confirmed")
    date = datetime(2026, 1, 1, tzinfo=timezone.utc)
    users.insert_many([{"_id": "alice", "email": "alice@example.org", "mfa": {"secret": encrypted}},
                       {"_id": "bob", "email": "bob@example.org"}])
    history.insert_many([
        {"_id": "one", "userId": "alice", "createdAt": date, "text": "synthetic history"},
        {"_id": "two", "userId": "bob", "createdAt": date, "text": "separate fixture"},
    ])
    snapshot = {}
    collections = {"users": users, "history": history, "receipts": receipts, "audit": database.audit}
    for name, data in collections.items():
        snapshot[name] = {
            "records": list(data.find().sort("_id")),
            "indexes": [{**index, "key": dict(index["key"])}
                        for index in data.list_indexes() if index["name"] != "_id_"],
        }
    key = Fernet.generate_key()
    backup = tmp_path / "synthetic.backup"
    backup.write_bytes(Fernet(key).encrypt(BSON.encode(snapshot)))
    ciphertext = backup.read_bytes()
    assert b"alice@example.org" not in ciphertext
    with pytest.raises(InvalidToken):
        Fernet(Fernet.generate_key()).decrypt(ciphertext)

    restored = BSON(Fernet(key).decrypt(ciphertext)).decode(CodecOptions(tz_aware=True))
    for name, source in collections.items():
        target = database[f"restored_fixture_{name}"]
        for index in restored[name]["indexes"]:
            options = {key: index[key] for key in ("unique", "name", "expireAfterSeconds") if key in index}
            target.create_index(list(index["key"].items()), **options)
        target.insert_many(restored[name]["records"])
        assert list(target.find().sort("_id")) == list(source.find().sort("_id"))
    assert [row["_id"] for row in database.restored_fixture_history.find({"userId": "alice"})] == ["one"]
    assert database.restored_fixture_receipts.index_information()["expiresAt_1"]["expireAfterSeconds"] == 0
    restored_factor = database.restored_fixture_users.find_one({"_id": "alice"})["mfa"]["secret"]
    assert mfa.secret_from(restored_factor, config, "alice") == secret
    assert security_audit.view_record(config, database.restored_fixture_audit.find_one())["integrity"] == "verified"
    with pytest.raises(DuplicateKeyError):
        database.restored_fixture_users.insert_one({"email": "alice@example.org"})

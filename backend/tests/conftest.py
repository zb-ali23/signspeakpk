import os
from unittest.mock import Mock
from uuid import uuid4

import mongomock
import httpx
import pytest
from cryptography.fernet import Fernet
from pymongo import MongoClient

from backend import account_mail, password_policy


@pytest.fixture(autouse=True)
def test_host(monkeypatch):
    monkeypatch.setenv("SSP_TRUSTED_HOSTS", "testserver")


@pytest.fixture(autouse=True)
def mfa_test_key(monkeypatch):
    monkeypatch.setenv("SSP_MFA_ENCRYPTION_KEYS", Fernet.generate_key().decode())


@pytest.fixture(autouse=True)
def account_mail_sender(monkeypatch):
    sender = Mock()
    monkeypatch.setenv("SSP_SMTP_HOST", "mail.example.org")
    monkeypatch.setenv("SSP_SMTP_FROM", "support@example.org")
    monkeypatch.delenv("SSP_SMTP_USERNAME", raising=False)
    monkeypatch.delenv("SSP_SMTP_PASSWORD", raising=False)
    monkeypatch.setattr(account_mail, "send", sender)
    return sender


@pytest.fixture(autouse=True)
def password_range_lookup(monkeypatch):
    def lookup(url, **kwargs):
        return httpx.Response(200, request=httpx.Request("GET", url), text="A" * 35 + ":0")

    fetch = Mock(side_effect=lookup)
    monkeypatch.setattr(password_policy.httpx, "get", fetch)
    return fetch


@pytest.fixture
def database():
    uri = os.getenv("SSP_TEST_MONGO_URI")
    if not uri:
        yield mongomock.MongoClient(tz_aware=True).test
        return
    name = "ssp_test_" + uuid4().hex
    with MongoClient(uri, tz_aware=True, serverSelectionTimeoutMS=5000) as client:
        try:
            yield client[name]
        finally:
            client.drop_database(name)


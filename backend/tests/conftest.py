import os
from uuid import uuid4

import mongomock
import pytest
from pymongo import MongoClient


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


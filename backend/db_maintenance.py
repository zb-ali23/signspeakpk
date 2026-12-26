"""Report legacy email findings, provision indexes or export the runtime role."""
import argparse
import json

from pymongo.errors import PyMongoError

from .core import Config, EXPIRING_COLLECTIONS, create_indexes, db_client, email_preflight


def runtime_role(database):
    operations = {
        "users": ["find", "insert", "update", "remove"],
        "sessions": ["find", "insert", "update", "remove"],
        "login_attempts": ["find", "insert", "update", "remove"],
        "oauth_states": ["find", "insert", "remove"],
        "pending_registrations": ["find", "insert", "remove"],
        "mfa_enrollments": ["find", "insert", "update", "remove"],
        "workflows": ["find", "insert", "update", "remove"],
        "history": ["find", "insert", "update", "remove"],
        "history_receipts": ["find", "insert", "remove"],
        "feedback": ["insert", "remove"],
        "locks": ["insert", "update"],
        "audit": ["find", "insert"],
    }
    for name in ("users", *EXPIRING_COLLECTIONS):
        operations[name].append("listIndexes")
    return {"role": "signspeakpkRuntime", "roles": [], "privileges": [
        {"resource": {"db": database, "collection": name}, "actions": actions}
        for name, actions in operations.items()
    ]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    action = parser.add_mutually_exclusive_group()
    action.add_argument("--ensure-indexes", action="store_true", help="Create missing application indexes after preflight.")
    action.add_argument("--runtime-role", metavar="DATABASE", help="Print a role definition without connecting to MongoDB.")
    args = parser.parse_args()
    if args.runtime_role is not None:
        if not args.runtime_role.strip():
            parser.error("A database name is required to export the runtime role.")
        print(json.dumps(runtime_role(args.runtime_role), indent=2))
        return
    try:
        config = Config()
        with db_client(config) as client:
            db = client[config.mongo_database]
            findings = email_preflight(db)
            print("Email preflight", " | ".join(f"{name}={count}" for name, count in findings.items()))
            if any(findings.values()):
                raise SystemExit(1)
            if args.ensure_indexes:
                create_indexes(db)
                print("Application indexes are present.")
    except (PyMongoError, RuntimeError, ValueError):
        raise SystemExit("MongoDB maintenance failed. Check configuration, privileges and index definitions.") from None


if __name__ == "__main__":
    main()

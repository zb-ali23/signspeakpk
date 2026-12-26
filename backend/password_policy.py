from hashlib import sha1

import httpx
from fastapi import HTTPException


def check_compromised(password):
    # The Pwned Passwords range protocol uses SHA-1 prefixes. Stored passwords use Argon2id.
    prefix, suffix = fingerprint(password)
    try:
        response = httpx.get(f"https://api.pwnedpasswords.com/range/{prefix}",
                             headers={"Add-Padding": "true"}, timeout=3)
        response.raise_for_status()
        entries = response.text.splitlines()
        if not entries:
            raise ValueError("Empty password range")
        matches = {key: int(count) for key, count in (entry.split(":") for entry in entries)}
        if any(len(key) != 35 or any(char not in "0123456789ABCDEF" for char in key)
               or count < 0 for key, count in matches.items()):
            raise ValueError("Invalid password range")
    except (httpx.HTTPError, ValueError):
        raise HTTPException(503, "Password safety check is temporarily unavailable.") from None
    if matches.get(suffix, 0) > 0:
        raise HTTPException(422, "Choose a password that has not appeared in a data breach.")


def fingerprint(password):
    value = sha1(password.encode("utf-8"), usedforsecurity=False).hexdigest().upper()
    return value[:5], value[5:]

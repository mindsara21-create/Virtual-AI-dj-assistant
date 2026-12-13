
import base64
from pathlib import Path

import psycopg
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
import modal


def read_env():
    values = {}

    env_file = Path(".env.local")

    if not env_file.exists():
        raise FileNotFoundError(".env.local file not found")

    for line in env_file.read_text(
        encoding="utf-8-sig"
    ).splitlines():
        line = line.strip()

        if line and not line.startswith("#") and "=" in line:
            key, value = line.split("=", 1)
            values[key.strip()] = value.strip().strip('"').strip("'")

    return values


def decrypt(payload, key):
    iv, tag, data = [
        base64.b64decode(part)
        for part in payload.split(".")
    ]

    return AESGCM(key).decrypt(
        iv,
        data + tag,
        None
    ).decode().strip()


stage = "Read configuration"

try:
    env = read_env()

    encryption_key = bytes.fromhex(
        env["SETTINGS_ENCRYPTION_KEY"]
    )

    stage = "Connect to Neon"

    with psycopg.connect(
        env["DATABASE_URL"],
        connect_timeout=15
    ) as conn:
        rows = conn.execute(
            """
            SELECT name, value
            FROM app_settings
            WHERE name IN (%s, %s)
            """,
            ("MODAL_TOKEN_ID", "MODAL_TOKEN_SECRET"),
        ).fetchall()

    saved = dict(rows)

    if "MODAL_TOKEN_ID" not in saved:
        raise ValueError("MODAL_TOKEN_ID not found in database")

    if "MODAL_TOKEN_SECRET" not in saved:
        raise ValueError("MODAL_TOKEN_SECRET not found in database")

    print("Neon database: OK")

    stage = "Decrypt credentials"

    token_id = decrypt(
        saved["MODAL_TOKEN_ID"],
        encryption_key
    )

    token_secret = decrypt(
        saved["MODAL_TOKEN_SECRET"],
        encryption_key
    )

    print("Decryption: OK")
    print("Token ID length:", len(token_id))
    print("Token Secret length:", len(token_secret))
    print("Token ID prefix valid:", token_id.startswith("ak-"))
    print("Token Secret prefix valid:", token_secret.startswith("as-"))

    if not token_id.startswith("ak-"):
        raise ValueError("Token ID format is invalid")

    if not token_secret.startswith("as-"):
        raise ValueError("Token Secret format is invalid")

    stage = "Create Modal client"

    client = modal.Client.from_credentials(
        token_id,
        token_secret
    )

    print("Modal client creation: OK")

    stage = "Authenticate with Modal"

    client.hello()

    print("Modal authentication: OK")

    client.close()

except Exception as exc:
    print("Failed stage:", stage)
    print("Error type:", type(exc).__name__)
    print("Error:", str(exc)[:300] or "(No error details)")


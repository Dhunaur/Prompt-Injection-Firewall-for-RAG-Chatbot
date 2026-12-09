"""
pytest configuration, loaded before any test module is imported.

app/auth.py reads several settings from environment variables at import time.
The app gets them at startup; pytest doesn't, so they are provided here:

  1. backend/.env is loaded if python-dotenv is installed (your real settings).
  2. Anything still missing gets a harmless dummy value below.

The tests call the chat handler directly (no real login), so dummies are enough.
If importing the app fails with another KeyError, list every variable auth.py
needs with:   Select-String -Path app\\auth.py -Pattern "environ"
and add each name to TEST_ENV below.
"""
import os
from pathlib import Path

try:
    from dotenv import load_dotenv

    load_dotenv(Path(__file__).resolve().parents[1] / ".env")
except ImportError:
    pass

TEST_ENV = {
    "ADMIN_JWT_SECRET": "test-only-secret",
    "ADMIN_USERNAME": "test-admin",
    "ADMIN_PASSWORD": "test-only-password",
}

for _name, _value in TEST_ENV.items():
    os.environ.setdefault(_name, _value)
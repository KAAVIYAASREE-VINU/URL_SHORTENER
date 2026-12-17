import string
import secrets

ALPHABET = string.digits + string.ascii_letters  # 62 chars

def generate_base62(length: int = 6) -> str:
    return "".join(secrets.choice(ALPHABET) for _ in range(length))

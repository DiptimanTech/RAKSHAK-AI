import os
from dotenv import load_dotenv

load_dotenv()

# One suspicious or malicious content hash can add at most this many points
# of risk to a member's safety score.
ATTACK_ATTEMPT_SCORE_PENALTY = 10


class Settings:
    APP_NAME = os.getenv("APP_NAME", "RAKSHAK AI")
    APP_ENV = os.getenv("APP_ENV", "development")
    PORT = int(os.getenv("PORT", "8080"))

    FRONTEND_URL = os.getenv(
        "FRONTEND_URL",
        "http://localhost:8080"
    )

    FIREBASE_PROJECT_ID = os.getenv("FIREBASE_PROJECT_ID", "")

    FIREBASE_SERVICE_ACCOUNT_PATH = os.getenv(
        "FIREBASE_SERVICE_ACCOUNT_PATH", ""
    )


settings = Settings()

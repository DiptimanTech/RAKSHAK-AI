import unittest

from app.services.attack_event_service import (
    AttackEventService,
    attack_event_id,
    content_hash_for_user,
    risk_band_for_score,
    safety_score_for_attempts,
)


class SafetyScoreTests(unittest.TestCase):
    def test_safety_score_boundaries(self):
        self.assertEqual(safety_score_for_attempts(0), 100)
        self.assertEqual(safety_score_for_attempts(3), 70)
        self.assertEqual(safety_score_for_attempts(12), 0)

    def test_risk_bands_match_requested_score_ranges(self):
        self.assertEqual(risk_band_for_score(80), "low")
        self.assertEqual(risk_band_for_score(79), "medium")
        self.assertEqual(risk_band_for_score(60), "medium")
        self.assertEqual(risk_band_for_score(59), "high")
        self.assertEqual(risk_band_for_score(40), "high")
        self.assertEqual(risk_band_for_score(39), "critical")


class AttackEventIdentityTests(unittest.TestCase):
    def test_same_user_and_content_produce_the_same_deduplication_key(self):
        digest = content_hash_for_user("user-1", "  https://example.test/path  ")
        same_digest = content_hash_for_user("user-1", "https://example.test/path")
        self.assertEqual(digest, same_digest)
        self.assertEqual(attack_event_id("user-1", digest), attack_event_id("user-1", same_digest))

    def test_different_users_produce_separate_content_hashes(self):
        self.assertNotEqual(
            content_hash_for_user("user-1", "https://example.test/path"),
            content_hash_for_user("user-2", "https://example.test/path"),
        )

    def test_personal_and_organization_events_have_separate_deduplication_keys(self):
        digest = content_hash_for_user("user-1", "https://example.test/path")
        self.assertNotEqual(attack_event_id("user-1", digest), attack_event_id("user-1", digest, "org-1"))

    def test_safe_verdict_does_not_record_an_event(self):
        service = object.__new__(AttackEventService)
        self.assertIsNone(service.record_detection(
            user_id="user-1",
            content="https://example.test/path",
            scan_type="url",
            verdict="safe",
        ))


if __name__ == "__main__":
    unittest.main()

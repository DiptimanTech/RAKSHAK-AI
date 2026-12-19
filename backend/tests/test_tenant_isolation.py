import unittest

from fastapi import HTTPException

from app.api.v1.family import _get_family_for_user
from app.services.invitation_service import hash_invitation_token
from app.services.organization_access_service import OrganizationAccessService


class Snapshot:
    def __init__(self, document_id, value):
        self.id = document_id
        self._value = value
        self.exists = value is not None

    def to_dict(self):
        return dict(self._value or {})


class FakeDocument:
    def __init__(self, collection, document_id):
        self.collection = collection
        self.id = document_id

    def get(self):
        return Snapshot(self.id, self.collection.values.get(self.id))

    def update(self, value):
        current = dict(self.collection.values.get(self.id) or {})
        current.update(value)
        self.collection.values[self.id] = current


class FakeCollection:
    def __init__(self, values=None):
        self.values = values if values is not None else {}
        self.filters = []

    def document(self, document_id):
        return FakeDocument(self, document_id)

    def where(self, field, operator, value):
        query = FakeCollection(self.values)
        query.filters = [*self.filters, (field, operator, value)]
        return query

    def stream(self):
        rows = []
        for document_id, value in self.values.items():
            valid = True
            for field, operator, expected in self.filters:
                actual = value.get(field)
                if operator == "==" and actual != expected:
                    valid = False
                elif operator == "array_contains" and expected not in (actual or []):
                    valid = False
                elif operator not in {"==", "array_contains"}:
                    raise AssertionError(f"Unsupported fake query operator: {operator}")
            if valid:
                rows.append(Snapshot(document_id, value))
        return rows


class FakeFirestore:
    def __init__(self, collections):
        self.collections = {name: FakeCollection(values) for name, values in collections.items()}

    def collection(self, name):
        return self.collections.setdefault(name, FakeCollection())


class OrganizationTenantIsolationTests(unittest.TestCase):
    def setUp(self):
        self.db = FakeFirestore({
            "organizations": {
                "org-a": {"name": "A"},
                "org-b": {"name": "B"},
            },
            "organization_departments": {
                "dept-a": {"org_id": "org-a", "name": "Alpha"},
                "dept-b": {"org_id": "org-b", "name": "Beta"},
            },
            "account_access": {
                "employee-a": {"role": "employee", "org_id": "org-a", "department_id": "dept-a", "status": "active", "display_name": "A Employee", "email": "a@gmail.com"},
                "employee-b": {"role": "employee", "org_id": "org-b", "department_id": "dept-b", "status": "active", "display_name": "B Employee", "email": "b@gmail.com"},
            },
            "attack_events": {
                "event-a": {"org_id": "org-a", "user_id": "employee-a", "verdict": "malicious", "type": "url", "scan_types": ["url"]},
                "event-b": {"org_id": "org-b", "user_id": "employee-b", "verdict": "malicious", "type": "qr", "scan_types": ["qr"]},
            },
        })
        self.service = OrganizationAccessService(db=self.db)

    def test_employee_lists_are_scoped_before_serialization(self):
        employees = self.service.list_employee_profiles("org-a")
        self.assertEqual([employee["uid"] for employee in employees], ["employee-a"])
        summaries = self.service.employee_summaries("org-a")
        self.assertEqual([employee["email"] for employee in summaries], ["a@gmail.com"])
        self.assertEqual(summaries[0]["attempts_detected"], 1)

    def test_foreign_department_and_employee_ids_return_404(self):
        for action in (
            lambda: self.service.get_department("org-a", "dept-b"),
            lambda: self.service.get_employee_profile("org-a", "employee-b"),
        ):
            with self.assertRaises(HTTPException) as raised:
                action()
            self.assertEqual(raised.exception.status_code, 404)

    def test_empty_department_risk_matrix_is_zeroed(self):
        matrix = self.service.risk_matrix([])
        self.assertEqual(matrix["total_employees"], 0)
        self.assertEqual({item["percent"] for item in matrix["levels"].values()}, {0})


class FamilyTenantIsolationTests(unittest.TestCase):
    def setUp(self):
        self.db = FakeFirestore({
            "account_access": {"member-x": {"family_id": "family-x"}},
            "families": {
                "family-x": {"owner_uid": "owner-x", "member_uids": ["owner-x", "member-x"]},
                "family-y": {"owner_uid": "owner-y", "member_uids": ["owner-y", "member-y"]},
            },
        })

    def test_member_cannot_read_another_family(self):
        with self.assertRaises(HTTPException) as raised:
            _get_family_for_user(self.db, "family-y", {"uid": "member-x"})
        self.assertEqual(raised.exception.status_code, 404)

    def test_member_can_read_only_the_family_in_their_profile(self):
        family_ref, family = _get_family_for_user(self.db, "family-x", {"uid": "member-x"})
        self.assertEqual(family_ref.id, "family-x")
        self.assertIn("member-x", family["member_uids"])


class InvitationTokenTests(unittest.TestCase):
    def test_database_key_is_a_hash_not_the_raw_invite_token(self):
        token = "random-one-time-token-value"
        digest = hash_invitation_token(token)
        self.assertNotEqual(digest, token)
        self.assertEqual(len(digest), 64)


if __name__ == "__main__":
    unittest.main()

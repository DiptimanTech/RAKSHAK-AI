from types import SimpleNamespace
from unittest import IsolatedAsyncioTestCase
from unittest.mock import patch

from fastapi import HTTPException

from app import dependencies
from app.services.account_access_service import legacy_role_from_claims
from app.services.audit_service import audit_admin_mutation


class LegacyRoleMappingTests(IsolatedAsyncioTestCase):
    def test_existing_admin_claim_is_not_promoted_to_super_admin(self):
        self.assertEqual(legacy_role_from_claims({"admin": True}), "legacy_admin")

    def test_existing_support_claim_is_preserved(self):
        self.assertEqual(legacy_role_from_claims({"support": True}), "support")

    def test_unprivileged_account_defaults_to_customer(self):
        self.assertEqual(legacy_role_from_claims({}), "customer")


class AuthenticatedRequestAccessTests(IsolatedAsyncioTestCase):
    async def _request_user(self, access_record, claims=None, path="/api/v1/auth/session"):
        with (
            patch("app.dependencies.initialize_firebase", return_value=object()),
            patch("app.dependencies.firebase_admin.get_app", return_value=object()),
            patch("app.dependencies.auth.verify_id_token", return_value={"uid": "user-1", **(claims or {})}) as verify,
            patch("app.dependencies.ensure_account_access", return_value=access_record),
        ):
            request = SimpleNamespace(url=SimpleNamespace(path=path))
            user = await dependencies.get_current_user(
                request,
                SimpleNamespace(credentials="test-id-token"),
            )
        verify.assert_called_once()
        self.assertTrue(verify.call_args.kwargs["check_revoked"])
        return user

    async def test_database_role_overrides_stale_firebase_admin_claim(self):
        user = await self._request_user(
            {"role": "employee", "status": "active", "org_id": "org-1", "department_id": "dept-1"},
            {"admin": True},
        )
        self.assertEqual(user["role"], "employee")
        self.assertFalse(user["admin"])
        self.assertEqual(user["org_id"], "org-1")

    async def test_blocked_account_is_rejected_on_authenticated_request(self):
        with (
            patch("app.dependencies.initialize_firebase", return_value=object()),
            patch("app.dependencies.firebase_admin.get_app", return_value=object()),
            patch("app.dependencies.auth.verify_id_token", return_value={"uid": "user-1"}),
            patch("app.dependencies.ensure_account_access", return_value={"role": "customer", "status": "blocked"}),
        ):
            with self.assertRaises(HTTPException) as raised:
                await dependencies.get_current_user(
                    SimpleNamespace(url=SimpleNamespace(path="/api/v1/auth/session")),
                    SimpleNamespace(credentials="test-id-token"),
                )

        self.assertEqual(raised.exception.status_code, 403)
        self.assertEqual(raised.exception.detail["code"], "account_blocked")

    async def test_org_admin_guard_requires_database_role_and_org_id(self):
        with self.assertRaises(HTTPException) as raised:
            await dependencies.get_current_org_admin({"role": "org_admin", "org_id": None})
        self.assertEqual(raised.exception.status_code, 403)

        admin = await dependencies.get_current_org_admin({"role": "org_admin", "org_id": "org-1"})
        self.assertEqual(admin["org_id"], "org-1")

    async def test_employees_are_not_family_accounts(self):
        with self.assertRaises(HTTPException) as raised:
            await dependencies.get_current_family_user({"role": "employee", "org_id": "org-1"})
        self.assertEqual(raised.exception.status_code, 403)

    async def test_temporary_password_account_is_limited_to_session_and_password_change(self):
        with (
            patch("app.dependencies.initialize_firebase", return_value=object()),
            patch("app.dependencies.firebase_admin.get_app", return_value=object()),
            patch("app.dependencies.auth.verify_id_token", return_value={"uid": "employee-1"}),
            patch("app.dependencies.ensure_account_access", return_value={"role": "employee", "status": "active", "password_change_required": True}),
        ):
            with self.assertRaises(HTTPException) as raised:
                await dependencies.get_current_user(
                    SimpleNamespace(url=SimpleNamespace(path="/api/v1/organization/my-profile")),
                    SimpleNamespace(credentials="test-id-token"),
                )
        self.assertEqual(raised.exception.status_code, 403)
        self.assertEqual(raised.exception.detail["code"], "password_change_required")


class AdminAuditDependencyTests(IsolatedAsyncioTestCase):
    async def test_read_request_passes_through_without_writing_audit_record(self):
        request = SimpleNamespace(method="GET", scope={}, url=SimpleNamespace(path="/api/v1/admin/me"))
        generator = audit_admin_mutation(request, actor={"uid": "admin-1"})
        self.assertIsNone(await generator.__anext__())
        with self.assertRaises(StopAsyncIteration):
            await generator.__anext__()


if __name__ == "__main__":
    import unittest

    unittest.main()

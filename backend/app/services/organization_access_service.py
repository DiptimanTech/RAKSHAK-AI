"""Central organization scoping for all organization data access."""

from fastapi import HTTPException, status

from app.integrations.firebase_admin import get_firestore_client
from app.services.account_access_service import ACCOUNT_ACCESS_COLLECTION
from app.services.attack_event_service import AttackEventService, risk_band_for_score, safety_score_for_attempts


class OrganizationAccessService:
    DEPARTMENTS_COLLECTION = "organization_departments"

    def __init__(self, db=None):
        self.db = db or get_firestore_client()
        if self.db is None:
            raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Organization database is unavailable.")

    @staticmethod
    def org_id_for_admin(current_user: dict) -> str:
        org_id = current_user.get("org_id")
        if current_user.get("role") != "org_admin" or not isinstance(org_id, str) or not org_id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Organization-administrator access required.")
        return org_id

    def get_org(self, org_id: str) -> dict:
        snapshot = self.db.collection("organizations").document(org_id).get()
        if not snapshot.exists:
            raise HTTPException(status_code=404, detail="Organization not found.")
        organization = snapshot.to_dict() or {}
        organization["organization_id"] = snapshot.id
        return organization

    def list_departments(self, org_id: str) -> list[dict]:
        documents = self.db.collection(self.DEPARTMENTS_COLLECTION).where("org_id", "==", org_id).stream()
        departments = []
        for document in documents:
            department = document.to_dict() or {}
            department["department_id"] = document.id
            departments.append(department)
        departments.sort(key=lambda item: item.get("name", "").casefold())
        return departments

    def get_department(self, org_id: str, department_id: str) -> dict:
        snapshot = self.db.collection(self.DEPARTMENTS_COLLECTION).document(department_id).get()
        if not snapshot.exists:
            raise HTTPException(status_code=404, detail="Department not found.")
        department = snapshot.to_dict() or {}
        if department.get("org_id") != org_id:
            raise HTTPException(status_code=404, detail="Department not found.")
        department["department_id"] = snapshot.id
        return department

    def list_employee_profiles(self, org_id: str) -> list[dict]:
        # Tenant filtering is always applied in this central repository before
        # any caller can search, sort, count, or serialize employee records.
        documents = self.db.collection(ACCOUNT_ACCESS_COLLECTION).where("org_id", "==", org_id).stream()
        employees = []
        for document in documents:
            employee = document.to_dict() or {}
            if employee.get("role") != "employee":
                continue
            employee["uid"] = document.id
            employees.append(employee)
        return employees

    def get_employee_profile(self, org_id: str, employee_uid: str) -> dict:
        snapshot = self.db.collection(ACCOUNT_ACCESS_COLLECTION).document(employee_uid).get()
        if not snapshot.exists:
            raise HTTPException(status_code=404, detail="Employee not found.")
        employee = snapshot.to_dict() or {}
        if employee.get("role") != "employee" or employee.get("org_id") != org_id:
            raise HTTPException(status_code=404, detail="Employee not found.")
        employee["uid"] = snapshot.id
        return employee

    def employee_summaries(self, org_id: str, employees: list[dict] | None = None) -> list[dict]:
        employees = employees if employees is not None else self.list_employee_profiles(org_id)
        grouped: dict[str, list[dict]] = {}
        for document in self.db.collection(AttackEventService.COLLECTION_NAME).where("org_id", "==", org_id).stream():
            event = document.to_dict() or {}
            if event.get("verdict") not in AttackEventService.COUNTED_VERDICTS:
                continue
            grouped.setdefault(event.get("user_id", ""), []).append(event)

        departments = {item["department_id"]: item.get("name", "") for item in self.list_departments(org_id)}
        results = []
        for employee in employees:
            events = grouped.get(employee["uid"], [])
            attempts = len(events)
            score = safety_score_for_attempts(attempts)
            attack_types: dict[str, int] = {}
            for event in events:
                for scan_type in event.get("scan_types") or [event.get("type", "unknown")]:
                    attack_types[scan_type] = attack_types.get(scan_type, 0) + 1
            results.append({
                "uid": employee["uid"],
                "name": employee.get("display_name") or "Employee",
                "username": employee.get("username"),
                "email": employee.get("email"),
                "department_id": employee.get("department_id"),
                "department": departments.get(employee.get("department_id"), "Unassigned"),
                "attempts_detected": attempts,
                "safety_score": score,
                "risk_percent": 100 - score,
                "risk_band": risk_band_for_score(score),
                "status": employee.get("status", "active"),
                "attack_types": attack_types,
            })
        return results

    @staticmethod
    def risk_matrix(employees: list[dict]) -> dict:
        levels = ("low", "medium", "high", "critical")
        total = len(employees)
        counts = {level: 0 for level in levels}
        for employee in employees:
            level = employee.get("risk_band")
            if level in counts:
                counts[level] += 1
        return {
            "total_employees": total,
            "levels": {
                level: {
                    "count": counts[level],
                    "percent": round((counts[level] / total) * 100, 1) if total else 0,
                }
                for level in levels
            },
        }

    def get_admin_summary(self, current_user: dict) -> dict:
        org_id = self.org_id_for_admin(current_user)
        organization = self.get_org(org_id)
        employees = self.employee_summaries(org_id)
        departments = self.list_departments(org_id)
        department_rows = []
        for department in departments:
            department_employees = [item for item in employees if item.get("department_id") == department["department_id"]]
            department_rows.append({
                **department,
                "risk_matrix": self.risk_matrix(department_employees),
            })
        return {
            "organization": {
                "organization_id": org_id,
                "name": organization.get("name", "Organization"),
            },
            "departments": department_rows,
            "employees": employees,
            "risk_matrix": self.risk_matrix(employees),
        }

    def get_employee_summary(self, current_user: dict) -> dict:
        if current_user.get("role") != "employee" or not current_user.get("org_id"):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Organization employee access required.")
        org_id = current_user["org_id"]
        employee = self.get_employee_profile(org_id, current_user["uid"])
        summary = next(
            item for item in self.employee_summaries(org_id, [employee])
            if item["uid"] == current_user["uid"]
        )
        return {
            "organization": {"organization_id": org_id, "name": self.get_org(org_id).get("name", "Organization")},
            "employee": summary,
        }

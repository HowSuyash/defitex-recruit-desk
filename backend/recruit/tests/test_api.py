from rest_framework.test import APITestCase

from recruit.models import Activity

from .helpers import make_world


class CandidatePermissionTests(APITestCase):
    def setUp(self):
        self.w = make_world()

    def as_user(self, name):
        self.client.force_authenticate(self.w[name])

    def test_everyone_can_read(self):
        self.as_user("viewer")
        response = self.client.get("/api/candidates/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data), 2)
        self.assertFalse(any(c["can_edit"] for c in response.data))

    def test_viewer_cannot_edit(self):
        self.as_user("viewer")
        response = self.client.patch(f"/api/candidates/{self.w['priya'].id}/", {"notes": "hi"})
        self.assertEqual(response.status_code, 403)

    def test_recruiter_edits_only_own_jobs(self):
        self.as_user("riya")
        ok = self.client.post(f"/api/candidates/{self.w['priya'].id}/move/", {"stage": "interview"})
        self.assertEqual(ok.status_code, 200)
        denied = self.client.post(f"/api/candidates/{self.w['rohan'].id}/move/", {"stage": "offer"})
        self.assertEqual(denied.status_code, 403)
        self.w["rohan"].refresh_from_db()
        self.assertEqual(self.w["rohan"].stage, "interview")

    def test_recruiter_cannot_move_candidate_to_someone_elses_job(self):
        self.as_user("riya")
        response = self.client.patch(f"/api/candidates/{self.w['priya'].id}/", {"job": self.w["frontend"].id})
        self.assertEqual(response.status_code, 403)

    def test_stage_rules(self):
        self.as_user("riya")
        priya = self.w["priya"]
        back = self.client.post(f"/api/candidates/{priya.id}/move/", {"stage": "applied"})
        self.assertEqual(back.status_code, 400)  # recruiters cannot move backwards
        self.client.post(f"/api/candidates/{priya.id}/move/", {"stage": "rejected"})
        reopen = self.client.post(f"/api/candidates/{priya.id}/move/", {"stage": "screening"})
        self.assertEqual(reopen.status_code, 400)  # rejected is final for recruiters

        self.as_user("admin")
        admin_reopen = self.client.post(f"/api/candidates/{priya.id}/move/", {"stage": "screening"})
        self.assertEqual(admin_reopen.status_code, 200)  # admins can correct mistakes

    def test_changes_are_audited(self):
        self.as_user("riya")
        self.client.post(f"/api/candidates/{self.w['priya'].id}/move/", {"stage": "interview"})
        activity = Activity.objects.get(candidate=self.w["priya"])
        self.assertEqual(activity.actor, self.w["riya"])
        self.assertEqual(activity.changes["stage"], ["screening", "interview"])

    def test_filters(self):
        self.as_user("viewer")
        soon = self.client.get("/api/candidates/", {"max_notice_days": 30})
        self.assertEqual([c["full_name"] for c in soon.data], ["Priya Nair"])

    def test_only_admins_manage_jobs_and_imports(self):
        self.as_user("riya")
        self.assertEqual(self.client.post("/api/jobs/", {"title": "X"}).status_code, 403)
        self.assertEqual(self.client.post("/api/import/candidates/", {}).status_code, 403)

    def test_login_returns_token_and_role(self):
        self.w["riya"].set_password("pw-12345")
        self.w["riya"].save()
        response = self.client.post("/api/auth/login/", {"username": "riya", "password": "pw-12345"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["user"]["role"], "recruiter")
        self.assertTrue(response.data["token"])

from decimal import Decimal

from django.test import SimpleTestCase, TestCase
from rest_framework.test import APITestCase

from intelligence.matching import analyze, compare_candidates, rank_candidates
from intelligence.requirements import analyze_description, merge_llm_suggestions
from intelligence.skills import canonical, find_skills, parse_skill_list
from recruit.models import Candidate, Job
from recruit.tests.helpers import make_world


class SkillVocabularyTests(SimpleTestCase):
    def test_aliases_map_to_one_name(self):
        self.assertEqual(parse_skill_list("react.js, Python; postgres, PYTHON"), ["React", "Python", "PostgreSQL"])
        self.assertEqual(canonical("Some Niche Tool"), "Some Niche Tool")  # unknown skills keep their spelling

    def test_whole_word_matching(self):
        found = [h.skill for h in find_skills("Built with MySQL and JavaScript; Node.js backend")]
        self.assertEqual(found, ["MySQL", "JavaScript", "Node.js"])  # no SQL inside MySQL, no Java inside JavaScript

    def test_longest_alias_wins(self):
        found = [h.skill for h in find_skills("Strong in Django REST Framework")]
        self.assertEqual(found, ["Django REST Framework"])


class JobDescriptionTests(SimpleTestCase):
    JD = (
        "Requirements\n- 3+ years of experience with Python and Django.\n- Solid SQL.\n"
        "- B.Tech in Computer Science.\n\nNice to have\n- Docker and AWS.\n\nLocation: Gurgaon, hybrid."
    )

    def test_rules_extract_required_preferred_experience_and_qualifications(self):
        r = analyze_description(self.JD)
        self.assertEqual([i["skill"] for i in r["required_skills"]], ["Python", "Django", "SQL"])
        self.assertEqual([i["skill"] for i in r["preferred_skills"]], ["Docker", "AWS"])
        self.assertEqual(r["min_experience_years"], 3)
        self.assertIn("B.Tech in Computer Science.", r["qualifications"])
        self.assertTrue(any("Gurgaon" in o for o in r["other_requirements"]))
        # every skill carries the sentence it came from
        self.assertIn("Python", r["required_skills"][0]["evidence"])

    def test_llm_suggestions_are_kept_only_if_grounded(self):
        r = analyze_description(self.JD)
        merge_llm_suggestions(self.JD, r, {
            "required_skills": ["Kubernetes", "python"],      # Kubernetes is not in the JD
            "min_experience_years": 3,
            "qualifications": ["PhD from a top university"],  # invented
            "other_requirements": ["hybrid"],
        })
        skills = [i["skill"] for i in r["required_skills"]]
        self.assertNotIn("Kubernetes", skills)
        self.assertEqual(skills.count("Python"), 1)
        dropped = {d["value"] for d in r["dropped"]}
        self.assertEqual(dropped, {"Kubernetes", "PhD from a top university"})


class MatchingTests(TestCase):
    def setUp(self):
        self.job = Job.objects.create(
            title="Python Developer", required_skills="Python, Django, SQL, Docker",
            preferred_skills="AWS", min_experience_years=Decimal("3"), qualifications="B.Tech in Computer Science",
        )

    def candidate(self, **fields):
        defaults = {"full_name": "Asha", "email": f"{len(fields)}-{id(fields)}@x.com", "job": self.job}
        return Candidate.objects.create(**{**defaults, **fields})

    def test_score_is_explained_and_evidence_is_quoted(self):
        c = self.candidate(skills="Python, PostgreSQL", experience_years=4, education="B.Tech Computer Science",
                           notes="Ran Django services in production")
        a = analyze(c, self.job)
        by_skill = {m["skill"]: m for m in a["matched_skills"]}
        self.assertEqual(by_skill["Python"]["source"], "listed skills")
        self.assertEqual(by_skill["Django"]["source"], "recruiter notes")
        self.assertIn("Django services", by_skill["Django"]["quote"])
        self.assertEqual(by_skill["SQL"]["kind"], "implied")            # via PostgreSQL, half credit
        self.assertEqual(by_skill["SQL"]["via"], "PostgreSQL")
        self.assertEqual([m["skill"] for m in a["missing_skills"]], ["Docker", "AWS"])
        # required 2.5/4*55 + preferred 0 + experience 20 + qualifications 10 = 64.4 of 100
        self.assertEqual(a["score"], 64)
        self.assertEqual(a["coverage"], 100)

    def test_unknown_experience_is_missing_info_not_a_penalty(self):
        known = analyze(self.candidate(skills="Python", experience_years=5), self.job)
        unknown = analyze(self.candidate(skills="Python"), self.job)
        self.assertGreater(unknown["score"], 0)
        self.assertLess(unknown["coverage"], known["coverage"])
        kinds = {g["text"].split(" (")[0]: g["kind"] for g in unknown["gaps"]}
        self.assertEqual(kinds["Experience not recorded"], "missing_info")

    def test_too_little_experience_is_negative_evidence(self):
        a = analyze(self.candidate(skills="Python", experience_years=1), self.job)
        self.assertIn({"kind": "negative_evidence", "text": "1 years of experience recorded; the job asks for 3+"}, a["gaps"])

    def test_degree_name_alone_does_not_match_the_field(self):
        def qualification(education, job=self.job):
            a = analyze(self.candidate(skills="Python", education=education), job)
            return next(c["score"] for c in a["components"] if c["name"] == "Qualifications")

        self.assertEqual(qualification("B.Tech Computer Science"), 1.0)
        self.assertEqual(qualification("B.Tech Mechanical"), 0.5)   # right level, different field
        any_engineering = Job.objects.create(title="Graduate Engineer", required_skills="Python",
                                             qualifications="B.E. in any engineering discipline")
        self.assertEqual(qualification("B.E. Mechanical", any_engineering), 1.0)
        self.assertEqual(qualification("B.Sc Computer Science", any_engineering), 0.5)

    def test_no_skill_data_is_not_scored(self):
        a = analyze(self.candidate(experience_years=10), self.job)
        self.assertIsNone(a["score"])
        self.assertEqual(a["gaps"][0]["kind"], "missing_info")

    def test_identity_and_location_never_change_the_score(self):
        base = dict(skills="Python, Django", experience_years=3, education="B.Tech CS")
        a = analyze(self.candidate(full_name="Priya Nair", location="Mumbai", source="Referral", **base), self.job)
        b = analyze(self.candidate(full_name="Mohammed Irfan", location="Delhi", source="Naukri",
                                   notice_period_days=90, **base), self.job)
        self.assertEqual(a["score"], b["score"])

    def test_job_without_requirements_cannot_score(self):
        empty = Job.objects.create(title="Empty")
        self.assertIsNone(analyze(self.candidate(skills="Python"), empty)["score"])

    def test_ranking_orders_by_score_and_lists_unscorable_last(self):
        self.candidate(full_name="Strong", skills="Python, Django, SQL, Docker", experience_years=4)
        self.candidate(full_name="Weak", skills="Python", experience_years=1)
        self.candidate(full_name="No data")
        self.candidate(full_name="Rejected", skills="Python, Django, SQL, Docker", stage="rejected")
        ranking = rank_candidates(self.job)
        self.assertEqual([r["name"] for r in ranking], ["Strong", "Weak", "No data"])  # closed excluded by default
        self.assertEqual([r["rank"] for r in ranking], [1, 2, 3])
        self.assertIsNone(ranking[-1]["score"])
        self.assertIn("Rejected", [r["name"] for r in rank_candidates(self.job, include_closed=True)])

    def test_compare_builds_a_requirement_matrix(self):
        a = self.candidate(full_name="A", skills="Python, Docker")
        b = self.candidate(full_name="B", skills="MySQL")
        result = compare_candidates(self.job, [a, b])
        rows = {r["requirement"]: r["cells"] for r in result["rows"]}
        self.assertEqual(rows["Docker"][a.id]["status"], "direct")
        self.assertEqual(rows["Docker"][b.id]["status"], "not_found")
        self.assertEqual(rows["SQL"][b.id]["status"], "implied")


class IntelligenceApiTests(APITestCase):
    def setUp(self):
        self.w = make_world()
        self.w["backend"].required_skills = "Python, Django"
        self.w["backend"].save()
        self.w["priya"].skills = "Python"
        self.w["priya"].save()

    def test_ranking_and_match_endpoints(self):
        self.client.force_authenticate(self.w["viewer"])
        ranking = self.client.get(f"/api/intelligence/jobs/{self.w['backend'].id}/ranking/")
        self.assertEqual(ranking.status_code, 200)
        self.assertEqual(ranking.data["ranking"][0]["name"], "Priya Nair")
        match = self.client.get("/api/intelligence/match/", {"job": self.w["backend"].id, "candidate": self.w["priya"].id})
        self.assertEqual(match.data["score"], 50)

    def test_compare_validates_ids(self):
        self.client.force_authenticate(self.w["viewer"])
        bad = self.client.get("/api/intelligence/compare/", {"job": self.w["backend"].id, "candidates": "1"})
        self.assertEqual(bad.status_code, 400)
        missing = self.client.get("/api/intelligence/compare/", {"job": self.w["backend"].id, "candidates": "1,99999"})
        self.assertEqual(missing.status_code, 404)

    def test_analyze_job_suggests_without_saving(self):
        self.client.force_authenticate(self.w["riya"])
        response = self.client.post("/api/intelligence/analyze-job/", {"description": "Must know Kafka and Go"})
        self.assertEqual([s["skill"] for s in response.data["required_skills"]], ["Kafka"])  # "Go" alone is too ambiguous
        self.w["backend"].refresh_from_db()
        self.assertEqual(self.w["backend"].required_skills, "Python, Django")  # nothing saved
        self.client.force_authenticate(self.w["viewer"])
        self.assertEqual(self.client.post("/api/intelligence/analyze-job/", {"description": "x"}).status_code, 403)

    def test_recruiter_can_edit_requirements_of_own_job_only(self):
        self.client.force_authenticate(self.w["riya"])
        ok = self.client.patch(f"/api/jobs/{self.w['backend'].id}/", {"required_skills": "Python"})
        self.assertEqual(ok.status_code, 200)
        other = self.client.patch(f"/api/jobs/{self.w['frontend'].id}/", {"required_skills": "React"})
        self.assertEqual(other.status_code, 403)
        owner_change = self.client.patch(f"/api/jobs/{self.w['backend'].id}/", {"recruiter": self.w["kabir"].id})
        self.assertEqual(owner_change.status_code, 403)

from datetime import date
from decimal import Decimal
from pathlib import Path

from django.conf import settings
from django.test import SimpleTestCase, TestCase

from recruit.cleaning import (clean_csv, clean_email, clean_name, clean_phone, normalize_header, parse_date,
                              parse_experience, parse_notice_period, parse_stage)
from recruit.importer import run_import
from recruit.models import Candidate, Job

from .helpers import make_user


class FieldCleanerTests(SimpleTestCase):
    def test_names(self):
        self.assertEqual(clean_name("  priya NAIR ")[0], "Priya Nair")
        self.assertEqual(clean_name("McKenzie O'Brien")[0], "McKenzie O'Brien")  # mixed case is left alone
        self.assertEqual(clean_name("Asha Rao")[1], "")  # nothing to fix, nothing reported

    def test_emails(self):
        self.assertEqual(clean_email(" Priya.Nair@Gmail.com ")[0], "priya.nair@gmail.com")
        self.assertEqual(clean_email("mailto:a@b.co")[0], "a@b.co")
        value, note = clean_email("karan.mehta@gmail")
        self.assertIsNone(value)
        self.assertIn("invalid", note)

    def test_phones(self):
        self.assertEqual(clean_phone("98765 43210")[0], "+919876543210")
        self.assertEqual(clean_phone("+91-9123456780")[0], "+919123456780")
        self.assertEqual(clean_phone("09988776655")[0], "+919988776655")
        self.assertEqual(clean_phone("+44 20 7946 0958")[0], "+442079460958")
        self.assertEqual(clean_phone("12345")[0], "")

    def test_notice_periods(self):
        cases = {
            "30 days": 30, "30": 30, "Immediate": 0, "serving notice": 0, "1 month": 30,
            "2 months": 60, "2 weeks": 14, "15-30 days": 30, "N/A": None, "": None,
        }
        for raw, expected in cases.items():
            with self.subTest(raw=raw):
                self.assertEqual(parse_notice_period(raw)[0], expected)
        self.assertEqual(parse_notice_period("30 days")[1], "")  # already clean

    def test_experience(self):
        cases = {"4 yrs": "4", "2.5": "2.5", "fresher": "0", "2y 6m": "2.5", "four years": "4", "3+ years": "3"}
        for raw, expected in cases.items():
            with self.subTest(raw=raw):
                self.assertEqual(parse_experience(raw)[0], Decimal(expected))
        self.assertIsNone(parse_experience("lots")[0])
        self.assertEqual(parse_experience("4")[1], "")

    def test_stages(self):
        cases = {"Interview": "interview", "intvw": "interview", "Offer Sent": "offer", "L2 done": "interview",
                 "Offer declined": "rejected", "Phone Screen": "screening", "": "applied", "??": "applied"}
        for raw, expected in cases.items():
            with self.subTest(raw=raw):
                self.assertEqual(parse_stage(raw)[0], expected)

    def test_dates_are_day_first(self):
        self.assertEqual(parse_date("03/11/2026")[0], date(2026, 11, 3))
        self.assertEqual(parse_date("Nov 2, 2026")[0], date(2026, 11, 2))
        self.assertEqual(parse_date("8-Nov-26")[0], date(2026, 11, 8))
        self.assertIsNone(parse_date("31/02/2026")[0])

    def test_headers(self):
        self.assertEqual(normalize_header(" E-mail "), "email")
        self.assertEqual(normalize_header("Candidate Name"), "full_name")
        self.assertIsNone(normalize_header("Internal ID"))


class CleanCsvTests(SimpleTestCase):
    def test_duplicates_merge_without_overwriting(self):
        csv_text = (
            "Name,Email,Phone,Notice,Remarks\n"
            "Rahul Verma,rahul@x.com,9123456780,Immediate,\n"
            "rahul verma,RAHUL@X.COM,,60 days,Prefers hybrid\n"
            "Rahul V,other@x.com,+91 91234 56780,,\n"
        )
        rows, _ = clean_csv(csv_text)
        self.assertEqual([r.status for r in rows], ["fixed", "merged", "merged"])
        first = rows[0].data
        self.assertEqual(first["notice_period_days"], 0)       # not overwritten by the duplicate's 60
        self.assertIn("Prefers hybrid", first["notes"])         # but gaps are filled
        self.assertIn("other@x.com", first["notes"])            # and the second email is not lost

    def test_rows_without_name_or_contact_are_skipped_with_reason(self):
        rows, _ = clean_csv("Name,Email,Phone\n,a@b.co,\nSneha,,\n,,\n")
        self.assertEqual([(r.status, r.reason[:7]) for r in rows], [("skipped", "no name"), ("skipped", "no vali")])


class SampleFileImportTests(TestCase):
    def test_sample_csv_imports_and_never_duplicates(self):
        admin = make_user("admin", "admin")
        Job.objects.create(title="Backend Engineer (Django)")
        text = (Path(settings.BASE_DIR).parent / "sample_data" / "candidates_messy.csv").read_text(encoding="utf-8")

        preview = run_import(admin, text, commit=False)
        self.assertEqual(Candidate.objects.count(), 0)  # preview writes nothing
        self.assertEqual(preview["counts"]["merged"], 2)
        self.assertEqual(preview["counts"]["skipped"], 2)

        report = run_import(admin, text, commit=True)
        self.assertEqual(Candidate.objects.count(), report["will_import"])
        # "backend engineer (django)" matched the existing job despite different casing
        self.assertEqual(Job.objects.filter(title__iexact="backend engineer (django)").count(), 1)

        again = run_import(admin, text, commit=True)
        self.assertEqual(again["will_import"], 0)  # a second import skips everyone already there
        self.assertEqual(Candidate.objects.count(), report["will_import"])

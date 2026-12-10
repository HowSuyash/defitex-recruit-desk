from django.test import SimpleTestCase

from assistant.retrieval import bm25_rank, chunk_text, extract_text, UnsupportedFile


class ChunkingTests(SimpleTestCase):
    def test_passages_keep_their_heading(self):
        chunks = chunk_text("# Policy\nIntro.\n\n## Offers\nOffers last 7 days.\n\n## Referrals\nBonus is paid.")
        self.assertEqual([h for h, _ in chunks], ["Policy", "Offers", "Referrals"])
        self.assertEqual(chunks[1][1], "Offers last 7 days.")

    def test_long_sections_are_split(self):
        text = "## Long\n" + "\n\n".join("word " * 60 for _ in range(10))
        chunks = chunk_text(text)
        self.assertGreater(len(chunks), 1)
        self.assertTrue(all(h == "Long" for h, _ in chunks))

    def test_rejects_unsupported_files(self):
        with self.assertRaises(UnsupportedFile):
            extract_text("resume.docx", b"...")


class RankingTests(SimpleTestCase):
    passages = [
        (1, "Notice period: candidates who can join within 30 days are preferred."),
        (2, "Referral bonus: engineering referrals earn INR 25,000."),
        (3, "Offers are valid for 7 calendar days."),
    ]

    def test_most_relevant_passage_first(self):
        hits = bm25_rank("what is the referral bonus for engineers", self.passages)
        self.assertEqual(hits[0].chunk_id, 2)

    def test_stemming_matches_word_forms(self):
        hits = bm25_rank("joining notice periods", self.passages)
        self.assertEqual(hits[0].chunk_id, 1)

    def test_unrelated_query_returns_nothing(self):
        self.assertEqual(bm25_rank("salary band", self.passages), [])

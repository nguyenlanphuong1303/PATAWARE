import unittest

from app.services.pii_redactor import PiiRedactor as P


class TestPiiRedactor(unittest.TestCase):
    def che(self, s):
        return P.redact(s)[0]

    def test_cccd_cmnd(self):
        out = self.che("CCCD 079123456789, CMND 123456789")
        self.assertNotIn("079123456789", out)
        self.assertNotIn("123456789", out.replace("789", "", 0).replace("[CMND:******789]", ""))
        self.assertIn("[CCCD:*********789]", out)
        self.assertIn("[CMND:******789]", out)

    def test_phone_formats(self):
        for s in ["0987654321", "0987 654 321", "0987.654.321", "0987-654-321", "+84987654321", "+84 987 654 321"]:
            out = self.che(f"Gọi {s} ngay")
            self.assertIn("[SĐT:", out, s)
            self.assertNotIn("987", out.replace("321", ""), s)

    def test_bank_with_and_without_keyword(self):
        self.assertIn("[STK:*******756]", self.che("stk: 1029384756"))
        self.assertTrue(self.che("chuyển khoản 1029384756 Techcombank").startswith("chuyển khoản [STK:"))
        self.assertNotIn("9704123412341234", self.che("thẻ 9704123412341234"))

    def test_email(self):
        out = self.che("mail abc.def@gmail.com")
        self.assertIn("@gmail.com", out)
        self.assertNotIn("abc.def", out)

    def test_money_not_redacted(self):
        for s in ["mất 500000000 đồng", "mất 1000000000 vnd", "mất 200000000đ"]:
            self.assertNotIn("[", self.che(s), s)

    def test_no_double_redaction_and_numbered(self):
        text = "CCCD 079123456789 SĐT 0987654321 stk 1029384756 a@b.com"
        red, tm, rec = P.redact_numbered(text)
        self.assertEqual(set(tm), {"[CCCD_1]", "[SĐT_1]", "[STK_1]", "[EMAIL_1]"})
        self.assertEqual(P.restore_numbered(red, tm), text)
        self.assertEqual(len(rec), 4)

    def test_plain_text_untouched(self):
        s = "Tôi bị lừa qua Zalo lúc 10h30, ngày 12/05"
        self.assertEqual(self.che(s), s)


if __name__ == "__main__":
    unittest.main()

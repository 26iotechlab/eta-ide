import unittest

from validators import is_email, is_strong_password


class EmailTests(unittest.TestCase):
    def test_good(self):
        self.assertTrue(is_email("ann@example.com"))
        self.assertTrue(is_email("a.b+c@mail.example.org"))

    def test_missing_parts(self):
        self.assertFalse(is_email("ann.example.com"))
        self.assertFalse(is_email("@example.com"))
        self.assertFalse(is_email("ann@"))
        self.assertFalse(is_email(""))

    def test_two_at_signs(self):
        self.assertFalse(is_email("a@b@c.com"))

    def test_spaces(self):
        self.assertFalse(is_email("an n@example.com"))

    def test_short_ending(self):
        self.assertFalse(is_email("ann@example.c"))
        self.assertTrue(is_email("ann@example.io"))

    def test_no_dot_in_domain(self):
        self.assertFalse(is_email("ann@localhost"))


class PasswordTests(unittest.TestCase):
    def test_good(self):
        self.assertTrue(is_strong_password("Abcdef12"))

    def test_too_short(self):
        self.assertFalse(is_strong_password("Abcde12"))

    def test_exactly_eight(self):
        self.assertTrue(is_strong_password("Abcdefg1"))

    def test_no_upper(self):
        self.assertFalse(is_strong_password("abcdefg1"))

    def test_no_digit(self):
        self.assertFalse(is_strong_password("Abcdefgh"))

    def test_empty(self):
        self.assertFalse(is_strong_password(""))


if __name__ == "__main__":
    unittest.main()

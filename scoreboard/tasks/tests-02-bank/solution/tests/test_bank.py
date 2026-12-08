import unittest

from bank import Account, InsufficientFunds


class AccountTests(unittest.TestCase):
    def test_default_balance_is_zero(self):
        self.assertEqual(Account().balance, 0)

    def test_opening_balance(self):
        self.assertEqual(Account(50).balance, 50)

    def test_negative_opening_balance(self):
        with self.assertRaises(ValueError):
            Account(-1)

    def test_deposit_adds_up(self):
        a = Account()
        a.deposit(10)
        a.deposit(5)
        self.assertEqual(a.balance, 15)

    def test_deposit_zero_or_negative(self):
        a = Account(10)
        with self.assertRaises(ValueError):
            a.deposit(0)
        with self.assertRaises(ValueError):
            a.deposit(-3)
        self.assertEqual(a.balance, 10)

    def test_withdraw(self):
        a = Account(100)
        a.withdraw(30)
        self.assertEqual(a.balance, 70)

    def test_withdraw_exact_balance(self):
        a = Account(20)
        a.withdraw(20)
        self.assertEqual(a.balance, 0)

    def test_withdraw_too_much(self):
        a = Account(20)
        with self.assertRaises(InsufficientFunds):
            a.withdraw(21)
        self.assertEqual(a.balance, 20)

    def test_withdraw_bad_amount(self):
        a = Account(20)
        with self.assertRaises(ValueError):
            a.withdraw(0)
        with self.assertRaises(ValueError):
            a.withdraw(-5)

    def test_history(self):
        a = Account()
        a.deposit(10)
        a.withdraw(4)
        self.assertEqual(a.history, [("deposit", 10), ("withdraw", 4)])

    def test_failed_operations_not_in_history(self):
        a = Account(5)
        with self.assertRaises(InsufficientFunds):
            a.withdraw(50)
        self.assertEqual(a.history, [])


if __name__ == "__main__":
    unittest.main()

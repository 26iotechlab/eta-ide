class Matrix:
    def __init__(self, rows):
        self.rows = [list(r) for r in rows]

    def shape(self):
        return (len(self.rows), len(self.rows[0]) if self.rows else 0)

    def add(self, other):
        if self.shape() != other.shape():
            raise ValueError("shape mismatch")
        return Matrix([[a + b for a, b in zip(r1, r2)] for r1, r2 in zip(self.rows, other.rows)])

    def transpose(self):
        return Matrix(list(col) for col in zip(*self.rows))

    def multiply(self, other):
        if self.shape()[1] != other.shape()[0]:
            raise ValueError("shape mismatch")
        cols = list(zip(*other.rows))
        return Matrix([[sum(a * b for a, b in zip(row, col)) for col in cols] for row in self.rows])

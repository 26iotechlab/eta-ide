import os, sys
sys.path.insert(0, os.getcwd())
from matrix import Matrix
a = Matrix([[1, 2, 3], [4, 5, 6]])
t = a.transpose()
assert t.rows == [[1, 4], [2, 5], [3, 6]] and t.shape() == (3, 2)
assert a.rows == [[1, 2, 3], [4, 5, 6]]
b = Matrix([[7, 8], [9, 10], [11, 12]])
p = a.multiply(b)
assert p.rows == [[58, 64], [139, 154]]
assert b.rows == [[7, 8], [9, 10], [11, 12]]
try:
    a.multiply(a)
    raise SystemExit("expected ValueError")
except ValueError:
    pass
assert a.add(a).rows == [[2, 4, 6], [8, 10, 12]]

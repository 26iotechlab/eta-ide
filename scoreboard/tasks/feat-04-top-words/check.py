import os, sys
sys.path.insert(0, os.getcwd())
from words import count_words, top_words
assert top_words("The cat. the DOG, the cat!", 2) == [("the", 3), ("cat", 2)]
assert top_words("b a c a b", 3) == [("a", 2), ("b", 2), ("c", 1)]
assert top_words("don't stop, don't", 1) == [("don't", 2)]
assert top_words("") == []
assert len(top_words("a b c d e f")) == 3
assert count_words("a A b") == {"a": 2, "b": 1}

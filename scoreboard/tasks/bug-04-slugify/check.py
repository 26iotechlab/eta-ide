import os, sys
sys.path.insert(0, os.getcwd())
from slug import slugify
assert slugify("Hello World") == "hello-world"
assert slugify("  Hello   World!  ") == "hello-world"
assert slugify("Rock & Roll 101") == "rock-roll-101"
assert slugify("") == ""
assert slugify("---") == ""

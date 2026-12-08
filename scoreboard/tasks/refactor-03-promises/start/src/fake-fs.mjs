// Small in-memory file system with callback style reads (used by the tests too).
export const files = {
  "users.json": JSON.stringify([1, 2, 3]),
  "user-1.json": JSON.stringify({ id: 1, name: "Ann" }),
  "user-2.json": JSON.stringify({ id: 2, name: "Bob" }),
  "user-3.json": JSON.stringify({ id: 3, name: "Cy" }),
};

export function readFile(name, cb) {
  setTimeout(() => {
    if (!(name in files)) cb(new Error("ENOENT: " + name));
    else cb(null, files[name]);
  }, name === "user-1.json" ? 15 : 1);
}

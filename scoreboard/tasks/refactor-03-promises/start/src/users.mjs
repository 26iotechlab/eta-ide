import { readFile } from "./fake-fs.mjs";

export function loadUsers(cb) {
  readFile("users.json", (err, text) => {
    if (err) return cb(err);
    let ids;
    try {
      ids = JSON.parse(text);
    } catch (e) {
      return cb(e);
    }
    const users = [];
    let pending = ids.length;
    if (pending === 0) return cb(null, users);
    ids.forEach((id, i) => {
      readFile("user-" + id + ".json", (err2, t2) => {
        if (err2) {
          if (pending > 0) {
            pending = -1;
            cb(err2);
          }
          return;
        }
        users[i] = JSON.parse(t2);
        pending--;
        if (pending === 0) cb(null, users);
      });
    });
  });
}

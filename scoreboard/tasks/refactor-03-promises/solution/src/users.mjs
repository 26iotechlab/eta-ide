import { promisify } from "node:util";
import { readFile } from "./fake-fs.mjs";

const read = promisify(readFile);

export async function loadUsers() {
  const ids = JSON.parse(await read("users.json"));
  return Promise.all(ids.map(async (id) => JSON.parse(await read("user-" + id + ".json"))));
}

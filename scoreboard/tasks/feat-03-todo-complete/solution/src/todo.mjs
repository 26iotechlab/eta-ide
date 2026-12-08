export class TodoList {
  constructor() {
    this.items = [];
    this.nextId = 1;
  }

  add(text) {
    const item = { id: this.nextId++, text, done: false };
    this.items.push(item);
    return item;
  }

  remove(id) {
    this.items = this.items.filter((i) => i.id !== id);
  }

  complete(id) {
    const item = this.items.find((i) => i.id === id);
    if (!item) throw new Error("no such item: " + id);
    item.done = true;
    return item;
  }

  list(status = "all") {
    if (status === "all") return [...this.items];
    if (status === "done") return this.items.filter((i) => i.done);
    if (status === "open") return this.items.filter((i) => !i.done);
    throw new Error("unknown status: " + status);
  }
}

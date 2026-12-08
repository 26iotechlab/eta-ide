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
}

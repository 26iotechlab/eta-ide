export function formatUser(user) {
  const base = user.name + " (" + user.age + ")";
  return user.email ? base + " <" + user.email + ">" : base;
}

export function createUser(name, age, email) {
  const user = { name, age };
  if (email !== undefined) user.email = email;
  return user;
}

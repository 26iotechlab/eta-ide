export function validateUser(user) {
  const errors = [];
  if (typeof user.name !== "string" || user.name.trim() === "") errors.push("name is required");
  if (!Number.isInteger(user.age) || user.age < 0) errors.push("age must be a non-negative integer");
  if (user.email !== undefined) {
    const e = user.email;
    const at = typeof e === "string" ? e.indexOf("@") : -1;
    if (at < 1 || e.indexOf(".", at) === -1) errors.push("email is invalid");
  }
  return errors;
}

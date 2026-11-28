import type { User } from '../api/types.ts'

/** Google sends name and email only for the scopes the button asks; the id is always there. */
export function displayName(user: User): string {
  return user.name ?? user.email ?? user.id
}

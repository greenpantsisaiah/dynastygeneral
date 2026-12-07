/**
 * Field check for the homepage signup (issue #487). The form uses its own
 * check instead of the browser's: inside the Facebook and Instagram app
 * browsers the native "fill out this field" bubble can fail to show, so a
 * tap on the button did nothing visible. This returns the one sentence the
 * form prints under the button, or null when both fields are usable. The
 * server (/api/brief-signup) still validates; this only names the fix.
 */
export function signupFieldProblem(f: { email: string; sleeper_username: string }): string | null {
  const user = f.sleeper_username.trim();
  const email = f.email.trim();
  if (!user && !email) return "Enter your Sleeper username and email to see your leagues.";
  if (!user) return "Enter your Sleeper username to find your leagues.";
  if (!email) return "Enter your email. Your teams open right after, no password.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "That email looks incomplete. Check it and tap again.";
  return null;
}

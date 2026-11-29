import { cookies } from "next/headers";
import { SIGNUP_EMAIL_COOKIE, readSignupEmail } from "@/lib/auth/home-preview";
import { sendSignInLink } from "@/lib/auth/signin-link";
import { checkRateLimit, clientIpFrom } from "@/lib/ratelimit";

/**
 * "Email me a new one" on the /home preview. The address comes from the signed
 * signup cookie (never the request body), so this can only mail the address
 * that signed up on this browser in the last 24 hours.
 */
export async function POST(req: Request) {
  const email = readSignupEmail((await cookies()).get(SIGNUP_EMAIL_COOKIE)?.value, Date.now());
  if (!email) {
    return Response.json(
      { ok: false, error: "This preview expired. Use Sign in and ask for a link there." },
      { status: 401 },
    );
  }
  const [byIp, byEmail] = await Promise.all([
    checkRateLimit("signin-link", clientIpFrom(req)),
    checkRateLimit("signin-link", `email:${email}`),
  ]);
  const blocked = !byIp.allowed ? byIp : !byEmail.allowed ? byEmail : null;
  if (blocked) {
    return Response.json(
      { ok: false, error: "Link already sent. Check your inbox, or try again in a few minutes." },
      { status: 429, headers: { "retry-after": String(Math.ceil(blocked.reset_ms / 1000)) } },
    );
  }
  const outcome = await sendSignInLink(email);
  if (outcome !== "sent") {
    return Response.json({ ok: false, error: "The link didn't send. Retry in a moment." }, { status: 502 });
  }
  return Response.json({ ok: true });
}

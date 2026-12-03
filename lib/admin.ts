import { headers } from "next/headers";
import { auth } from "@/lib/auth";

// The admin is the signed-in user whose email equals ADMIN_EMAIL in .env.local
export async function getAdmin() {
  const session = await auth.api.getSession({ headers: await headers() });
  const adminEmail = (process.env.ADMIN_EMAIL ?? "").trim().toLowerCase();
  if (!session || !adminEmail) return null;
  return session.user.email.toLowerCase() === adminEmail ? session.user : null;
}
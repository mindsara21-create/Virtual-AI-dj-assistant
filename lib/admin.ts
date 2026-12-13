import { headers } from "next/headers";
import { auth } from "@/lib/auth";

export async function getAdmin() {
  const requestHeaders = await headers();

  // Local admin access is allowed only in development on localhost.
  const host = (requestHeaders.get("host") ?? "")
    .toLowerCase()
    .split(":")[0]
    .replace(/^\[|\]$/g, "");

  const isLocalHost =
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1";

  if (
    process.env.LOCAL_ADMIN_MODE === "true" &&
    process.env.NODE_ENV === "development" &&
    isLocalHost
  ) {
    return {
      id: "local-admin",
      name: "Local Admin",
      email: (process.env.ADMIN_EMAIL ?? "local-admin@localhost").trim().toLowerCase(),
    };
  }

  // Normal authenticated admin access.
  const session = await auth.api.getSession({
    headers: requestHeaders,
  });

  const adminEmail = (process.env.ADMIN_EMAIL ?? "").trim().toLowerCase();

  if (!session || !adminEmail) return null;

  return session.user.email.toLowerCase() === adminEmail
    ? session.user
    : null;
}
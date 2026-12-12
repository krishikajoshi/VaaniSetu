import { isRole } from "@/lib/domain";
import { redirectTo, sameOriginForm } from "@/lib/http";
import { enterDemo } from "@/lib/session";

export async function POST(request: Request) {
  const result = await sameOriginForm(request);
  if (result.status !== 200) return new Response("Unable to accept this form.", { status: result.status });

  const role = result.form.get("role");
  if (!isRole(role)) return redirectTo("/demo?error=role");

  try {
    await enterDemo(role, result.secure);
    return redirectTo(`/${role}`);
  } catch (error) {
    console.error("Demo session could not be created", error);
    return redirectTo("/demo?error=unavailable");
  }
}

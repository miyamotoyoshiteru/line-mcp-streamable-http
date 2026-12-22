import { POST as registerPost, OPTIONS as registerOptions } from "@/app/oauth/register/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = registerPost;
export const OPTIONS = registerOptions;

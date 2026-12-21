import { protectedPost } from "@/lib/server/guard";
import { planDesktop } from "@/lib/server/gemini";
import { planOptions } from "@/lib/desktopPlan";

export const POST = protectedPost(async request => {
  const {goal} = await request.json();
  if (typeof goal !== "string" || !goal.trim() || goal.length > 800)
    return Response.json({error:"Use a short description of your laptop task."},{status:400});
  if (/[?]|(?:\b(?:never|cannot|avoid|without|not|mat|nahi|nahin|dont)\b)|don['\u2019]t/i.test(goal))
    return Response.json({error:"Give a positive, unambiguous goal."},{status:422});
  const steps = await planDesktop(goal, planOptions);
  if (!Array.isArray(steps) || steps.length > 5 || steps.some(step=>!planOptions.includes(step)))
    return Response.json({error:"Could not produce a supported plan."},{status:422});
  return Response.json({steps});
});

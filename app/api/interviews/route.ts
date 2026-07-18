import { NextRequest, NextResponse } from "next/server";
import { createInterviewPlan, InterviewConfig } from "@/lib/interview";
import { generateAIQuestions } from "@/lib/gemini";

export async function POST(request: NextRequest) {
  const config = (await request.json()) as InterviewConfig;
  if (!config.role || !config.experience || !["HR", "Technical", "Aptitude"].includes(config.stage)) {
    return NextResponse.json({ error: "Please complete the interview setup." }, { status: 400 });
  }

  // Try generating tailored dynamic questions using Gemini AI
  let questions = await generateAIQuestions(config);

  // Fallback to local deterministic question bank if AI generation is slow or fails
  if (!questions || !questions.length) {
    questions = createInterviewPlan(config);
  }

  return NextResponse.json({
    id: crypto.randomUUID(),
    questions,
  });
}

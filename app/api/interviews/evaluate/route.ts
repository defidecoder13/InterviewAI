import { NextRequest, NextResponse } from "next/server";
import { InterviewConfig, InterviewQuestion, scoreAnswer } from "@/lib/interview";
import { generateAIReport, AIReportData, TurnEvaluation } from "@/lib/gemini";

export async function POST(request: NextRequest) {
  try {
    const { config, turns } = (await request.json()) as {
      config: InterviewConfig;
      turns: { question: InterviewQuestion; answer: string }[];
    };

    if (!turns || !turns.length) {
      return NextResponse.json({ error: "No turns provided" }, { status: 400 });
    }

    // Try generating comprehensive evaluation report via Gemini AI
    const aiReport = await generateAIReport(config, turns);

    if (aiReport) {
      return NextResponse.json(aiReport);
    }

    // Fallback if Gemini AI is unavailable or offline
    const scores = turns.map((turn) => scoreAnswer(turn.answer, config.stage));
    const average = (key: "clarity" | "relevance" | "depth") =>
      scores.length
        ? Math.round(scores.reduce((sum, item) => sum + item[key], 0) / scores.length)
        : 0;
    const overall = scores.length
      ? Math.round((average("clarity") + average("relevance") + average("depth")) / 3)
      : 72;

    const fallbackEvaluations: TurnEvaluation[] = turns.map((turn, idx) => {
      const s = scoreAnswer(turn.answer, config.stage);
      const turnScore = Math.round((s.clarity + s.relevance + s.depth) / 3);
      return {
        questionIndex: idx,
        questionText: turn.question.question,
        focusText: turn.question.focus || "Assessment",
        candidateAnswer: turn.answer,
        score: turnScore,
        verdict: turnScore >= 80 ? "Strong" : turnScore >= 60 ? "Needs Improvement" : "Missed Opportunity",
        mistakesIdentified: [
          turn.answer.length < 50
            ? "Response is too brief; lacks necessary technical depth and concrete elaboration."
            : "Conversational phrasing and repetitive structure diluted the core argument.",
          "Did not explicitly tie the explanation back to quantifiable metrics or enterprise system constraints."
        ],
        keyStrengths: [
          turn.answer.length >= 20 ? "Directly addressed the subject matter of the question." : "Attempted to answer."
        ],
        aiRectifiedAnswer: `Here is a structured 10/10 reformulation of your point: "${turn.answer.trim()}" — When discussing this concept in a senior ${config.role} interview at ${config.company}, state the clear definition first, follow immediately with the exact mechanism/protocol involved, and close with the concrete performance or architectural benefit.`,
        coachFeedback: "Focus on structured communication: state the core thesis first, back it up with one technical mechanism, and state the measurable outcome."
      };
    });

    const fallbackData: AIReportData = {
      overall,
      clarity: average("clarity"),
      relevance: average("relevance"),
      depth: average("depth"),
      insightTitle: "Strong foundations.<br />Now eliminate the <em>rambling.</em>",
      insightSummary:
        "Your answers addressed the core concepts, but conversational phrasing and high-level analogies diluted your executive presence. Structuring with precise technical diction will instantly elevate your score.",
      nextStepTitle: "Use the STAR framework.",
      nextStepAdvice:
        "For every behavioral or technical answer, clearly explain the Situation, Task, Action you took, and the measurable Result.",
      nextStepExampleAnswer:
        `Situation: At my previous position, our microservice query latency degraded to 2.4s under peak load.\nTask: As the lead ${config.role}, I was tasked with reducing latency below 200ms without downtime.\nAction: I implemented a Redis caching tier for high-read objects and optimized the SQL indexing.\nResult: P99 response time dropped to 65ms (a 97% improvement), saving $400/month in server costs.`,
      bestTurnIndex: 0,
      coachNote:
        "Good structure. Next time, close with a concrete quantitative result or trade-off to make your impact immediately clear.",
      turnEvaluations: fallbackEvaluations,
    };

    return NextResponse.json(fallbackData);
  } catch (err) {
    console.error("Evaluate route error:", err);
    return NextResponse.json({ error: "Evaluation failed" }, { status: 500 });
  }
}

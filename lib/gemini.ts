import { InterviewConfig, InterviewQuestion } from "./interview";

const GEMINI_API_KEY = process.env.GEMINI_API_KEY || "";
const GEMINI_API_URL = "https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent";

export interface TurnEvaluation {
  questionIndex: number;
  questionText: string;
  focusText: string;
  candidateAnswer: string;
  score: number;
  verdict: "Strong" | "Needs Improvement" | "Missed Opportunity" | "Excellent";
  mistakesIdentified: string[]; // Specific grammatical, structural, or technical flaws/rambling diagnosed in their exact words
  keyStrengths: string[]; // What they got right
  aiRectifiedAnswer: string; // The PERFECT 10/10 AI-rewritten answer applying the STAR/Technical framework directly to the candidate's story
  coachFeedback: string; // Direct personal feedback on this turn
}

export interface AIReportData {
  overall: number;
  clarity: number;
  relevance: number;
  depth: number;
  insightTitle: string;
  insightSummary: string;
  nextStepTitle: string;
  nextStepAdvice: string;
  nextStepExampleAnswer: string;
  bestTurnIndex: number;
  coachNote: string;
  turnEvaluations: TurnEvaluation[];
}

export async function generateAIQuestions(config: InterviewConfig): Promise<InterviewQuestion[] | null> {
  if (!GEMINI_API_KEY) {
    console.warn("GEMINI_API_KEY is not configured. Falling back to local question bank.");
    return null;
  }

  try {
    const needed = config.duration <= 5 ? 3 : config.duration <= 10 ? 5 : 7;
    const prompt = `You are Alex, an expert Senior Hiring Coach and Technical Interviewer at ${config.company}.
You are conducting a ${config.stage} interview (${config.difficulty} difficulty) for the position of ${config.role}.
The candidate's experience level is: ${config.experience}.
${config.resumeContext ? `Resume context provided: ${config.resumeContext}\n` : ""}

Generate exactly ${needed} highly realistic, challenging, and professional interview questions tailored specifically to ${config.company}, the ${config.role} role, and the ${config.stage} stage.
Requirements:
1. If difficulty is Hard, ask complex trade-offs, architecture decisions, or deep behavioral scenarios. If Moderate, ask solid standard placement/industry questions. If Easy, ask clear foundational concepts.
2. For Technical stage, ask role-specific technical/coding/design questions. For HR stage, ask deep behavioral and cultural alignment questions. For Aptitude stage, ask analytical and logical reasoning challenges.
3. Return ONLY a valid JSON array containing exactly ${needed} objects with the following schema:
[
  {
    "question": "The exact question text to ask the candidate",
    "focus": "2-3 word skill or topic being assessed (e.g., 'System Scalability', 'Conflict Resolution', 'Web Fundamentals')",
    "source": "Company pattern"
  }
]`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);

    const response = await fetch(GEMINI_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-goog-api-key": GEMINI_API_KEY,
      },
      body: JSON.stringify({
        contents: [
          {
            parts: [{ text: prompt }],
          },
        ],
        generationConfig: {
          temperature: 0.7,
          responseMimeType: "application/json",
        },
      }),
      signal: controller.signal,
    });

    clearTimeout(timeout);

    if (!response.ok) {
      console.error("Gemini API question generation error:", response.status, await response.text());
      return null;
    }

    const data = await response.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) return null;

    const cleanText = text.replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/\s*```$/i, "").trim();
    const parsed = JSON.parse(cleanText);

    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed.slice(0, needed).map((item, idx) => ({
        id: `${config.company.toLowerCase().replace(/\W+/g, "-")}-${config.stage.toLowerCase()}-${idx + 1}`,
        question: typeof item.question === "string" ? item.question : "Explain a core concept you use regularly.",
        focus: typeof item.focus === "string" ? item.focus : "Role readiness",
        source: "Company pattern",
      }));
    }
    return null;
  } catch (error) {
    console.error("Failed to generate AI questions with Gemini:", error);
    return null;
  }
}

export async function generateAIReport(
  config: InterviewConfig,
  turns: { question: InterviewQuestion; answer: string }[]
): Promise<AIReportData | null> {
  if (!GEMINI_API_KEY || !turns.length) return null;

  try {
    const transcriptText = turns
      .map((t, idx) => `Turn ${idx + 1}:\nQuestion (${t.question.focus}): "${t.question.question}"\nCandidate Answer: "${t.answer}"`)
      .join("\n\n");

    const prompt = `You are Alex, an elite Senior Hiring Manager and Career Coach conducting a rigorous performance review for a candidate who just completed a ${config.stage} interview for a ${config.role} role at ${config.company} (${config.difficulty} difficulty).

Here is the exact multi-turn interview transcript:
${transcriptText}

You must provide a ruthless, realistic, and highly actionable audit based 100% on the candidate's exact words. No generic fluff or demo data. Diagnose every exact grammatical stumble, repetitive filler word (like 'so basically', 'um', 'like'), logical gap, or missing technical detail. Then write a 10/10 AI Rectified Answer for every single turn showing exactly how a top 1% candidate would articulate that exact idea.

Return ONLY a valid JSON object with the following exact structure:
{
  "overall": <integer 0 to 100 overall performance score across all answers>,
  "clarity": <integer 0 to 100 score for communication structure, diction, and clarity>,
  "relevance": <integer 0 to 100 score for directly addressing the prompt>,
  "depth": <integer 0 to 100 score for technical depth, concrete metrics, or STAR rigor>,
  "insightTitle": "<short impactful 2-line headline summarizing their performance, using <br /> for line breaks and <em>...</em> for emphasis. E.g., Strong core concepts.<br />Now eliminate the <em>rambling.</em>>",
  "insightSummary": "<2-3 realistic sentences evaluating their overall performance across all turns, highlighting their top strength and pinpointing exact root weaknesses from their transcript>",
  "nextStepTitle": "<short recommendation title, e.g., Master the STAR framework or Elevate technical diction>",
  "nextStepAdvice": "<2-3 actionable sentences advising what specific practice strategy or framework they should apply next based on this interview>",
  "nextStepExampleAnswer": "<A realistic 4-sentence STAR model answer for a ${config.role} at ${config.company}. E.g. Situation: At my previous company, our database query latency spiked during high traffic... Task: I was tasked with reducing latency under 100ms... Action: I indexed the critical columns and introduced Redis caching... Result: Query latency dropped by 85%, saving server compute costs.>",
  "bestTurnIndex": <integer index from 0 to ${turns.length - 1} representing the candidate's strongest turn>,
  "coachNote": "<2-3 sentences of specific takeaway commentary>",
  "turnEvaluations": [
    {
      "questionIndex": <integer 0 to ${turns.length - 1}>,
      "questionText": "<exact question text>",
      "focusText": "<question focus text>",
      "candidateAnswer": "<exact candidate answer>",
      "score": <integer 0 to 100 score for this specific turn>,
      "verdict": "<Must be exactly one of: 'Strong' | 'Needs Improvement' | 'Missed Opportunity' | 'Excellent'>",
      "mistakesIdentified": [
        "<Specific bullet point identifying exact flaws, e.g., 'Overuse of repetitive filler phrase \"so basically\" (used 4 times in one sentence).'>",
        "<Specific bullet point on structure or missing depth, e.g., 'Used a high-level waiter analogy without connecting it to concrete HTTP request/response protocols or JSON data exchange.'>"
      ],
      "keyStrengths": [
        "<What worked well in their answer, e.g., 'Correctly identified the role of an API as an intermediary between frontend, backend, and database layer.'>"
      ],
      "aiRectifiedAnswer": "<The complete 10/10 AI-rewritten answer. Rewrite their exact answer/analogy into a crisp, highly professional, senior-level response that gets hired immediately.>",
      "coachFeedback": "<Personal diagnostic takeaway on how they can improve this specific answer next time.>"
    }
  ]
}`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000); // 20 second timeout for deep audit

    const response = await fetch(GEMINI_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-goog-api-key": GEMINI_API_KEY,
      },
      body: JSON.stringify({
        contents: [
          {
            parts: [{ text: prompt }],
          },
        ],
        generationConfig: {
          temperature: 0.7,
          responseMimeType: "application/json",
        },
      }),
      signal: controller.signal,
    });

    clearTimeout(timeout);

    if (!response.ok) {
      console.error("Gemini API report generation error:", response.status, await response.text());
      return null;
    }

    const data = await response.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) return null;

    const cleanText = text.replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/\s*```$/i, "").trim();
    const parsed = JSON.parse(cleanText);

    if (typeof parsed.overall === "number" && typeof parsed.insightTitle === "string") {
      const bestIdx = typeof parsed.bestTurnIndex === "number" && parsed.bestTurnIndex >= 0 && parsed.bestTurnIndex < turns.length
        ? parsed.bestTurnIndex
        : 0;

      const evaluations: TurnEvaluation[] = Array.isArray(parsed.turnEvaluations)
        ? parsed.turnEvaluations.map((ev: any, idx: number) => ({
            questionIndex: idx,
            questionText: turns[idx]?.question.question || ev.questionText || `Question ${idx + 1}`,
            focusText: turns[idx]?.question.focus || ev.focusText || "Competency Assessment",
            candidateAnswer: turns[idx]?.answer || ev.candidateAnswer || "",
            score: typeof ev.score === "number" ? Math.min(100, Math.max(0, Math.round(ev.score))) : Math.round(parsed.overall),
            verdict: ["Strong", "Needs Improvement", "Missed Opportunity", "Excellent"].includes(ev.verdict)
              ? ev.verdict
              : ev.score >= 85 ? "Excellent" : ev.score >= 75 ? "Strong" : ev.score >= 60 ? "Needs Improvement" : "Missed Opportunity",
            mistakesIdentified: Array.isArray(ev.mistakesIdentified) && ev.mistakesIdentified.length > 0
              ? ev.mistakesIdentified
              : ["Answer lacked concrete quantifiable metrics or formal structural framework."],
            keyStrengths: Array.isArray(ev.keyStrengths) && ev.keyStrengths.length > 0
              ? ev.keyStrengths
              : ["Demonstrated foundational familiarity with the topic."],
            aiRectifiedAnswer: typeof ev.aiRectifiedAnswer === "string" && ev.aiRectifiedAnswer.trim()
              ? ev.aiRectifiedAnswer
              : `Here is a polished professional formulation: "${turns[idx]?.answer}" restructured with clear context, precise technical diction, and measurable impact.`,
            coachFeedback: typeof ev.coachFeedback === "string" && ev.coachFeedback.trim()
              ? ev.coachFeedback
              : "Focus on closing with a clear summary or tangible result to make your communication authoritative.",
          }))
        : turns.map((t, idx) => ({
            questionIndex: idx,
            questionText: t.question.question,
            focusText: t.question.focus || "Assessment",
            candidateAnswer: t.answer,
            score: Math.round(parsed.overall),
            verdict: parsed.overall >= 80 ? "Strong" : "Needs Improvement",
            mistakesIdentified: ["Structure can be enhanced by applying the STAR framework with concrete metrics."],
            keyStrengths: ["Directly engaged with the core question topic."],
            aiRectifiedAnswer: `Polished 10/10 version of your answer: "${t.answer}" restructured with precise industry diction, step-by-step logic, and a definitive conclusion.`,
            coachFeedback: "Practice eliminating conversational filler and stating your core thesis cleanly in the opening sentence.",
          }));

      return {
        overall: Math.min(100, Math.max(0, Math.round(parsed.overall))),
        clarity: Math.min(100, Math.max(0, Math.round(parsed.clarity || parsed.overall))),
        relevance: Math.min(100, Math.max(0, Math.round(parsed.relevance || parsed.overall))),
        depth: Math.min(100, Math.max(0, Math.round(parsed.depth || parsed.overall))),
        insightTitle: parsed.insightTitle,
        insightSummary: parsed.insightSummary || "You demonstrated solid communication throughout the session.",
        nextStepTitle: parsed.nextStepTitle || "Use the STAR framework.",
        nextStepAdvice: parsed.nextStepAdvice || "Structure your answers with clear opening statements followed by concrete technical choices or measurable results.",
        nextStepExampleAnswer: parsed.nextStepExampleAnswer || "Situation: Our application experienced database bottlenecks under peak load.\nTask: I needed to reduce query latency by 80%.\nAction: I implemented Redis caching and compound database indexing.\nResult: P99 response time dropped from 1.8s to 60ms without server upgrades.",
        bestTurnIndex: bestIdx,
        coachNote: parsed.coachNote || "Good structure. Next time, close with a concrete result to make your impact immediately clear.",
        turnEvaluations: evaluations,
      };
    }
    return null;
  } catch (error) {
    console.error("Failed to generate AI report with Gemini:", error);
    return null;
  }
}

export type InterviewStage = "HR" | "Technical" | "Aptitude";
export type Difficulty = "Easy" | "Moderate" | "Hard";

export type InterviewConfig = {
  company: string;
  role: string;
  experience: string;
  stage: InterviewStage;
  difficulty: Difficulty;
  duration: number;
  resumeContext?: string;
};

export type InterviewQuestion = {
  id: string;
  question: string;
  focus: string;
  source: "Company pattern" | "Core preparation";
};

type QuestionSeed = Omit<InterviewQuestion, "id" | "source">;

const coreQuestions: Record<InterviewStage, QuestionSeed[]> = {
  HR: [
    { question: "Please introduce yourself and connect your education, skills, and goals to this role.", focus: "Self-introduction" },
    { question: "Tell me about a challenging team situation. What did you do, and what was the outcome?", focus: "Teamwork" },
    { question: "What is a piece of feedback that changed how you work?", focus: "Growth mindset" },
    { question: "Why are you interested in this role, and what would success look like in your first year?", focus: "Role motivation" },
    { question: "Describe a time you had to learn something quickly to finish a project.", focus: "Adaptability" },
    { question: "Tell me about a disagreement with a teammate. How did you keep the work moving?", focus: "Conflict resolution" },
    { question: "What is a professional value you will not compromise, and how would it guide a difficult decision?", focus: "Professional judgment" },
  ],
  Technical: [
    { question: "Explain a core concept you would use in this role as if you were teaching a new teammate.", focus: "Fundamentals" },
    { question: "Walk me through a project on your résumé: the problem, your contribution, technical choices, and result.", focus: "Project depth" },
    { question: "How would you debug an issue that appears in production but cannot be reproduced locally?", focus: "Problem solving" },
    { question: "Describe a technical trade-off you made or would make when requirements are incomplete.", focus: "Engineering judgment" },
    { question: "What do you do to keep your technical knowledge current, and how have you used a recent learning?", focus: "Learning velocity" },
    { question: "Explain how a client request travels from a browser to a server and back again.", focus: "Web fundamentals" },
    { question: "What makes a database query slow, and how would you investigate and improve it?", focus: "Data reasoning" },
  ],
  Aptitude: [
    { question: "A task is completed by 6 people in 10 days at the same rate. How many days would 15 people need? Explain your reasoning aloud.", focus: "Work-rate reasoning" },
    { question: "A product price rises by 20% and then falls by 20%. Is the final price unchanged? Explain why.", focus: "Percentages" },
    { question: "Find the next value in the sequence: 3, 8, 15, 24, 35. Talk through the pattern.", focus: "Logical reasoning" },
    { question: "You have two deadlines, incomplete data, and one teammate. How would you decide what to do first?", focus: "Prioritization" },
    { question: "A train travels 180 kilometres in 3 hours. At the same speed, how long will it take to travel 270 kilometres?", focus: "Rates" },
    { question: "If the ratio of two numbers is 3:5 and their sum is 64, what are the numbers? Explain each step.", focus: "Ratios" },
    { question: "A statement is true for all developers who use a tool. Can you conclude that every tool user is a developer? Explain your logic.", focus: "Verbal logic" },
  ],
};

const companyQuestions: Record<string, Partial<Record<InterviewStage, QuestionSeed[]>>> = {
  TCS: {
    HR: [
      { question: "Why TCS, and how would you contribute on a client project while learning quickly?", focus: "Company motivation" },
      { question: "Are you comfortable with project allocation and relocation if business needs require it?", focus: "Flexibility" },
    ],
    Technical: [
      { question: "Choose one programming language you are comfortable with. Explain OOP concepts using a practical example.", focus: "Programming fundamentals" },
      { question: "Compare a process and a thread. Where would each choice matter?", focus: "Operating systems" },
    ],
  },
  Infosys: {
    HR: [
      { question: "How do your career goals align with learning and growing in a global services environment?", focus: "Career alignment" },
      { question: "Tell me about a time you improved a process or helped someone else succeed.", focus: "Collaboration" },
    ],
    Technical: [
      { question: "Explain the data structures in a project you built and why you chose them.", focus: "Data structures" },
      { question: "How would you design a reliable way to read and write data in a small application?", focus: "Programming basics" },
    ],
  },
  Accenture: {
    HR: [
      { question: "How would you adapt your communication for a client and a technical teammate who need different levels of detail?", focus: "Client communication" },
      { question: "Describe a situation where you had to work through ambiguity and still deliver a useful result.", focus: "Adaptability" },
    ],
    Technical: [
      { question: "How would you explain the difference between a REST API and a database to a non-technical stakeholder?", focus: "Communication" },
      { question: "What checks would you perform before releasing a change that affects a customer-facing system?", focus: "Quality mindset" },
    ],
  },
  Wipro: {
    HR: [
      { question: "What would you bring to a cross-functional delivery team, and how would you handle feedback from a client?", focus: "Client readiness" },
    ],
    Technical: [
      { question: "Explain normalization in a database and why it can be useful in an application.", focus: "DBMS" },
      { question: "How do you approach an unfamiliar technical problem before asking for help?", focus: "Problem solving" },
    ],
  },
  Capgemini: {
    HR: [
      { question: "Tell me about a time you delivered a result with people who had different working styles.", focus: "Collaboration" },
    ],
    Technical: [
      { question: "What makes code maintainable when more than one developer will work on it?", focus: "Code quality" },
      { question: "Explain how you would test a new feature before sharing it with a client.", focus: "Testing" },
    ],
  },
};

export function createInterviewPlan(config: InterviewConfig): InterviewQuestion[] {
  const core = coreQuestions[config.stage];
  const company = companyQuestions[config.company]?.[config.stage] ?? [];
  const prompt = config.stage === "Technical" && config.role ? ` for a ${config.role} role` : "";
  const difficultyPrefix = config.difficulty === "Hard" ? "Go beyond a definition and include trade-offs, limitations, and an example. " : config.difficulty === "Easy" ? "Keep your explanation clear and structured. " : "Give a clear explanation and a practical example. ";
  const needed = config.duration <= 5 ? 3 : config.duration <= 10 ? 5 : 7;
  const selected = [...company, ...core, ...core.slice(0, Math.max(0, needed - company.length - core.length))].slice(0, needed);

  return selected.map((entry, index) => ({
    id: `${config.company.toLowerCase().replace(/\W+/g, "-")}-${config.stage.toLowerCase()}-${index + 1}`,
    question: `${difficultyPrefix}${entry.question.replace("this role", `${config.role} role`)}${prompt && index === 0 ? prompt : ""}`,
    focus: entry.focus,
    source: index < company.length ? "Company pattern" : "Core preparation",
  }));
}

export function scoreAnswer(answer: string, stage: InterviewStage) {
  const words = answer.trim().split(/\s+/).filter(Boolean);
  const hasExample = /\b(example|situation|when|project|team|result|impact)\b/i.test(answer);
  const hasStructure = /\b(first|then|because|therefore|result|learned)\b/i.test(answer);
  const lengthScore = Math.min(82, 35 + words.length * 0.55);
  const clarity = Math.round(Math.min(95, lengthScore + (hasStructure ? 12 : 0)));
  const relevance = Math.round(Math.min(95, lengthScore + (hasExample ? 12 : 0)));
  const depth = Math.round(Math.min(94, lengthScore + (stage === "Technical" && /\b(approach|trade-?off|test|data|system)\b/i.test(answer) ? 14 : 5)));
  return { clarity, relevance, depth, wordCount: words.length };
}

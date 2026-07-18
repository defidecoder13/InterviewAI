"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Difficulty, InterviewConfig, InterviewQuestion, InterviewStage, scoreAnswer } from "@/lib/interview";
import type { AIReportData } from "@/lib/gemini";
import { speak, stopSpeech } from "@/lib/speech";

type View = "home" | "setup" | "preparing" | "interview" | "report";
type Turn = { question: InterviewQuestion; answer: string };

declare global {
  interface Window {
    SpeechRecognition?: new () => SpeechRecognition;
    webkitSpeechRecognition?: new () => SpeechRecognition;
  }
  interface SpeechRecognition extends EventTarget {
    continuous: boolean;
    interimResults: boolean;
    lang: string;
    start(): void;
    stop(): void;
    onresult: ((event: SpeechRecognitionEvent) => void) | null;
    onend: (() => void) | null;
    onerror: ((event: SpeechRecognitionErrorEvent) => void) | null;
  }
  interface SpeechRecognitionEvent { results: { [index: number]: { [index: number]: { transcript: string } }; isFinal: boolean; length: number }; resultIndex: number; }
  interface SpeechRecognitionErrorEvent { error: string; }
}

const stages: { label: InterviewStage; description: string; icon: string }[] = [
  { label: "Technical", description: "Coding & technical questions", icon: "▢" },
  { label: "HR", description: "Behavioral & HR questions", icon: "▣" },
  { label: "Aptitude", description: "Logical & quantitative reasoning", icon: "▤" },
];

const companies = ["TCS", "Infosys", "Accenture", "Wipro", "Capgemini"];
const roles = ["Software Engineer", "System Engineer", "Data Analyst", "Cloud Associate", "Project Engineer", "Junior Developer", "Technical Support", "Business Analyst"];
const difficulties: { label: Difficulty; description: string; dot: string }[] = [
  { label: "Easy", description: "Basic fresher-level questions. Perfect for beginners.", dot: "green" },
  { label: "Moderate", description: "Standard campus placement level. Most common in drives.", dot: "yellow" },
  { label: "Hard", description: "Advanced competitive level. For serious preparation.", dot: "red" },
];
const defaultConfig: InterviewConfig = { company: "TCS", role: "Software Engineer", experience: "Student / Fresher", stage: "Technical", difficulty: "Moderate", duration: 10 };


export default function InterviewAI() {
  const [view, setView] = useState<View>("home");
  const [config, setConfig] = useState<InterviewConfig>(defaultConfig);
  const [setupStep, setSetupStep] = useState(1);
  const [manualCompany, setManualCompany] = useState("");
  const [resumeName, setResumeName] = useState("");
  const [consent, setConsent] = useState(false);
  const [questions, setQuestions] = useState<InterviewQuestion[]>([]);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [answer, setAnswer] = useState("");
  const [isListening, setIsListening] = useState(false);
  const [speechError, setSpeechError] = useState("");
  const [secondsRemaining, setSecondsRemaining] = useState(0);
  const [aiReport, setAiReport] = useState<AIReportData | null>(null);
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [selectedTurnIndex, setSelectedTurnIndex] = useState(0);
  const [showShareModal, setShowShareModal] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const [isParsingResume, setIsParsingResume] = useState(false);
  const recognition = useRef<SpeechRecognition | null>(null);

  const currentQuestion = questions[turns.length];
  const progress = questions.length ? Math.round((turns.length / questions.length) * 100) : 0;
  const report = useMemo(() => {
    if (turns.length === 0) {
      return { overall: 0, clarity: 0, relevance: 0, depth: 0 };
    }
    if (aiReport && aiReport.overall !== undefined) {
      return {
        overall: aiReport.overall,
        clarity: aiReport.clarity,
        relevance: aiReport.relevance,
        depth: aiReport.depth,
      };
    }
    const scores = turns.map((turn) => scoreAnswer(turn.answer, config.stage));
    const average = (key: "clarity" | "relevance" | "depth") => scores.length ? Math.round(scores.reduce((sum, item) => sum + item[key], 0) / scores.length) : 0;
    const overall = scores.length ? Math.round((average("clarity") + average("relevance") + average("depth")) / 3) : 0;
    return { overall, clarity: average("clarity"), relevance: average("relevance"), depth: average("depth") };
  }, [turns, config.stage, aiReport]);

  useEffect(() => {
    if (view !== "interview" || secondsRemaining <= 0) return;
    const timer = window.setInterval(() => setSecondsRemaining((time) => Math.max(0, time - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [view, secondsRemaining]);

  useEffect(() => {
    if (view === "interview" && secondsRemaining === 0 && questions.length) finishInterview();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [secondsRemaining]);

  function updateConfig<Key extends keyof InterviewConfig>(key: Key, value: InterviewConfig[Key]) {
    setConfig((current) => ({ ...current, [key]: value }));
  }

  async function startInterview() {
    if (!consent) return;
    setAiReport(null);
    setIsEvaluating(false);
    setSelectedTurnIndex(0);
    setShowShareModal(false);
    setView("preparing");
    try {
      const response = await fetch("/api/interviews", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(config) });
      const data = await response.json();
      if (!response.ok) {
        setView("setup");
        return;
      }
      setQuestions(data.questions);
      setTurns([]);
      setAnswer("");
      setSecondsRemaining(config.duration * 60);
      setView("interview");
      window.setTimeout(() => speak(data.questions[0]?.question), 500);
    } catch (error) {
      console.error("Error generating interview questions:", error);
      setView("setup");
    }
  }

  function toggleListening() {
    setSpeechError("");
    if (isListening) {
      recognition.current?.stop();
      return;
    }
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) {
      setSpeechError("Live transcription is not available in this browser. You can type your answer below.");
      return;
    }
    const instance = new Recognition();
    stopSpeech(); // Stop AI voice cleanly if candidate starts speaking
    recognition.current = instance;
    instance.continuous = true;
    instance.interimResults = true;
    instance.lang = "en-US";

    // Capture what is already typed in the answer box before we start speaking
    const baseAnswer = answer.trim() ? answer.trim() + " " : "";

    instance.onresult = (event) => {
      let finalTranscript = "";
      let interimTranscript = "";
      for (let i = 0; i < event.results.length; i += 1) {
        const result = event.results[i] as any;
        if (result.isFinal) {
          finalTranscript += result[0].transcript + " ";
        } else {
          interimTranscript += result[0].transcript;
        }
      }
      const combinedSpeech = (finalTranscript + interimTranscript).replace(/\s+/g, " ").trim();
      setAnswer((baseAnswer + combinedSpeech).trim());
    };
    instance.onend = () => setIsListening(false);
    instance.onerror = (event) => { setIsListening(false); setSpeechError(event.error === "not-allowed" ? "Microphone access was denied. You can type your answer instead." : "We lost the microphone connection. Please try again or type your response."); };
    instance.start();
    setIsListening(true);
  }

  function generateAndDownloadPDF() {
    import("jspdf").then(({ jsPDF }) => {
      const doc = new jsPDF({ format: "a4", unit: "mm" });
      const pageWidth = doc.internal.pageSize.getWidth();
      let y = 18;

      // Header Banner Block
      doc.setFillColor(16, 42, 51);
      doc.rect(0, 0, pageWidth, 40, "F");
      doc.setTextColor(205, 251, 74);
      doc.setFontSize(16);
      doc.setFont("helvetica", "bold");
      doc.text("INTERVIEWAI — EXECUTIVE PERFORMANCE SCORECARD", 15, 18);
      doc.setTextColor(255, 255, 255);
      doc.setFontSize(10.5);
      doc.setFont("helvetica", "normal");
      doc.text(`Candidate Target: ${config.role} | Company: ${config.company} | Stage: ${config.stage} (${config.difficulty})`, 15, 26);
      doc.setTextColor(176, 196, 196);
      doc.setFontSize(9);
      doc.text(`Generated on ${new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })} • Confidential Assessment`, 15, 33);

      // Overall Score Box Card
      y = 48;
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(226, 232, 240);
      doc.roundedRect(15, y, pageWidth - 30, 32, 3, 3, "FD");

      doc.setTextColor(15, 23, 42);
      doc.setFontSize(18);
      doc.setFont("helvetica", "bold");
      const overallScore = turns.length === 0 ? 0 : (report.overall ?? 0);
      doc.text(`OVERALL PERFORMANCE SCORE: ${overallScore} / 100`, 22, y + 12);

      doc.setFontSize(10.5);
      doc.setFont("helvetica", "normal");
      doc.setTextColor(71, 85, 105);
      doc.text(`Clarity: ${turns.length === 0 ? 0 : (report.clarity ?? 0)}/100    |    Relevance: ${turns.length === 0 ? 0 : (report.relevance ?? 0)}/100    |    Depth: ${turns.length === 0 ? 0 : (report.depth ?? 0)}/100`, 22, y + 21);

      const verdictText = turns.length === 0 ? "INCOMPLETE / NO ANSWERS RECORDED" : overallScore >= 80 ? "EXCELLENT / HIGH HIRE PROBABILITY" : overallScore >= 60 ? "COMPETITIVE / NEEDS STRUCTURE" : "NEEDS IMPROVEMENT";
      doc.setFontSize(9.5);
      doc.setFont("helvetica", "bold");
      doc.setTextColor(overallScore >= 80 ? 22 : 180, overallScore >= 80 ? 101 : 83, overallScore >= 80 ? 52 : 9);
      doc.text(`VERDICT: ${verdictText}`, 22, y + 28);

      // Executive Summary Block
      y = 88;
      doc.setTextColor(15, 23, 42);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(13);
      doc.text("EXECUTIVE SUMMARY & STRATEGIC DIAGNOSIS", 15, y);
      y += 6;

      doc.setFillColor(241, 245, 249);
      doc.setDrawColor(203, 213, 225);
      const summaryText = aiReport ? aiReport.insightSummary : "Your answers addressed core concepts with strong technical foundations. Structuring arguments with clear thesis statements and concrete metrics will instantly elevate your executive presence.";
      const summaryLines = doc.splitTextToSize(summaryText, pageWidth - 42);
      const summaryBoxHeight = Math.max(18, summaryLines.length * 5.5 + 8);
      doc.roundedRect(15, y, pageWidth - 30, summaryBoxHeight, 2, 2, "FD");
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      doc.setTextColor(51, 65, 85);
      doc.text(summaryLines, 21, y + 7);
      y += summaryBoxHeight + 14;

      // Question-by-Question Audit Block
      doc.setFont("helvetica", "bold");
      doc.setFontSize(13);
      doc.setTextColor(15, 23, 42);
      doc.text("EXHAUSTIVE QUESTION-BY-QUESTION AUDIT", 15, y);
      y += 8;

      turns.forEach((turn, idx) => {
        if (y > 220) {
          doc.addPage();
          y = 20;
        }
        const evalData = aiReport?.turnEvaluations?.[idx];
        const turnScore = evalData?.score ?? report.overall ?? 75;
        const turnVerdict = evalData?.verdict ?? "Evaluated";

        // Question Title Header Box
        const qTitle = `Q${idx + 1}: ${turn.question.question}`;
        const qLines = doc.splitTextToSize(qTitle, pageWidth - 38);
        const headerH = qLines.length * 5.5 + 8;
        doc.setFillColor(15, 23, 42);
        doc.roundedRect(15, y, pageWidth - 30, headerH, 2, 2, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(10.5);
        doc.setTextColor(255, 255, 255);
        doc.text(qLines, 19, y + 6.5);
        y += headerH + 3;

        // Your Exact Answer Block
        const ansLabel = `YOUR ANSWER (${turnScore}/100 - ${turnVerdict}): "${turn.answer}"`;
        const ansLines = doc.splitTextToSize(ansLabel, pageWidth - 38);
        const ansH = ansLines.length * 5 + 8;
        doc.setFillColor(248, 250, 252);
        doc.setDrawColor(226, 232, 240);
        doc.roundedRect(15, y, pageWidth - 30, ansH, 2, 2, "FD");
        doc.setFont("helvetica", "normal");
        doc.setFontSize(9.5);
        doc.setTextColor(51, 65, 85);
        doc.text(ansLines, 19, y + 6);
        y += ansH + 3;

        // 10/10 AI Rectified Answer Block (Pure ASCII)
        const rectText = evalData?.aiRectifiedAnswer || `Here is a structured 10/10 reformulation: State the core thesis first, follow with the precise protocol or technical mechanism, and state the quantifiable business impact.`;
        const rectLines = doc.splitTextToSize(`"${rectText}"`, pageWidth - 42);
        const rectH = rectLines.length * 5 + 13;
        if (y + rectH > 280) { doc.addPage(); y = 20; }
        doc.setFillColor(239, 246, 255);
        doc.setDrawColor(191, 219, 254);
        doc.roundedRect(15, y, pageWidth - 30, rectH, 2, 2, "FD");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(9.5);
        doc.setTextColor(30, 64, 175);
        doc.text("[ 10/10 AI RECTIFIED ANSWER ]", 19, y + 6.5);
        doc.setFont("helvetica", "italic");
        doc.setFontSize(9.5);
        doc.setTextColor(30, 41, 59);
        doc.text(rectLines, 19, y + 12.5);
        y += rectH + 3;

        // Strategic Coach Takeaway Block
        if (evalData?.coachFeedback) {
          const coachLines = doc.splitTextToSize(evalData.coachFeedback, pageWidth - 42);
          const coachH = coachLines.length * 5 + 12;
          if (y + coachH > 285) { doc.addPage(); y = 20; }
          doc.setFillColor(240, 253, 244);
          doc.setDrawColor(187, 247, 208);
          doc.roundedRect(15, y, pageWidth - 30, coachH, 2, 2, "FD");
          doc.setFont("helvetica", "bold");
          doc.setFontSize(9);
          doc.setTextColor(22, 101, 52);
          doc.text("[ COACH STRATEGIC TAKEAWAY ]", 19, y + 6);
          doc.setFont("helvetica", "normal");
          doc.setFontSize(9);
          doc.setTextColor(20, 83, 45);
          doc.text(coachLines, 19, y + 11.5);
          y += coachH + 6;
        } else {
          y += 6;
        }
      });

      doc.save(`InterviewAI_Performance_Card_${config.role.replace(/\s+/g, "_")}.pdf`);
    });
  }

  function submitAnswer() {
    if (!currentQuestion || !answer.trim()) return;
    const updatedTurns = [...turns, { question: currentQuestion, answer: answer.trim() }];
    setTurns(updatedTurns);
    setAnswer("");
    recognition.current?.stop();
    const next = questions[updatedTurns.length];
    if (next) window.setTimeout(() => speak(next.question), 350);
    else finishInterview(updatedTurns);
  }

  function finishInterview(completedTurns = turns) {
    recognition.current?.stop();
    setTurns(completedTurns);
    setView("report");
    stopSpeech();
    setAiReport(null);

    if (completedTurns.length > 0) {
      setIsEvaluating(true);
      fetch("/api/interviews/evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ config, turns: completedTurns }),
      })
        .then((res) => res.json())
        .then((data) => {
          if (data && !data.error) {
            setAiReport(data);
          }
        })
        .catch((err) => console.error("Evaluation error:", err))
        .finally(() => setIsEvaluating(false));
    }
  }

  const minutes = String(Math.floor(secondsRemaining / 60)).padStart(2, "0");
  const seconds = String(secondsRemaining % 60).padStart(2, "0");
  const startSetup = () => { setSetupStep(1); setView("setup"); };
  const canContinue = setupStep === 1 ? Boolean(config.company && (config.company !== "Manual" || manualCompany.trim())) : true;
  const nextStep = () => { if (setupStep === 1 && config.company === "Manual") updateConfig("company", manualCompany.trim()); if (canContinue) setSetupStep((step) => Math.min(step + 1, 4)); };
  const previousStep = () => setSetupStep((step) => Math.max(step - 1, 1));

  return (
    <main>
      {view !== "interview" && view !== "preparing" && (
        <nav className="nav wrap"><button className="brand" onClick={() => setView("home")}><span>i</span>interview<span>AI</span></button><div className="nav-links"><a href="#how-it-works">How it works</a><button className="text-button">Sign in</button><button className="pill-button" onClick={startSetup}>Start practicing <b>→</b></button></div></nav>
      )}

      {view === "home" && <section className="hero wrap">
        <div className="hero-copy"><div className="eyebrow"><i /> YOUR PERSONAL INTERVIEW COACH</div><h1>Practice your<br /><em>best answer.</em></h1><p>Realistic mock interviews. Clear, actionable feedback. The confidence to walk into any room ready.</p><div className="hero-actions"><button className="primary-button" onClick={startSetup}>Start a mock interview <b>→</b></button><span>No card needed <i>•</i> Free to start</span></div></div>
        <div className="hero-art" aria-label="AI interview preview"><div className="orb orb-one" /><div className="orb orb-two" /><div className="interview-card"><div className="card-head"><div className="ai-avatar">✦</div><div><strong>InterviewAI</strong><small>Senior Hiring Coach</small></div><span className="online"><i /> Live</span></div><div className="speech">“Tell me about a project that<br />you&apos;re particularly proud of.”</div><div className="audio-bars">{Array.from({ length: 25 }).map((_, index) => <i key={index} style={{ height: `${12 + ((index * 17) % 30)}px` }} />)}</div><div className="candidate"><div className="person">S</div><span>Speaking...</span><b>00:24</b></div></div><div className="floating-score"><span>✦</span><div><small>Confidence</small><strong>Great answer!</strong></div></div></div>
        <div id="how-it-works" className="steps"><div><b>01</b><span>Choose your role & stage</span></div><div><b>02</b><span>Speak with your AI interviewer</span></div><div><b>03</b><span>Get feedback that makes you better</span></div></div>
      </section>}

      {view === "setup" && <section className="wizard-page"><div className="wizard wrap"><div className="wizard-steps">{["Select Company", "Select Role", "Interview Type", "Difficulty"].map((label, index) => <div key={label} className={setupStep === index + 1 ? "wizard-step active" : setupStep > index + 1 ? "wizard-step done" : "wizard-step"}><span>{setupStep > index + 1 ? "✓" : index + 1}</span><b>{label}</b>{index < 3 && <i />}</div>)}</div><div className="wizard-card">{setupStep === 1 && <><h2>Select Company</h2><p>Choose the company you are targeting for your interview.</p><div className="company-grid">{companies.map((company) => <button key={company} className={config.company === company ? "choice selected" : "choice"} onClick={() => updateConfig("company", company)}>{company}</button>)}<button className={config.company === "Manual" ? "choice selected" : "choice"} onClick={() => updateConfig("company", "Manual")}>+ Manual company</button></div>{config.company === "Manual" && <input className="manual-company" autoFocus value={manualCompany} onChange={(event) => setManualCompany(event.target.value)} placeholder="Type the company name" />}</>}{setupStep === 2 && <><h2>Select Role</h2><p>Choose the role you are applying for.</p><div className="role-grid">{roles.map((role) => <button key={role} className={config.role === role ? "choice selected" : "choice"} onClick={() => updateConfig("role", role)}>{role}</button>)}</div><div className="experience-row"><label>Experience level<select value={config.experience} onChange={(event) => updateConfig("experience", event.target.value)}><option>Student / Fresher</option><option>0–2 years</option><option>3–5 years</option></select></label><label>Session length<select value={config.duration} onChange={(event) => updateConfig("duration", Number(event.target.value))}><option value={5}>5 minutes</option><option value={10}>10 minutes</option><option value={15}>15 minutes</option></select></label></div></>}{setupStep === 3 && <><h2>Select Interview Type</h2><p>Choose the type of interview you want to practice.</p><div className="type-list">{stages.map((stage) => <button key={stage.label} className={config.stage === stage.label ? "type-choice selected" : "type-choice"} onClick={() => updateConfig("stage", stage.label)}><span>{stage.icon}</span><div><strong>{stage.label}</strong><small>{stage.description}</small></div></button>)}</div></>}{setupStep === 4 && <><h2>Select Difficulty</h2><p>Choose the difficulty level of your interview questions.</p><div className="type-list">{difficulties.map((difficulty) => <button key={difficulty.label} className={config.difficulty === difficulty.label ? "type-choice selected" : "type-choice"} onClick={() => updateConfig("difficulty", difficulty.label)}><span className={`difficulty-dot ${difficulty.dot}`} /><div><strong>{difficulty.label}</strong><small>{difficulty.description}</small></div></button>)}</div><div className="resume-box wizard-resume"><div className="resume-icon">↑</div><div><strong>Personalize with your résumé <em>optional</em></strong><span>Use your experience to create relevant questions. Your file is not stored.</span></div><label className="upload">Upload résumé<input type="file" accept=".pdf,.doc,.docx,.txt" onChange={(event) => { const file = event.target.files?.[0]; if (!file) { setResumeName(""); updateConfig("resumeContext", undefined); return; } setResumeName(file.name); setIsParsingResume(true); const formData = new FormData(); formData.append("file", file); fetch("/api/parse-resume", { method: "POST", body: formData }).then((res) => res.json()).then((data) => { if (data && data.extractedText) { updateConfig("resumeContext", data.extractedText); } else { updateConfig("resumeContext", `Resume attached: ${file.name}`); } }).catch((err) => { console.error("Resume parse error:", err); updateConfig("resumeContext", `Resume attached: ${file.name}`); }).finally(() => setIsParsingResume(false)); }} /></label></div>{isParsingResume && <p className="file-note" style={{ color: "var(--orange)", fontWeight: 700 }}>✦ Deep extracting text from {resumeName} via pdf-parse...</p>}{resumeName && !isParsingResume && <div style={{ marginTop: "10px", padding: "12px 14px", background: "var(--dark)", borderRadius: "12px", border: "1px solid var(--lime)", color: "#ffffff", fontSize: "13px" }}><div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "4px" }}><strong style={{ color: "var(--lime)" }}>✓ {resumeName} Deep Parsed!</strong><small style={{ opacity: 0.8 }}>{config.resumeContext?.split(/\s+/).filter(Boolean).length || 0} words extracted</small></div><div style={{ fontSize: "12px", opacity: 0.85, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{config.resumeContext ? `"${config.resumeContext.slice(0, 110)}..."` : "Ready for tailored AI questions."}</div></div>}<label className="consent"><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} /><span>I consent to microphone processing. InterviewAI stores transcripts and reports, not audio.</span></label></>}<div className="wizard-footer"><button className="wizard-back" onClick={() => setupStep === 1 ? setView("home") : previousStep()}>← {setupStep === 1 ? "Dashboard" : "Back"}</button>{setupStep < 4 ? <button className="wizard-next" disabled={!canContinue} onClick={nextStep}>Next <b>›</b></button> : <button className="wizard-next" disabled={!consent} onClick={startInterview}>Start Interview <b>›</b></button>}</div></div><p className="question-note">Company patterns are curated from public candidate reports and refreshed over time; they are practice guidance, not a guarantee of exact interview questions.</p></div></section>}

      {view === "preparing" && (
        <section className="wizard-page" style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: "calc(100vh - 88px)" }}>
          <div
            className="wizard-card"
            style={{
              maxWidth: "640px",
              width: "100%",
              minHeight: "460px",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              textAlign: "center",
              padding: "48px 36px",
              position: "relative",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                width: "90px",
                height: "90px",
                borderRadius: "50%",
                background: "radial-gradient(circle, var(--lime) 0%, rgba(205, 251, 74, 0.15) 70%)",
                display: "grid",
                placeItems: "center",
                fontSize: "38px",
                color: "var(--dark)",
                fontWeight: 900,
                marginBottom: "28px",
                boxShadow: "0 0 40px rgba(205, 251, 74, 0.4)",
                animation: "pulse 1.8s infinite ease-in-out",
              }}
            >
              ✦
            </div>

            <div style={{ fontSize: "13px", fontWeight: 800, color: "var(--lime)", letterSpacing: "2px", marginBottom: "12px" }}>
              GEMINI AI AGENT ACTIVE
            </div>

            <h2 style={{ fontSize: "32px", fontFamily: "var(--serif)", margin: "0 0 16px 0", color: "#ffffff" }}>
              InterviewAI is preparing tailored questions for you...
            </h2>

            <p style={{ color: "var(--muted)", fontSize: "16px", lineHeight: "1.6", maxWidth: "480px", margin: "0 0 36px 0" }}>
              Analyzing <strong>{config.company}</strong> hiring standards for a <strong>{config.stage} {config.role}</strong> ({config.difficulty} difficulty). Please wait a moment while your AI interviewer gets ready.
            </p>

            <div style={{ width: "100%", maxWidth: "340px", height: "6px", background: "rgba(255,255,255,0.1)", borderRadius: "100px", overflow: "hidden", position: "relative" }}>
              <div
                style={{
                  position: "absolute",
                  top: 0,
                  bottom: 0,
                  width: "45%",
                  background: "var(--lime)",
                  borderRadius: "100px",
                  animation: "progressSwipe 1.6s infinite ease-in-out",
                }}
              />
            </div>
          </div>
        </section>
      )}

      {view === "interview" && <section className="room"><header className="room-header wrap"><button className="brand"><span>i</span>interview<span>AI</span></button><div className="room-stage"><i /> {config.stage} INTERVIEW <b>·</b> {config.role}</div><div className="timer">{minutes}:{seconds}</div><button className="end" onClick={() => finishInterview()}>End interview</button></header><div className="room-content wrap"><div className="room-progress"><span>Question {Math.min(turns.length + 1, questions.length)} of {questions.length}</span><div><i style={{ width: `${progress}%` }} /></div></div><div className="interviewer"><div className="ai-portrait">✦</div><div className="ai-name"><strong>Alex</strong><span>Your AI interviewer <i /></span></div><button className="sound" onClick={() => currentQuestion && speak(currentQuestion.question)}>↗</button></div><div className="question"><span>QUESTION {turns.length + 1}</span><h2>{currentQuestion?.question ?? "Thanks for your time. I’m preparing your feedback."}</h2></div><div className="answer-panel"><div className="answer-meta"><span>{isListening ? <><i className="recording" /> Listening</> : "Your response"}</span><small>{answer.trim().split(/\s+/).filter(Boolean).length} words</small></div><textarea value={answer} onChange={(event) => setAnswer(event.target.value)} placeholder="Start speaking or type your answer here…" /><div className="answer-footer"><button type="button" className={isListening ? "mic active" : "mic"} onClick={toggleListening}>{isListening ? "■ Stop listening" : "◉ Speak your answer"}</button><button type="button" className="submit-answer" disabled={!answer.trim()} onClick={submitAnswer}>Continue <b>→</b></button></div>{speechError && <p className="speech-error">{speechError}</p>}</div></div></section>}

      {view === "report" && (
        <section className="report wrap">
          <div className="report-top">
            <div>
              <div className="eyebrow">
                <i /> INTERVIEW COMPLETE{" "}
                {isEvaluating && (
                  <span style={{ color: "var(--orange)", marginLeft: "8px", textTransform: "none" }}>
                    ✦ Gemini AI diagnosing every exact answer...
                  </span>
                )}
              </div>
              <h2>
                You showed up.<br />
                <em>That matters.</em>
              </h2>
              <p>
                {isEvaluating
                  ? "Gemini AI is auditing every mistake across your transcript, diagnosing root flaws, and writing 10/10 rewrites..."
                  : "Here is your exhaustive performance review, mistake diagnosis, and AI-rectified answers based 100% on what you said."}
              </p>
            </div>
            <div className="overall">
              <div className="score-ring">
                <strong>{turns.length === 0 ? 0 : isEvaluating ? "..." : (report.overall ?? 0)}</strong>
                <span>/100</span>
              </div>
              <small>{turns.length === 0 ? "NO RESPONSES" : isEvaluating ? "AUDITING..." : "OVERALL SCORE"}</small>
            </div>
          </div>

          <div style={{ marginTop: "35px" }}>
            <article className="insight-card" style={{ maxWidth: "100%", width: "100%" }}>
              <div className="card-label">YOUR PERFORMANCE AUDIT</div>
              {turns.length === 0 ? (
                <>
                  <h3>
                    Session ended.<br />
                    <em>No responses recorded.</em>
                  </h3>
                  <p style={{ maxWidth: "680px" }}>
                    You started the practice session but ended it without answering any questions. To receive a complete Gemini AI competency audit and exact 10/10 answer rewrites, start a new practice session and speak or type your answers to the interviewer.
                  </p>
                </>
              ) : isEvaluating ? (
                <>
                  <h3>
                    Diagnosing transcript.<br />
                    <em>Please wait...</em>
                  </h3>
                  <p style={{ maxWidth: "680px" }}>
                    Gemini AI is auditing every word across your recorded answers, identifying structural communication flaws, and crafting exact 10/10 rewrites for your review.
                  </p>
                </>
              ) : aiReport ? (
                <>
                  <h3 dangerouslySetInnerHTML={{ __html: aiReport.insightTitle }} />
                  <p style={{ maxWidth: "680px" }}>{aiReport.insightSummary}</p>
                </>
              ) : (
                <>
                  <h3>
                    Session completed.<br />
                    <em>Initial evaluation ready.</em>
                  </h3>
                  <p style={{ maxWidth: "680px" }}>
                    Your answers have been processed against our competency scoring engine. Check the breakdown below for word-level insights and structural metrics.
                  </p>
                </>
              )}
              <div className="metrics" style={{ marginTop: "32px" }}>
                <Metric label="Clarity" value={turns.length === 0 ? 0 : (report.clarity ?? 0)} />
                <Metric label={config.stage === "HR" ? "Relevance" : "Reasoning"} value={turns.length === 0 ? 0 : (report.relevance ?? 0)} />
                <Metric label="Depth" value={turns.length === 0 ? 0 : (report.depth ?? 0)} />
              </div>
            </article>
          </div>

          <div style={{ marginTop: "48px", marginBottom: "48px" }}>
            <div style={{ marginBottom: "24px" }}>
              <div className="card-label" style={{ color: "var(--orange)", letterSpacing: "1.2px", fontWeight: 700, fontSize: "12px" }}>
                ✦ EXHAUSTIVE QUESTION-BY-QUESTION AUDIT & MISTAKE RECTIFICATION
              </div>
              <h3 style={{ fontSize: "36px", fontFamily: "var(--serif)", margin: "10px 0 8px 0", color: "var(--ink)", fontWeight: 600, letterSpacing: "-0.8px" }}>Every Turn Evaluated & Perfected</h3>
              <p style={{ color: "var(--muted)", fontSize: "15px", lineHeight: "1.5", margin: 0 }}>
                Select any question tab below to examine your exact wording, root flaws diagnosed by Gemini AI, and your 10/10 rectified answer.
              </p>

              {turns.length > 0 && (
                <div style={{ display: "flex", gap: "12px", flexWrap: "wrap", marginTop: "20px" }}>
                  {turns.map((turn, idx) => {
                    const evalData = aiReport?.turnEvaluations?.[idx];
                    const isActive = selectedTurnIndex === idx;
                    const turnScore = evalData?.score ?? (report.overall ?? 0);
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setSelectedTurnIndex(idx)}
                        style={{
                          padding: "12px 20px",
                          borderRadius: "100px",
                          border: isActive ? "2px solid var(--lime)" : "1px solid var(--line)",
                          background: isActive ? "var(--dark)" : "#ffffff",
                          color: isActive ? "#ffffff" : "var(--ink)",
                          fontWeight: isActive ? 700 : 500,
                          cursor: "pointer",
                          transition: "all 0.2s ease",
                          display: "flex",
                          alignItems: "center",
                          gap: "10px",
                          fontSize: "14px",
                          boxShadow: isActive ? "0 8px 20px rgba(18, 45, 52, 0.18)" : "0 2px 6px rgba(0,0,0,0.03)",
                        }}
                      >
                        <span>Q{idx + 1}: {turn.question.focus || "Question"}</span>
                        <span
                          style={{
                            fontSize: "11px",
                            padding: "3px 9px",
                            borderRadius: "12px",
                            fontWeight: 800,
                            background: isActive ? "var(--lime)" : turnScore >= 80 ? "#ecfbe6" : turnScore >= 60 ? "#fff8e6" : "#fdeced",
                            color: isActive ? "var(--dark)" : turnScore >= 80 ? "#2b6a18" : turnScore >= 60 ? "#946c00" : "#a82020",
                          }}
                        >
                          {turnScore}/100
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {turns.length > 0 ? (
              (() => {
                const activeTurn = turns[selectedTurnIndex] || turns[0];
                const activeEval = aiReport?.turnEvaluations?.[selectedTurnIndex];
                const turnScore = activeEval?.score ?? (report.overall ?? 0);
                const turnVerdict =
                  activeEval?.verdict ||
                  (turnScore >= 80 ? "Strong" : turnScore >= 60 ? "Needs Improvement" : "Missed Opportunity");
                const turnMistakes = activeEval?.mistakesIdentified || [
                  activeTurn.answer.length < 50
                    ? "Response is too brief; lacks necessary technical depth and concrete elaboration."
                    : "Conversational phrasing and repetitive structure diluted the core argument.",
                  "Did not explicitly tie the explanation back to quantifiable metrics or enterprise system constraints.",
                ];
                const turnStrengths = activeEval?.keyStrengths || [
                  activeTurn.answer.length >= 20 ? "Directly addressed the subject matter of the question." : "Attempted to answer the prompt.",
                ];
                const turnRectified =
                  activeEval?.aiRectifiedAnswer ||
                  `Here is a structured 10/10 reformulation of your point: "${activeTurn.answer.trim()}" — When discussing this concept in a senior ${config.role} interview at ${config.company}, state the clear definition first, follow immediately with the exact mechanism/protocol involved, and close with the concrete performance or architectural benefit.`;
                const turnCoach =
                  activeEval?.coachFeedback ||
                  "Focus on structured communication: state the core thesis first, back it up with one technical mechanism, and state the measurable outcome.";

                return (
                  <div
                    style={{
                      background: "var(--dark)",
                      border: "2px solid var(--lime)",
                      borderRadius: "24px",
                      padding: "34px",
                      color: "#ffffff",
                      boxShadow: "0 25px 55px rgba(16, 42, 51, 0.18)",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "flex-start",
                        flexWrap: "wrap",
                        gap: "18px",
                        paddingBottom: "22px",
                        borderBottom: "1px solid rgba(255, 255, 255, 0.12)",
                      }}
                    >
                      <div style={{ flex: 1, minWidth: "280px" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "12px", marginBottom: "10px" }}>
                          <span
                            style={{
                              background: "var(--lime)",
                              color: "var(--dark)",
                              fontSize: "12px",
                              fontWeight: 800,
                              padding: "4px 14px",
                              borderRadius: "100px",
                              letterSpacing: "0.5px",
                            }}
                          >
                            QUESTION {selectedTurnIndex + 1}
                          </span>
                          <span style={{ color: "#b0c4c4", fontSize: "14px" }}>
                            • Assessment Focus: <strong style={{ color: "var(--lime)" }}>{activeTurn.question.focus || "Role Competency"}</strong>
                          </span>
                        </div>
                        <h4 style={{ fontSize: "24px", fontFamily: "var(--serif)", color: "#ffffff", margin: 0, fontWeight: 600, lineHeight: "1.35" }}>
                          {activeTurn.question.question}
                        </h4>
                      </div>
                      <div style={{ textAlign: "right" }}>
                        <div
                          style={{
                            fontSize: "32px",
                            fontWeight: 800,
                            color: turnScore >= 80 ? "#4ade80" : turnScore >= 60 ? "#ffd166" : "#ff6b6b",
                          }}
                        >
                          {turnScore}
                          <span style={{ fontSize: "16px", color: "#88a5a5", fontWeight: 400 }}>/100</span>
                        </div>
                        <div
                          style={{
                            fontSize: "12px",
                            fontWeight: 800,
                            textTransform: "uppercase",
                            letterSpacing: "0.8px",
                            color: turnScore >= 80 ? "#4ade80" : turnScore >= 60 ? "#ffd166" : "#ff6b6b",
                          }}
                        >
                          {turnVerdict}
                        </div>
                      </div>
                    </div>

                    <div style={{ marginTop: "26px" }}>
                      <div style={{ fontSize: "12px", fontWeight: 800, color: "var(--lime)", letterSpacing: "1px", marginBottom: "10px" }}>
                        YOUR EXACT ANSWER TRANSCRIPT
                      </div>
                      <div
                        style={{
                          background: "rgba(0, 0, 0, 0.35)",
                          borderLeft: "4px solid var(--lime)",
                          padding: "18px 22px",
                          borderRadius: "0 14px 14px 0",
                          color: "#ffffff",
                          fontSize: "16px",
                          lineHeight: "1.65",
                          fontStyle: "italic",
                        }}
                      >
                        “{activeTurn.answer || "No response provided."}”
                      </div>
                    </div>

                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "22px", marginTop: "26px" }}>
                      <div style={{ background: "rgba(255, 99, 71, 0.12)", border: "1px solid rgba(255, 99, 71, 0.45)", borderRadius: "18px", padding: "22px" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px", color: "#ff7f70", fontWeight: 800, fontSize: "13px", letterSpacing: "0.5px", marginBottom: "14px" }}>
                          <span>⚠️ MISTAKES & WEAKNESSES DIAGNOSED</span>
                        </div>
                        <ul style={{ margin: 0, paddingLeft: "18px", color: "#ffe5e3", fontSize: "14px", lineHeight: "1.65", display: "flex", flexDirection: "column", gap: "10px" }}>
                          {turnMistakes.map((err, i) => (
                            <li key={i}>{err}</li>
                          ))}
                        </ul>
                      </div>

                      <div style={{ background: "rgba(74, 222, 128, 0.12)", border: "1px solid rgba(74, 222, 128, 0.45)", borderRadius: "18px", padding: "22px" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px", color: "#5eead4", fontWeight: 800, fontSize: "13px", letterSpacing: "0.5px", marginBottom: "14px" }}>
                          <span>✓ WHAT YOU GOT RIGHT</span>
                        </div>
                        <ul style={{ margin: 0, paddingLeft: "18px", color: "#e6fffb", fontSize: "14px", lineHeight: "1.65", display: "flex", flexDirection: "column", gap: "10px" }}>
                          {turnStrengths.map((str, i) => (
                            <li key={i}>{str}</li>
                          ))}
                        </ul>
                      </div>
                    </div>

                    <div
                      style={{
                        marginTop: "26px",
                        background: "linear-gradient(135deg, rgba(205, 251, 74, 0.15) 0%, rgba(16, 185, 129, 0.15) 100%)",
                        border: "1px solid var(--lime)",
                        borderRadius: "18px",
                        padding: "26px",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "14px", flexWrap: "wrap", gap: "10px" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px", color: "var(--lime)", fontWeight: 800, fontSize: "13px", letterSpacing: "0.5px" }}>
                          <span>✦ AI RECTIFIED 10/10 ANSWER (HOW TO SAY THIS IN A REAL INTERVIEW)</span>
                        </div>
                        <span style={{ fontSize: "12px", color: "var(--dark)", background: "var(--lime)", fontWeight: 800, padding: "4px 12px", borderRadius: "100px" }}>
                          Top 1% Response Pattern
                        </span>
                      </div>
                      <p style={{ margin: 0, color: "#ffffff", fontSize: "16px", lineHeight: "1.7", whiteSpace: "pre-line" }}>
                        {turnRectified}
                      </p>
                    </div>

                    <div
                      style={{
                        marginTop: "22px",
                        display: "flex",
                        alignItems: "flex-start",
                        gap: "16px",
                        background: "rgba(255, 255, 255, 0.07)",
                        padding: "20px 22px",
                        borderRadius: "16px",
                        border: "1px solid rgba(255, 255, 255, 0.16)",
                      }}
                    >
                      <span style={{ fontSize: "22px" }}>💡</span>
                      <div>
                        <strong style={{ display: "block", color: "var(--lime)", fontSize: "15px", marginBottom: "4px" }}>
                          Coach&apos;s Strategic Takeaway for Q{selectedTurnIndex + 1}
                        </strong>
                        <p style={{ margin: 0, color: "#e2eeee", fontSize: "14px", lineHeight: "1.65" }}>
                          {turnCoach}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })()
            ) : (
              <div style={{ padding: "34px", textAlign: "center", color: "var(--muted)", background: "#ffffff", border: "1px solid var(--line)", borderRadius: "20px" }}>
                No turns recorded for this session.
              </div>
            )}
          </div>

          <div className="report-actions" style={{ marginTop: "48px", display: "flex", justifyContent: "center", gap: "20px", flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={() => setView("setup")}
              style={{
                padding: "18px 32px",
                borderRadius: "100px",
                background: "#ffffff",
                color: "var(--ink)",
                border: "2px solid #cbd5e1",
                fontSize: "16px",
                fontWeight: 700,
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                gap: "10px",
                boxShadow: "0 6px 16px rgba(0,0,0,0.05)",
                transition: "all 0.2s ease",
              }}
            >
              <span style={{ fontSize: "18px" }}>↻</span> Retake Interview
            </button>
            <button
              type="button"
              onClick={generateAndDownloadPDF}
              style={{
                padding: "18px 36px",
                borderRadius: "100px",
                background: "var(--dark)",
                color: "var(--lime)",
                border: "2px solid var(--lime)",
                fontSize: "16px",
                fontWeight: 800,
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                gap: "12px",
                boxShadow: "0 12px 30px rgba(18, 45, 52, 0.28)",
                transition: "all 0.2s ease",
              }}
            >
              <span style={{ fontSize: "18px" }}>↓</span> View & Download Performance Card
            </button>
          </div>

          {showShareModal && (
            <div
              style={{
                position: "fixed",
                inset: 0,
                background: "rgba(16, 42, 51, 0.65)",
                backdropFilter: "blur(6px)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                zIndex: 1000,
                padding: "20px",
              }}
            >
              <div
                style={{
                  background: "var(--paper)",
                  border: "1px solid var(--line)",
                  borderRadius: "24px",
                  padding: "36px",
                  maxWidth: "520px",
                  width: "100%",
                  boxShadow: "0 25px 60px rgba(16, 42, 51, 0.3)",
                  position: "relative",
                  color: "var(--ink)",
                }}
              >
                <button
                  type="button"
                  onClick={() => setShowShareModal(false)}
                  style={{
                    position: "absolute",
                    top: "22px",
                    right: "24px",
                    background: "transparent",
                    border: "none",
                    fontSize: "24px",
                    cursor: "pointer",
                    color: "var(--muted)",
                  }}
                >
                  ×
                </button>

                <div style={{ fontSize: "12px", fontWeight: 800, color: "var(--orange)", letterSpacing: "1px", marginBottom: "8px" }}>
                  ✦ INVITE & SHARE EXPERIENCE
                </div>
                <h3 style={{ fontSize: "26px", fontFamily: "var(--serif)", margin: "0 0 12px 0" }}>
                  Inspire others to practice.
                </h3>
                <p style={{ color: "var(--muted)", fontSize: "14px", lineHeight: "1.5", margin: "0 0 22px 0" }}>
                  Share your AI assessment results and invite friends or colleagues to try a realistic mock interview with Gemini AI.
                </p>

                <div
                  style={{
                    background: "var(--dark)",
                    color: "#ffffff",
                    borderRadius: "16px",
                    padding: "20px",
                    marginBottom: "24px",
                    border: "1px solid rgba(205, 251, 74, 0.3)",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
                    <span style={{ fontSize: "12px", color: "var(--lime)", fontWeight: 800 }}>MY INTERVIEWAI RESULT</span>
                    <span style={{ background: "var(--lime)", color: "var(--dark)", fontWeight: 800, fontSize: "12px", padding: "3px 10px", borderRadius: "100px" }}>
                      {turns.length === 0 ? 0 : (report.overall ?? 0)}/100 Score
                    </span>
                  </div>
                  <p style={{ margin: 0, fontSize: "14px", lineHeight: "1.6", color: "#e2eeee", fontStyle: "italic" }}>
                    “Just completed my {config.stage} {config.role} interview review on InterviewAI! Diagnosed &amp; perfected by Gemini AI with exact 10/10 answer rewrites.”
                  </p>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                  <button
                    type="button"
                    onClick={() => {
                      const text = `🚀 I just scored ${turns.length === 0 ? 0 : (report.overall ?? 0)}/100 on my ${config.stage} ${config.role} mock interview with InterviewAI!\n\n💡 Diagnosed & perfected by Gemini AI with exact 10/10 answer rewrites.\n\nTry a realistic AI mock interview and test your skills for free: ${window.location.origin}`;
                      navigator.clipboard?.writeText(text);
                      setShareCopied(true);
                      setTimeout(() => setShareCopied(false), 3000);
                    }}
                    style={{
                      padding: "16px",
                      borderRadius: "14px",
                      background: shareCopied ? "#22c55e" : "var(--lime)",
                      color: shareCopied ? "#ffffff" : "var(--dark)",
                      fontWeight: 800,
                      fontSize: "15px",
                      cursor: "pointer",
                      border: "none",
                      transition: "all 0.2s ease",
                    }}
                  >
                    {shareCopied ? "✓ Copied Invite Summary to Clipboard!" : "📋 Copy Invite & Share Summary"}
                  </button>

                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                    <button
                      type="button"
                      onClick={() => {
                        const text = `🚀 I just scored ${turns.length === 0 ? 0 : (report.overall ?? 0)}/100 on my ${config.stage} ${config.role} mock interview with @InterviewAI! Diagnosed & perfected by Gemini AI. Try it free: ${window.location.origin}`;
                        window.open(`https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`, "_blank");
                      }}
                      style={{
                        padding: "13px",
                        borderRadius: "12px",
                        background: "#000000",
                        color: "#ffffff",
                        fontWeight: 700,
                        fontSize: "13px",
                        cursor: "pointer",
                        border: "none",
                      }}
                    >
                      Share on X / Twitter ↗
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const text = `Check out my AI interview score and try your own realistic mock interview:`;
                        window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(text + " " + window.location.origin)}`, "_blank");
                      }}
                      style={{
                        padding: "13px",
                        borderRadius: "12px",
                        background: "#25D366",
                        color: "#ffffff",
                        fontWeight: 700,
                        fontSize: "13px",
                        cursor: "pointer",
                        border: "none",
                      }}
                    >
                      Share on WhatsApp ↗
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>
      )}
    </main>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return <div className="metric"><div><span>{label}</span><strong>{value}</strong></div><i><b style={{ width: `${value}%` }} /></i></div>;
}

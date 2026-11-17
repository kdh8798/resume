import { Router, type IRouter } from "express";
import { and, desc, eq } from "drizzle-orm";
import {
  CreateInterviewBody,
  CreateInterviewResponse,
  EvaluateAnswersParams,
  EvaluateAnswersResponse,
  GetInterviewParams,
  GetInterviewResponse,
  ListInterviewsResponse,
  SubmitAnswersBody,
  SubmitAnswersParams,
  SubmitAnswersResponse,
} from "@workspace/api-zod";
import { db, interviewSessionsTable, interviewQuestionsTable, resumesTable, companiesTable } from "@workspace/db";
import { requireAuth } from "../middlewares/auth";
import { getAI } from "../lib/openai";
import { resumeHtmlToText } from "../lib/resume-text";

const router: IRouter = Router();

function parseId(params: unknown, schema: typeof GetInterviewParams) {
  return schema.safeParse(params);
}

async function getSessionWithQuestions(sessionId: number, userId: number) {
  const [session] = await db.select().from(interviewSessionsTable)
    .where(and(eq(interviewSessionsTable.id, sessionId), eq(interviewSessionsTable.userId, userId)));
  if (!session) return null;

  const [[resume], [company], questions] = await Promise.all([
    db.select({ title: resumesTable.title }).from(resumesTable)
      .where(and(eq(resumesTable.id, session.resumeId), eq(resumesTable.userId, userId))),
    db.select({
      name: companiesTable.name,
      talentProfile: companiesTable.talentProfile,
      jobDescription: companiesTable.jobDescription,
    }).from(companiesTable)
      .where(and(eq(companiesTable.id, session.companyId), eq(companiesTable.userId, userId))),
    db.select().from(interviewQuestionsTable)
      .where(eq(interviewQuestionsTable.sessionId, sessionId))
      .orderBy(interviewQuestionsTable.order),
  ]);

  return {
    id: session.id,
    userId: session.userId,
    resumeId: session.resumeId,
    companyId: session.companyId,
    status: session.status,
    questions: questions.map((q) => ({
      id: q.id,
      question: q.question,
      order: q.order,
      answer: q.answer ?? null,
      feedback: q.feedback ?? null,
      score: q.score ?? null,
    })),
    overallScore: session.overallScore ?? null,
    overallFeedback: session.overallFeedback ?? null,
    resumeTitle: resume?.title ?? null,
    companyName: company?.name ?? null,
    createdAt: session.createdAt.toISOString(),
    evaluatedAt: session.evaluatedAt?.toISOString() ?? null,
  };
}

/** 이력서 텍스트에서 최종학력 졸업연도를 추출 (4자리 연도 패턴) */
function detectGraduationYear(resumeText: string): number | null {
  const matches = [
    ...resumeText.matchAll(/(\d{4})[^\d]{0,10}(?:졸업|수료|졸|학교\s*졸)/g),
    ...resumeText.matchAll(/(?:졸업|수료|졸)[^\d]{0,10}(\d{4})/g),
    ...resumeText.matchAll(/(\d{4})\s*\.\s*(?:02|08|2|8)\s*졸업/g),
  ];
  const years = [...matches]
    .map((m) => parseInt(m[1], 10))
    .filter((year) => year >= 1990 && year <= new Date().getFullYear());
  return years.length > 0 ? Math.max(...years) : null;
}

function companyContext(company: { name: string; talentProfile: string | null; jobDescription: string | null }) {
  return [
    `회사명(정확히 이 회사): ${company.name}`,
    `인재상: ${company.talentProfile || "(등록된 인재상 없음)"}`,
    `채용공고/직무기술서: ${company.jobDescription || "(등록된 직무기술서 없음)"}`,
  ].join("\n");
}

function abstractQuestion(paper: { title?: string; abstract?: string }): string {
  const evidence = resumeHtmlToText(paper.abstract).replace(/\s+/g, " ").slice(0, 180);
  return `"${paper.title || "해당 논문"}"의 Abstract에 기재된 “${evidence}${evidence.length === 180 ? "…" : ""}” 내용을 바탕으로, 연구 문제와 본인의 구체적인 기여를 설명해 주세요.`;
}

router.get("/interviews", requireAuth, async (req, res): Promise<void> => {
  const sessions = await db.select().from(interviewSessionsTable)
    .where(eq(interviewSessionsTable.userId, req.session.userId!))
    .orderBy(desc(interviewSessionsTable.createdAt));
  const results = await Promise.all(sessions.map((session) => getSessionWithQuestions(session.id, req.session.userId!)));
  res.json(ListInterviewsResponse.parse(results.filter((result) => result !== null)));
});

router.post("/interviews", requireAuth, async (req, res): Promise<void> => {
  const input = CreateInterviewBody.safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ error: input.error.message });
    return;
  }
  const userId = req.session.userId!;
  const { resumeId, companyId } = input.data;
  const [[resume], [company]] = await Promise.all([
    db.select().from(resumesTable).where(and(eq(resumesTable.id, resumeId), eq(resumesTable.userId, userId))),
    db.select().from(companiesTable).where(and(eq(companiesTable.id, companyId), eq(companiesTable.userId, userId))),
  ]);
  if (!resume) {
    res.status(400).json({ error: "이력서를 찾을 수 없습니다." });
    return;
  }
  if (!company) {
    res.status(400).json({ error: "회사를 찾을 수 없습니다." });
    return;
  }

  const [session] = await db.insert(interviewSessionsTable)
    .values({ userId, resumeId, companyId, status: "pending" })
    .returning();

  const resumeText = [resume.content, resume.coverLetter].map(resumeHtmlToText).filter(Boolean).join("\n\n");
  let papers: Array<{ title?: string; authors?: string[]; venue?: string; abstract?: string }> = [];
  try {
    const career = JSON.parse(resume.careerAnalysisResult ?? "{}") as { papers?: unknown };
    if (Array.isArray(career.papers)) papers = career.papers.slice(0, 10);
  } catch { papers = []; }
  const paperWithAbstract = papers.find((paper) => typeof paper.abstract === "string" && paper.abstract.trim().length > 0);
  const paperContext = papers.length > 0
    ? `\n\n논문 정보:\n${papers.map((paper, index) => `${index + 1}. 제목: ${paper.title || "(미상)"}\n저자순: ${(paper.authors || []).join(", ") || "(미상)"}\n학회/저널: ${paper.venue || "(미상)"}\nAbstract: ${paper.abstract || "(기재 없음)"}`).join("\n\n")}`
    : "";
  const gradYear = detectGraduationYear(resumeText);
  const currentYear = new Date().getFullYear();
  const gapInstruction = gradYear !== null && currentYear - gradYear >= 3
    ? `\n지원자의 최종학력 졸업연도는 ${gradYear}년입니다. 졸업 후 기간 및 역량 유지 노력 질문을 1~2개 반드시 포함하세요.`
    : "";

  try {
    const ai = await getAI();
    const response = await ai.openai.chat.completions.create({
      model: ai.model,
      messages: [
        {
          role: "system",
          content: `당신은 채용 면접관입니다. 반드시 아래에 제공된 정확한 회사명, 인재상, 채용공고/직무기술서에 맞춰 이력서 기반 면접 질문 5개를 생성하세요. 다른 회사나 일반적인 회사로 바꾸지 마세요.${gapInstruction}${paperWithAbstract ? "\n논문 Abstract가 제공된 경우 그 연구 내용·방법·기여를 직접 확인하는 질문을 1개 포함하고 source를 paper_abstract로 지정하세요." : ""}
JSON 형식으로만 반환: { "questions": [{ "question": "질문", "source": "resume|company|paper_abstract" }] }`,
        },
        { role: "user", content: `이력서:\n${resumeText || "(내용 없음)"}${paperContext}\n\n지원 회사 정보:\n${companyContext(company)}` },
      ],
      response_format: { type: "json_object" },
    });
    const parsed = JSON.parse(response.choices[0]?.message?.content ?? "{}") as { questions?: unknown[] };
    const items = Array.isArray(parsed.questions) ? parsed.questions : [];
    let questions = items.map((item) => typeof item === "string"
      ? { question: item, source: "" }
      : { question: typeof (item as { question?: unknown })?.question === "string" ? (item as { question: string }).question : "", source: (item as { source?: unknown })?.source })
      .filter((item) => item.question.trim().length > 0);
    if (paperWithAbstract) {
      questions = questions.filter((item) => item.source !== "paper_abstract");
      questions.unshift({ question: abstractQuestion(paperWithAbstract), source: "paper_abstract" });
    }
    questions = [...new Map(questions.map((item) => [item.question.trim(), item])).values()].slice(0, 5);
    const fallbackQuestions = [
      `${company.name}의 지원 직무에서 가장 먼저 기여할 수 있는 본인의 경험을 설명해 주세요.`,
      "이력서에 기재한 성과 중 가장 어려운 문제를 해결한 과정을 구체적으로 설명해 주세요.",
      "협업 중 의견 충돌을 조정하고 결과를 만든 경험을 설명해 주세요.",
      "지원 직무 역량을 최근까지 발전시키기 위해 어떤 노력을 했는지 설명해 주세요.",
      `${company.name}의 인재상과 본인이 부합한다고 생각하는 근거를 사례로 설명해 주세요.`,
    ];
    for (const fallback of fallbackQuestions) {
      if (questions.length >= 5) break;
      if (!questions.some((item) => item.question === fallback)) questions.push({ question: fallback, source: "resume" });
    }
    if (questions.length > 0) {
      await db.insert(interviewQuestionsTable).values(
        questions.map((item, index) => ({ sessionId: session.id, question: item.question.trim(), order: index + 1 })),
      );
      await db.update(interviewSessionsTable).set({ status: "questions_generated" })
        .where(and(eq(interviewSessionsTable.id, session.id), eq(interviewSessionsTable.userId, userId)));
    }
  } catch (err) {
    req.log.error({ err, sessionId: session.id }, "Failed to generate interview questions");
  }

  const result = await getSessionWithQuestions(session.id, userId);
  res.status(201).json(CreateInterviewResponse.parse(result));
});

router.get("/interviews/:id", requireAuth, async (req, res): Promise<void> => {
  const params = parseId(req.params, GetInterviewParams);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const result = await getSessionWithQuestions(params.data.id, req.session.userId!);
  if (!result) {
    res.status(404).json({ error: "면접 세션을 찾을 수 없습니다." });
    return;
  }
  res.json(GetInterviewResponse.parse(result));
});

router.post("/interviews/:id/answers", requireAuth, async (req, res): Promise<void> => {
  const params = parseId(req.params, SubmitAnswersParams);
  const input = SubmitAnswersBody.safeParse(req.body);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  if (!input.success) {
    res.status(400).json({ error: input.error.message });
    return;
  }
  const userId = req.session.userId!;
  const session = await getSessionWithQuestions(params.data.id, userId);
  if (!session) {
    res.status(404).json({ error: "면접 세션을 찾을 수 없습니다." });
    return;
  }
  const submittedIds = input.data.answers.map((item) => item.questionId);
  if (new Set(submittedIds).size !== submittedIds.length || submittedIds.some((id) => !session.questions.some((question) => question.id === id))) {
    res.status(400).json({ error: "이 면접 세션에 속하지 않는 질문이 포함되어 있습니다." });
    return;
  }

  await Promise.all(input.data.answers.map(({ questionId, answer }) =>
    db.update(interviewQuestionsTable).set({ answer, feedback: null, score: null })
      .where(and(eq(interviewQuestionsTable.id, questionId), eq(interviewQuestionsTable.sessionId, session.id))),
  ));
  await db.update(interviewSessionsTable).set({
    status: "answers_submitted",
    overallScore: null,
    overallFeedback: null,
    evaluatedAt: null,
  }).where(and(eq(interviewSessionsTable.id, session.id), eq(interviewSessionsTable.userId, userId)));

  const result = await getSessionWithQuestions(session.id, userId);
  res.json(SubmitAnswersResponse.parse(result));
});

router.post("/interviews/:id/evaluate", requireAuth, async (req, res): Promise<void> => {
  const params = parseId(req.params, EvaluateAnswersParams);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const userId = req.session.userId!;
  const session = await getSessionWithQuestions(params.data.id, userId);
  if (!session) {
    res.status(404).json({ error: "면접 세션을 찾을 수 없습니다." });
    return;
  }
  if (session.questions.length === 0 || session.questions.some((question) => question.answer == null)) {
    res.status(400).json({ error: "모든 면접 질문에 답변을 제출한 후 평가할 수 있습니다." });
    return;
  }
  const [company] = await db.select({
    name: companiesTable.name,
    talentProfile: companiesTable.talentProfile,
    jobDescription: companiesTable.jobDescription,
  }).from(companiesTable).where(and(eq(companiesTable.id, session.companyId), eq(companiesTable.userId, userId)));
  if (!company) {
    res.status(404).json({ error: "회사를 찾을 수 없습니다." });
    return;
  }

  try {
    const ai = await getAI();
    const response = await ai.openai.chat.completions.create({
      model: ai.model,
      messages: [
        {
          role: "system",
          content: `당신은 채용 면접관입니다. 답변을 반드시 제공된 정확한 회사명, 인재상, 채용공고/직무기술서 기준으로 평가하세요. 각 질문을 0~100 정수 점수와 한국어 피드백 2~4문장으로 평가하고, 종합 점수와 피드백을 반환하세요. JSON만 반환하세요:
{ "overallScore": 0, "overallFeedback": "종합 피드백", "evaluations": [{ "questionId": 1, "score": 0, "feedback": "피드백" }] }`,
        },
        {
          role: "user",
          content: `지원 회사 정보:\n${companyContext(company)}\n\n질문과 답변:\n${session.questions.map((question) => `질문 ID ${question.id}: ${question.question}\n답변: ${question.answer}`).join("\n\n")}`,
        },
      ],
      response_format: { type: "json_object" },
    });
    const evaluation = JSON.parse(response.choices[0]?.message?.content ?? "{}") as {
      overallScore?: unknown; overallFeedback?: unknown;
      evaluations?: Array<{ questionId?: unknown; score?: unknown; feedback?: unknown }>;
    };
    if (typeof evaluation.overallScore !== "number" || !Number.isInteger(evaluation.overallScore) || evaluation.overallScore < 0 || evaluation.overallScore > 100 ||
      typeof evaluation.overallFeedback !== "string" || !Array.isArray(evaluation.evaluations)) {
      throw new Error("AI returned an invalid interview evaluation");
    }
    const evaluations = new Map(evaluation.evaluations
      .filter((item): item is { questionId: number; score: number; feedback: string } =>
        typeof item.questionId === "number" && Number.isInteger(item.questionId) &&
        typeof item.score === "number" && Number.isInteger(item.score) && item.score >= 0 && item.score <= 100 &&
        typeof item.feedback === "string")
      .map((item) => [item.questionId, item]));
    if (evaluations.size !== session.questions.length || session.questions.some((question) => !evaluations.has(question.id))) {
      throw new Error("AI evaluation did not cover every interview question");
    }
    await Promise.all(session.questions.map((question) => {
      const item = evaluations.get(question.id)!;
      return db.update(interviewQuestionsTable).set({ score: item.score, feedback: item.feedback })
        .where(and(eq(interviewQuestionsTable.id, question.id), eq(interviewQuestionsTable.sessionId, session.id)));
    }));
    await db.update(interviewSessionsTable).set({
      status: "evaluated",
      overallScore: evaluation.overallScore,
      overallFeedback: evaluation.overallFeedback,
      evaluatedAt: new Date(),
    }).where(and(eq(interviewSessionsTable.id, session.id), eq(interviewSessionsTable.userId, userId)));
  } catch (err) {
    req.log.error({ err, sessionId: session.id }, "Failed to evaluate interview answers");
    res.status(502).json({ error: "면접 답변 평가를 완료하지 못했습니다. 잠시 후 다시 시도해주세요." });
    return;
  }

  const result = await getSessionWithQuestions(session.id, userId);
  res.json(EvaluateAnswersResponse.parse(result));
});


/** 답변 근거를 더 구체화하는 후속 질문을 생성한다. */
router.post("/interviews/:id/follow-up", requireAuth, async (req, res): Promise<void> => {
  const params = parseId(req.params, GetInterviewParams);
  const questionId = Number(req.body?.questionId);
  if (!params.success || !Number.isInteger(questionId) || questionId <= 0) {
    res.status(400).json({ error: "면접 질문 정보를 확인해주세요." });
    return;
  }

  const userId = req.session.userId!;
  const session = await getSessionWithQuestions(params.data.id, userId);
  if (!session) {
    res.status(404).json({ error: "면접 세션을 찾을 수 없습니다." });
    return;
  }
  const original = session.questions.find((question) => question.id === questionId);
  if (!original || !original.answer?.trim()) {
    res.status(400).json({ error: "답변이 저장된 질문만 꼬리질문을 생성할 수 있습니다." });
    return;
  }
  if (session.questions.length >= 12) {
    res.status(400).json({ error: "면접당 질문은 최대 12개까지 생성할 수 있습니다." });
    return;
  }
  const [company] = await db.select({
    name: companiesTable.name,
    talentProfile: companiesTable.talentProfile,
    jobDescription: companiesTable.jobDescription,
  }).from(companiesTable).where(and(eq(companiesTable.id, session.companyId), eq(companiesTable.userId, userId)));
  if (!company) {
    res.status(404).json({ error: "회사를 찾을 수 없습니다." });
    return;
  }

  try {
    const ai = await getAI();
    const response = await ai.openai.chat.completions.create({
      model: ai.model,
      response_format: { type: "json_object" },
      max_completion_tokens: 900,
      messages: [
        {
          role: "system",
          content: `당신은 지원자의 답변을 더 깊이 확인하는 면접관입니다.
앞선 질문과 답변, 기업 인재상 및 직무 정보를 바탕으로 답변의 구체성·본인 기여·성과 근거 중 아직 확인되지 않은 한 가지를 묻는 꼬리질문 1개를 만드세요.
앞선 질문을 단순 반복하지 말고, 유도하거나 압박하는 표현은 피하세요. 답변에 없는 사실을 전제하지 마세요.
JSON만 반환: {"question":"후속 질문"}`,
        },
        {
          role: "user",
          content: `회사 정보:\n${companyContext(company)}\n\n앞선 질문: ${original.question}\n지원자 답변: ${original.answer}\nAI 피드백: ${original.feedback || "(없음)"}`,
        },
      ],
    });
    const parsed = JSON.parse(response.choices[0]?.message?.content ?? "{}") as { question?: unknown };
    const question = typeof parsed.question === "string" ? parsed.question.trim().slice(0, 1000) : "";
    if (!question) throw new Error("AI returned an empty follow-up question");

    await db.insert(interviewQuestionsTable).values({
      sessionId: session.id,
      question,
      order: Math.max(...session.questions.map((item) => item.order), 0) + 1,
    });
    await db.update(interviewSessionsTable).set({
      status: "questions_generated",
      overallScore: null,
      overallFeedback: null,
      evaluatedAt: null,
    }).where(and(eq(interviewSessionsTable.id, session.id), eq(interviewSessionsTable.userId, userId)));

    const result = await getSessionWithQuestions(session.id, userId);
    res.json(GetInterviewResponse.parse(result));
  } catch (err) {
    req.log.error({ err, sessionId: session.id, questionId }, "Failed to generate interview follow-up");
    res.status(502).json({ error: "꼬리질문을 생성하지 못했습니다. 잠시 후 다시 시도해주세요." });
  }
});

export default router;
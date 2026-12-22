import {
  addSignupAnswerByHand,
  findSignupAnswerRound,
  listSignupRounds,
  readSignupAnswers,
  readSignupFormHead,
  type SignupAnswersPage,
} from "@/db/signup-forms-admin";
import { refuseAdminRead } from "@/lib/admin/route-guard";
import { API_NO_STORE_HEADERS, jsonNoStore } from "@/lib/http-security";
import { parseSignupManualAnswer } from "@/lib/signup-forms/admin-input";
import { buildCsv } from "@/lib/signup-forms/answers-csv";
import {
  answersTableQuestions,
  answerText,
  questionTitle,
} from "@/lib/signup-forms/answers-table";
import { isUuid } from "@/lib/uuid";

import {
  allUuids,
  failureResponse,
  invalidInputResponse,
  notFoundResponse,
  readFormWrite,
  resultResponse,
} from "../../route-guard";

export const runtime = "nodejs";

type Context = { params: Promise<{ formId: string }> };

const warsawDateTime = (value: Date | null) =>
  value
    ? new Intl.DateTimeFormat("ru-RU", {
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        month: "2-digit",
        timeZone: "Europe/Warsaw",
        year: "numeric",
      }).format(value)
    : "";

/** The same columns as the table, plus Telegram and country it keeps in the row. */
const answersCsv = (page: SignupAnswersPage) => {
  const questions = answersTableQuestions(page.questions, page.answers);
  const header = [
    "Имя",
    "Email",
    "Instagram",
    "Telegram",
    "Страна",
    "Тариф",
    ...questions.map(questionTitle),
    "Оплачено",
    ...page.marks.map((mark) => mark.label),
    "Заметка",
    "Язык",
    "Когда",
    "Откуда",
  ];
  const rows = page.answers.map((answer) => [
    answer.fullName,
    answer.email,
    // Handles without «@»: a spreadsheet would otherwise take them for formulas.
    answer.instagram,
    answer.telegram?.replace(/^@+/u, ""),
    answer.country,
    answer.offerLabel,
    ...questions.map((question) =>
      answerText(
        question,
        answer.values.find((value) => value.questionId === question.id),
      ),
    ),
    answer.paidOnSiteAt
      ? `на сайте, ${warsawDateTime(answer.paidOnSiteAt)}`
      : answer.paidOffsiteAt
        ? "вне сайта, по приглашению"
        : answer.paidByHandAt
          ? `вручную, ${warsawDateTime(answer.paidByHandAt)}`
          : "",
    ...page.marks.map((mark) => (answer.markIds.includes(mark.id) ? "да" : "")),
    answer.note,
    answer.locale?.toUpperCase() ?? "",
    warsawDateTime(answer.submittedAt),
    answer.source === "admin" ? "добавлено вручную" : "сайт",
  ]);
  return buildCsv([header, ...rows]);
};

/**
 * A round's answers (`?round=`, the current round when absent) with the round
 * tabs; `?answer=` finds the round of that answer instead (the current one when it is
 * gone); `&format=csv` downloads the same table as a file.
 */
export async function GET(request: Request, { params }: Context) {
  const refused = await refuseAdminRead(request);
  if (refused) return refused;
  const { formId } = await params;
  if (!allUuids(formId)) return notFoundResponse();
  const url = new URL(request.url);
  const requestedRound = url.searchParams.get("round");
  if (requestedRound && !isUuid(requestedRound)) return notFoundResponse();
  const requestedAnswer = url.searchParams.get("answer");
  if (requestedAnswer && !isUuid(requestedAnswer)) return notFoundResponse();

  try {
    const [rounds, form, answerRound] = await Promise.all([
      listSignupRounds(formId),
      readSignupFormHead(formId),
      requestedAnswer ? findSignupAnswerRound(formId, requestedAnswer) : null,
    ]);
    const roundId = requestedRound ?? answerRound ?? rounds[0]?.id;
    if (!roundId || !form) return notFoundResponse();
    const page = await readSignupAnswers(formId, roundId);
    if (!page) return notFoundResponse();

    if (url.searchParams.get("format") === "csv") {
      const slug = form.slug;
      const roundPart = page.round.label.replace(/[^\p{L}\p{N}.-]+/gu, "-");
      return new Response(answersCsv(page), {
        headers: {
          ...API_NO_STORE_HEADERS,
          "Content-Disposition": `attachment; filename="${slug}.csv"; filename*=UTF-8''${encodeURIComponent(`${slug}-${roundPart}.csv`)}`,
          "Content-Type": "text/csv; charset=utf-8",
        },
      });
    }
    return jsonNoStore({ ...page, form, rounds });
  } catch (error) {
    return failureResponse("Failed to read sign-up answers", error);
  }
}

/** «+ Строка»: a person added by hand to the current round. */
export async function POST(request: Request, { params }: Context) {
  const write = await readFormWrite(request);
  if (write.response) return write.response;
  const { formId } = await params;
  const roundId = (write.body as { roundId?: unknown }).roundId;
  if (!allUuids(formId) || !isUuid(roundId)) return notFoundResponse();
  const input = parseSignupManualAnswer(write.body);
  if (!input.ok) return invalidInputResponse(input.error);
  try {
    return resultResponse(
      await addSignupAnswerByHand(formId, roundId, input.value),
      ({ answerId }) => ({ answerId }),
    );
  } catch (error) {
    return failureResponse("Failed to add a sign-up answer by hand", error);
  }
}

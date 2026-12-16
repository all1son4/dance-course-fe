import type { SignupQuestionKind, SignupQuestionOption } from "@/db/schema";

import { pickLocalizedText } from "./form-state";

/*
 * How an answers table reads, the same in the admin and in the CSV: which of the
 * form's questions get a column in a round, and how one answer to a question is
 * written. Choices are stored as codes and shown in Russian (English where the admin
 * left Russian empty); free text is shown as the person wrote it.
 */

export type AnswersTableQuestion = {
  id: string;
  kind: SignupQuestionKind;
  labelEn: string;
  labelRu: string | null;
  options: SignupQuestionOption[] | null;
  retiredAt: Date | string | null;
};

export type AnswersTableValue = {
  optionCodes: string[] | null;
  questionId: string;
  textValue: string | null;
};

/** Current questions, plus retired ones this round still has answers to. */
export const answersTableQuestions = <Q extends AnswersTableQuestion>(
  questions: Q[],
  answers: Array<{ values: AnswersTableValue[] }>,
) => {
  const answered = new Set(
    answers.flatMap((answer) => answer.values.map((value) => value.questionId)),
  );
  return questions.filter((question) => !question.retiredAt || answered.has(question.id));
};

export const questionTitle = (
  question: Pick<AnswersTableQuestion, "labelEn" | "labelRu">,
) => pickLocalizedText({ en: question.labelEn, ru: question.labelRu }, "ru");

/** One answer as text: chosen options by their Russian label, or the typed text. */
export const answerText = (
  question: Pick<AnswersTableQuestion, "options">,
  value: AnswersTableValue | undefined,
) => {
  if (!value) return "";
  if (value.textValue !== null) return value.textValue;
  const options = question.options ?? [];
  return (value.optionCodes ?? [])
    .map((code) => {
      const option = options.find((candidate) => candidate.code === code);
      return option ? pickLocalizedText(option.labels, "ru") : code;
    })
    .join(", ");
};

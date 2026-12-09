import type { CohortOverview } from "@/lib/online-group/cohort-admin";

import { SheetDialog } from "../ui/feedback";
import { AdminButton, Muted, Row } from "../ui/primitives";
import { NextCohortForm, type NextCohortInput } from "./cohort-transition-guide";

/** «Завести следующий поток»: the record of the cohort after the newest one. */
export const NextCohortDialog = ({
  chats,
  error,
  isCreating,
  latest,
  onChange,
  onClose,
  onSubmit,
  value,
}: {
  chats: { chatId: string; title: string }[];
  error: string;
  isCreating: boolean;
  latest: CohortOverview;
  onChange: (value: NextCohortInput) => void;
  onClose: () => void;
  onSubmit: () => void;
  value: NextCohortInput;
}) => {
  // Why «Завести поток» is off, said next to it instead of a silent grey button.
  const nextMissing = [
    value.title.trim() ? "" : "название",
    value.mainChatId ? "" : "чат",
    value.startsAt ? "" : "дату старта",
  ].filter(Boolean);

  return (
    <SheetDialog
      open
      onClose={onClose}
      title="Завести следующий поток"
      footer={
        <Row $gap={10}>
          <AdminButton
            variant="primary"
            loading={isCreating}
            disabled={!value.title.trim() || !value.mainChatId || !value.startsAt}
            onClick={onSubmit}
          >
            Завести поток
          </AdminButton>
          {nextMissing.length > 0 && (
            <Muted>Чтобы завести поток, укажи {nextMissing.join(", ")}.</Muted>
          )}
        </Row>
      }
    >
      <NextCohortForm
        chats={chats}
        error={error}
        latest={latest}
        value={value}
        onChange={onChange}
      />
    </SheetDialog>
  );
};

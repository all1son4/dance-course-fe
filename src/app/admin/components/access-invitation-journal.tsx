import { CircleAlert, RefreshCw } from "lucide-react";
import { type ReactNode, useState } from "react";

import type { AdminInvitationEntry } from "../api/access-invitations/route";
import { plural } from "../lib/admin.utils";
import {
  AdminButton,
  Callout,
  EmptyState,
  FieldNote,
  Panel,
  Skeleton,
  Stack,
  TextButton,
} from "../ui/primitives";
import { useShownRows } from "./shown-rows";

/** «Журнал приглашений» of one place; the parent loads it and owns every action. */
export const InvitationJournal = ({
  entries,
  failed,
  isLoading,
  load,
  renderEntry,
}: {
  entries: AdminInvitationEntry[];
  failed: boolean;
  isLoading: boolean;
  load: () => Promise<void>;
  renderEntry: (entry: AdminInvitationEntry) => ReactNode;
}) => {
  // What needs the admin comes first, so it is seen without opening every entry; what
  // has nothing left to happen waits in «Архив», folded.
  const current = entries.filter((entry) => !entry.archived);
  const archivedEntries = entries.filter((entry) => entry.archived);
  const ordered = [...current].sort(
    (left, right) => Number(right.needsAnna) - Number(left.needsAnna),
  );
  const needsHelp = current.filter((entry) => entry.needsAnna).length;
  const shown = useShownRows(ordered);
  const [archiveOpen, setArchiveOpen] = useState(false);

  return (
    <Panel
      title="Журнал приглашений"
      description="Кому, что и на каком шаге. Нажми на строку, чтобы открыть ссылки и действия."
      actions={
        <AdminButton
          size="sm"
          variant="ghost"
          icon={<RefreshCw aria-hidden />}
          disabled={isLoading}
          onClick={() => void load()}
        >
          Обновить
        </AdminButton>
      }
    >
      {isLoading && entries.length === 0 ? (
        <Stack $gap={10}>
          <Skeleton $height={96} />
          <Skeleton $height={96} />
        </Stack>
      ) : failed && entries.length === 0 ? (
        <EmptyState
          icon={<CircleAlert aria-hidden />}
          title="Не удалось загрузить приглашения"
          text="Пока список не загрузится, отправить новое приглашение нельзя."
          action={<AdminButton onClick={() => void load()}>Повторить</AdminButton>}
        />
      ) : entries.length === 0 ? (
        <EmptyState title="Приглашений пока нет" />
      ) : (
        <div>
          {needsHelp > 0 && (
            <Callout tone="danger">
              {needsHelp === 1
                ? "Одной записи нужна твоя помощь, она стоит первой."
                : `Записей, которым нужна твоя помощь: ${needsHelp}. Они стоят первыми.`}
            </Callout>
          )}
          {shown.rows.map(renderEntry)}
          {shown.toggle}
          {ordered.length === 0 && (
            <EmptyState title="В журнале пусто" text="Всё завершённое лежит в архиве." />
          )}
          {archivedEntries.length > 0 && (
            <FieldNote>
              <TextButton type="button" onClick={() => setArchiveOpen(!archiveOpen)}>
                {archiveOpen
                  ? "Свернуть архив"
                  : `Показать архив: ${archivedEntries.length} ${plural(archivedEntries.length, "запись", "записи", "записей")}`}
              </TextButton>
              {archiveOpen
                ? ""
                : ". Там завершённые и убранные вручную приглашения, доступы у людей от этого не меняются."}
            </FieldNote>
          )}
          {archiveOpen && archivedEntries.map(renderEntry)}
        </div>
      )}
    </Panel>
  );
};

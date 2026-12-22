import { Lock, Send } from "lucide-react";

import type { CohortOverview } from "@/lib/online-group/cohort-admin";

import { formatDayMonth, formatDayMonthTime, plural } from "../lib/admin.utils";
import { describeInvitedPayments, formatWarsawDay } from "../lib/cohorts-view";
import {
  CardBody,
  CardFooter,
  CardHead,
  CohortCard,
  DurationEditor,
  Facts,
  SectionCaption,
  SwitchSetting,
} from "../styles/cohorts.styles";
import type { AdminTone } from "../styles/tokens.styles";
import { CopyField } from "../ui/copy";
import { useToast } from "../ui/feedback";
import { Input, Switch } from "../ui/forms";
import {
  AdminButton,
  Badge,
  FieldError,
  FieldNote,
  Row,
  Stack,
  ToneButton,
} from "../ui/primitives";
import { BotRightsCheck } from "./bot-rights-check";
import { CohortClientsLink } from "./person-link";

type CohortRecordCardProps = {
  cohort: CohortOverview;
  status: { label: string; tone: AdminTone };
  isCurrent: boolean;
  previous: CohortOverview | undefined;
  loadedAt: number;
  durationDraft: string | undefined;
  durationInvalid: boolean;
  savingDuration: boolean;
  onDurationDraftChange: (value: string) => void;
  onSaveDuration: () => void;
  switching: boolean;
  onSwitchRemoval: (enabled: boolean) => void;
  retrying: boolean;
  onRetryPost: (cohortId: string) => Promise<boolean>;
  onOpenClose: () => void;
  onUnauthorized: () => void;
};

/** One cohort record in «Потоки»: dates, figures, the length editor and the links. */
export const CohortRecordCard = ({
  cohort,
  status,
  isCurrent,
  previous,
  loadedAt,
  durationDraft,
  durationInvalid,
  savingDuration,
  onDurationDraftChange,
  onSaveDuration,
  switching,
  onSwitchRemoval,
  retrying,
  onRetryPost,
  onOpenClose,
  onUnauthorized,
}: CohortRecordCardProps) => {
  const toast = useToast();
  // A queued post is on its way; only a failed one can be retried.
  const postFailed =
    cohort.post && ["failed", "dead_letter"].includes(cohort.post.status);
  const invitedPayments = describeInvitedPayments(cohort.facts);
  const showLinks = !cohort.closedAt && cohort.links;

  const retry = async () => {
    const ok = await onRetryPost(cohort.id);
    toast(
      ok
        ? { tone: "success", title: "Пост опубликован" }
        : {
            tone: "danger",
            title: "Пост снова не отправился",
            description: "Проверь права бота в чате потока.",
          },
    );
  };

  return (
    <CohortCard $current={isCurrent} $closed={Boolean(cohort.closedAt)}>
      <CardHead>
        <h3>{cohort.title}</h3>
        <Badge $tone={status.tone}>{status.label}</Badge>
        {isCurrent && (
          <ToneButton $tone="warning" icon={<Lock aria-hidden />} onClick={onOpenClose}>
            Закрыть поток
          </ToneButton>
        )}
      </CardHead>
      <CardBody>
        <Stack $gap={12}>
          <dl>
            <dt>Старт</dt>
            <dd>{formatDayMonthTime(cohort.startsAt)}</dd>
            <dt>Длительность</dt>
            <dd>
              {cohort.durationWeeks}{" "}
              {plural(cohort.durationWeeks, "неделя", "недели", "недель")}, по плану до{" "}
              {formatDayMonth(cohort.plannedEndsAt)}
            </dd>
            {cohort.closedAt && (
              <>
                <dt>{Date.parse(cohort.closedAt) > loadedAt ? "Закроется" : "Закрыт"}</dt>
                <dd>{formatDayMonthTime(cohort.closedAt)}</dd>
              </>
            )}
            {cohort.accessEndsAt && (
              <>
                <dt>Библиотека у Plus до</dt>
                <dd>{formatWarsawDay(cohort.plusHubLastDay)} включительно</dd>
              </>
            )}
            <dt>Чат</dt>
            <dd>{cohort.mainChatTitle}</dd>
          </dl>
          <Facts>
            <div>
              <small>Участников</small>
              <b>
                <CohortClientsLink cohortId={cohort.id} count={cohort.facts.purchases} />
              </b>
            </div>
            <div>
              <small>оплат / по приглашению</small>
              <b>
                {cohort.facts.purchases - cohort.facts.invitedParticipants} /{" "}
                {cohort.facts.invitedParticipants}
              </b>
            </div>
            <div>
              <small>из них Plus</small>
              <b>{cohort.facts.plusPurchases}</b>
            </div>
            <div>
              <small>Купили библиотеку после потока</small>
              <b>{cohort.facts.continuations}</b>
            </div>
          </Facts>
          {invitedPayments && <FieldNote>{invitedPayments}</FieldNote>}
          {!cohort.closedAt && (
            <DurationEditor>
              <label htmlFor={`cohort-weeks-${cohort.id}`}>Длительность, недель</label>
              <Input
                id={`cohort-weeks-${cohort.id}`}
                type="number"
                min={1}
                max={26}
                inputMode="numeric"
                aria-invalid={durationInvalid || undefined}
                aria-describedby={
                  durationInvalid ? `cohort-weeks-${cohort.id}-error` : undefined
                }
                value={durationDraft ?? String(cohort.durationWeeks)}
                onChange={(event) => onDurationDraftChange(event.target.value)}
              />
              <AdminButton
                disabled={
                  savingDuration ||
                  durationInvalid ||
                  durationDraft === undefined ||
                  durationDraft === String(cohort.durationWeeks)
                }
                onClick={onSaveDuration}
              >
                Сохранить
              </AdminButton>
            </DurationEditor>
          )}
          {!cohort.closedAt && durationInvalid && (
            <FieldError id={`cohort-weeks-${cohort.id}-error`} role="alert">
              Длительность должна быть целым числом недель от 1 до 26.
            </FieldError>
          )}
          {!cohort.closedAt && (
            <FieldNote>
              Меняет дату окончания по плану. Её видят покупатели Plus в «Моём доступе».
              Сам поток закрывается только кнопкой «Закрыть поток».
            </FieldNote>
          )}
          {cohort.previousCohortId && !cohort.closedAt && (
            <SwitchSetting>
              <Switch
                checked={cohort.removesPreviousChatMembers}
                disabled={switching}
                label="Удалять из чата прошлого потока"
                onChange={onSwitchRemoval}
              />
              <div>
                <b>Удалять из чата прошлого потока</b>
                <small>
                  Кто вошёл в чат этого потока по своей покупке, удаляется из чата
                  {previous ? ` «${previous.mainChatTitle}»` : " прошлого потока"}.
                  Админов и создателя бот не трогает.
                </small>
              </div>
            </SwitchSetting>
          )}
        </Stack>
        {(showLinks || cohort.post) && (
          <Stack $gap={10}>
            {cohort.post && (
              <Row $gap={8}>
                <Badge
                  $tone={
                    cohort.post.status === "sent"
                      ? "success"
                      : postFailed
                        ? "danger"
                        : "neutral"
                  }
                >
                  <Send aria-hidden />
                  {cohort.post.status === "sent"
                    ? "Пост о закрытии опубликован"
                    : postFailed
                      ? "Пост о закрытии не опубликован"
                      : "Пост о закрытии отправляется…"}
                </Badge>
                {postFailed && (
                  <AdminButton size="sm" loading={retrying} onClick={() => void retry()}>
                    Повторить
                  </AdminButton>
                )}
              </Row>
            )}
            {showLinks && cohort.links && (
              <Stack $gap={6}>
                <SectionCaption>
                  Ссылки продления для этого потока
                  {cohort.next ? ` на «${cohort.next.title}»` : ""}
                </SectionCaption>
                {cohort.links.plus && (
                  <CopyField
                    caption="Plus"
                    label="Ссылка продления Plus"
                    value={cohort.links.plus}
                  />
                )}
                {cohort.links.standard && (
                  <CopyField
                    caption="Standard"
                    label="Ссылка продления Standard"
                    value={cohort.links.standard}
                  />
                )}
                <CopyField
                  caption="Библиотека"
                  label="Ссылка на покупку библиотеки"
                  value={cohort.links.hub}
                />
              </Stack>
            )}
          </Stack>
        )}
      </CardBody>
      {!cohort.closedAt && (
        <CardFooter>
          <BotRightsCheck
            chatId={cohort.mainChatId}
            needsPin
            onUnauthorized={onUnauthorized}
          />
        </CardFooter>
      )}
    </CohortCard>
  );
};

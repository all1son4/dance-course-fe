import { useState } from "react";

import { plural } from "../lib/admin.utils";
import { type Draft, TEXT_KEYS } from "../lib/signup-form-editor";
import {
  SIGNUP_LANG_TABS,
  type SignupBindingChoices,
  type SignupFormFull,
  type SignupLang,
} from "../lib/signup-forms";
import { InlineRow, SlugField } from "../styles/signup-forms.styles";
import { Field, FormGrid, Input, SegmentedChoice, Textarea } from "../ui/forms";
import { Panel, SegmentedTabs, Stack } from "../ui/primitives";
import { BindingSelect } from "./signup-forms-shared";

/*
 * The panels of a form's card that «Сохранить» saves: the texts, the address
 * and binding, the current round. `ids` is the card's own useId.
 */

export const TextsPanel = ({
  draft,
  ids,
  set,
}: {
  draft: Draft;
  ids: string;
  set: (patch: Partial<Draft>) => void;
}) => {
  const [lang, setLang] = useState<SignupLang>("en");
  const textKeys = TEXT_KEYS[lang];

  return (
    <Panel
      title="Тексты"
      description="Английский обязателен: он показывается вместо пустого перевода."
      actions={
        <SegmentedTabs
          items={SIGNUP_LANG_TABS}
          label="Язык текстов"
          onChange={setLang}
          value={lang}
        />
      }
    >
      <Stack $gap={14}>
        <Field htmlFor={`${ids}-title`} label="Название">
          <Input
            id={`${ids}-title`}
            value={draft[textKeys.title]}
            maxLength={120}
            placeholder={lang === "en" ? "" : draft.titleEn}
            onChange={(event) => set({ [textKeys.title]: event.target.value })}
          />
        </Field>
        <Field
          htmlFor={`${ids}-description`}
          label="Описание"
          hint="Описание можно менять всегда, даже пока запись открыта."
        >
          <Textarea
            id={`${ids}-description`}
            rows={4}
            value={draft[textKeys.description]}
            maxLength={2000}
            placeholder={lang === "en" ? "" : draft.descriptionEn}
            onChange={(event) => set({ [textKeys.description]: event.target.value })}
          />
        </Field>
      </Stack>
    </Panel>
  );
};

export const AddressPanel = ({
  bindings,
  draft,
  form,
  ids,
  set,
  siteHost,
}: {
  bindings: SignupBindingChoices;
  draft: Draft;
  form: SignupFormFull;
  ids: string;
  set: (patch: Partial<Draft>) => void;
  siteHost: string;
}) => (
  <Panel title="Адрес и где показывать">
    <FormGrid>
      <Field
        htmlFor={`${ids}-slug`}
        label="Адрес страницы"
        hint={
          form.hasAnswers
            ? "На форму уже ответили, адрес не меняется."
            : form.publishedAt && draft.slug !== form.slug
              ? "Ссылку уже могли разослать: по старому адресу форма перестанет открываться."
              : "Латиница, цифры и дефис. После первого ответа адрес не меняется."
        }
      >
        <SlugField>
          <span>{siteHost}/signup/</span>
          <Input
            id={`${ids}-slug`}
            value={draft.slug}
            maxLength={60}
            disabled={form.hasAnswers}
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            onChange={(event) => set({ slug: event.target.value.toLowerCase() })}
          />
        </SlugField>
      </Field>
      <Field
        htmlFor={`${ids}-binding`}
        label="Привязка"
        hint={
          form.hasAnswers
            ? "На форму уже ответили, привязка не меняется."
            : "К какой карточке сайта относится форма. Без привязки форма открывается только по ссылке."
        }
      >
        <BindingSelect
          bindings={bindings}
          disabled={form.hasAnswers}
          formId={form.id}
          id={`${ids}-binding`}
          onChange={(binding) => set({ binding })}
          value={draft.binding}
        />
      </Field>
    </FormGrid>
  </Panel>
);

export const CurrentRoundPanel = ({
  draft,
  ids,
  round,
  set,
}: {
  draft: Draft;
  ids: string;
  round: SignupFormFull["round"];
  set: (patch: Partial<Draft>) => void;
}) => (
  <Panel title="Текущий набор">
    <Stack $gap={16}>
      <Field
        htmlFor={`${ids}-label`}
        label="Название набора"
        hint="Для Online Group это номер потока, для офлайн-групп месяц. Видно только в админке."
      >
        <Input
          id={`${ids}-label`}
          value={draft.label}
          maxLength={40}
          onChange={(event) => set({ label: event.target.value })}
          style={{ maxWidth: 280 }}
        />
      </Field>
      <Field
        label="Приём ответов"
        hint="Время варшавское. «Бессрочно» значит до тех пор, пока не закроешь запись вручную."
      >
        <SegmentedChoice
          label="Приём ответов"
          name={`${ids}-until`}
          onChange={(value) => set({ untilDate: value === "date" })}
          options={[
            { label: "Бессрочно", value: "open" },
            { label: "До даты", value: "date" },
          ]}
          value={draft.untilDate ? "date" : "open"}
        />
        {draft.untilDate ? (
          <InlineRow>
            <Input
              aria-label="Дата и время закрытия"
              type="datetime-local"
              value={draft.closesAt}
              onChange={(event) => set({ closesAt: event.target.value })}
            />
          </InlineRow>
        ) : null}
      </Field>
      <Field
        label="Количество мест"
        hint={
          draft.limited
            ? "Место занимает оплата: галочка «Оплачено» в ответах или покупка на сайте. Когда оплачены все места, новые ответы не принимаются."
            : "Ответы принимаются в любом количестве."
        }
      >
        <SegmentedChoice
          label="Количество мест"
          name={`${ids}-limit`}
          onChange={(value) => set({ limited: value === "limit" })}
          options={[
            { label: "Без лимита", value: "none" },
            { label: "Лимит", value: "limit" },
          ]}
          value={draft.limited ? "limit" : "none"}
        />
        {draft.limited ? (
          <InlineRow>
            <Input
              aria-label="Лимит мест"
              type="number"
              inputMode="numeric"
              min={1}
              value={draft.seatLimit}
              onChange={(event) => set({ seatLimit: event.target.value })}
            />
            <small>
              {plural(Number(draft.seatLimit) || 0, "место", "места", "мест")}, оплачено{" "}
              {round?.paid ?? 0}
            </small>
          </InlineRow>
        ) : null}
      </Field>
    </Stack>
  </Panel>
);

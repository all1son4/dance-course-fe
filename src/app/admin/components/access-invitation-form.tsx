import type { FormEvent } from "react";

import type { InvitationPayment } from "@/lib/access-invitations/payment";

import {
  type InvitationFormState,
  type Kind,
  KIND_HINTS,
  type Locale,
  PAYMENT_OPTIONS,
  type Product,
  PRODUCT_HINTS,
  type Scope,
} from "../lib/access-invitations";
import {
  ChoiceField,
  ChoiceRow,
  Form,
  Group,
  PeopleGrid,
} from "../styles/access-invitations.styles";
import { Field, FormActions, Input, SegmentedChoice } from "../ui/forms";
import { AdminButton, FieldNote, Muted } from "../ui/primitives";

/** Кому and Доступ of a new invitation; the parent owns the state and the sending. */
export const InvitationForm = ({
  canSend,
  sendBlocker,
  emailHint,
  form,
  isSending,
  onEmailBlur,
  onLocaleChange,
  onSubmit,
  scope,
  update,
}: {
  canSend: boolean;
  /** Why the button is off, said next to it instead of a silent grey button. */
  sendBlocker: string;
  emailHint: { email: string; text: string } | null;
  form: InvitationFormState;
  isSending: boolean;
  onEmailBlur: () => void;
  onLocaleChange: (value: Locale) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  scope: Scope;
  update: <Key extends keyof InvitationFormState>(
    key: Key,
    value: InvitationFormState[Key],
  ) => void;
}) => (
  <Form onSubmit={onSubmit} noValidate>
    <Group>
      <legend>Кому</legend>
      <PeopleGrid>
        <Field label="Имя *" htmlFor={`${scope}-invite-first`}>
          <Input
            id={`${scope}-invite-first`}
            autoComplete="off"
            maxLength={80}
            value={form.firstName}
            onChange={(event) => update("firstName", event.target.value)}
          />
        </Field>
        <Field label="Фамилия" htmlFor={`${scope}-invite-last`}>
          <Input
            id={`${scope}-invite-last`}
            autoComplete="off"
            maxLength={80}
            value={form.lastName}
            onChange={(event) => update("lastName", event.target.value)}
          />
        </Field>
        <Field
          label="Почта *"
          htmlFor={`${scope}-invite-email`}
          hint={
            emailHint?.email === form.email.trim().toLowerCase()
              ? emailHint.text
              : "Сюда придёт письмо со ссылками."
          }
        >
          <Input
            id={`${scope}-invite-email`}
            type="email"
            inputMode="email"
            autoComplete="off"
            spellCheck={false}
            maxLength={254}
            value={form.email}
            onBlur={onEmailBlur}
            onChange={(event) => update("email", event.target.value)}
          />
        </Field>
      </PeopleGrid>
    </Group>

    <Group>
      <legend>Доступ</legend>
      <ChoiceRow>
        <ChoiceField>
          <span>Язык письма и страницы</span>
          <SegmentedChoice<Locale>
            label="Язык письма и страницы"
            name={`${scope}-invite-locale`}
            value={form.locale}
            options={[
              { label: "RU", value: "ru" },
              { label: "PL", value: "pl" },
              { label: "EN", value: "en" },
            ]}
            onChange={onLocaleChange}
          />
        </ChoiceField>
        {scope === "group" && (
          <ChoiceField>
            <span>Тариф</span>
            <SegmentedChoice<Product>
              label="Тариф"
              name="group-invite-product"
              value={form.product}
              options={[
                { label: "Standard", value: "standard" },
                { label: "Plus", value: "plus" },
              ]}
              onChange={(value) => update("product", value)}
            />
          </ChoiceField>
        )}
        <ChoiceField>
          <span>Как человек войдёт</span>
          <SegmentedChoice<Kind>
            label="Как человек войдёт"
            name={`${scope}-invite-kind`}
            value={form.kind}
            options={[
              { label: "Вступление", value: "join" },
              { label: "Продление", value: "renewal" },
            ]}
            onChange={(value) => update("kind", value)}
          />
        </ChoiceField>
      </ChoiceRow>
      <FieldNote>
        {form.product === "hub"
          ? KIND_HINTS[scope][form.kind]
          : `${PRODUCT_HINTS[form.product]} ${KIND_HINTS[scope][form.kind]}`}
      </FieldNote>
      <ChoiceField>
        <span>Оплата *</span>
        <SegmentedChoice<InvitationPayment | "">
          label="Оплата"
          long
          name={`${scope}-invite-payment`}
          value={form.payment}
          options={PAYMENT_OPTIONS}
          onChange={(value) => update("payment", value)}
        />
      </ChoiceField>
    </Group>

    <Field
      label="Заметка"
      htmlFor={`${scope}-invite-note`}
      hint="Видна только в админке."
    >
      <Input
        id={`${scope}-invite-note`}
        autoComplete="off"
        maxLength={500}
        value={form.note}
        onChange={(event) => update("note", event.target.value)}
      />
    </Field>

    <FormActions>
      <AdminButton
        type="submit"
        variant="primary"
        disabled={!canSend}
        loading={isSending}
      >
        Отправить приглашение
      </AdminButton>
      {!canSend && !isSending && sendBlocker && <Muted>{sendBlocker}</Muted>}
    </FormActions>
  </Form>
);

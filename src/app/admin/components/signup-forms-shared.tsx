import { useCallback, useEffect, useId, useState } from "react";

import { useSignupApi } from "../hooks/use-signup-api";
import {
  SIGNUP_PLACE_LABELS,
  type SignupBindingChoices,
  signupErrorText,
  signupFormEndpoint,
} from "../lib/signup-forms";
import { ConfirmDialog } from "../ui/feedback";
import { Field, Input, Select } from "../ui/forms";
import { Callout } from "../ui/primitives";

/* Pieces the forms list and a form's editor share. */

/* ---------- Opening a round with every seat paid ---------- */

/**
 * «Все N мест оплачены»: the only way to open such a round is a higher limit,
 * asked in place (mockup AdminEditor, the dialog under «Новый набор»).
 */
export const RaiseLimitDialog = ({
  busy,
  error,
  onCancel,
  onConfirm,
  request,
}: {
  busy: boolean;
  error: string;
  onCancel: () => void;
  onConfirm: (seatLimit: number) => void;
  request: { paid: number; seatLimit: number } | null;
}) => {
  const [value, setValue] = useState("");
  const id = useId();
  useEffect(() => {
    if (request) setValue(String(request.paid + 5));
  }, [request]);
  const seatLimit = Number(value);
  const valid =
    Boolean(request) && Number.isInteger(seatLimit) && seatLimit > (request?.paid ?? 0);

  return (
    <ConfirmDialog
      busy={busy}
      confirmDisabled={!valid}
      confirmLabel="Поднять и открыть"
      description={`Оплачено ${request?.paid ?? 0} из ${request?.seatLimit ?? 0}. Чтобы открыть запись, подними лимит мест. Место занимает оплата: галочка «Оплачено» или покупка на сайте.`}
      onCancel={onCancel}
      onConfirm={() => onConfirm(seatLimit)}
      open={Boolean(request)}
      title="Все места оплачены"
    >
      <Field
        htmlFor={id}
        label="Новый лимит"
        hint={`Больше, чем оплачено сейчас (${request?.paid ?? 0}).`}
      >
        <Input
          id={id}
          type="number"
          inputMode="numeric"
          min={(request?.paid ?? 0) + 1}
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
      </Field>
      {error ? <Callout tone="danger">{error}</Callout> : null}
    </ConfirmDialog>
  );
};

/**
 * «Открыть запись» from any screen: a full limit asks for a higher one first.
 * Returns the dialog to render and the action to call.
 */
export const useOpenRound = ({
  formId,
  onOpened,
  onUnauthorized,
}: {
  formId: string;
  onOpened: () => void;
  onUnauthorized: () => void;
}) => {
  const { call, done, fail } = useSignupApi(onUnauthorized);
  const [busy, setBusy] = useState(false);
  const [raise, setRaise] = useState<{ paid: number; seatLimit: number } | null>(null);
  const [raiseError, setRaiseError] = useState("");

  const open = useCallback(
    async (seatLimit?: number) => {
      setBusy(true);
      const result = await call(signupFormEndpoint(formId), {
        body:
          seatLimit === undefined ? { action: "open" } : { action: "open", seatLimit },
        method: "POST",
      });
      setBusy(false);
      if (result.unauthorized) return;
      if (result.ok) {
        setRaise(null);
        done("Запись открыта");
        onOpened();
        return;
      }
      const details = result.data.details;
      if (result.errorCode === "seats_full" && details) {
        if (seatLimit === undefined) {
          setRaiseError("");
          setRaise({ paid: Number(details.paid), seatLimit: Number(details.seatLimit) });
        } else {
          setRaiseError(
            `Оплачено уже ${String(details.paid)}: лимит должен быть больше.`,
          );
        }
        return;
      }
      if (seatLimit !== undefined) setRaiseError(signupErrorText(result.errorCode));
      else fail(result.errorCode);
    },
    [call, done, fail, formId, onOpened],
  );

  const dialog = (
    <RaiseLimitDialog
      busy={busy}
      error={raiseError}
      onCancel={() => setRaise(null)}
      onConfirm={(seatLimit) => void open(seatLimit)}
      request={raise}
    />
  );

  return { busy, dialog, open };
};

/** Products and offline places; one another form already holds stays visible but off. */
export const BindingSelect = ({
  bindings,
  disabled = false,
  formId,
  id,
  onChange,
  value,
}: {
  bindings: SignupBindingChoices | null;
  disabled?: boolean;
  /** The form being edited: its own binding is not «taken». */
  formId?: string;
  id: string;
  onChange: (value: string) => void;
  value: string;
}) => {
  const takenElsewhere = (takenBy: string | null) =>
    Boolean(takenBy && takenBy !== formId);
  return (
    <Select
      id={id}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="none">Без привязки</option>
      <optgroup label="Продукты">
        {(bindings?.products ?? []).map((product) => (
          <option
            key={product.id}
            value={`product:${product.id}`}
            disabled={takenElsewhere(product.takenByFormId)}
          >
            {product.title}
            {takenElsewhere(product.takenByFormId) ? " — уже есть форма" : ""}
          </option>
        ))}
      </optgroup>
      <optgroup label="Офлайн">
        {(bindings?.places ?? []).map((place) => (
          <option
            key={place.place}
            value={`place:${place.place}`}
            disabled={takenElsewhere(place.takenByFormId)}
          >
            {SIGNUP_PLACE_LABELS[place.place].replace("Офлайн · ", "")}
            {takenElsewhere(place.takenByFormId) ? " — уже есть форма" : ""}
          </option>
        ))}
      </optgroup>
    </Select>
  );
};

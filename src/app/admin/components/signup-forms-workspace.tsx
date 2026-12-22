import {
  ClipboardList,
  Copy,
  Eye,
  Link2,
  LockOpen,
  Plus,
  SlidersHorizontal,
  Table2,
} from "lucide-react";
import { useCallback, useEffect, useId, useState } from "react";

import { slugFromTitle } from "@/lib/signup-forms/slug";

import { useSignupApi } from "../hooks/use-signup-api";
import { ADMIN_FEATURE_COPY } from "../lib/admin.constants";
import { readAdminDeepLink } from "../lib/admin-deep-link";
import {
  bindingFromValue,
  bindingLabel,
  formTitle,
  isTakingAnswers,
  openSignupPreview,
  phaseLabel,
  phaseTone,
  type SignupBindingChoices,
  signupErrorText,
  type SignupFormEntry,
  signupFormsEndpoint,
} from "../lib/signup-forms";
import {
  Actions,
  BindingLine,
  CardHead,
  CardTiles,
  CopyIconButton,
  CountPill,
  FormCard,
  FormCards,
  SlugField,
  SlugText,
  ToneButton,
} from "../styles/signup-forms.styles";
import { useCopy } from "../ui/copy";
import { SheetDialog } from "../ui/feedback";
import { Field, Input } from "../ui/forms";
import {
  AdminButton,
  Badge,
  Callout,
  EmptyState,
  Meta,
  PageHeader,
  Skeleton,
  Stack,
} from "../ui/primitives";
import { useSiteHost } from "../ui/use-site-host";
import { SignupAnswersView } from "./signup-answers";
import { SignupFormEditor } from "./signup-form-editor";
import { BindingSelect, useOpenRound } from "./signup-forms-shared";

/*
 * «Формы записи»: the list of forms, a form's editor and its answers, one at a
 * time. The section keeps its own small router so a back step lands where the admin
 * came from; every view loads its own data.
 */

type View =
  | { kind: "list" }
  | { kind: "editor"; formId: string }
  | { kind: "answers"; answerId?: string; formId: string; from: "editor" | "list" };

/** A link to one answer opens straight at it; anything else starts at the list. */
const viewInAddress = (): View => {
  const { answer } = readAdminDeepLink(new URLSearchParams(window.location.search));
  return answer ? { ...answer, from: "list", kind: "answers" } : { kind: "list" };
};

export const SignupFormsWorkspace = ({
  onUnauthorized,
  onUnsavedChange,
}: {
  onUnauthorized: () => void;
  /** The editor has unsaved edits: the page asks before the menu leaves them. */
  onUnsavedChange: (unsaved: boolean) => void;
}) => {
  const [view, setView] = useState<View>(viewInAddress);
  const go = useCallback((next: View) => {
    setView(next);
    // The address of an answer named the screen that is left now.
    window.history.replaceState(null, "", "?view=signup-forms");
    window.scrollTo({ top: 0 });
  }, []);

  if (view.kind === "editor") {
    return (
      <SignupFormEditor
        formId={view.formId}
        onAnswers={() => go({ formId: view.formId, from: "editor", kind: "answers" })}
        onBack={() => go({ kind: "list" })}
        onDeleted={() => go({ kind: "list" })}
        onDirtyChange={onUnsavedChange}
        onUnauthorized={onUnauthorized}
      />
    );
  }
  if (view.kind === "answers") {
    return (
      <SignupAnswersView
        askedId={view.answerId}
        backTo={view.from}
        formId={view.formId}
        onBack={() =>
          go(
            view.from === "list"
              ? { kind: "list" }
              : { formId: view.formId, kind: "editor" },
          )
        }
        onUnauthorized={onUnauthorized}
      />
    );
  }
  return (
    <SignupFormsList
      onAnswers={(formId) => go({ formId, from: "list", kind: "answers" })}
      onEdit={(formId) => go({ formId, kind: "editor" })}
      onUnauthorized={onUnauthorized}
    />
  );
};

/* ---------- The list ---------- */

const FormCardView = ({
  form,
  onAnswers,
  onChanged,
  onEdit,
  onUnauthorized,
}: {
  form: SignupFormEntry;
  onAnswers: () => void;
  onChanged: () => void;
  onEdit: () => void;
  onUnauthorized: () => void;
}) => {
  const copy = useCopy();
  const host = useSiteHost();
  const opener = useOpenRound({ formId: form.id, onOpened: onChanged, onUnauthorized });
  const round = form.round;
  const isDraft = form.phase === "draft";

  return (
    <FormCard aria-label={formTitle(form)}>
      <CardHead>
        <div>
          <h2>{formTitle(form)}</h2>
          <SlugText>
            /signup/{form.slug}
            {isDraft ? null : (
              <CopyIconButton
                type="button"
                aria-label="Скопировать ссылку на форму"
                title="Скопировать ссылку"
                onClick={() => void copy(`https://${host}/signup/${form.slug}`)}
              >
                <Copy aria-hidden />
              </CopyIconButton>
            )}
          </SlugText>
        </div>
        <Badge $tone={phaseTone(form.phase)}>{phaseLabel(form.phase, round)}</Badge>
      </CardHead>

      {isDraft ? (
        <Meta>Не видна на сайте, пока не откроешь запись.</Meta>
      ) : round ? (
        <CardTiles>
          <div>
            <dt>Оплатили</dt>
            <dd>
              {round.paid}
              {round.seatLimit !== null ? <small> из {round.seatLimit}</small> : null}
            </dd>
          </div>
          <div>
            <dt>Записались</dt>
            <dd>{round.answers}</dd>
          </div>
          <div>
            <dt>Набор</dt>
            <dd>{round.label}</dd>
          </div>
        </CardTiles>
      ) : null}

      <BindingLine>
        <Link2 aria-hidden />
        <span>{bindingLabel(form.binding)}</span>
      </BindingLine>

      <Actions>
        {!isDraft && !isTakingAnswers(form.phase) ? (
          <ToneButton
            $tone="success"
            icon={<LockOpen aria-hidden />}
            loading={opener.busy}
            onClick={() => void opener.open()}
          >
            Открыть запись
          </ToneButton>
        ) : null}
        {!isDraft ? (
          <ToneButton $tone="accent" icon={<Table2 aria-hidden />} onClick={onAnswers}>
            Ответы
            {round?.answers ? <CountPill>{round.answers}</CountPill> : null}
          </ToneButton>
        ) : null}
        <AdminButton icon={<SlidersHorizontal aria-hidden />} onClick={onEdit}>
          Настроить
        </AdminButton>
        {isDraft ? (
          <AdminButton
            icon={<Eye aria-hidden />}
            onClick={() => openSignupPreview(form.id)}
          >
            Предпросмотр
          </AdminButton>
        ) : null}
      </Actions>
      {opener.dialog}
    </FormCard>
  );
};

const NewFormDialog = ({
  bindings,
  onCancel,
  onCreated,
  onUnauthorized,
  open,
}: {
  bindings: SignupBindingChoices | null;
  onCancel: () => void;
  onCreated: (formId: string) => void;
  onUnauthorized: () => void;
  open: boolean;
}) => {
  const { call, done } = useSignupApi(onUnauthorized);
  const ids = useId();
  const host = useSiteHost();
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [binding, setBinding] = useState("none");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setTitle("");
    setSlug("");
    setSlugTouched(false);
    setBinding("none");
    setError("");
  }, [open]);

  const submit = async () => {
    setBusy(true);
    setError("");
    const result = await call<{ formId?: string }>(signupFormsEndpoint, {
      body: { binding: bindingFromValue(binding), slug, titleEn: title },
      method: "POST",
    });
    setBusy(false);
    if (result.unauthorized) return;
    if (!result.ok || !result.data.formId) {
      setError(signupErrorText(result.errorCode));
      return;
    }
    done("Форма создана. Пока это черновик");
    onCreated(result.data.formId);
  };

  return (
    <SheetDialog
      busy={busy}
      dirty={Boolean(title.trim() || (slugTouched && slug.trim()) || binding !== "none")}
      open={open}
      onClose={onCancel}
      title="Новая форма"
      footer={
        <AdminButton
          variant="primary"
          loading={busy}
          disabled={!title.trim() || !slug.trim()}
          onClick={() => void submit()}
        >
          Создать
        </AdminButton>
      }
    >
      <Meta>
        Форма появится черновиком: на сайте её не видно, пока не откроешь запись. Тексты
        на других языках, поля и вопросы настраиваются потом.
      </Meta>
      <Field
        htmlFor={`${ids}-title`}
        label="Название"
        hint="На английском: сайт показывает его, если перевода нет."
      >
        <Input
          id={`${ids}-title`}
          value={title}
          maxLength={120}
          onChange={(event) => {
            setTitle(event.target.value);
            if (!slugTouched) setSlug(slugFromTitle(event.target.value));
          }}
        />
      </Field>
      <Field
        htmlFor={`${ids}-slug`}
        label="Адрес страницы"
        hint="Латиница, цифры и дефис. После первого ответа адрес не меняется."
      >
        <SlugField>
          <span>{host || "annastrok.com"}/signup/</span>
          <Input
            id={`${ids}-slug`}
            value={slug}
            maxLength={60}
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            onChange={(event) => {
              setSlugTouched(true);
              setSlug(event.target.value.toLowerCase());
            }}
          />
        </SlugField>
      </Field>
      <Field
        htmlFor={`${ids}-binding`}
        label="Привязка"
        hint="К какой карточке сайта относится форма. Без привязки форма открывается только по ссылке."
      >
        <BindingSelect
          bindings={bindings}
          id={`${ids}-binding`}
          onChange={setBinding}
          value={binding}
        />
      </Field>
      {error ? <Callout tone="danger">{error}</Callout> : null}
    </SheetDialog>
  );
};

const SignupFormsList = ({
  onAnswers,
  onEdit,
  onUnauthorized,
}: {
  onAnswers: (formId: string) => void;
  onEdit: (formId: string) => void;
  onUnauthorized: () => void;
}) => {
  const { call } = useSignupApi(onUnauthorized);
  const [forms, setForms] = useState<SignupFormEntry[] | null>(null);
  const [bindings, setBindings] = useState<SignupBindingChoices | null>(null);
  const [failed, setFailed] = useState(false);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    const result = await call<{
      bindings?: SignupBindingChoices;
      forms?: SignupFormEntry[];
    }>(signupFormsEndpoint);
    if (result.unauthorized) return;
    if (!result.ok) {
      setFailed(true);
      return;
    }
    setFailed(false);
    setForms(result.data.forms ?? []);
    setBindings(result.data.bindings ?? null);
  }, [call]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <Stack $gap={20}>
      <PageHeader
        title="Формы записи"
        description={ADMIN_FEATURE_COPY["signup-forms"].description}
        actions={
          <AdminButton
            variant="primary"
            icon={<Plus aria-hidden />}
            onClick={() => setCreating(true)}
          >
            Новая форма
          </AdminButton>
        }
      />

      {failed ? (
        <Callout tone="danger" title="Не удалось загрузить формы">
          Проверь интернет и обнови страницу.
        </Callout>
      ) : forms === null ? (
        <FormCards aria-busy>
          <Skeleton $height={220} />
          <Skeleton $height={220} />
        </FormCards>
      ) : forms.length === 0 ? (
        <EmptyState
          icon={<ClipboardList aria-hidden />}
          title="Форм пока нет"
          text="Создай первую: ответы будут сохраняться на сайте, а не в гугл-таблице."
        />
      ) : (
        <FormCards>
          {forms.map((form) => (
            <FormCardView
              key={form.id}
              form={form}
              onAnswers={() => onAnswers(form.id)}
              onChanged={() => void load()}
              onEdit={() => onEdit(form.id)}
              onUnauthorized={onUnauthorized}
            />
          ))}
        </FormCards>
      )}

      <NewFormDialog
        bindings={bindings}
        open={creating}
        onCancel={() => setCreating(false)}
        onCreated={(formId) => {
          setCreating(false);
          onEdit(formId);
        }}
        onUnauthorized={onUnauthorized}
      />
    </Stack>
  );
};

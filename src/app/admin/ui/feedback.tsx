import { CircleAlert, CircleCheck, Info, X } from "lucide-react";
import {
  createContext,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import styled, { keyframes } from "styled-components";

import { adminTokens, type AdminTone, toneColors } from "../styles/tokens.styles";
// forms.tsx imports useToast from here; Field and Input are only rendered, never
// read while the modules load, so the cycle is harmless.
import { Field, Input } from "./forms";
import { AdminButton, IconButton } from "./primitives";

/* ---------- Toasts ---------- */

type Toast = {
  id: number;
  tone: Extract<AdminTone, "success" | "danger" | "info" | "warning">;
  title: string;
  description?: string;
};

type ToastInput = Omit<Toast, "id">;

const ToastContext = createContext<(toast: ToastInput) => void>(() => undefined);

const slideIn = keyframes`
  from { opacity: 0; transform: translateY(8px); }
  to { opacity: 1; transform: none; }
`;

/* Small on a desktop toast; a full 44px target on phones. */
const ToastClose = styled(IconButton)`
  width: 28px;
  height: 28px;

  @media (max-width: 640px) {
    width: 44px;
    height: 44px;
  }
`;

/* A manual popover lives in the top layer, so a toast raised while a dialog is
   open shows above its backdrop; the UA popover box styles are reset here. */
/* z-index only counts where the popover API is missing and the viewport stays
   in the page. */
const ToastViewport = styled.div`
  ${adminTokens}
  position: fixed;
  inset: auto 20px 20px auto;
  height: auto;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  overflow: visible;
  z-index: 60;
  display: grid;
  gap: 8px;
  width: min(380px, calc(100vw - 32px));
  pointer-events: none;

  /* Phones: above the sticky «Сохранить» bar of the editors (about 60px tall
     plus its 12px gap), so an error never covers the button it is about. */
  @media (max-width: 640px) {
    right: 16px;
    bottom: calc(84px + env(safe-area-inset-bottom));
  }
`;

const ToastCard = styled.div<{ $tone: Toast["tone"] }>`
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 12px 10px 12px 14px;
  /* The frame carries the tone too, softened, so the kind reads at a glance. */
  border: 1px solid
    color-mix(in srgb, ${({ $tone }) => toneColors[$tone].color} 45%, transparent);
  border-radius: var(--a-radius);
  background: var(--a-surface);
  box-shadow: var(--a-shadow-lg);
  pointer-events: auto;
  animation: ${slideIn} var(--a-motion) ease-out;

  > svg {
    width: 18px;
    height: 18px;
    flex-shrink: 0;
    margin-top: 1px;
    color: ${({ $tone }) => toneColors[$tone].color};
  }

  strong {
    display: block;
    font-size: var(--a-text);
  }

  p {
    margin: 2px 0 0;
    color: var(--a-ink-2);
    font-size: var(--a-text-sm);
  }

  @media (prefers-reduced-motion: reduce) {
    animation: none;
  }
`;

const ToastIcon = ({ tone }: { tone: Toast["tone"] }) =>
  tone === "success" ? (
    <CircleCheck aria-hidden />
  ) : tone === "info" ? (
    <Info aria-hidden />
  ) : (
    <CircleAlert aria-hidden />
  );

/** Every confirmation and error of the admin lands here, whichever section raised it. */
export const ToastProvider = ({ children }: { children: ReactNode }) => {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);
  const viewportRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || typeof viewport.showPopover !== "function") return;
    const isOpen = viewport.matches(":popover-open");
    if (toasts.length === 0) {
      if (isOpen) viewport.hidePopover();
      return;
    }
    // A dialog opened after the toasts sits above them: enter the top layer again.
    if (isOpen && document.querySelector("dialog:modal")) viewport.hidePopover();
    if (!viewport.matches(":popover-open")) viewport.showPopover();
  }, [toasts]);

  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const push = useCallback(
    (input: ToastInput) => {
      const id = nextId.current++;
      // The same message already on screen is not stacked a second time; its
      // timer below then dismisses an id that never existed, which is a no-op.
      setToasts((current) =>
        current.some((toast) => toast.title === input.title && toast.tone === input.tone)
          ? current
          : [...current.slice(-3), { ...input, id }],
      );
      // A problem stays until it is closed: it usually says what to do next, and
      // it must not vanish while the admin is still reading the window behind it.
      if (input.tone !== "danger") window.setTimeout(() => dismiss(id), 4000);
    },
    [dismiss],
  );

  return (
    <ToastContext.Provider value={push}>
      {children}
      <ToastViewport
        ref={viewportRef}
        popover="manual"
        aria-live="polite"
        aria-relevant="additions"
      >
        {toasts.map((toast) => (
          <ToastCard
            key={toast.id}
            $tone={toast.tone}
            // A failure interrupts the screen reader; anything else waits.
            role={toast.tone === "danger" ? "alert" : "status"}
          >
            <ToastIcon tone={toast.tone} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <strong>{toast.title}</strong>
              {toast.description && <p>{toast.description}</p>}
            </div>
            <ToastClose
              type="button"
              aria-label="Закрыть уведомление"
              onClick={() => dismiss(toast.id)}
            >
              <X aria-hidden />
            </ToastClose>
          </ToastCard>
        ))}
      </ToastViewport>
    </ToastContext.Provider>
  );
};

export const useToast = () => useContext(ToastContext);

/* ---------- Confirm dialog ---------- */

const Dialog = styled.dialog<{ $wide?: boolean }>`
  width: min(${({ $wide }) => ($wide ? "760px" : "520px")}, calc(100vw - 32px));
  /* The window itself holds the focus when it opens (see openDialog): no ring
     around the whole window, the fields keep theirs. */
  outline: none;
  max-height: min(86dvh, 760px);
  padding: 0;
  border: 1px solid var(--a-border);
  border-radius: var(--a-radius-lg);
  background: var(--a-surface);
  color: var(--a-ink);
  box-shadow: var(--a-shadow-lg);
  font-family: var(--a-font);
  overflow: hidden;

  &::backdrop {
    background: rgba(23, 21, 19, 0.42);
  }

  &[open] {
    display: flex;
    flex-direction: column;
  }

  @media (max-width: 640px) {
    width: 100vw;
    max-width: 100vw;
    max-height: 92dvh;
    margin: auto 0 0;
    border-radius: var(--a-radius-lg) var(--a-radius-lg) 0 0;
  }
`;

const DialogBody = styled.div`
  display: grid;
  gap: 14px;
  padding: 20px 22px;
  overflow-y: auto;

  h2 {
    margin: 0;
    font-size: var(--a-text-lg);
    font-weight: 700;
    letter-spacing: -0.01em;
  }

  > p {
    margin: 0;
    color: var(--a-ink-2);
  }
`;

const DialogFooter = styled.div`
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
  padding: 14px 22px calc(14px + env(safe-area-inset-bottom));
  border-top: 1px solid var(--a-border);
  background: var(--a-surface-sunken);

  @media (max-width: 640px) {
    > button {
      flex: 1 1 140px;
    }
  }
`;

/**
 * Opens a modal window with the focus on the window itself, not on its first field
 * (nothing gets focus by itself). `showModal()` would otherwise put the cursor, with its
 * ring, in the first input. `autofocus` on the dialog makes the browser focus the
 * window; `focus()` covers a browser that still picked a field. The title is read out by
 * its aria-labelledby, and Tab goes on to the first field. Every admin window opens
 * through here.
 */
export const openDialog = (dialog: HTMLDialogElement) => {
  dialog.setAttribute("autofocus", "");
  dialog.tabIndex = -1;
  dialog.showModal();
  if (document.activeElement !== dialog) dialog.focus({ preventScroll: true });
};

/**
 * A click on the backdrop closes a dialog only when the press also began there:
 * selecting text in a field and letting go past the dialog's edge is a click on
 * the dialog element too, and must not throw away what was typed.
 */
const useBackdropClose = (close: () => void) => {
  const pressedOnBackdrop = useRef(false);
  return {
    onClick: (event: ReactMouseEvent<HTMLDialogElement>) => {
      if (event.target === event.currentTarget && pressedOnBackdrop.current) close();
      pressedOnBackdrop.current = false;
    },
    onPointerDown: (event: ReactPointerEvent<HTMLDialogElement>) => {
      pressedOnBackdrop.current = event.target === event.currentTarget;
    },
  };
};

/**
 * A modal confirmation for actions that cannot be undone. `requireText` asks the
 * operator to type a name first, so a slip of the finger cannot close a cohort or send a
 * mailing.
 */
export const ConfirmDialog = ({
  busy = false,
  cancelLabel = "Отмена",
  children,
  confirmDisabled = false,
  confirmLabel,
  description,
  onCancel,
  onConfirm,
  open,
  requireText,
  secondary,
  title,
  tone = "primary",
}: {
  busy?: boolean;
  cancelLabel?: string;
  children?: ReactNode;
  confirmDisabled?: boolean;
  confirmLabel: string;
  description?: ReactNode;
  onCancel: () => void;
  onConfirm: () => void;
  open: boolean;
  requireText?: string;
  /** A third way out between cancel and confirm, such as «Не сохранять». */
  secondary?: { label: string; onClick: () => void };
  title: string;
  tone?: "primary" | "danger";
}) => {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const confirmId = useId();
  const [typed, setTyped] = useState("");

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setTyped("");
      openDialog(dialog);
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const backdrop = useBackdropClose(() => {
    if (!busy) onCancel();
  });

  // Letter case and extra spaces do not matter: the text only proves intent.
  const normalize = (value: string) => value.replace(/\s+/g, " ").trim().toLowerCase();
  const matches = useMemo(
    () => !requireText || normalize(typed) === normalize(requireText),
    [requireText, typed],
  );

  return (
    <Dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onCancel();
      }}
      {...backdrop}
    >
      <DialogBody>
        <h2 id={titleId}>{title}</h2>
        {description && <p>{description}</p>}
        {children}
        {requireText && (
          <Field htmlFor={confirmId} label={<>Для подтверждения введи «{requireText}»</>}>
            <Input
              id={confirmId}
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              autoComplete="off"
              spellCheck={false}
            />
            {typed.trim() && !matches && <small>Текст не совпадает.</small>}
          </Field>
        )}
      </DialogBody>
      <DialogFooter>
        <AdminButton onClick={onCancel} disabled={busy}>
          {cancelLabel}
        </AdminButton>
        {secondary && (
          <AdminButton onClick={secondary.onClick} disabled={busy}>
            {secondary.label}
          </AdminButton>
        )}
        <AdminButton
          variant={tone === "danger" ? "danger" : "primary"}
          onClick={onConfirm}
          loading={busy}
          disabled={!matches || confirmDisabled}
        >
          {confirmLabel}
        </AdminButton>
      </DialogFooter>
    </Dialog>
  );
};

const FooterNote = styled.span`
  align-self: center;
  margin-right: auto;
  color: var(--a-ink-2);
  font-size: var(--a-text-sm);

  @media (max-width: 640px) {
    flex-basis: 100%;
  }
`;

/**
 * A plain window for a task with its own steps or form (no confirm button of its
 * own): Escape, the backdrop and «Закрыть» close it. While `busy` (a save on its
 * way) it stays open, so its answer has somewhere to land; with `dirty` (typed,
 * not saved) closing asks first, in the footer.
 */
export const SheetDialog = ({
  busy = false,
  children,
  dirty = false,
  footer,
  onClose,
  open,
  title,
}: {
  busy?: boolean;
  children: ReactNode;
  dirty?: boolean;
  footer?: ReactNode;
  onClose: () => void;
  open: boolean;
  title: string;
}) => {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    setAsking(false);
    if (open && !dialog.open) openDialog(dialog);
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  const requestClose = () => {
    if (busy) return;
    if (dirty && !asking) setAsking(true);
    else onClose();
  };
  const backdrop = useBackdropClose(requestClose);

  return (
    <Dialog
      ref={ref}
      $wide
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        // Escape on the question goes back to the form.
        if (asking) setAsking(false);
        else requestClose();
      }}
      {...backdrop}
    >
      <DialogBody>
        <h2 id={titleId}>{title}</h2>
        {children}
      </DialogBody>
      <DialogFooter>
        {asking ? (
          <>
            <FooterNote role="status">Введённое не сохранится.</FooterNote>
            <AdminButton onClick={() => setAsking(false)}>Вернуться</AdminButton>
            <AdminButton variant="danger" onClick={onClose}>
              Закрыть без сохранения
            </AdminButton>
          </>
        ) : (
          <>
            {footer}
            <AdminButton disabled={busy} onClick={requestClose}>
              Закрыть
            </AdminButton>
          </>
        )}
      </DialogFooter>
    </Dialog>
  );
};

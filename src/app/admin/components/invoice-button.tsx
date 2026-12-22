"use client";

import { FileDown, LoaderCircle, Share2 } from "lucide-react";
import { useRef, useState } from "react";
import styled, { keyframes } from "styled-components";

import { ADMIN_API_ENDPOINTS, RATE_LIMITED_STATUS_TEXT } from "../lib/admin.constants";
import { useToast } from "../ui/feedback";

/*
 * The small button beside an invoice number: it builds the invoice the buyer received
 * and hands it on. A computer downloads the PDF; a phone that can share files opens
 * the system's share sheet (mail, messengers, Files). Safari shares only right after a
 * tap: if building the PDF outlived it, the button asks for one more tap to share.
 */

const spin = keyframes`to { transform: rotate(360deg); }`;
const show = keyframes`to { opacity: 1; }`;
const hide = keyframes`to { opacity: 0; }`;

const Button = styled.button`
  position: relative;
  display: inline-grid;
  place-items: center;
  width: 26px;
  height: 26px;
  margin: -4px 0;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: none;
  color: var(--a-ink-3);
  vertical-align: middle;
  cursor: pointer;
  transition:
    background-color var(--a-motion-fast) var(--a-ease),
    color var(--a-motion-fast) var(--a-ease);

  &:hover:not(:disabled) {
    background: var(--a-surface-hover);
    color: var(--a-ink);
  }

  &:focus-visible {
    outline: none;
    box-shadow: var(--a-focus);
  }

  &:disabled {
    cursor: progress;
  }

  svg {
    grid-area: 1 / 1;
    width: 15px;
    height: 15px;
  }

  /* The ring only after a short wait: a quick answer changes nothing on screen. */
  &[data-busy] > svg:first-child {
    animation: ${hide} 0s linear 300ms forwards;
  }

  [data-ring] {
    opacity: 0;
    animation:
      ${show} 0s linear 300ms forwards,
      ${spin} 900ms linear infinite;
  }

  /* A 44px target without growing the line. */
  &::after {
    content: "";
    position: absolute;
    inset: -9px;
  }

  @media (prefers-reduced-motion: reduce) {
    [data-ring] {
      animation: ${show} 0s linear 300ms forwards;
    }
  }
`;

const ShareAgain = styled.button`
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 30px;
  padding: 0 11px;
  border: 1px solid var(--a-border-strong);
  border-radius: var(--a-radius-pill);
  background: var(--a-surface);
  color: var(--a-ink);
  font: inherit;
  font-size: var(--a-text-sm);
  font-weight: 600;
  cursor: pointer;

  &:focus-visible {
    outline: none;
    box-shadow: var(--a-focus);
  }

  svg {
    width: 14px;
    height: 14px;
  }

  @media (max-width: 640px) {
    min-height: 38px;
  }
`;

const ERRORS: Record<string, string> = {
  invoice_buyer_erased: "Данные покупателя стёрты: инвойс не собрать.",
  invoice_missing: "У этой покупки нет инвойса.",
  purchase_not_found: "Такой покупки больше нет.",
  rate_limited: RATE_LIMITED_STATUS_TEXT,
  unauthorized: "Вход в админку закончился: войди снова.",
};

/** Where the server named the file: as the buyer's email attachment was named. */
const fileNameOf = (response: Response, invoice: string) =>
  /filename="([^"]+)"/u.exec(response.headers.get("content-disposition") ?? "")?.[1] ??
  `${invoice.replace(/[^A-Za-z0-9_-]+/gu, "-")}.pdf`;

const download = (file: File) => {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
};

export const InvoiceButton = ({
  invoice,
  paymentIntentId,
}: {
  invoice: string;
  paymentIntentId: string;
}) => {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [needsTap, setNeedsTap] = useState(false);
  const ready = useRef<File | null>(null);

  const share = async (file: File) => {
    try {
      await navigator.share({ files: [file], title: `Инвойс ${invoice}` });
    } catch (error) {
      const name = error instanceof Error ? error.name : "";
      if (name === "AbortError") return;
      if (name === "NotAllowedError") {
        ready.current = file;
        setNeedsTap(true);
        return;
      }
      download(file);
    }
  };

  const build = async () => {
    setBusy(true);
    try {
      const response = await fetch(ADMIN_API_ENDPOINTS.purchasesInvoice, {
        body: JSON.stringify({ paymentIntentId }),
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      if (!response.ok) {
        const code = response.headers.get("content-type")?.includes("json")
          ? ((await response.json()) as { errorCode?: string }).errorCode
          : undefined;
        toast({
          title:
            ERRORS[code ?? (response.status === 401 ? "unauthorized" : "")] ??
            "Инвойс не собрался. Попробуй ещё раз через минуту.",
          tone: "danger",
        });
        return;
      }
      const file = new File([await response.blob()], fileNameOf(response, invoice), {
        type: "application/pdf",
      });
      const touch = window.matchMedia("(pointer: coarse)").matches;
      if (touch && navigator.canShare?.({ files: [file] })) {
        await share(file);
      } else {
        download(file);
        toast({ title: `Инвойс ${invoice} скачан`, tone: "success" });
      }
    } catch {
      toast({
        description: "Проверь интернет и попробуй ещё раз.",
        title: "Инвойс не собрался",
        tone: "danger",
      });
    } finally {
      setBusy(false);
    }
  };

  if (needsTap) {
    return (
      <ShareAgain
        type="button"
        onClick={() => {
          const file = ready.current;
          setNeedsTap(false);
          if (file) void share(file);
        }}
      >
        <Share2 aria-hidden />
        Поделиться
      </ShareAgain>
    );
  }

  return (
    <Button
      type="button"
      aria-label={`Скачать инвойс ${invoice}`}
      title="Скачать PDF"
      data-busy={busy || undefined}
      aria-busy={busy || undefined}
      disabled={busy}
      onClick={() => void build()}
    >
      <FileDown aria-hidden />
      {busy && <LoaderCircle data-ring aria-hidden />}
    </Button>
  );
};

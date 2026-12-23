import { useTranslations } from "next-intl";

import LegalDocument from "@/components/other/LegalDocument";
import { buildLocalizedPageMetadata } from "@/lib/page-metadata";

const SECTION_IDS = [1, 2, 3, 4, 5, 6, 7, 8, 9];

export const generateMetadata = () =>
  buildLocalizedPageMetadata({ pageKey: "purchaseTerms", path: "/terms" });

export default function PurchaseTerms() {
  const t = useTranslations("PurchaseTermsPage");

  return (
    <LegalDocument
      path="/terms"
      title={t("title")}
      description={t("description")}
      linkEmailInDescription
      items={SECTION_IDS.map((id) => ({
        id,
        title: t(`items.${id}.title`),
        text: t(`items.${id}.text`),
      }))}
      contactLine={t("contactLine")}
    />
  );
}

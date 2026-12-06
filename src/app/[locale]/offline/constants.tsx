import { Fragment, type ReactNode } from "react";

import type { InteractiveCardProps } from "@/components/cards/InteractiveCard";
import { OccasionScheduleLabel } from "@/components/cards/InteractiveCard/InteractiveCard.occasion-context";
import { OFFLINE_BEGINNER_REGISTRATION_FORM_VIEW_URL } from "@/constants/links";
import {
  type PublicSignupLinks,
  resolveOfflineCardAction,
} from "@/lib/signup-forms/card-action";
import { SmallClock, SmallMap } from "@/svg";

import {
  ContentStack,
  DetailStrongText,
  DetailText,
  DetailValueText,
  IconCell,
  InfoGrid,
  InfoSection,
  PriceFrequency,
  PriceRow,
  ScheduleRow,
} from "../_shared/interactive-card-content";

type Translate = (key: string) => string;
type InteractiveCourseCard = InteractiveCardProps & {
  id: string;
};

const buildPriceRow = (t: Translate, priceKey: string, suffixKey: string) => (
  <PriceRow>
    <DetailValueText>{t(priceKey)}</DetailValueText>
    <PriceFrequency>{t(suffixKey)}</PriceFrequency>
  </PriceRow>
);

const buildScheduleAndLocationContent = (
  t: Translate,
  scheduleKeys: string[],
  {
    locationLabelKey = "cards.common.location",
    locationValueKey = "cards.common.locationValue",
    scheduleLabelKey = "cards.common.schedule",
    scheduleAnnotation,
  }: {
    locationLabelKey?: string;
    locationValueKey?: string;
    scheduleLabelKey?: string;
    scheduleAnnotation?: ReactNode;
  } = {},
) => (
  <>
    <InfoSection>
      <InfoGrid>
        <IconCell>
          <SmallClock />
        </IconCell>
        <DetailStrongText>{t(scheduleLabelKey)}</DetailStrongText>
        {scheduleKeys.map((key) => (
          <Fragment key={key}>
            <div />
            {scheduleAnnotation ? (
              <ScheduleRow>
                <DetailText>{t(key)}</DetailText>
                {scheduleAnnotation}
              </ScheduleRow>
            ) : (
              <DetailText>{t(key)}</DetailText>
            )}
          </Fragment>
        ))}
      </InfoGrid>
    </InfoSection>

    <InfoSection>
      <InfoGrid>
        <IconCell>
          <SmallMap />
        </IconCell>
        <DetailStrongText>{t(locationLabelKey)}</DetailStrongText>

        <div />
        <DetailText>{t(locationValueKey)}</DetailText>
      </InfoGrid>
    </InfoSection>
  </>
);

/**
 * A card's button from the site's sign-up rule: its open form, an inactive
 * «Запись закрыта» while the form is closed, or the card's old link (a Google
 * form) when the place has no site form yet.
 */
const buildSignupButton = (
  t: Translate,
  links: PublicSignupLinks,
  place: "impro-room" | "offline-beginners",
  fallbackHref?: string,
): Partial<InteractiveCardProps> => {
  const action = resolveOfflineCardAction({ fallbackHref, links, place });
  switch (action.kind) {
    case "signup":
      return { buttonHref: action.href, buttonText: t("cards.common.button") };
    case "link":
      return {
        buttonHref: action.href,
        buttonRel: "noopener noreferrer",
        buttonTarget: "_blank",
        buttonText: t("cards.common.button"),
      };
    case "signup-closed":
      return { buttonDisabled: true, buttonText: t("cards.common.closedButton") };
    case "signup-full":
      return { buttonDisabled: true, buttonText: t("cards.common.fullButton") };
    default:
      return {};
  }
};

export const getOfflineCoursesArray = (
  t: Translate,
  signupLinks: PublicSignupLinks,
): InteractiveCourseCard[] => [
  {
    id: "from-zero",
    title: t("cards.fromZero.title"),
    headerPhoto: "/images/photos/card_offline_beginner.webp",
    topRowContent: (
      <ContentStack $gap="26px">
        <ContentStack $gap="16px">
          <DetailText>{t("cards.fromZero.description")}</DetailText>
          <DetailStrongText>
            {t("cards.fromZero.startLabel")}: {t("cards.fromZero.startValue")}
          </DetailStrongText>
        </ContentStack>
        {buildScheduleAndLocationContent(t, ["cards.fromZero.schedule.1"], {
          locationValueKey: "cards.fromZero.locationValue",
        })}
      </ContentStack>
    ),
    bottomRowContent: buildPriceRow(
      t,
      "cards.fromZero.price",
      "cards.fromZero.priceSuffix",
    ),
    ...buildSignupButton(
      t,
      signupLinks,
      "offline-beginners",
      OFFLINE_BEGINNER_REGISTRATION_FORM_VIEW_URL,
    ),
  },
  // {
  //   id: "advanced",
  //   title: t("cards.advanced.title"),
  //   topRowContent: (
  //     <ContentStack $gap="26px">
  //       <DetailText>{t("cards.advanced.description")}</DetailText>
  //       {buildScheduleAndLocationContent(t, [
  //         "cards.advanced.schedule.1",
  //         "cards.advanced.schedule.2",
  //       ])}
  //     </ContentStack>
  //   ),
  //   bottomRowContent: buildPriceRow(
  //     t,
  //     "cards.advanced.price",
  //     "cards.advanced.priceSuffix",
  //   ),
  //   buttonText: t("cards.common.button"),
  //   buttonHref: TRIAL_REGISTRATION_FORM_VIEW_URL,
  //   buttonTarget: "_blank",
  //   buttonRel: "noopener noreferrer",
  // },
  {
    id: "impro",
    title: t("cards.impro.title"),
    headerPhoto: "/images/photos/card_impro_room.webp",
    // Remove this prop (or set it to undefined) to turn off the seasonal treatment.
    occasion: undefined,
    topRowContent: (
      <ContentStack $gap="26px">
        <ContentStack $gap="16px">
          <DetailText>
            {t("cards.impro.description")} {t("cards.impro.details")}
          </DetailText>
          <DetailStrongText>{t("cards.impro.note")}</DetailStrongText>
        </ContentStack>
        {buildScheduleAndLocationContent(t, ["cards.impro.schedule.1"], {
          locationLabelKey: "cards.impro.location",
          locationValueKey: "cards.impro.locationValue",
          scheduleLabelKey: "cards.impro.scheduleTitle",
          scheduleAnnotation: <OccasionScheduleLabel />,
        })}
      </ContentStack>
    ),
    bottomRowContent: buildPriceRow(t, "cards.impro.price", "cards.impro.priceSuffix"),
    // No Google form any more (no button until 2027): only a site form gives it one.
    ...buildSignupButton(t, signupLinks, "impro-room"),
  },
];

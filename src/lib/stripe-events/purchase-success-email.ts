import {
  CONTACT_EMAIL,
  INSTAGRAM_PROFILE_HANDLE,
  PERSONAL_TELEGRAM_HANDLE,
  SITE_HOME_URL,
  SUPPORT_TELEGRAM_URL,
} from "@/constants/links";
import { formatPrice } from "@/constants/sellable-products";
import { formatEmailDate } from "@/lib/email/dates";
import { buildMyAccessEmailBlock } from "@/lib/email/my-access";
import { escapeHtml } from "@/lib/html";
import { pluralize } from "@/lib/plural";
import { normalizedSiteUrl } from "@/lib/seo";
import { getResolvedCheckoutLocale } from "@/lib/stripe-checkout";

/** The Plus Hub of a cohort that has not started opens on its start day. */
const PLUS_HUB_SCHEDULED_COPY = {
  en: "Inspiration Hub opens when your cycle starts, on {date}. That day your personal Hub invite will arrive at this address.",
  pl: "Inspiration Hub otworzy się wraz ze startem cyklu, {date}. Tego dnia na ten adres przyjdzie osobisty link do Hub.",
  ru: "Inspiration Hub откроется со стартом потока, {date}. В этот день на этот адрес придёт персональная ссылка в Hub.",
} as const;

// Non-breaking spaces keep the tax number and the phone on one line.
const SELLER_DETAILS = `Hanna Karzhova, ul. Jana Kazimierza 64A/660, 01-248 Warszawa, NIP\u00a05273113119, ${CONTACT_EMAIL}, +48\u00a0571\u00a0571\u00a0214`;

const PDF_RECEIPT_LINK_PATTERN = /\.pdf(?:[?#].*)?$/i;

const EMAIL_COPY = {
  en: {
    accessLabel: "Access",
    accessSummary: {
      days: (days: number) => `${days} days from joining`,
      lifetime: "forever",
      onlineGroup: "no end date",
      privateLesson: "date and time to be agreed",
    },
    formatDays: (days: number) => `${days} ${days === 1 ? "day" : "days"}`,
    formatWeeks: (weeks: number) => `${weeks} ${weeks === 1 ? "week" : "weeks"}`,
    inspirationHubAccessUntil: "Inspiration Hub access until {date}",
    amountLabel: "Amount",
    confirmation: {
      title: "Purchase confirmation",
      consent:
        "At checkout, you asked us to open access right away and confirmed that you can't withdraw from the purchase once you join through the link.",
      seller: "Seller",
      complaints:
        "We are responsible for the lessons and the access matching their description. If something is wrong, write to {email} and we will reply within 14 days.",
      terms: "Purchase terms",
    },
    autoReplyNote:
      "This is an automatic email. If you have any questions, contact support",
    backToSite: "Back to website",
    heading: "Thank you, your payment was successful",
    intro: "Below you will find your purchase details, the next step and your receipt.",
    invoiceAttached: "Your invoice (PDF) is attached to this email.",
    limitedAccessValidity: "Access to the materials is provided for {days} from joining.",
    inspirationHubAccessDuration:
      "Inspiration Hub access is provided for the duration of the cycle.",
    inspirationHubCta: "Open Inspiration Hub",
    inspirationHubName: "Inspiration Hub",
    telegramGroupName: "Telegram group",
    accessAlreadyActive: "access is already active",
    accessExpired: "the access period has ended",
    accessNeedsSupport: "we couldn't prepare the invite, please contact support",
    offerLabel: "Plan",
    paymentSucceededText: "Payment successful",
    productLabel: "Product",
    receiptLinkCta: "Open Stripe receipt",
    receiptLinkValidity:
      "This receipt link is temporary and usually remains active for up to 30 days.",
    receiptPdfCta: "Download PDF receipt",
    receiptPending:
      "Your Stripe receipt is being prepared. We'll send it as soon as it's ready.",
    receiptTitle: "Payment documents",
    siteLabel: "Website",
    subjectPrefix: "Payment confirmed",
    summaryTitle: "Purchase summary",
    access: {
      invitationPayment: {
        title: "Your access",
        body: "This is the payment for the place Anna invited you to. Your access stays as it is, there is nothing else to do.",
      },
      manualAdmin: {
        title: "Next step",
        body: "The admin will contact you and add you to the online group manually. No Telegram access link is required for this purchase.",
      },
      privateLesson: {
        title: "Your lesson",
        body: `If the date and time are already agreed, see you at the lesson. If not yet, we will get in touch to arrange them, or you can message us on Telegram ${PERSONAL_TELEGRAM_HANDLE} or Instagram @${INSTAGRAM_PROFILE_HANDLE}, which may be faster.`,
      },
      support: {
        title: "Access details",
        body: "We have received your payment. If access is not delivered shortly, contact support and we will help.",
      },
      telegramChannel: {
        title: "Access your materials",
        ready:
          "Use the button below to open your personal one-time invite link to the private Telegram channel. Access to the materials is provided for {days} from joining.",
        pending:
          "Your personal Telegram channel invite link is being prepared. Material access is provided for {days} from joining. If the button is missing, contact support and we will send access manually.",
        cta: "Open Telegram channel",
        mentorNote: "The admin will also contact you separately about feedback.",
      },
      telegramChannelLifetime: {
        title: "Access your materials",
        ready:
          "Use the button below to open your personal one-time invite link to the private Telegram channel. Access to the materials is yours forever.",
        pending:
          "Your personal Telegram channel invite link is being prepared. Access to the materials is yours forever. If the button is missing, contact support and we will send access manually.",
        cta: "Open Telegram channel",
      },
      telegramChat: {
        title: "Access your course",
        ready:
          "Use the button below to open your personal one-time invite link to the private Telegram group with the course materials. Access to the lessons is provided for {days} from joining.",
        pending:
          "Your personal Telegram group invite link is being prepared. Lesson access is provided for {days} from joining. If the button is missing, contact support and we will send access manually.",
        cta: "Open Telegram group",
      },
      telegramOnlineGroup: {
        title: "Join the Online Group",
        ready:
          "Use the button below to join your Telegram group. The personal invite is valid for 30 days; after joining, your group access has no automatic expiry.",
        active: "You're already in the Telegram group, and your access is active.",
        pending:
          "Your personal Telegram group invite is being prepared. If the button is missing, contact support and we will send access manually.",
        cta: "Open Telegram group",
      },
      telegramInspirationHub: {
        title: "Join Inspiration Hub",
        ready:
          "Use the button below to join Inspiration Hub. The personal invite works once and is valid for up to 30 days. Your {weeks} count from payment, not from joining the library.",
        active:
          "You're already in Inspiration Hub, and your access is extended. Nothing to do.",
        pending:
          "Your personal Inspiration Hub invite is being prepared. If the button is missing, contact support and we will send access manually.",
        scheduled:
          "Your paid {weeks} begin on {date}. On that day your personal Inspiration Hub invite will arrive at this address.",
        scheduledAfterCohort:
          "Your paid {weeks} begin right after your cohort ends. On that day your personal Inspiration Hub invite will arrive at this address.",
        cta: "Open Inspiration Hub",
      },
      telegramRenewal: {
        title: "Join the new Online Group cycle",
        ready:
          "Use the button below to join your new Telegram group. The personal invite is valid for 30 days; after joining, your group access has no automatic expiry.",
        active: "You're already in the new Telegram group, and your access is active.",
        pending:
          "Your personal Telegram group invite link is being prepared. If the button is missing, contact support and we will send access manually.",
        cta: "Open new Telegram group",
      },
    },
  },
  pl: {
    accessLabel: "Dostęp",
    accessSummary: {
      days: (days: number) => `${days} dni od dołączenia`,
      lifetime: "na zawsze",
      onlineGroup: "bez limitu czasowego",
      privateLesson: "termin do ustalenia",
    },
    formatDays: (days: number) => `${days} ${days === 1 ? "dzień" : "dni"}`,
    formatWeeks: (weeks: number) =>
      `${weeks} ${pluralize("pl", weeks, ["tydzień", "tygodnie", "tygodni"])}`,
    inspirationHubAccessUntil: "Dostęp do Inspiration Hub ważny do {date}",
    amountLabel: "Kwota",
    confirmation: {
      title: "Potwierdzenie zakupu",
      consent:
        "Przy płatności wyrażono zgodę na otwarcie dostępu od razu i potwierdzono, że po wejściu przez link nie można odstąpić od umowy.",
      seller: "Sprzedawca",
      complaints:
        "Odpowiadamy za to, aby lekcje i dostęp były zgodne z opisem. Jeśli coś jest nie tak, napisz na {email}, odpowiemy w ciągu 14 dni.",
      terms: "Warunki zakupu",
    },
    autoReplyNote:
      "To wiadomość automatyczna. Jeśli masz pytania, skontaktuj się ze wsparciem",
    backToSite: "Wróć na stronę",
    heading: "Dziękujemy, płatność zakończyła się sukcesem",
    intro: "Poniżej znajdziesz szczegóły zakupu, kolejny krok i potwierdzenie płatności.",
    invoiceAttached: "Faktura PDF jest załączona do tej wiadomości.",
    limitedAccessValidity:
      "Dostęp do materiałów jest przyznawany na {days} od dołączenia.",
    inspirationHubAccessDuration:
      "Dostęp do Inspiration Hub jest przyznawany na czas trwania cyklu.",
    inspirationHubCta: "Otwórz Inspiration Hub",
    inspirationHubName: "Inspiration Hub",
    telegramGroupName: "Grupa Telegram",
    accessAlreadyActive: "dostęp jest już aktywny",
    accessExpired: "okres dostępu dobiegł końca",
    accessNeedsSupport:
      "nie udało się przygotować zaproszenia, skontaktuj się ze wsparciem",
    offerLabel: "Pakiet",
    paymentSucceededText: "Płatność zakończyła się sukcesem",
    productLabel: "Produkt",
    receiptLinkCta: "Otwórz potwierdzenie Stripe",
    receiptLinkValidity:
      "Link do potwierdzenia jest tymczasowy i zwykle działa do 30 dni.",
    receiptPdfCta: "Pobierz potwierdzenie PDF",
    receiptPending:
      "Potwierdzenie płatności Stripe jest jeszcze przygotowywane. Wyślemy je, gdy tylko będzie dostępne.",
    receiptTitle: "Dokumenty płatności",
    siteLabel: "Strona",
    subjectPrefix: "Płatność potwierdzona",
    summaryTitle: "Podsumowanie zakupu",
    access: {
      invitationPayment: {
        title: "Twój dostęp",
        body: "To płatność za udział, do którego zaprosiła Cię Anna. Dostęp zostaje bez zmian, nic więcej nie trzeba robić.",
      },
      manualAdmin: {
        title: "Następny krok",
        body: "Administrator skontaktuje się z Tobą i ręcznie doda Cię do grupy online. Ta płatność nie wymaga linku dostępu do Telegrama.",
      },
      privateLesson: {
        title: "Twoje zajęcia",
        body: `Jeśli data i godzina są już ustalone, do zobaczenia na zajęciach. Jeśli jeszcze nie, skontaktujemy się z Tobą, aby je ustalić. Możesz też napisać do nas na Telegramie ${PERSONAL_TELEGRAM_HANDLE} lub Instagramie @${INSTAGRAM_PROFILE_HANDLE}, tak może być szybciej.`,
      },
      support: {
        title: "Szczegóły dostępu",
        body: "Otrzymaliśmy płatność. Jeśli dostęp nie zostanie wkrótce dostarczony, skontaktuj się ze wsparciem, a pomożemy.",
      },
      telegramChannel: {
        title: "Dostęp do materiałów",
        ready:
          "Użyj przycisku poniżej, aby otworzyć osobisty jednorazowy link zaproszenia do prywatnego kanału Telegram. Dostęp do materiałów otrzymujesz na {days} od dołączenia.",
        pending:
          "Twój osobisty link zaproszenia do kanału Telegram jest przygotowywany. Dostęp do materiałów otrzymujesz na {days} od dołączenia. Jeśli nie widzisz przycisku, skontaktuj się ze wsparciem, a wyślemy dostęp ręcznie.",
        cta: "Otwórz kanał Telegram",
        mentorNote:
          "Administrator skontaktuje się też z Tobą osobno w sprawie feedbacku.",
      },
      telegramChannelLifetime: {
        title: "Dostęp do materiałów",
        ready:
          "Użyj przycisku poniżej, aby otworzyć osobisty jednorazowy link zaproszenia do prywatnego kanału Telegram. Dostęp do materiałów masz na zawsze.",
        pending:
          "Twój osobisty link zaproszenia do kanału Telegram jest przygotowywany. Dostęp do materiałów masz na zawsze. Jeśli nie widzisz przycisku, skontaktuj się ze wsparciem, a wyślemy dostęp ręcznie.",
        cta: "Otwórz kanał Telegram",
      },
      telegramChat: {
        title: "Dostęp do kursu",
        ready:
          "Użyj przycisku poniżej, aby otworzyć osobisty jednorazowy link zaproszenia do prywatnej grupy Telegram z materiałami kursu. Dostęp do lekcji otrzymujesz na {days} od dołączenia.",
        pending:
          "Twój osobisty link zaproszenia do grupy Telegram jest przygotowywany. Dostęp do lekcji otrzymujesz na {days} od dołączenia. Jeśli nie widzisz przycisku, skontaktuj się ze wsparciem, a wyślemy dostęp ręcznie.",
        cta: "Otwórz grupę Telegram",
      },
      telegramOnlineGroup: {
        title: "Dostęp do grupy online",
        ready:
          "Użyj przycisku poniżej, aby dołączyć do grupy Telegram. Osobisty link jest ważny przez 30 dni; po dołączeniu dostęp do grupy nie wygasa automatycznie.",
        active: "Jesteś już w grupie Telegram i dostęp jest aktywny.",
        pending:
          "Twój osobisty link zaproszenia do grupy Telegram jest przygotowywany. Jeśli nie widzisz przycisku, skontaktuj się ze wsparciem, a wyślemy dostęp ręcznie.",
        cta: "Otwórz grupę Telegram",
      },
      telegramInspirationHub: {
        title: "Dostęp do Inspiration Hub",
        ready:
          "Użyj przycisku poniżej, aby dołączyć do Inspiration Hub. Osobisty link działa jeden raz i jest ważny do 30 dni. {weeks} liczy się od płatności, a nie od wejścia do biblioteki.",
        active:
          "Jesteś już w Inspiration Hub i dostęp został przedłużony. Nic nie musisz robić.",
        pending:
          "Twój osobisty link do Inspiration Hub jest przygotowywany. Jeśli nie widzisz przycisku, skontaktuj się ze wsparciem, a wyślemy dostęp ręcznie.",
        scheduled:
          "Opłacone {weeks} zaczyna się {date}. Tego dnia na ten adres przyjdzie osobisty link do Inspiration Hub.",
        scheduledAfterCohort:
          "Opłacone {weeks} zaczyna się zaraz po zakończeniu Twojego cyklu. Tego dnia na ten adres przyjdzie osobisty link do Inspiration Hub.",
        cta: "Otwórz Inspiration Hub",
      },
      telegramRenewal: {
        title: "Dostęp do nowego cyklu grupy online",
        ready:
          "Użyj przycisku poniżej, aby dołączyć do nowej grupy Telegram. Osobisty link jest ważny przez 30 dni; po dołączeniu dostęp do grupy nie wygasa automatycznie.",
        active: "Jesteś już w nowej grupie Telegram i dostęp jest aktywny.",
        pending:
          "Twój osobisty link zaproszenia do grupy Telegram jest przygotowywany. Jeśli nie widzisz przycisku, skontaktuj się ze wsparciem, a wyślemy dostęp ręcznie.",
        cta: "Otwórz nową grupę Telegram",
      },
    },
  },
  ru: {
    accessLabel: "Доступ",
    accessSummary: {
      days: (days: number) =>
        `${days} ${pluralize("ru", days, ["день", "дня", "дней"])} с момента вступления`,
      lifetime: "навсегда",
      onlineGroup: "без ограничения по сроку",
      privateLesson: "дата и время по договорённости",
    },
    formatDays: (days: number) =>
      `${days} ${pluralize("ru", days, ["день", "дня", "дней"])}`,
    formatWeeks: (weeks: number) =>
      `${weeks} ${pluralize("ru", weeks, ["неделя", "недели", "недель"])}`,
    inspirationHubAccessUntil: "Доступ к Inspiration Hub до {date}",
    amountLabel: "Сумма",
    confirmation: {
      title: "Подтверждение покупки",
      consent:
        "При оплате дано согласие открыть доступ сразу и подтверждено, что после входа по ссылке отказаться от покупки нельзя.",
      seller: "Продавец",
      complaints:
        "Мы отвечаем за то, чтобы уроки и доступ соответствовали описанию. Если что-то не так, напиши на {email}, ответим в течение 14 дней.",
      terms: "Условия покупки",
    },
    autoReplyNote:
      "Это автоматическое письмо. Если у тебя есть вопросы, свяжись с поддержкой",
    backToSite: "Вернуться на сайт",
    heading: "Спасибо, оплата прошла успешно",
    intro: "Ниже ты найдёшь детали покупки, следующий шаг и чек.",
    invoiceAttached: "Счёт в PDF приложен к этому письму.",
    limitedAccessValidity:
      "Доступ к материалам предоставляется на {days} с момента вступления.",
    inspirationHubAccessDuration:
      "Доступ в Inspiration Hub предоставляется на время потока.",
    inspirationHubCta: "Открыть Inspiration Hub",
    inspirationHubName: "Inspiration Hub",
    telegramGroupName: "Telegram-группа",
    accessAlreadyActive: "доступ уже активен",
    accessExpired: "срок доступа завершён",
    accessNeedsSupport: "не удалось подготовить приглашение, напиши в поддержку",
    offerLabel: "Тариф",
    paymentSucceededText: "Оплата прошла успешно",
    productLabel: "Продукт",
    receiptLinkCta: "Открыть чек Stripe",
    receiptLinkValidity:
      "Ссылка на чек действует ограниченное время (обычно до 30 дней по правилам Stripe).",
    receiptPdfCta: "Скачать PDF-чек",
    receiptPending:
      "Чек Stripe ещё формируется. Отправим его, как только он станет доступен.",
    receiptTitle: "Документы по оплате",
    siteLabel: "Сайт",
    subjectPrefix: "Оплата подтверждена",
    summaryTitle: "Кратко о покупке",
    access: {
      invitationPayment: {
        title: "Твой доступ",
        body: "Это оплата участия, куда тебя пригласила Анна. Доступ остаётся прежним, больше ничего делать не нужно.",
      },
      manualAdmin: {
        title: "Следующий шаг",
        body: "Администратор свяжется с тобой и вручную добавит тебя в онлайн-группу. Для этой покупки ссылка доступа в Telegram не нужна.",
      },
      privateLesson: {
        title: "Твоё занятие",
        body: `Если дата и время уже согласованы, ждём тебя на занятии. Если ещё нет, мы свяжемся с тобой, чтобы договориться. Или напиши нам в Telegram ${PERSONAL_TELEGRAM_HANDLE} или Instagram @${INSTAGRAM_PROFILE_HANDLE}, так может быть быстрее.`,
      },
      support: {
        title: "Детали доступа",
        body: "Мы получили оплату. Если доступ не придёт в ближайшее время, свяжись с поддержкой, и мы поможем.",
      },
      telegramChannel: {
        title: "Доступ к материалам",
        ready:
          "Нажми кнопку ниже, чтобы открыть персональную одноразовую ссылку-приглашение в приватный Telegram-канал. Доступ к материалам предоставляется на {days} с момента вступления.",
        pending:
          "Персональная ссылка-приглашение в Telegram-канал готовится. Доступ к материалам предоставляется на {days} с момента вступления. Если кнопки нет, напиши в поддержку, и мы пришлём доступ вручную.",
        cta: "Открыть Telegram-канал",
        mentorNote: "Администратор отдельно напишет тебе насчёт обратной связи.",
      },
      telegramChannelLifetime: {
        title: "Доступ к материалам",
        ready:
          "Нажми кнопку ниже, чтобы открыть персональную одноразовую ссылку-приглашение в приватный Telegram-канал. Доступ к материалам остаётся навсегда.",
        pending:
          "Персональная ссылка-приглашение в Telegram-канал готовится. Доступ к материалам остаётся навсегда. Если кнопки нет, напиши в поддержку, и мы пришлём доступ вручную.",
        cta: "Открыть Telegram-канал",
      },
      telegramChat: {
        title: "Доступ к курсу",
        ready:
          "Нажми кнопку ниже, чтобы открыть персональную одноразовую ссылку-приглашение в приватную Telegram-группу с материалами курса. Доступ к урокам предоставляется на {days} с момента вступления.",
        pending:
          "Персональная ссылка-приглашение в Telegram-группу готовится. Доступ к урокам предоставляется на {days} с момента вступления. Если кнопки нет, напиши в поддержку, и мы пришлём доступ вручную.",
        cta: "Открыть Telegram-группу",
      },
      telegramOnlineGroup: {
        title: "Доступ в онлайн-группу",
        ready:
          "Нажми кнопку ниже, чтобы вступить в Telegram-группу. Персональная ссылка действует 30 дней; после вступления доступ к группе автоматически не ограничивается.",
        active: "Ты уже в Telegram-группе, и доступ активен. Ничего делать не нужно.",
        pending:
          "Персональная ссылка-приглашение в Telegram-группу готовится. Если кнопки нет, напиши в поддержку, и мы пришлём доступ вручную.",
        cta: "Открыть Telegram-группу",
      },
      telegramInspirationHub: {
        title: "Доступ в Inspiration Hub",
        ready:
          "Нажми кнопку ниже, чтобы войти в Inspiration Hub. Персональная ссылка одноразовая и действует до 30 дней. {weeks} считаются с момента оплаты, а не со входа в библиотеку.",
        active: "Ты уже в Inspiration Hub, и доступ продлён. Ничего делать не нужно.",
        pending:
          "Персональная ссылка в Inspiration Hub готовится. Если кнопки нет, напиши в поддержку, и мы пришлём доступ вручную.",
        scheduled:
          "Оплаченные {weeks} начнутся {date}. В этот день на этот адрес придёт персональная ссылка для входа в Inspiration Hub.",
        scheduledAfterCohort:
          "Оплаченные {weeks} начнутся сразу после окончания твоего потока. В этот день на этот адрес придёт персональная ссылка для входа в Inspiration Hub.",
        cta: "Открыть Inspiration Hub",
      },
      telegramRenewal: {
        title: "Доступ в новый поток онлайн-группы",
        ready:
          "Нажми кнопку ниже, чтобы вступить в новую Telegram-группу. Персональная ссылка действует 30 дней; после вступления доступ к группе автоматически не ограничивается.",
        active:
          "Ты уже в новой Telegram-группе, и доступ активен. Ничего делать не нужно.",
        pending:
          "Персональная ссылка-приглашение в Telegram-группу готовится. Если кнопки нет, напиши в поддержку, и мы пришлём доступ вручную.",
        cta: "Открыть новую Telegram-группу",
      },
    },
  },
} as const;

export type PurchaseSuccessEmailAccessKind =
  /** A payment through an invitation's pay link: the access already exists. */
  | "invitation-payment"
  | "manual-admin"
  | "private-lesson"
  | "support"
  | "telegram-channel"
  | "telegram-channel-lifetime"
  | "telegram-chat"
  | "telegram-inspiration-hub"
  | "telegram-online-group"
  | "telegram-renewal";

const formatCheckoutAmount = ({
  amountMinor,
  currency,
  locale,
}: {
  amountMinor: string;
  currency: string;
  locale: "ru" | "en" | "pl";
}) => {
  const parsedAmountMinor = Number.parseInt(amountMinor, 10);

  if (!Number.isFinite(parsedAmountMinor)) {
    return `${amountMinor} ${currency.toUpperCase()}`;
  }

  const amount = parsedAmountMinor / 100;
  const normalizedCurrency = currency.toLowerCase();

  // Whole amounts are written the way the site writes prices: "65 PLN", "15 €".
  if (
    Number.isInteger(amount) &&
    (normalizedCurrency === "pln" || normalizedCurrency === "eur")
  ) {
    return formatPrice(amount, normalizedCurrency);
  }

  const intlLocale = locale === "pl" ? "pl-PL" : locale === "en" ? "en-US" : "ru-RU";

  return new Intl.NumberFormat(intlLocale, {
    currency: currency.toUpperCase(),
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    style: "currency",
  }).format(parsedAmountMinor / 100);
};

export type BuildPurchaseSuccessEmailInput = {
  accessDurationDays?: number;
  amountMinor: string;
  checkoutCurrency: string;
  checkoutLocale?: string | null;
  inspirationAccessExpiresAt?: string | null;
  offerLabel: string;
  productTitle: string;
  receiptKind?: "pdf" | "receipt" | null;
  receiptLink: string | null;
  showMentorFollowupNote?: boolean;
  showOfferLabel?: boolean;
  /** Confirms the consent given at our checkout; a purchase without it has no block. */
  showWithdrawalConfirmation?: boolean;
  /** One-line name for the subject: "Разбор «Her Lies»"; the product title when absent. */
  subjectLine?: string;
  accessKind: PurchaseSuccessEmailAccessKind;
  /** The buyer's «Мой доступ» link; no button without it. */
  myAccessUrl?: string | null;
  telegramAccessUrl?: string | null;
  telegramAccessLinks?: Array<{
    accessKey: "inspiration-hub" | "main-group";
    accessUrl: string;
    status: "active" | "expired" | "ready" | "scheduled" | "unavailable";
    /** For "scheduled": the period start, "" while it waits for a cohort to end. */
    accessStartsAt?: string;
  }>;
};

type EmailLocale = keyof typeof EMAIL_COPY;
type EmailCopy = (typeof EMAIL_COPY)[EmailLocale];
type TelegramAccessLink = NonNullable<
  BuildPurchaseSuccessEmailInput["telegramAccessLinks"]
>[number];
type ResolvedReceiptKind = NonNullable<BuildPurchaseSuccessEmailInput["receiptKind"]>;
type AccessContent = {
  cta: string;
  description: string;
  mentorFollowupNote: string;
  title: string;
};

const isTelegramAccessKind = (accessKind: PurchaseSuccessEmailAccessKind): boolean =>
  accessKind === "telegram-channel" ||
  accessKind === "telegram-channel-lifetime" ||
  accessKind === "telegram-chat" ||
  accessKind === "telegram-inspiration-hub" ||
  accessKind === "telegram-online-group" ||
  accessKind === "telegram-renewal";

const hasCompleteOnlineGroupAccess = (
  telegramAccessLinks: TelegramAccessLink[],
): boolean =>
  telegramAccessLinks.length > 0 &&
  telegramAccessLinks.every(
    // "scheduled" is settled too: the Hub invite comes on its start day.
    (access) =>
      access.status === "ready" ||
      access.status === "active" ||
      access.status === "scheduled",
  );

const formatAccessExpiry = (value: string, locale: EmailLocale): string => {
  const date = new Date(value);

  if (!Number.isFinite(date.getTime())) {
    return "";
  }

  return formatEmailDate(date, locale);
};

const resolveAccessContent = ({
  accessKind,
  copy,
  hasAccessButton,
  hasOnlineGroupAccess,
  scheduledStart,
  showMentorFollowupNote,
  telegramLink,
}: {
  accessKind: PurchaseSuccessEmailAccessKind;
  copy: EmailCopy;
  /** False when every invite is already used, so the email renders no button. */
  hasAccessButton: boolean;
  hasOnlineGroupAccess: boolean;
  /** The formatted start of a paid period not begun yet, "" if unknown. */
  scheduledStart: string | null;
  showMentorFollowupNote: boolean;
  telegramLink: string | null;
}): AccessContent => {
  if (accessKind === "telegram-inspiration-hub" && scheduledStart !== null) {
    return {
      cta: copy.access.telegramInspirationHub.cta,
      description: scheduledStart
        ? copy.access.telegramInspirationHub.scheduled.replace("{date}", scheduledStart)
        : copy.access.telegramInspirationHub.scheduledAfterCohort,
      mentorFollowupNote: "",
      title: copy.access.telegramInspirationHub.title,
    };
  }

  switch (accessKind) {
    case "telegram-channel-lifetime":
      return {
        cta: copy.access.telegramChannelLifetime.cta,
        description: telegramLink
          ? copy.access.telegramChannelLifetime.ready
          : copy.access.telegramChannelLifetime.pending,
        // A one-off drop has no mentor option to follow up on.
        mentorFollowupNote: "",
        title: copy.access.telegramChannelLifetime.title,
      };
    case "telegram-channel":
      return {
        cta: copy.access.telegramChannel.cta,
        description: telegramLink
          ? copy.access.telegramChannel.ready
          : copy.access.telegramChannel.pending,
        mentorFollowupNote: showMentorFollowupNote
          ? copy.access.telegramChannel.mentorNote
          : "",
        title: copy.access.telegramChannel.title,
      };
    case "telegram-chat":
      return {
        cta: copy.access.telegramChat.cta,
        description: telegramLink
          ? copy.access.telegramChat.ready
          : copy.access.telegramChat.pending,
        mentorFollowupNote: "",
        title: copy.access.telegramChat.title,
      };
    case "telegram-renewal":
      return {
        cta: copy.access.telegramRenewal.cta,
        description:
          telegramLink || hasOnlineGroupAccess
            ? hasAccessButton
              ? copy.access.telegramRenewal.ready
              : copy.access.telegramRenewal.active
            : copy.access.telegramRenewal.pending,
        mentorFollowupNote: "",
        title: copy.access.telegramRenewal.title,
      };
    case "telegram-inspiration-hub":
      return {
        cta: copy.access.telegramInspirationHub.cta,
        description:
          telegramLink || hasOnlineGroupAccess
            ? hasAccessButton
              ? copy.access.telegramInspirationHub.ready
              : copy.access.telegramInspirationHub.active
            : copy.access.telegramInspirationHub.pending,
        mentorFollowupNote: "",
        title: copy.access.telegramInspirationHub.title,
      };
    case "telegram-online-group":
      return {
        cta: copy.access.telegramOnlineGroup.cta,
        description:
          telegramLink || hasOnlineGroupAccess
            ? hasAccessButton
              ? copy.access.telegramOnlineGroup.ready
              : copy.access.telegramOnlineGroup.active
            : copy.access.telegramOnlineGroup.pending,
        mentorFollowupNote: "",
        title: copy.access.telegramOnlineGroup.title,
      };
    case "invitation-payment":
      return {
        cta: "",
        description: copy.access.invitationPayment.body,
        mentorFollowupNote: "",
        title: copy.access.invitationPayment.title,
      };
    case "manual-admin":
      return {
        cta: "",
        description: copy.access.manualAdmin.body,
        mentorFollowupNote: "",
        title: copy.access.manualAdmin.title,
      };
    case "private-lesson":
      return {
        cta: "",
        description: copy.access.privateLesson.body,
        mentorFollowupNote: "",
        title: copy.access.privateLesson.title,
      };
    case "support":
      return {
        cta: "",
        description: copy.access.support.body,
        mentorFollowupNote: "",
        title: copy.access.support.title,
      };
  }
};

const resolveReceiptKind = ({
  receiptKind,
  receiptLink,
}: Pick<
  BuildPurchaseSuccessEmailInput,
  "receiptKind" | "receiptLink"
>): ResolvedReceiptKind =>
  receiptKind ??
  (receiptLink && PDF_RECEIPT_LINK_PATTERN.test(receiptLink) ? "pdf" : "receipt");

const renderReceiptButton = ({
  copy,
  receiptLink,
  receiptButtonLabel,
  resolvedReceiptKind,
  safeReceiptLink,
}: {
  copy: EmailCopy;
  receiptLink: string | null;
  receiptButtonLabel: string;
  resolvedReceiptKind: ResolvedReceiptKind;
  safeReceiptLink: string;
}): string =>
  receiptLink
    ? `
      <a href="${safeReceiptLink}" style="display:inline-block;padding:10px 16px;border-radius:999px;background:#ffffff;color:#121212;text-decoration:none;font-weight:600;font-size:14px;line-height:20px;border:1px solid rgba(18,18,18,0.16);">
        ${receiptButtonLabel}
      </a>
      ${
        resolvedReceiptKind === "receipt"
          ? `<p style="margin:10px 0 0 0;color:#6f6f6f;font-size:13px;line-height:20px;">${copy.receiptLinkValidity}</p>`
          : ""
      }
    `
    : `
      <p style="margin:0;color:#5f5f5f;font-size:14px;line-height:22px;">
        ${copy.receiptPending}
      </p>
    `;

const renderAccessButton = ({
  accessContent,
  accessKind,
  safeTelegramLink,
  telegramLink,
}: {
  accessContent: AccessContent;
  accessKind: PurchaseSuccessEmailAccessKind;
  safeTelegramLink: string;
  telegramLink: string | null;
}): string =>
  isTelegramAccessKind(accessKind) && telegramLink
    ? `
        <a href="${safeTelegramLink}" style="display:inline-block;padding:13px 22px;border-radius:999px;background:#7c0002;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;line-height:20px;border:1px solid #7c0002;">
          ${accessContent.cta}
        </a>
      `
    : "";

const getTelegramAccessLabel = ({
  access,
  accessCta,
  copy,
}: {
  access: TelegramAccessLink;
  accessCta: string;
  copy: EmailCopy;
}): string =>
  access.accessKey === "inspiration-hub" ? copy.inspirationHubCta : accessCta;

/** A status line names the place ("Telegram group: …"), not the button verb. */
const getTelegramAccessStatusLabel = (
  access: TelegramAccessLink,
  copy: EmailCopy,
): string =>
  access.accessKey === "inspiration-hub"
    ? copy.inspirationHubName
    : copy.telegramGroupName;

/**
 * With no invite to open, the access text already says «ты уже в…»; a second
 * «доступ уже активен» line would repeat it. Next to an invite button it tells
 * which of the chats is already open.
 */
const mentionsActiveAccess = (telegramAccessLinks: TelegramAccessLink[]) =>
  telegramAccessLinks.some((access) => access.status === "ready" && access.accessUrl);

const renderOnlineGroupAccessButtons = ({
  accessCta,
  copy,
  telegramAccessLinks,
}: {
  accessCta: string;
  copy: EmailCopy;
  telegramAccessLinks: TelegramAccessLink[];
}): string =>
  telegramAccessLinks
    .map((access) => {
      const label = getTelegramAccessLabel({
        access,
        accessCta,
        copy,
      });

      if (access.status === "ready" && access.accessUrl) {
        return `
          <a href="${escapeHtml(access.accessUrl)}" style="display:inline-block;margin:0 8px 8px 0;padding:13px 22px;border-radius:999px;background:#7c0002;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;line-height:20px;border:1px solid #7c0002;">
            ${label}
          </a>
        `;
      }

      // The access text already says when the invite comes.
      if (access.status === "scheduled") {
        return "";
      }

      const statusLabel = getTelegramAccessStatusLabel(access, copy);

      if (access.status === "active") {
        return mentionsActiveAccess(telegramAccessLinks)
          ? `<p style="margin:8px 0;color:#5f5f5f;font-size:14px;line-height:22px;">${statusLabel}: ${copy.accessAlreadyActive}</p>`
          : "";
      }

      const statusText =
        access.status === "expired" ? copy.accessExpired : copy.accessNeedsSupport;

      return `<p style="margin:8px 0;color:#7c0002;font-size:14px;line-height:22px;">${statusLabel}: ${statusText}</p>`;
    })
    .join("");

const getInspirationAccessText = ({
  copy,
  formattedInspirationExpiry,
  hasInspirationHubAccess,
}: {
  copy: EmailCopy;
  formattedInspirationExpiry: string;
  hasInspirationHubAccess: boolean;
}): string => {
  if (formattedInspirationExpiry) {
    const sentence = copy.inspirationHubAccessUntil.replace(
      "{date}",
      formattedInspirationExpiry,
    );

    // A Russian date already ends with "г.", so no second full stop.
    return sentence.endsWith(".") ? sentence : `${sentence}.`;
  }

  return hasInspirationHubAccess ? copy.inspirationHubAccessDuration : "";
};

const renderInspirationAccessParagraph = (inspirationAccessText: string): string =>
  inspirationAccessText
    ? `
      <p style="margin:0 0 12px;color:#5f5f5f;font-size:14px;line-height:22px;">
        ${escapeHtml(inspirationAccessText)}
      </p>
    `
    : "";

const renderMentorFollowupParagraph = (mentorFollowupNote: string): string =>
  mentorFollowupNote
    ? `
      <p style="margin:10px 0 0 0;color:#5f5f5f;font-size:14px;line-height:22px;">
        ${mentorFollowupNote}
      </p>
    `
    : "";

const getLimitedAccessValidity = ({
  accessDurationDays,
  accessKind,
  copy,
}: {
  accessDurationDays: number;
  accessKind: PurchaseSuccessEmailAccessKind;
  copy: EmailCopy;
}): {
  paragraph: string;
  text: string;
} => {
  if (accessKind !== "manual-admin" || accessDurationDays <= 0) {
    return {
      paragraph: "",
      text: "",
    };
  }

  const text = copy.limitedAccessValidity.replace(
    "{days}",
    copy.formatDays(accessDurationDays),
  );

  return {
    paragraph: `
      <p style="margin:10px 0 0 0;color:#5f5f5f;font-size:14px;line-height:22px;">
        ${text}
      </p>
    `,
    text,
  };
};

/** The "Access" row of the summary; manual and support cases have nothing to state. */
const getAccessSummary = ({
  accessDurationDays,
  accessKind,
  copy,
  offerLabel,
}: {
  accessDurationDays: number;
  accessKind: PurchaseSuccessEmailAccessKind;
  copy: EmailCopy;
  offerLabel: string;
}): string => {
  switch (accessKind) {
    case "telegram-channel":
    case "telegram-chat":
      return accessDurationDays > 0 ? copy.accessSummary.days(accessDurationDays) : "";
    case "telegram-channel-lifetime":
      return copy.accessSummary.lifetime;
    case "telegram-online-group":
    case "telegram-renewal":
      return copy.accessSummary.onlineGroup;
    // The Hub is sold in weeks («8 недель», 16 on Black Friday), so the email says weeks.
    case "telegram-inspiration-hub":
      if (accessDurationDays <= 0) return "";
      return accessDurationDays % 7 === 0
        ? copy.formatWeeks(accessDurationDays / 7)
        : copy.formatDays(accessDurationDays);
    case "private-lesson":
      return [offerLabel, copy.accessSummary.privateLesson].filter(Boolean).join(", ");
    case "invitation-payment":
    case "manual-admin":
    case "support":
      return "";
  }
};

/**
 * The written confirmation of the contract and of the consent given at checkout. It
 * stays in the email itself: a link alone would not count, the page can change.
 */
const buildConfirmationBlock = (locale: EmailLocale): { html: string; text: string } => {
  const copy = EMAIL_COPY[locale].confirmation;
  const lines = [
    copy.consent,
    `${copy.seller}: ${SELLER_DETAILS}`,
    copy.complaints.replace("{email}", CONTACT_EMAIL),
  ];
  // The locale segment only sets the reader's language; the site redirects to /terms.
  const termsUrl = `${normalizedSiteUrl}/${locale}/terms`;

  return {
    html: `
        <div style="margin:0 0 22px 0;">
          <p style="margin:0 0 8px 0;font-size:15px;line-height:22px;color:#121212;font-weight:700;">${copy.title}</p>
          ${lines
            .map(
              (line) =>
                `<p style="margin:0 0 8px 0;color:#5f5f5f;font-size:13px;line-height:20px;">${escapeHtml(line)}</p>`,
            )
            .join("")}
          <a href="${escapeHtml(termsUrl)}" style="color:#121212;text-decoration:underline;font-size:13px;line-height:20px;font-weight:600;">${copy.terms}</a>
        </div>
    `,
    text: [copy.title, ...lines, `${copy.terms}: ${termsUrl}`].join("\n"),
  };
};

const renderPurchaseSuccessEmailHtml = ({
  accessButton,
  accessContent,
  confirmationBlock,
  copy,
  inspirationAccessParagraph,
  intro,
  limitedAccessValidityParagraph,
  mentorFollowupParagraph,
  myAccessBlock,
  onlineGroupAccessButtons,
  receiptButton,
  safeAccessSummary,
  safeAmountLabel,
  safeOfferLabel,
  showOfferLabel,
  safeProductTitle,
  safeSiteHomeUrl,
  safeSupportTelegramUrl,
}: {
  accessButton: string;
  myAccessBlock: string;
  safeAccessSummary: string;
  accessContent: AccessContent;
  confirmationBlock: string;
  copy: EmailCopy;
  inspirationAccessParagraph: string;
  intro: string;
  limitedAccessValidityParagraph: string;
  mentorFollowupParagraph: string;
  onlineGroupAccessButtons: string;
  receiptButton: string;
  safeAmountLabel: string;
  safeOfferLabel: string;
  showOfferLabel: boolean;
  safeProductTitle: string;
  safeSiteHomeUrl: string;
  safeSupportTelegramUrl: string;
}): string => `
    <div style="margin:0;padding:32px 12px;background:#f3f2ef;font-family:Arial,'Helvetica Neue',Helvetica,sans-serif;color:#121212;">
      <div style="max-width:620px;margin:0 auto;background:#ffffff;border:1px solid rgba(18,18,18,0.08);border-radius:28px;padding:32px;">
        <p style="margin:0 0 10px 0;font-size:12px;line-height:18px;letter-spacing:0.1em;text-transform:uppercase;color:#7a7064;font-weight:700;">Frame Up Strip by Anna Strok</p>
        <h1 style="margin:0 0 12px 0;font-size:28px;line-height:34px;font-weight:700;color:#121212;">
          ${copy.heading}
        </h1>
        <p style="margin:0 0 26px 0;font-size:15px;line-height:24px;color:#444444;">
          ${intro}
        </p>

        <div style="background:#faf9f7;border:1px solid rgba(18,18,18,0.08);border-radius:18px;padding:18px;margin-bottom:22px;">
          <p style="margin:0 0 12px 0;font-size:13px;line-height:20px;color:#6f6f6f;font-weight:700;">${copy.summaryTitle}</p>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
            <tr>
              <td style="padding:0 14px 8px 0;color:#6f6f6f;font-size:14px;line-height:22px;width:92px;vertical-align:top;">${copy.productLabel}</td>
              <td style="padding:0 0 8px 0;color:#121212;font-size:14px;line-height:22px;font-weight:700;vertical-align:top;">${safeProductTitle}</td>
            </tr>
            ${
              showOfferLabel && safeOfferLabel
                ? `<tr>
              <td style="padding:0 14px 8px 0;color:#6f6f6f;font-size:14px;line-height:22px;width:92px;vertical-align:top;">${copy.offerLabel}</td>
              <td style="padding:0 0 8px 0;color:#121212;font-size:14px;line-height:22px;font-weight:700;vertical-align:top;">${safeOfferLabel}</td>
            </tr>`
                : ""
            }
            <tr>
              <td style="padding:0 14px ${safeAccessSummary ? "8px" : "0"} 0;color:#6f6f6f;font-size:14px;line-height:22px;width:92px;vertical-align:top;">${copy.amountLabel}</td>
              <td style="padding:0 0 ${safeAccessSummary ? "8px" : "0"} 0;color:#121212;font-size:14px;line-height:22px;font-weight:700;vertical-align:top;">${safeAmountLabel}</td>
            </tr>
            ${
              safeAccessSummary
                ? `<tr>
              <td style="padding:0 14px 0 0;color:#6f6f6f;font-size:14px;line-height:22px;width:92px;vertical-align:top;">${copy.accessLabel}</td>
              <td style="padding:0;color:#121212;font-size:14px;line-height:22px;font-weight:700;vertical-align:top;">${safeAccessSummary}</td>
            </tr>`
                : ""
            }
          </table>
        </div>

        <div style="border-top:1px solid rgba(18,18,18,0.08);padding-top:22px;margin:0 0 22px 0;">
          <p style="margin:0 0 10px 0;font-size:16px;line-height:24px;color:#121212;font-weight:700;">${accessContent.title}</p>
          <p style="margin:0 0 12px 0;color:#5f5f5f;font-size:14px;line-height:22px;">
            ${accessContent.description}
          </p>
          ${inspirationAccessParagraph}
          ${onlineGroupAccessButtons || accessButton}
          ${limitedAccessValidityParagraph}
          ${mentorFollowupParagraph}
          ${myAccessBlock}
        </div>

        <div style="background:#f7f7f5;border-radius:16px;padding:16px 18px;margin:0 0 22px 0;">
          <p style="margin:0 0 8px 0;font-size:15px;line-height:22px;color:#121212;font-weight:700;">${copy.receiptTitle}</p>
          <p style="margin:0 0 12px 0;color:#5f5f5f;font-size:14px;line-height:22px;">
            ${copy.invoiceAttached}
          </p>
          ${receiptButton}
        </div>

        ${confirmationBlock}

        <a href="${safeSiteHomeUrl}" style="display:inline-block;color:#121212;text-decoration:underline;font-size:13px;line-height:20px;font-weight:600;">
          ${copy.backToSite}
        </a>

        <p style="margin:24px 0 0 0;padding-top:18px;border-top:1px solid rgba(18,18,18,0.08);font-size:12px;line-height:18px;color:#8a8a8a;">
          ${copy.autoReplyNote}: <a href="${safeSupportTelegramUrl}" style="color:#8a8a8a;text-decoration:underline;">${safeSupportTelegramUrl}</a>.
        </p>
      </div>
    </div>
  `;

const renderTelegramAccessTextLines = ({
  accessCta,
  copy,
  telegramAccessLinks,
}: {
  accessCta: string;
  copy: EmailCopy;
  telegramAccessLinks: TelegramAccessLink[];
}): string[] =>
  telegramAccessLinks.map((access) => {
    const label = getTelegramAccessLabel({
      access,
      accessCta,
      copy,
    });

    if (access.status === "ready" && access.accessUrl) {
      return `${label}: ${access.accessUrl}`;
    }

    if (access.status === "scheduled") {
      return "";
    }

    const statusLabel = getTelegramAccessStatusLabel(access, copy);

    if (access.status === "active") {
      return mentionsActiveAccess(telegramAccessLinks)
        ? `${statusLabel}: ${copy.accessAlreadyActive}`
        : "";
    }

    return `${statusLabel}: ${
      access.status === "expired" ? copy.accessExpired : copy.accessNeedsSupport
    }`;
  });

const renderPurchaseSuccessEmailText = ({
  accessContent,
  accessSummary,
  accessKind,
  amountLabel,
  copy,
  inspirationAccessText,
  limitedAccessValidityText,
  offerLabel,
  showOfferLabel,
  productTitle,
  receiptButtonLabel,
  receiptLink,
  resolvedReceiptKind,
  telegramAccessLinks,
  telegramLink,
}: {
  accessContent: AccessContent;
  accessKind: PurchaseSuccessEmailAccessKind;
  accessSummary: string;
  amountLabel: string;
  copy: EmailCopy;
  inspirationAccessText: string;
  limitedAccessValidityText: string;
  offerLabel: string;
  showOfferLabel: boolean;
  productTitle: string;
  receiptButtonLabel: string;
  receiptLink: string | null;
  resolvedReceiptKind: ResolvedReceiptKind;
  telegramAccessLinks: TelegramAccessLink[];
  telegramLink: string | null;
}): string => {
  const textParts = [
    copy.paymentSucceededText,
    `${copy.productLabel}: ${productTitle}`,
    showOfferLabel && offerLabel ? `${copy.offerLabel}: ${offerLabel}` : "",
    `${copy.amountLabel}: ${amountLabel}`,
    accessSummary ? `${copy.accessLabel}: ${accessSummary}` : "",
    accessContent.title,
    accessContent.description,
    telegramLink && isTelegramAccessKind(accessKind)
      ? `${accessContent.cta}: ${telegramLink}`
      : "",
    ...renderTelegramAccessTextLines({
      accessCta: accessContent.cta,
      copy,
      telegramAccessLinks,
    }),
    inspirationAccessText,
    limitedAccessValidityText,
    accessContent.mentorFollowupNote,
    copy.invoiceAttached,
    receiptLink
      ? `${receiptButtonLabel}: ${receiptLink}${
          resolvedReceiptKind === "receipt" ? `\n${copy.receiptLinkValidity}` : ""
        }`
      : copy.receiptPending,
    `${copy.siteLabel}: ${SITE_HOME_URL}`,
  ];

  return textParts.filter(Boolean).join("\n");
};

export const buildPurchaseSuccessEmail = ({
  accessDurationDays = 0,
  accessKind,
  amountMinor,
  checkoutCurrency,
  checkoutLocale,
  inspirationAccessExpiresAt,
  offerLabel,
  productTitle,
  myAccessUrl,
  receiptKind,
  receiptLink,
  showMentorFollowupNote = false,
  showOfferLabel = true,
  showWithdrawalConfirmation = false,
  subjectLine,
  telegramAccessUrl,
  telegramAccessLinks = [],
}: BuildPurchaseSuccessEmailInput) => {
  const locale = getResolvedCheckoutLocale(checkoutLocale);
  const myAccessBlock = buildMyAccessEmailBlock({ locale, url: myAccessUrl });
  const scheduledPlusHub = telegramAccessLinks.some(
    (access) => access.accessKey === "main-group",
  )
    ? telegramAccessLinks.find(
        (access) =>
          access.accessKey === "inspiration-hub" &&
          access.status === "scheduled" &&
          access.accessStartsAt,
      )
    : undefined;
  const plusHubScheduledLine = scheduledPlusHub?.accessStartsAt
    ? PLUS_HUB_SCHEDULED_COPY[locale].replace(
        "{date}",
        formatEmailDate(new Date(scheduledPlusHub.accessStartsAt), locale),
      )
    : "";
  const copy = EMAIL_COPY[locale];
  const confirmationBlock = showWithdrawalConfirmation
    ? buildConfirmationBlock(locale)
    : { html: "", text: "" };
  const telegramLink = telegramAccessUrl ?? null;
  const hasOnlineGroupAccess = hasCompleteOnlineGroupAccess(telegramAccessLinks);
  const amountLabel = formatCheckoutAmount({
    amountMinor,
    currency: checkoutCurrency,
    locale,
  });
  const safeProductTitle = escapeHtml(productTitle);
  const safeOfferLabel = escapeHtml(offerLabel);
  const safeAmountLabel = escapeHtml(amountLabel);
  const safeReceiptLink = receiptLink ? escapeHtml(receiptLink) : "";
  const safeSupportTelegramUrl = escapeHtml(SUPPORT_TELEGRAM_URL);
  const safeTelegramLink = telegramLink ? escapeHtml(telegramLink) : "";
  const safeSiteHomeUrl = escapeHtml(SITE_HOME_URL);
  const formattedInspirationExpiry = inspirationAccessExpiresAt
    ? formatAccessExpiry(inspirationAccessExpiresAt, locale)
    : "";
  const intro = copy.intro;
  const resolvedAccessDurationDays =
    accessDurationDays > 0
      ? accessDurationDays
      : accessKind === "telegram-channel"
        ? 60
        : accessKind === "telegram-chat"
          ? 120
          : 0;
  // The per-link list replaces the single button whenever it is present.
  const hasAccessButton =
    telegramAccessLinks.length > 0
      ? telegramAccessLinks.some(
          (access) => access.status === "ready" && access.accessUrl,
        )
      : Boolean(telegramLink);
  const scheduledAccess = telegramAccessLinks.find(
    (access) => access.status === "scheduled",
  );
  const resolvedAccessContent = resolveAccessContent({
    accessKind,
    copy,
    hasAccessButton,
    hasOnlineGroupAccess,
    scheduledStart: scheduledAccess
      ? scheduledAccess.accessStartsAt
        ? formatAccessExpiry(scheduledAccess.accessStartsAt, locale)
        : ""
      : null,
    showMentorFollowupNote,
    telegramLink,
  });
  const accessContent = {
    ...resolvedAccessContent,
    description: resolvedAccessContent.description
      .replace("{days}", copy.formatDays(resolvedAccessDurationDays))
      // The Hub texts name its length: 8 weeks, or 16 for a Black Friday purchase.
      .replace("{weeks}", copy.formatWeeks(Math.round(resolvedAccessDurationDays / 7))),
  };
  const resolvedReceiptKind = resolveReceiptKind({
    receiptKind,
    receiptLink,
  });
  const receiptButtonLabel =
    resolvedReceiptKind === "pdf" ? copy.receiptPdfCta : copy.receiptLinkCta;
  const subject = `${copy.subjectPrefix}: ${subjectLine || productTitle}`;
  const accessSummary = getAccessSummary({
    accessDurationDays: resolvedAccessDurationDays,
    accessKind,
    copy,
    offerLabel,
  });
  const receiptButton = renderReceiptButton({
    copy,
    receiptButtonLabel,
    receiptLink,
    resolvedReceiptKind,
    safeReceiptLink,
  });
  const accessButton = renderAccessButton({
    accessContent,
    accessKind,
    safeTelegramLink,
    telegramLink,
  });
  const onlineGroupAccessButtons = renderOnlineGroupAccessButtons({
    accessCta: accessContent.cta,
    copy,
    telegramAccessLinks,
  });
  // "For the time of the cohort" describes the Hub inside Plus, not a paid Hub period.
  const hasInspirationHubAccess =
    accessKind !== "telegram-inspiration-hub" &&
    telegramAccessLinks.some((access) => access.accessKey === "inspiration-hub");
  const inspirationAccessText = getInspirationAccessText({
    copy,
    formattedInspirationExpiry,
    hasInspirationHubAccess,
  });
  const inspirationAccessParagraph =
    renderInspirationAccessParagraph(inspirationAccessText);
  const mentorFollowupParagraph = renderMentorFollowupParagraph(
    accessContent.mentorFollowupNote,
  );
  const limitedAccessValidity = getLimitedAccessValidity({
    accessDurationDays,
    accessKind,
    copy,
  });
  const html = renderPurchaseSuccessEmailHtml({
    accessButton,
    accessContent,
    confirmationBlock: confirmationBlock.html,
    copy,
    inspirationAccessParagraph,
    intro,
    limitedAccessValidityParagraph: limitedAccessValidity.paragraph,
    mentorFollowupParagraph,
    myAccessBlock: `${
      plusHubScheduledLine
        ? `<p style="margin:12px 0 0 0;color:#5f5f5f;font-size:14px;line-height:22px;">${escapeHtml(plusHubScheduledLine)}</p>`
        : ""
    }${myAccessBlock.html}`,
    onlineGroupAccessButtons,
    receiptButton,
    safeAccessSummary: escapeHtml(accessSummary),
    safeAmountLabel,
    safeOfferLabel,
    showOfferLabel,
    safeProductTitle,
    safeSiteHomeUrl,
    safeSupportTelegramUrl,
  });
  const text = renderPurchaseSuccessEmailText({
    accessContent,
    accessKind,
    accessSummary,
    amountLabel,
    copy,
    inspirationAccessText,
    limitedAccessValidityText: limitedAccessValidity.text,
    offerLabel,
    showOfferLabel,
    productTitle,
    receiptButtonLabel,
    receiptLink,
    resolvedReceiptKind,
    telegramAccessLinks,
    telegramLink,
  });

  return {
    html,
    subject,
    text: [text, plusHubScheduledLine, myAccessBlock.text, confirmationBlock.text]
      .filter(Boolean)
      .join("\n"),
  };
};

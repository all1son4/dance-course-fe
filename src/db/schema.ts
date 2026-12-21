import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const createdAt = () =>
  timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();

export const products = pgTable(
  "products",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: text("code").notNull(),
    externalProductId: text("external_product_id").notNull(),
    slug: text("slug").notNull(),
    type: text("type").notNull().$type<"course" | "choreo">(),
    title: text("title").notNull(),
    titleKey: text("title_key"),
    description: jsonb("description").notNull().$type<string[]>(),
    descriptionKeys: jsonb("description_keys").notNull().$type<string[]>(),
    accessNote: text("access_note"),
    accessNoteKey: text("access_note_key"),
    defaultOfferExternalId: text("default_offer_external_id"),
    isActive: boolean("is_active").notNull().default(true),
    // `isActive` says the product exists in the catalogue at all; `salesEnabled`
    // says money may be taken for it. Closing sales keeps the product - and its
    // prices - readable so the storefront can render "closed" instead of an error.
    salesEnabled: boolean("sales_enabled").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    check("products_type_check", sql`${table.type} IN ('course', 'choreo')`),
    uniqueIndex("products_code_idx").on(table.code),
    uniqueIndex("products_external_product_id_idx").on(table.externalProductId),
    uniqueIndex("products_slug_idx").on(table.slug),
  ],
);

export const productOffers = pgTable(
  "product_offers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    externalOfferId: text("external_offer_id").notNull(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    code: text("code")
      .notNull()
      .$type<
        | "standard"
        | "library-access"
        | "without-mentor"
        | "with-mentor"
        | "renewal-discount"
        | "renewal-library-access"
        | "hub-access"
        | "hub-renewal"
      >(),
    label: text("label").notNull(),
    labelKey: text("label_key"),
    deliveryChannel: text("delivery_channel"),
    accessWorkflow: text("access_workflow"),
    telegramAccessDurationDays: integer("telegram_access_duration_days"),
    isActive: boolean("is_active").notNull().default(true),
    salesEnabled: boolean("sales_enabled").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    check(
      "product_offers_code_check",
      sql`${table.code} IN (
        'standard',
        'library-access',
        'without-mentor',
        'with-mentor',
        'renewal-discount',
        'renewal-library-access',
        'hub-access',
        'hub-renewal'
      )`,
    ),
    check(
      "product_offers_ranges_check",
      sql`${table.sortOrder} >= 0
        AND (${table.telegramAccessDurationDays} IS NULL
          OR ${table.telegramAccessDurationDays} >= 0)`,
    ),
    uniqueIndex("product_offers_external_offer_id_idx").on(table.externalOfferId),
    uniqueIndex("product_offers_id_product_id_idx").on(table.id, table.productId),
    index("product_offers_product_id_idx").on(table.productId),
    index("product_offers_product_code_idx").on(table.productId, table.code),
  ],
);

export const telegramChats = pgTable(
  "telegram_chats",
  {
    chatId: text("chat_id").primaryKey(),
    title: text("title").notNull(),
    type: text("type").notNull(),
    registeredByTelegramUserId: text("registered_by_telegram_user_id"),
    registeredByTelegramUsername: text("registered_by_telegram_username"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index("telegram_chats_is_active_idx").on(table.isActive),
    index("telegram_chats_title_idx").on(table.title),
  ],
);

export const inspirationHubSettings = pgTable(
  "inspiration_hub_settings",
  {
    id: integer("id").primaryKey().default(1),
    telegramChatId: text("telegram_chat_id").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    check("inspiration_hub_settings_singleton_check", sql`${table.id} = 1`),
    foreignKey({
      columns: [table.telegramChatId],
      foreignColumns: [telegramChats.chatId],
      name: "inspiration_hub_settings_chat_fk",
    }).onDelete("restrict"),
  ],
);

export const renewalCampaigns = pgTable(
  "renewal_campaigns",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    slug: text("slug").notNull(),
    sourceChatId: text("source_chat_id")
      .notNull()
      .references(() => telegramChats.chatId, { onDelete: "restrict" }),
    targetChatId: text("target_chat_id")
      .notNull()
      .references(() => telegramChats.chatId, { onDelete: "restrict" }),
    productId: uuid("product_id").references(() => products.id, {
      onDelete: "set null",
    }),
    offerId: uuid("offer_id").references(() => productOffers.id, {
      onDelete: "set null",
    }),
    productExternalId: text("product_external_id").notNull(),
    offerExternalId: text("offer_external_id").notNull(),
    title: text("title").notNull(),
    status: text("status").notNull().default("active").$type<"active" | "archived">(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    check(
      "renewal_campaigns_status_check",
      sql`${table.status} IN ('active', 'archived')`,
    ),
    foreignKey({
      columns: [table.offerId, table.productId],
      foreignColumns: [productOffers.id, productOffers.productId],
      name: "renewal_campaigns_offer_product_fk",
    }),
    uniqueIndex("renewal_campaigns_slug_idx").on(table.slug),
    uniqueIndex("renewal_campaigns_active_target_offer_idx")
      .on(table.targetChatId, table.offerExternalId)
      .where(sql`${table.status} = 'active'`),
    index("renewal_campaigns_status_idx").on(table.status),
    index("renewal_campaigns_source_chat_idx").on(table.sourceChatId),
    index("renewal_campaigns_target_chat_idx").on(table.targetChatId),
  ],
);

export const renewalCampaignSourceChats = pgTable(
  "renewal_campaign_source_chats",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => renewalCampaigns.id, { onDelete: "cascade" }),
    chatId: text("chat_id")
      .notNull()
      .references(() => telegramChats.chatId, { onDelete: "restrict" }),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("renewal_campaign_source_chats_campaign_chat_idx").on(
      table.campaignId,
      table.chatId,
    ),
    index("renewal_campaign_source_chats_chat_idx").on(table.chatId),
  ],
);

export const onlineGroupCohorts = pgTable(
  "online_group_cohorts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    title: text("title").notNull(),
    mainChatId: text("main_chat_id").notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    previousCohortId: uuid("previous_cohort_id"),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    accessEndsAt: timestamp("access_ends_at", { withTimezone: true }),
    lessonsClearedAt: timestamp("lessons_cleared_at", { withTimezone: true }),
    salesEnabled: boolean("sales_enabled").notNull().default(false),
    /**
     * A buyer who joins this cohort's main chat is removed from the previous cohort's
     * chat. Off until the owner turns it on.
     */
    removesPreviousChatMembers: boolean("removes_previous_chat_members")
      .notNull()
      .default(false),
    /**
     * How long the cohort runs, set in the admin. Shown on the group page and in «Мой
     * доступ»; the closure window warns when closing before it is over.
     */
    durationWeeks: integer("duration_weeks").notNull().default(6),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    foreignKey({
      columns: [table.mainChatId],
      foreignColumns: [telegramChats.chatId],
      name: "online_group_cohorts_main_chat_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [table.previousCohortId],
      foreignColumns: [table.id],
      name: "online_group_cohorts_previous_fk",
    }).onDelete("restrict"),
    check("online_group_cohorts_title_check", sql`BTRIM(${table.title}) <> ''`),
    check(
      "online_group_cohorts_duration_weeks_check",
      sql`${table.durationWeeks} BETWEEN 1 AND 26`,
    ),
    check(
      "online_group_cohorts_previous_not_self_check",
      sql`${table.previousCohortId} IS NULL OR ${table.previousCohortId} <> ${table.id}`,
    ),
    check(
      "online_group_cohorts_closure_pair_check",
      sql`(${table.closedAt} IS NULL) = (${table.accessEndsAt} IS NULL)`,
    ),
    check(
      "online_group_cohorts_closure_time_check",
      sql`${table.closedAt} IS NULL OR (
        ${table.closedAt} >= ${table.startsAt}
        AND ${table.accessEndsAt} > ${table.closedAt}
      )`,
    ),
    check(
      "online_group_cohorts_lessons_cleared_check",
      sql`${table.closedAt} IS NULL OR (
        ${table.lessonsClearedAt} IS NOT NULL
        AND ${table.lessonsClearedAt} <= ${table.closedAt}
      )`,
    ),
    check(
      "online_group_cohorts_sales_open_check",
      sql`${table.closedAt} IS NULL OR ${table.salesEnabled} = false`,
    ),
    uniqueIndex("online_group_cohorts_main_chat_idx").on(table.mainChatId),
    uniqueIndex("online_group_cohorts_previous_cohort_idx")
      .on(table.previousCohortId)
      .where(sql`${table.previousCohortId} IS NOT NULL`),
  ],
);

export const onlineGroupCampaigns = pgTable(
  "online_group_campaigns",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    title: text("title").notNull(),
    regularChatId: text("regular_chat_id")
      .notNull()
      .references(() => telegramChats.chatId, { onDelete: "restrict" }),
    libraryChatId: text("library_chat_id")
      .notNull()
      .references(() => telegramChats.chatId, { onDelete: "restrict" }),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    status: text("status").notNull().default("active").$type<"active" | "archived">(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    check(
      "online_group_campaigns_status_check",
      sql`${table.status} IN ('active', 'archived')`,
    ),
    uniqueIndex("online_group_campaigns_single_active_idx")
      .on(table.status)
      .where(sql`${table.status} = 'active'`),
    index("online_group_campaigns_created_at_idx").on(table.createdAt),
  ],
);

export const telegramRenewalVerifications = pgTable(
  "telegram_renewal_verifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => renewalCampaigns.id, { onDelete: "cascade" }),
    checkoutSessionId: text("checkout_session_id").notNull(),
    telegramUserId: text("telegram_user_id").notNull(),
    telegramUsername: text("telegram_username"),
    telegramName: text("telegram_name"),
    sourceChatId: text("source_chat_id").notNull(),
    targetChatId: text("target_chat_id").notNull(),
    status: text("status").notNull().$type<"verified" | "not_member" | "failed">(),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    lastError: text("last_error"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    check(
      "telegram_renewal_verifications_status_check",
      sql`${table.status} IN ('verified', 'not_member', 'failed')`,
    ),
    uniqueIndex("telegram_renewal_verifications_checkout_campaign_idx").on(
      table.checkoutSessionId,
      table.campaignId,
    ),
    index("telegram_renewal_verifications_user_idx").on(table.telegramUserId),
    index("telegram_renewal_verifications_expires_idx").on(table.expiresAt),
  ],
);

// One Telegram check per checkout session for the discounted Hub price. Unlike
// `telegram_renewal_verifications` it needs no renewal campaign or chat pair: the
// basis is either the buyer's own active Hub period or the chat of a cohort.
export const hubDiscountVerifications = pgTable(
  "hub_discount_verifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    checkoutSessionId: text("checkout_session_id").notNull(),
    telegramUserId: text("telegram_user_id").notNull(),
    telegramUsername: text("telegram_username"),
    basis: text("basis").$type<"cohort_chat" | "active_hub">(),
    cohortId: uuid("cohort_id"),
    status: text("status").notNull().$type<"verified" | "not_member" | "failed">(),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    lastError: text("last_error"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    check(
      "hub_discount_verifications_status_check",
      sql`${table.status} IN ('verified', 'not_member', 'failed')`,
    ),
    check(
      "hub_discount_verifications_basis_check",
      sql`${table.basis} IS NULL OR ${table.basis} IN ('cohort_chat', 'active_hub')`,
    ),
    // Only a passed check has a basis and a time; a cohort accompanies exactly
    // the cohort-chat basis.
    check(
      "hub_discount_verifications_verified_check",
      sql`CASE
        WHEN ${table.status} = 'verified'
          THEN ${table.basis} IS NOT NULL AND ${table.verifiedAt} IS NOT NULL
        ELSE ${table.basis} IS NULL
      END`,
    ),
    check(
      "hub_discount_verifications_cohort_check",
      sql`(${table.basis} IS NOT DISTINCT FROM 'cohort_chat') = (${table.cohortId} IS NOT NULL)`,
    ),
    check(
      "hub_discount_verifications_ids_check",
      sql`BTRIM(${table.checkoutSessionId}) <> ''
        AND BTRIM(${table.telegramUserId}) <> ''`,
    ),
    foreignKey({
      columns: [table.cohortId],
      foreignColumns: [onlineGroupCohorts.id],
      name: "hub_discount_verifications_cohort_fk",
    }).onDelete("restrict"),
    uniqueIndex("hub_discount_verifications_checkout_idx").on(table.checkoutSessionId),
  ],
);

export const offerPrices = pgTable(
  "offer_prices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    offerId: uuid("offer_id")
      .notNull()
      .references(() => productOffers.id, { onDelete: "cascade" }),
    currency: text("currency").notNull().$type<"pln" | "eur">(),
    amountMinor: integer("amount_minor").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    check("offer_prices_currency_check", sql`${table.currency} IN ('pln', 'eur')`),
    check("offer_prices_amount_minor_check", sql`${table.amountMinor} > 0`),
    uniqueIndex("offer_prices_offer_currency_idx").on(table.offerId, table.currency),
    index("offer_prices_currency_idx").on(table.currency),
  ],
);

export const customers = pgTable(
  "customers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email"),
    normalizedEmail: text("normalized_email"),
    fullName: text("full_name"),
    telegramUsername: text("telegram_username"),
    instagramUsername: text("instagram_username"),
    country: text("country"),
    addressLine: text("address_line"),
    city: text("city"),
    postalCode: text("postal_code"),
    stripeCustomerId: text("stripe_customer_id"),
    /** The Telegram account of someone known without an email (an old invitation). */
    telegramUserId: text("telegram_user_id"),
    /** The admin's own note about the person; never health or other special data. */
    note: text("note"),
    /** Added by hand: their 24 months count from that day. */
    addedByHand: boolean("added_by_hand").notNull().default(false),
    /**
     * Joined to another record of the same person: the person is the main record and
     * every record pointing at it. Each keeps its own data, so clearing these two fields
     * undoes the merge exactly.
     */
    mergedIntoId: uuid("merged_into_id"),
    mergedAt: timestamp("merged_at", { withTimezone: true }),
    /** «Оставить ещё на год»: kept at least until then, for the reason the admin gave. */
    keptUntil: timestamp("kept_until", { withTimezone: true }),
    keptReason: text("kept_reason"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    // One record per address; people with two addresses are joined by a merge.
    uniqueIndex("customers_normalized_email_idx").on(table.normalizedEmail),
    uniqueIndex("customers_stripe_customer_id_idx").on(table.stripeCustomerId),
    index("customers_telegram_user_id_idx").on(table.telegramUserId),
    index("customers_merged_into_idx").on(table.mergedIntoId),
    foreignKey({
      columns: [table.mergedIntoId],
      foreignColumns: [table.id],
      name: "customers_merged_into_fk",
    }),
    check(
      "customers_merge_check",
      sql`(${table.mergedIntoId} IS NULL) = (${table.mergedAt} IS NULL)
        AND (${table.mergedIntoId} IS NULL OR ${table.mergedIntoId} <> ${table.id})`,
    ),
    check(
      "customers_kept_check",
      sql`(${table.keptUntil} IS NULL) = (${table.keptReason} IS NULL)
        AND (${table.keptReason} IS NULL OR (BTRIM(${table.keptReason}) <> '' AND LENGTH(${table.keptReason}) <= 200))`,
    ),
    check(
      "customers_note_check",
      sql`${table.note} IS NULL OR LENGTH(${table.note}) <= 4000`,
    ),
  ],
);

export const purchases = pgTable(
  "purchases",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    paymentIntentId: text("payment_intent_id").notNull(),
    checkoutSessionId: text("checkout_session_id"),
    customerId: uuid("customer_id").references(() => customers.id, {
      onDelete: "set null",
    }),
    customerEmailSnapshot: text("customer_email_snapshot"),
    customerFullNameSnapshot: text("customer_full_name_snapshot"),
    customerTelegramUsernameSnapshot: text("customer_telegram_username_snapshot"),
    customerInstagramUsernameSnapshot: text("customer_instagram_username_snapshot"),
    inspirationChatIdSnapshot: text("inspiration_chat_id_snapshot"),
    inspirationAccessExpiresAtSnapshot: timestamp(
      "inspiration_access_expires_at_snapshot",
      { withTimezone: true },
    ),
    customerCountrySnapshot: text("customer_country_snapshot"),
    customerAddressLineSnapshot: text("customer_address_line_snapshot"),
    customerCitySnapshot: text("customer_city_snapshot"),
    customerPostalCodeSnapshot: text("customer_postal_code_snapshot"),
    productId: uuid("product_id").references(() => products.id, {
      onDelete: "set null",
    }),
    offerId: uuid("offer_id").references(() => productOffers.id, {
      onDelete: "set null",
    }),
    productExternalId: text("product_external_id"),
    offerExternalId: text("offer_external_id"),
    productTitleSnapshot: text("product_title_snapshot"),
    offerLabelSnapshot: text("offer_label_snapshot"),
    purchaseItemSnapshot: text("purchase_item_snapshot"),
    amountMinor: integer("amount_minor").notNull(),
    currency: text("currency").notNull(),
    settlementAmountMinor: integer("settlement_amount_minor"),
    settlementCurrency: text("settlement_currency"),
    stripeFeeAmountMinor: integer("stripe_fee_amount_minor"),
    stripeNetAmountMinor: integer("stripe_net_amount_minor"),
    stripeBalanceTransactionId: text("stripe_balance_transaction_id"),
    stripeExchangeRate: text("stripe_exchange_rate"),
    checkoutCurrency: text("checkout_currency"),
    checkoutLocale: text("checkout_locale").$type<"ru" | "en" | "pl">(),
    lessonLanguage: text("lesson_language").$type<"ru" | "en">(),
    stripeStatus: text("stripe_status").notNull(),
    outcome: text("outcome")
      .notNull()
      .$type<"succeeded" | "processing" | "requires_action" | "failed" | "canceled">(),
    latestEventId: text("latest_event_id"),
    latestEventType: text("latest_event_type"),
    lastPaymentErrorCode: text("last_payment_error_code"),
    lastPaymentErrorMessage: text("last_payment_error_message"),
    source: text("source").notNull().default("stripe"),
    livemode: boolean("livemode").notNull().default(false),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    onlineGroupCohortId: uuid("online_group_cohort_id"),
    telegramUserId: text("telegram_user_id"),
    // Preserve the historical invite-list date independently of retired export rows.
    // Null keeps DB-native purchases on their immutable firstSeenAt fallback.
    inviteHistoryCreatedAt: timestamp("invite_history_created_at", {
      withTimezone: true,
    }),
    // Kept in the model so future migrations preserve the additive 0020 column.
    terminalRecordedAt: timestamp("terminal_recorded_at", { withTimezone: true }),
    // An admin invitation (source `admin_offer_link`): the operator's note and how
    // the person comes in. `join` sends the chat links at once; `renewal` sends a
    // page that confirms the Telegram account first. Null on every other purchase.
    adminNote: text("admin_note"),
    invitationKind: text("invitation_kind").$type<"join" | "renewal">(),
    /**
     * How an admin invitation is paid for: a gift, money still awaited, or paid past the
     * site. Null on invitations from before the mark and on every other purchase. For
     * the admin's own count only, never for the reports.
     */
    invitationPayment: text("invitation_payment").$type<
      "gift" | "awaiting" | "paid_offsite" | "paid_site"
    >(),
    /**
     * The PaymentIntent of an invitation's open checkout by its pay link, one at a
     * time: a second tab reuses it, so Stripe lets the invitation be paid once.
     */
    invitationPaymentIntentId: text("invitation_payment_intent_id"),
    /**
     * A Stripe sale that pays for an invitation (its pay link): a sale in every report,
     * never a participation — no cohort, no access of its own.
     */
    settlesInvitationId: uuid("settles_invitation_id"),
    /** «Убрать из журнала»: hidden from the admin journals; the purchase itself stays. */
    adminArchivedAt: timestamp("admin_archived_at", { withTimezone: true }),
    succeededAt: timestamp("succeeded_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    check("purchases_amount_minor_check", sql`${table.amountMinor} >= 0`),
    check(
      "purchases_currency_check",
      sql`${table.currency} IN ('pln', 'eur')
        AND (${table.checkoutCurrency} IS NULL
          OR ${table.checkoutCurrency} IN ('pln', 'eur'))
        AND (${table.settlementCurrency} IS NULL
          OR LENGTH(BTRIM(${table.settlementCurrency})) = 3)`,
    ),
    check(
      "purchases_money_ranges_check",
      sql`(${table.settlementAmountMinor} IS NULL OR ${table.settlementAmountMinor} >= 0)
        AND (${table.stripeFeeAmountMinor} IS NULL OR ${table.stripeFeeAmountMinor} >= 0)`,
    ),
    check(
      "purchases_locale_language_check",
      sql`(${table.checkoutLocale} IS NULL OR ${table.checkoutLocale} IN ('ru', 'en', 'pl'))
        AND (${table.lessonLanguage} IS NULL OR ${table.lessonLanguage} IN ('ru', 'en'))`,
    ),
    check(
      "purchases_outcome_check",
      sql`${table.outcome} IN (
        'succeeded',
        'processing',
        'requires_action',
        'failed',
        'canceled'
      )`,
    ),
    check(
      "purchases_source_check",
      sql`${table.source} IN ('stripe', 'admin_offer_link')`,
    ),
    check(
      "purchases_invitation_kind_check",
      sql`${table.invitationKind} IS NULL
        OR (${table.invitationKind} IN ('join', 'renewal')
          AND ${table.source} = 'admin_offer_link')`,
    ),
    check(
      "purchases_invitation_payment_check",
      sql`${table.invitationPayment} IS NULL
        OR (${table.invitationPayment} IN ('gift', 'awaiting', 'paid_offsite', 'paid_site')
          AND ${table.source} = 'admin_offer_link')`,
    ),
    check(
      "purchases_invitation_payment_intent_check",
      sql`${table.invitationPaymentIntentId} IS NULL
        OR (${table.source} = 'admin_offer_link'
          AND BTRIM(${table.invitationPaymentIntentId}) <> '')`,
    ),
    check(
      "purchases_settles_invitation_check",
      sql`${table.settlesInvitationId} IS NULL
        OR (${table.source} = 'stripe'
          AND ${table.onlineGroupCohortId} IS NULL
          AND ${table.settlesInvitationId} <> ${table.id})`,
    ),
    check(
      "purchases_telegram_user_id_check",
      sql`${table.telegramUserId} IS NULL OR BTRIM(${table.telegramUserId}) <> ''`,
    ),
    foreignKey({
      columns: [table.offerId, table.productId],
      foreignColumns: [productOffers.id, productOffers.productId],
      name: "purchases_offer_product_fk",
    }),
    foreignKey({
      columns: [table.onlineGroupCohortId],
      foreignColumns: [onlineGroupCohorts.id],
      name: "purchases_online_group_cohort_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [table.settlesInvitationId],
      foreignColumns: [table.id],
      name: "purchases_settles_invitation_fk",
    }).onDelete("restrict"),
    uniqueIndex("purchases_payment_intent_id_idx").on(table.paymentIntentId),
    index("purchases_settles_invitation_idx")
      .on(table.settlesInvitationId)
      .where(sql`${table.settlesInvitationId} IS NOT NULL`),
    uniqueIndex("purchases_invitation_payment_intent_idx")
      .on(table.invitationPaymentIntentId)
      .where(sql`${table.invitationPaymentIntentId} IS NOT NULL`),
    index("purchases_checkout_session_id_idx").on(table.checkoutSessionId),
    index("purchases_customer_id_idx").on(table.customerId),
    index("purchases_customer_email_snapshot_idx").on(table.customerEmailSnapshot),
    index("purchases_product_external_id_idx").on(table.productExternalId),
    index("purchases_offer_external_id_idx").on(table.offerExternalId),
    index("purchases_product_offer_idx").on(table.productId, table.offerId),
    index("purchases_succeeded_at_idx").on(table.succeededAt),
    index("purchases_outcome_succeeded_at_idx").on(table.outcome, table.succeededAt),
    index("purchases_stripe_balance_transaction_id_idx").on(
      table.stripeBalanceTransactionId,
    ),
    index("purchases_online_group_cohort_idx").on(table.onlineGroupCohortId),
  ],
);

export const checkoutConsentEvidence = pgTable(
  "checkout_consent_evidence",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    paymentIntentId: text("payment_intent_id").notNull(),
    checkoutSessionId: text("checkout_session_id").notNull(),
    checkoutLocale: text("checkout_locale").notNull().$type<"ru" | "en" | "pl">(),
    productExternalId: text("product_external_id").notNull(),
    offerExternalId: text("offer_external_id").notNull(),
    currency: text("currency").notNull().$type<"pln" | "eur">(),
    immediateAccessConsent: boolean("immediate_access_consent").notNull(),
    withdrawalNoticeAcknowledgement: boolean(
      "withdrawal_notice_acknowledgement",
    ).notNull(),
    privacyPolicyAcknowledgement: boolean("privacy_policy_acknowledgement").notNull(),
    digitalContentAgreement: boolean("digital_content_agreement").notNull(),
    immediateAccessConsentVersion: text("immediate_access_consent_version").notNull(),
    withdrawalNoticeAcknowledgementVersion: text(
      "withdrawal_notice_acknowledgement_version",
    ).notNull(),
    privacyPolicyAcknowledgementVersion: text(
      "privacy_policy_acknowledgement_version",
    ).notNull(),
    digitalContentAgreementVersion: text("digital_content_agreement_version").notNull(),
    privacyPolicyVersion: text("privacy_policy_version").notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }).notNull(),
    source: text("source").notNull(),
    schemaVersion: text("schema_version").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("checkout_consent_evidence_payment_intent_idx").on(table.paymentIntentId),
    index("checkout_consent_evidence_checkout_session_idx").on(table.checkoutSessionId),
    check(
      "checkout_consent_evidence_all_accepted_check",
      sql`${table.immediateAccessConsent}
        AND ${table.withdrawalNoticeAcknowledgement}
        AND ${table.privacyPolicyAcknowledgement}
        AND ${table.digitalContentAgreement}`,
    ),
    check(
      "checkout_consent_evidence_locale_check",
      sql`${table.checkoutLocale} IN ('ru', 'en', 'pl')`,
    ),
    check(
      "checkout_consent_evidence_currency_check",
      sql`${table.currency} IN ('pln', 'eur')`,
    ),
  ],
);

export const stripeEvents = pgTable(
  "stripe_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    stripeEventId: text("stripe_event_id").notNull(),
    eventType: text("event_type").notNull(),
    paymentIntentId: text("payment_intent_id"),
    purchaseId: uuid("purchase_id").references(() => purchases.id, {
      onDelete: "set null",
    }),
    stripeCreatedAt: timestamp("stripe_created_at", { withTimezone: true }),
    processedAt: timestamp("processed_at", { withTimezone: true }),
    processingStatus: text("processing_status")
      .notNull()
      .$type<
        "pending" | "processing" | "processed" | "skipped" | "failed" | "dead_letter"
      >(),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    providerPayloadVerified: boolean("provider_payload_verified")
      .notNull()
      .default(false),
    attemptCount: integer("attempt_count").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }),
    lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true }),
    leaseToken: text("lease_token"),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    deadLetteredAt: timestamp("dead_lettered_at", { withTimezone: true }),
    /** A dead letter the admin marked «решено»: out of the alerts, kept for history. */
    dismissedAt: timestamp("dismissed_at", { withTimezone: true }),
    paymentStatusSnapshot: text("payment_status_snapshot"),
    outcomeSnapshot: text("outcome_snapshot"),
    livemode: boolean("livemode").notNull().default(false),
    apiVersion: text("api_version"),
    payload: jsonb("payload").notNull().$type<Record<string, unknown>>(),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    check(
      "stripe_events_evidence_check",
      sql`BTRIM(${table.stripeEventId}) <> ''
        AND BTRIM(${table.eventType}) <> ''
        AND JSONB_TYPEOF(${table.payload}) = 'object'
        AND (
          NOT ${table.providerPayloadVerified}
          OR ${table.stripeCreatedAt} IS NOT NULL
        )`,
    ),
    check(
      "stripe_events_lifecycle_check",
      sql`${table.processingStatus} IN (
          'pending',
          'processing',
          'processed',
          'skipped',
          'failed',
          'dead_letter'
        )
        AND ${table.attemptCount} >= 0
        AND (
          ${table.processingStatus} <> 'processing'
          OR (
            NULLIF(BTRIM(${table.leaseToken}), '') IS NOT NULL
            AND ${table.leaseExpiresAt} IS NOT NULL
          )
        )
        AND (
          ${table.processingStatus} <> 'dead_letter'
          OR ${table.deadLetteredAt} IS NOT NULL
        )
        AND (
          ${table.processingStatus} NOT IN ('processed', 'skipped')
          OR ${table.processedAt} IS NOT NULL
        )`,
    ),
    uniqueIndex("stripe_events_stripe_event_id_idx").on(table.stripeEventId),
    index("stripe_events_payment_intent_id_idx").on(table.paymentIntentId),
    index("stripe_events_purchase_id_idx").on(table.purchaseId),
    index("stripe_events_processed_at_idx").on(table.processedAt),
    index("stripe_events_inbox_claim_idx")
      .on(
        table.processingStatus,
        table.nextAttemptAt,
        table.leaseExpiresAt,
        table.receivedAt,
      )
      .where(sql`${table.processingStatus} IN ('pending', 'processing', 'failed')`),
  ],
);

export const purchaseSideEffects = pgTable(
  "purchase_side_effects",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    purchaseId: uuid("purchase_id").references(() => purchases.id, {
      onDelete: "cascade",
    }),
    deduplicationKey: text("deduplication_key").notNull().default(""),
    kind: text("kind")
      .notNull()
      .$type<
        | "purchase_success_email"
        | "admin_telegram_alert"
        | "telegram_access_delivery"
        | "monthly_report_delivery"
        | "campaign_email_delivery"
        | "polish_terminal_recorded"
        | "polish_terminal_reminder"
        | "choreo_access_expiry_reminder"
        | "hub_period_start_invite"
        | "hub_expiry_reminder"
        | "online_group_previous_chat_removal"
        | "cohort_closure_post"
        | "cohort_grace_reminder"
        | "access_invitation_email"
      >(),
    provider: text("provider").$type<"resend" | "telegram" | "internal">(),
    payload: jsonb("payload")
      .notNull()
      .default(sql`'{}'::jsonb`)
      .$type<Record<string, unknown>>(),
    status: text("status")
      .notNull()
      .default("pending")
      .$type<"pending" | "sending" | "sent" | "skipped" | "failed" | "dead_letter">(),
    leaseToken: text("lease_token"),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }),
    lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true }),
    recipient: text("recipient"),
    externalMessageId: text("external_message_id"),
    attemptCount: integer("attempt_count").notNull().default(0),
    lastErrorCode: text("last_error_code"),
    lastErrorMessage: text("last_error_message"),
    /** A dead letter the admin marked «решено»: out of the alerts, kept for history. */
    dismissedAt: timestamp("dismissed_at", { withTimezone: true }),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    failedAt: timestamp("failed_at", { withTimezone: true }),
    deadLetteredAt: timestamp("dead_lettered_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    check("purchase_side_effects_attempt_count_check", sql`${table.attemptCount} >= 0`),
    check(
      "purchase_side_effects_retired_values_check",
      sql`${table.kind} NOT IN ('successful_customer_export', 'google_sheets_export')
        AND ${table.provider} IS DISTINCT FROM 'google_sheets'`,
    ),
    check(
      "purchase_side_effects_lifecycle_check",
      sql`BTRIM(${table.deduplicationKey}) <> ''
        AND JSONB_TYPEOF(${table.payload}) = 'object'
        AND ${table.status} IN (
          'pending',
          'sending',
          'sent',
          'skipped',
          'failed',
          'dead_letter'
        )
        AND (
          ${table.status} <> 'dead_letter'
          OR ${table.deadLetteredAt} IS NOT NULL
        )`,
    ),
    uniqueIndex("purchase_side_effects_purchase_kind_idx").on(
      table.purchaseId,
      table.kind,
    ),
    uniqueIndex("purchase_side_effects_deduplication_key_idx").on(table.deduplicationKey),
    index("purchase_side_effects_status_idx").on(table.status),
    index("purchase_side_effects_claim_idx")
      .on(table.status, table.nextAttemptAt, table.leaseExpiresAt, table.createdAt)
      .where(sql`${table.status} IN ('pending', 'sending', 'failed')`),
  ],
);

export const invoices = pgTable(
  "invoices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // An issued invoice outlives any attempt to delete its purchase: a removed
    // number would leave a hole in the month's sequence (М14).
    purchaseId: uuid("purchase_id")
      .notNull()
      .references(() => purchases.id, { onDelete: "restrict" }),
    invoiceNumber: text("invoice_number").notNull(),
    issuedAt: timestamp("issued_at", { withTimezone: true }).notNull(),
    sequenceYear: integer("sequence_year").notNull(),
    sequenceMonth: integer("sequence_month").notNull(),
    sequenceNumber: integer("sequence_number").notNull(),
    buyerNameSnapshot: text("buyer_name_snapshot"),
    buyerEmailSnapshot: text("buyer_email_snapshot"),
    buyerAddressSnapshot: text("buyer_address_snapshot"),
    amountMinor: integer("amount_minor").notNull(),
    currency: text("currency").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    check(
      "invoices_ranges_check",
      sql`${table.sequenceYear} BETWEEN 2000 AND 9999
        AND ${table.sequenceMonth} BETWEEN 1 AND 12
        AND ${table.sequenceNumber} > 0
        AND ${table.amountMinor} >= 0
        AND ${table.currency} IN ('pln', 'eur')`,
    ),
    uniqueIndex("invoices_purchase_id_idx").on(table.purchaseId),
    uniqueIndex("invoices_invoice_number_idx").on(table.invoiceNumber),
    uniqueIndex("invoices_sequence_idx").on(
      table.sequenceYear,
      table.sequenceMonth,
      table.sequenceNumber,
    ),
  ],
);

export const invoiceSequences = pgTable(
  "invoice_sequences",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sequenceYear: integer("sequence_year").notNull(),
    sequenceMonth: integer("sequence_month").notNull(),
    lastSequence: integer("last_sequence").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    check(
      "invoice_sequences_ranges_check",
      sql`${table.sequenceYear} BETWEEN 2000 AND 9999
        AND ${table.sequenceMonth} BETWEEN 1 AND 12
        AND ${table.lastSequence} > 0`,
    ),
    uniqueIndex("invoice_sequences_year_month_idx").on(
      table.sequenceYear,
      table.sequenceMonth,
    ),
  ],
);

export const accessEntitlements = pgTable(
  "access_entitlements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    purchaseId: uuid("purchase_id")
      .notNull()
      .references(() => purchases.id, { onDelete: "cascade" }),
    customerId: uuid("customer_id").references(() => customers.id, {
      onDelete: "set null",
    }),
    productId: uuid("product_id").references(() => products.id, {
      onDelete: "set null",
    }),
    offerId: uuid("offer_id").references(() => productOffers.id, {
      onDelete: "set null",
    }),
    accessKey: text("access_key").notNull().default("primary"),
    deliveryChannel: text("delivery_channel"),
    accessWorkflow: text("access_workflow"),
    status: text("status")
      .notNull()
      .default("pending")
      .$type<
        | "pending"
        | "not_required"
        | "token_issued"
        | "activated"
        | "expired"
        | "revoked"
        | "left_channel"
        | "link_failed"
        | "manual_pending"
        | "manual_done"
      >(),
    startsAt: timestamp("starts_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    periodStartMode: text("period_start_mode").$type<"payment" | "after_entitlement">(),
    paidDurationDays: integer("paid_duration_days"),
    startsAfterEntitlementId: uuid("starts_after_entitlement_id"),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedReason: text("revoked_reason"),
    externalTargetType: text("external_target_type").$type<
      "telegram_chat" | "telegram_bot" | "manual"
    >(),
    telegramChatId: text("telegram_chat_id"),
    telegramUserId: text("telegram_user_id"),
    telegramUsername: text("telegram_username"),
    currentTokenId: text("current_token_id"),
    sourceKind: text("source_kind").$type<
      "online_group" | "standalone_hub" | "hub_bridge"
    >(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    check(
      "access_entitlements_status_check",
      sql`${table.status} IN (
        'pending',
        'not_required',
        'token_issued',
        'activated',
        'expired',
        'revoked',
        'left_channel',
        'link_failed',
        'manual_pending',
        'manual_done'
      )`,
    ),
    check(
      "access_entitlements_external_target_type_check",
      sql`${table.externalTargetType} IS NULL
        OR ${table.externalTargetType} IN ('telegram_chat', 'telegram_bot', 'manual')`,
    ),
    check(
      "access_entitlements_source_kind_check",
      sql`${table.sourceKind} IS NULL OR ${table.sourceKind} IN ('online_group', 'standalone_hub', 'hub_bridge')`,
    ),
    check(
      "access_entitlements_source_key_check",
      sql`
        CASE
          WHEN ${table.sourceKind} = 'online_group'
            THEN ${table.accessKey} IN ('primary', 'inspiration-hub')
          WHEN ${table.sourceKind} = 'standalone_hub'
            THEN ${table.accessKey} = 'inspiration-hub'
          WHEN ${table.sourceKind} = 'hub_bridge'
            THEN ${table.accessKey} = 'inspiration-hub-bridge'
          ELSE TRUE
        END
      `,
    ),
    check(
      "access_entitlements_period_start_mode_check",
      sql`${table.periodStartMode} IS NULL OR ${table.periodStartMode} IN ('payment', 'after_entitlement')`,
    ),
    check(
      "access_entitlements_paid_period_metadata_check",
      sql`
        CASE
          WHEN ${table.periodStartMode} IS NULL
            THEN ${table.paidDurationDays} IS NULL
              AND ${table.startsAfterEntitlementId} IS NULL
          ELSE ${table.sourceKind} IS NOT NULL
            AND ${table.sourceKind} = 'standalone_hub'
            AND ${table.paidDurationDays} IS NOT NULL
            AND ${table.paidDurationDays} IN (56, 112)
        END
      `,
    ),
    check(
      "access_entitlements_period_dependency_check",
      sql`
        CASE
          WHEN ${table.periodStartMode} = 'payment'
            THEN ${table.startsAfterEntitlementId} IS NULL
          WHEN ${table.periodStartMode} = 'after_entitlement'
            THEN ${table.startsAfterEntitlementId} IS NOT NULL
          ELSE TRUE
        END
      `,
    ),
    check(
      "access_entitlements_period_dates_check",
      sql`
        CASE
          WHEN ${table.periodStartMode} = 'payment'
            THEN ${table.startsAt} IS NOT NULL
              AND ${table.expiresAt} IS NOT NULL
              AND ${table.expiresAt} > ${table.startsAt}
          WHEN ${table.periodStartMode} = 'after_entitlement'
            THEN (${table.startsAt} IS NULL AND ${table.expiresAt} IS NULL)
              OR (
                ${table.startsAt} IS NOT NULL
                AND ${table.expiresAt} IS NOT NULL
                AND ${table.expiresAt} > ${table.startsAt}
              )
          ELSE TRUE
        END
      `,
    ),
    check(
      "access_entitlements_period_not_self_check",
      sql`${table.startsAfterEntitlementId} IS NULL OR ${table.startsAfterEntitlementId} <> ${table.id}`,
    ),
    foreignKey({
      columns: [table.offerId, table.productId],
      foreignColumns: [productOffers.id, productOffers.productId],
      name: "access_entitlements_offer_product_fk",
    }),
    foreignKey({
      columns: [table.startsAfterEntitlementId],
      foreignColumns: [table.id],
      name: "access_entitlements_starts_after_fk",
    }).onDelete("restrict"),
    uniqueIndex("access_entitlements_purchase_key_idx").on(
      table.purchaseId,
      table.accessKey,
    ),
    uniqueIndex("access_entitlements_id_purchase_id_idx").on(table.id, table.purchaseId),
    uniqueIndex("access_entitlements_starts_after_idx")
      .on(table.startsAfterEntitlementId)
      .where(sql`${table.startsAfterEntitlementId} IS NOT NULL`),
    index("access_entitlements_status_idx").on(table.status),
    index("access_entitlements_telegram_user_idx").on(table.telegramUserId),
    index("access_entitlements_expires_at_idx").on(table.expiresAt),
  ],
);

export const telegramAccessTokens = pgTable(
  "telegram_access_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tokenId: text("token_id").notNull(),
    tokenHash: text("token_hash").notNull(),
    tokenValue: text("token_value"),
    purchaseId: uuid("purchase_id")
      .notNull()
      .references(() => purchases.id, { onDelete: "cascade" }),
    entitlementId: uuid("entitlement_id").references(() => accessEntitlements.id, {
      onDelete: "set null",
    }),
    productId: uuid("product_id").references(() => products.id, {
      onDelete: "set null",
    }),
    offerId: uuid("offer_id").references(() => productOffers.id, {
      onDelete: "set null",
    }),
    customerEmailSnapshot: text("customer_email_snapshot"),
    linkKind: text("link_kind").notNull().$type<"channel_invite" | "start_token">(),
    chatId: text("chat_id"),
    accessExpiresAt: timestamp("access_expires_at", { withTimezone: true }),
    status: text("status").notNull().$type<"issued" | "used" | "expired" | "revoked">(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    telegramUserId: text("telegram_user_id"),
    telegramUsername: text("telegram_username"),
    lastError: text("last_error"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    check(
      "telegram_access_tokens_kind_status_check",
      sql`${table.linkKind} IN ('channel_invite', 'start_token')
        AND ${table.status} IN ('issued', 'used', 'expired', 'revoked')`,
    ),
    check(
      "telegram_access_tokens_used_claim_check",
      sql`${table.status} <> 'used' OR NULLIF(BTRIM(${table.telegramUserId}), '') IS NOT NULL`,
    ),
    foreignKey({
      columns: [table.entitlementId, table.purchaseId],
      foreignColumns: [accessEntitlements.id, accessEntitlements.purchaseId],
      name: "telegram_access_tokens_entitlement_purchase_fk",
    }),
    uniqueIndex("telegram_access_tokens_token_id_idx").on(table.tokenId),
    uniqueIndex("telegram_access_tokens_token_hash_idx").on(table.tokenHash),
    index("telegram_access_tokens_purchase_id_idx").on(table.purchaseId),
    index("telegram_access_tokens_status_expires_at_idx").on(
      table.status,
      table.expiresAt,
    ),
  ],
);

export const telegramUserBindings = pgTable(
  "telegram_user_bindings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    purchaseId: uuid("purchase_id")
      .notNull()
      .references(() => purchases.id, { onDelete: "cascade" }),
    entitlementId: uuid("entitlement_id").references(() => accessEntitlements.id, {
      onDelete: "set null",
    }),
    telegramUserId: text("telegram_user_id").notNull(),
    telegramUsername: text("telegram_username"),
    customerEmailSnapshot: text("customer_email_snapshot"),
    productId: uuid("product_id").references(() => products.id, {
      onDelete: "set null",
    }),
    offerId: uuid("offer_id").references(() => productOffers.id, {
      onDelete: "set null",
    }),
    chatId: text("chat_id"),
    inviteLink: text("invite_link"),
    boundAt: timestamp("bound_at", { withTimezone: true }).notNull(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull(),
    accessExpiresAt: timestamp("access_expires_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedReason: text("revoked_reason"),
    status: text("status").notNull().$type<"active" | "left" | "revoked">(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    check(
      "telegram_user_bindings_status_check",
      sql`${table.status} IN ('active', 'left', 'revoked')`,
    ),
    foreignKey({
      columns: [table.entitlementId, table.purchaseId],
      foreignColumns: [accessEntitlements.id, accessEntitlements.purchaseId],
      name: "telegram_user_bindings_entitlement_purchase_fk",
    }),
    uniqueIndex("telegram_user_bindings_purchase_chat_idx").on(
      table.purchaseId,
      table.chatId,
    ),
    index("telegram_user_bindings_telegram_user_chat_idx").on(
      table.telegramUserId,
      table.chatId,
    ),
    index("telegram_user_bindings_status_idx").on(table.status),
    index("telegram_user_bindings_customer_email_idx").on(table.customerEmailSnapshot),
  ],
);

export const monthlyReportRuns = pgTable(
  "monthly_report_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    reportKey: text("report_key").notNull(),
    reportFamily: text("report_family").notNull(),
    periodStartUtc: timestamp("period_start_utc", { withTimezone: true }).notNull(),
    periodEndUtc: timestamp("period_end_utc", { withTimezone: true }).notNull(),
    generatedAtUtc: timestamp("generated_at_utc", { withTimezone: true }).notNull(),
    deliveryStatus: text("delivery_status")
      .notNull()
      .$type<"sent" | "skipped" | "failed">(),
    deliveredAtUtc: timestamp("delivered_at_utc", { withTimezone: true }),
    deliveredTo: text("delivered_to"),
    rowCount: integer("row_count").notNull().default(0),
    csvSha256: text("csv_sha256"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    check(
      "monthly_report_runs_status_range_check",
      sql`${table.deliveryStatus} IN ('sent', 'skipped', 'failed')
        AND ${table.rowCount} >= 0
        AND ${table.periodEndUtc} > ${table.periodStartUtc}`,
    ),
    uniqueIndex("monthly_report_runs_report_key_idx").on(table.reportKey),
    index("monthly_report_runs_period_idx").on(table.periodStartUtc, table.periodEndUtc),
  ],
);

export const emailCampaignLeads = pgTable(
  "email_campaign_leads",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    leadId: text("lead_id").notNull(),
    campaignKey: text("campaign_key").notNull(),
    emailSendStatus: text("email_send_status")
      .notNull()
      .default("pending")
      .$type<"blocked" | "excluded" | "failed" | "pending" | "sending" | "sent">(),
    fullName: text("full_name").notNull().default(""),
    socialContact: text("social_contact").notNull().default(""),
    email: text("email").notNull(),
    normalizedEmail: text("normalized_email").notNull(),
    locale: text("locale").notNull().default(""),
    emailSentAt: timestamp("email_sent_at", { withTimezone: true }),
    emailSendAttempts: integer("email_send_attempts").notNull().default(0),
    lastEmailError: text("last_email_error").notNull().default(""),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    check(
      "email_campaign_leads_status_attempts_check",
      sql`${table.emailSendStatus} IN (
          'blocked',
          'excluded',
          'failed',
          'pending',
          'sending',
          'sent'
        )
        AND ${table.emailSendAttempts} >= 0`,
    ),
    uniqueIndex("email_campaign_leads_lead_id_idx").on(table.leadId),
    uniqueIndex("email_campaign_leads_campaign_email_idx").on(
      table.campaignKey,
      table.normalizedEmail,
    ),
    index("email_campaign_leads_campaign_key_idx").on(table.campaignKey),
    index("email_campaign_leads_email_send_status_idx").on(table.emailSendStatus),
    index("email_campaign_leads_created_at_idx").on(table.createdAt),
  ],
);

/**
 * The application's own event log (Vercel keeps an hour): operational failures only,
 * one row per event, code and Warsaw day with a count, no personal data. Kept 90 days.
 */
export const operationalEvents = pgTable(
  "operational_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** The Warsaw calendar day the occurrences are grouped by. */
    day: text("day").notNull(),
    /** Where it broke: the provider or layer the code comes from. */
    area: text("area")
      .notNull()
      .$type<"telegram" | "stripe" | "email" | "database" | "app">(),
    /** What the code was doing, the stable context of the log call. */
    event: text("event").notNull(),
    /** A safe error code: Telegram's description, SQLSTATE, HTTP status, our own code. */
    code: text("code").notNull().default(""),
    severity: text("severity").notNull().default("error").$type<"error" | "warning">(),
    occurrences: integer("occurrences").notNull().default(1),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    /** The record it was about (a purchase or payment id), never a person. */
    lastReference: text("last_reference"),
    /** «Убрать»: hidden until it happens again. */
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [
    check(
      "operational_events_area_check",
      sql`${table.area} IN ('telegram', 'stripe', 'email', 'database', 'app')`,
    ),
    check(
      "operational_events_severity_check",
      sql`${table.severity} IN ('error', 'warning')`,
    ),
    check("operational_events_occurrences_check", sql`${table.occurrences} > 0`),
    uniqueIndex("operational_events_group_idx").on(
      table.day,
      table.area,
      table.event,
      table.code,
    ),
    index("operational_events_last_seen_idx").on(table.lastSeenAt),
  ],
);

/**
 * One row per nightly maintenance run, so the admin pulse can tell a run that
 * failed or never happened from a quiet night. Step codes and counts only, never a
 * person; rows older than the event log's retention are deleted by the same run.
 */
export const nightlyRuns = pgTable(
  "nightly_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    /** Null while the run is going, or when it stopped before its end (a timeout). */
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    ok: boolean("ok"),
    /** Codes of the steps that failed, in run order. */
    failedSteps: text("failed_steps")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** Expired members the run could not remove from their chat. */
    revokeFailures: integer("revoke_failures").notNull().default(0),
    createdAt: createdAt(),
  },
  (table) => [
    check("nightly_runs_revoke_failures_check", sql`${table.revokeFailures} >= 0`),
    check(
      "nightly_runs_finished_check",
      sql`(${table.finishedAt} IS NULL) = (${table.ok} IS NULL)`,
    ),
    index("nightly_runs_started_at_idx").on(table.startedAt),
  ],
);

/** The site's own sign-up forms (instead of Google Forms), named places on the site. */
export const SIGNUP_FORM_PLACES = ["offline-beginners", "impro-room"] as const;
export type SignupFormPlace = (typeof SIGNUP_FORM_PLACES)[number];

export const SIGNUP_QUESTION_KINDS = [
  "short_text",
  "long_text",
  "single_choice",
  "multi_choice",
] as const;
export type SignupQuestionKind = (typeof SIGNUP_QUESTION_KINDS)[number];

/** A choice option: a stable code the answers store, and its label per language. */
export type SignupQuestionOption = {
  code: string;
  labels: { en: string; pl?: string; ru?: string };
};

/**
 * A sign-up form: its address, texts and where the site shows it. A form answers
 * for at most one catalogue product or one named place, so the site's button rule
 * never has two forms to choose between. `publishedAt` is the first opening; until
 * then the form is a draft that only the admin preview shows.
 */
export const signupForms = pgTable(
  "signup_forms",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    slug: text("slug").notNull(),
    titleEn: text("title_en").notNull(),
    titleRu: text("title_ru"),
    titlePl: text("title_pl"),
    descriptionEn: text("description_en").notNull().default(""),
    descriptionRu: text("description_ru"),
    descriptionPl: text("description_pl"),
    asksTelegram: boolean("asks_telegram").notNull().default(false),
    asksCountry: boolean("asks_country").notNull().default(false),
    productId: uuid("product_id").references(() => products.id, {
      onDelete: "restrict",
    }),
    place: text("place").$type<SignupFormPlace>(),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    check(
      "signup_forms_slug_check",
      sql`${table.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND LENGTH(${table.slug}) <= 60`,
    ),
    check(
      "signup_forms_texts_check",
      sql`BTRIM(${table.titleEn}) <> ''
        AND (${table.titleRu} IS NULL OR BTRIM(${table.titleRu}) <> '')
        AND (${table.titlePl} IS NULL OR BTRIM(${table.titlePl}) <> '')
        AND (${table.descriptionRu} IS NULL OR BTRIM(${table.descriptionRu}) <> '')
        AND (${table.descriptionPl} IS NULL OR BTRIM(${table.descriptionPl}) <> '')
        AND (${table.publishedAt} IS NULL OR BTRIM(${table.descriptionEn}) <> '')`,
    ),
    check(
      "signup_forms_place_check",
      sql`${table.place} IS NULL OR ${table.place} IN ('offline-beginners', 'impro-room')`,
    ),
    check(
      "signup_forms_single_binding_check",
      sql`${table.productId} IS NULL OR ${table.place} IS NULL`,
    ),
    uniqueIndex("signup_forms_slug_idx").on(table.slug),
    uniqueIndex("signup_forms_product_idx")
      .on(table.productId)
      .where(sql`${table.productId} IS NOT NULL`),
    uniqueIndex("signup_forms_place_idx")
      .on(table.place)
      .where(sql`${table.place} IS NOT NULL`),
  ],
);

/**
 * One round of sign-ups («4.0», «Декабрь»). A form has exactly one current round;
 * «Новый набор» archives it and opens the next, so the seat count and the duplicate
 * guard start over while the address and questions stay.
 */
export const signupFormRounds = pgTable(
  "signup_form_rounds",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    formId: uuid("form_id")
      .notNull()
      .references(() => signupForms.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    isOpen: boolean("is_open").notNull().default(false),
    openedAt: timestamp("opened_at", { withTimezone: true }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    /** Null keeps the round open until it is closed by hand. */
    closesAt: timestamp("closes_at", { withTimezone: true }),
    /** Null takes any number of answers. */
    seatLimit: integer("seat_limit"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [
    check(
      "signup_form_rounds_label_check",
      sql`BTRIM(${table.label}) <> '' AND LENGTH(${table.label}) <= 40`,
    ),
    check(
      "signup_form_rounds_seat_limit_check",
      sql`${table.seatLimit} IS NULL OR ${table.seatLimit} > 0`,
    ),
    check(
      "signup_form_rounds_state_check",
      sql`(NOT ${table.isOpen} OR (${table.openedAt} IS NOT NULL AND ${table.archivedAt} IS NULL))`,
    ),
    uniqueIndex("signup_form_rounds_form_label_idx").on(table.formId, table.label),
    uniqueIndex("signup_form_rounds_current_idx")
      .on(table.formId)
      .where(sql`${table.archivedAt} IS NULL`),
    uniqueIndex("signup_form_rounds_id_form_idx").on(table.id, table.formId),
  ],
);

/**
 * The form's own questions. A question somebody has answered is never edited in
 * place: a change retires it and adds a new row, so old answers keep the wording
 * they were given to.
 */
export const signupFormQuestions = pgTable(
  "signup_form_questions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    formId: uuid("form_id")
      .notNull()
      .references(() => signupForms.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    kind: text("kind").notNull().$type<SignupQuestionKind>(),
    isRequired: boolean("is_required").notNull().default(false),
    labelEn: text("label_en").notNull(),
    labelRu: text("label_ru"),
    labelPl: text("label_pl"),
    options: jsonb("options").$type<SignupQuestionOption[]>(),
    retiredAt: timestamp("retired_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [
    check(
      "signup_form_questions_kind_check",
      sql`${table.kind} IN ('short_text', 'long_text', 'single_choice', 'multi_choice')`,
    ),
    check(
      "signup_form_questions_options_check",
      sql`CASE
        WHEN ${table.kind} IN ('single_choice', 'multi_choice')
          THEN ${table.options} IS NOT NULL
            AND JSONB_TYPEOF(${table.options}) = 'array'
            AND JSONB_ARRAY_LENGTH(${table.options}) BETWEEN 1 AND 30
        ELSE ${table.options} IS NULL
      END`,
    ),
    check(
      "signup_form_questions_texts_check",
      sql`${table.position} >= 0
        AND BTRIM(${table.labelEn}) <> ''
        AND (${table.labelRu} IS NULL OR BTRIM(${table.labelRu}) <> '')
        AND (${table.labelPl} IS NULL OR BTRIM(${table.labelPl}) <> '')`,
    ),
    uniqueIndex("signup_form_questions_id_form_idx").on(table.id, table.formId),
    index("signup_form_questions_form_position_idx").on(table.formId, table.position),
  ],
);

/**
 * One person's answer in a round. The standard fields are columns; a repeat by the same
 * email or the same Instagram inside a round is refused by the unique indexes, so a
 * double tap or a second visit never adds a row. Rows the admin adds by hand (`source =
 * 'admin'`) may lack the contacts a site answer always has.
 */
export const signupAnswers = pgTable(
  "signup_answers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    formId: uuid("form_id").notNull(),
    roundId: uuid("round_id").notNull(),
    source: text("source").notNull().$type<"site" | "admin">(),
    /** The browser's key for one submission: a retried request finds its own row. */
    submissionKey: uuid("submission_key"),
    fullName: text("full_name").notNull(),
    email: text("email"),
    normalizedEmail: text("normalized_email"),
    instagramUsername: text("instagram_username"),
    telegramUsername: text("telegram_username"),
    country: text("country"),
    offerId: uuid("offer_id").references(() => productOffers.id, {
      onDelete: "set null",
    }),
    locale: text("locale").$type<"ru" | "en" | "pl">(),
    privacyPolicyVersion: text("privacy_policy_version"),
    customerId: uuid("customer_id").references(() => customers.id, {
      onDelete: "set null",
    }),
    note: text("note").notNull().default(""),
    /** «Оплачено» set by hand (an off-site payment); a site purchase is read live. */
    paidMarkedAt: timestamp("paid_marked_at", { withTimezone: true }),
    submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: updatedAt(),
  },
  (table) => [
    check("signup_answers_source_check", sql`${table.source} IN ('site', 'admin')`),
    check(
      "signup_answers_site_fields_check",
      sql`${table.source} <> 'site' OR (
        ${table.submissionKey} IS NOT NULL
        AND ${table.normalizedEmail} IS NOT NULL
        AND ${table.instagramUsername} IS NOT NULL
        AND ${table.locale} IS NOT NULL
        AND ${table.privacyPolicyVersion} IS NOT NULL
      )`,
    ),
    check(
      "signup_answers_contacts_check",
      sql`BTRIM(${table.fullName}) <> '' AND LENGTH(${table.fullName}) <= 120
        AND (${table.email} IS NULL) = (${table.normalizedEmail} IS NULL)
        AND (${table.normalizedEmail} IS NULL OR ${table.normalizedEmail} = LOWER(BTRIM(${table.normalizedEmail})))
        AND (${table.instagramUsername} IS NULL OR ${table.instagramUsername} ~ '^[a-z0-9._]{1,30}$')
        AND (${table.telegramUsername} IS NULL OR BTRIM(${table.telegramUsername}) <> '')
        AND (${table.country} IS NULL OR ${table.country} ~ '^[A-Z]{2}$')
        AND (${table.locale} IS NULL OR ${table.locale} IN ('ru', 'en', 'pl'))
        AND LENGTH(${table.note}) <= 2000`,
    ),
    foreignKey({
      columns: [table.roundId, table.formId],
      foreignColumns: [signupFormRounds.id, signupFormRounds.formId],
      name: "signup_answers_round_form_fk",
    }).onDelete("cascade"),
    uniqueIndex("signup_answers_submission_key_idx").on(table.submissionKey),
    uniqueIndex("signup_answers_round_email_idx")
      .on(table.roundId, table.normalizedEmail)
      .where(sql`${table.normalizedEmail} IS NOT NULL`),
    uniqueIndex("signup_answers_round_instagram_idx")
      .on(table.roundId, table.instagramUsername)
      .where(sql`${table.instagramUsername} IS NOT NULL`),
    uniqueIndex("signup_answers_id_form_idx").on(table.id, table.formId),
    index("signup_answers_round_submitted_idx").on(table.roundId, table.submittedAt),
    index("signup_answers_normalized_email_idx").on(table.normalizedEmail),
    index("signup_answers_customer_idx").on(table.customerId),
  ],
);

/** An answer to one of the form's own questions: free text, or the chosen codes. */
export const signupAnswerValues = pgTable(
  "signup_answer_values",
  {
    answerId: uuid("answer_id").notNull(),
    questionId: uuid("question_id").notNull(),
    formId: uuid("form_id").notNull(),
    textValue: text("text_value"),
    optionCodes: text("option_codes").array(),
  },
  (table) => [
    primaryKey({
      columns: [table.answerId, table.questionId],
      name: "signup_answer_values_pk",
    }),
    check(
      "signup_answer_values_value_check",
      sql`NUM_NONNULLS(${table.textValue}, ${table.optionCodes}) = 1
        AND (${table.textValue} IS NULL OR LENGTH(${table.textValue}) <= 2000)
        AND (${table.optionCodes} IS NULL OR CARDINALITY(${table.optionCodes}) >= 1)`,
    ),
    foreignKey({
      columns: [table.answerId, table.formId],
      foreignColumns: [signupAnswers.id, signupAnswers.formId],
      name: "signup_answer_values_answer_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.questionId, table.formId],
      foreignColumns: [signupFormQuestions.id, signupFormQuestions.formId],
      name: "signup_answer_values_question_fk",
    }).onDelete("cascade"),
    index("signup_answer_values_question_idx").on(table.questionId),
  ],
);

/**
 * The admin's own marks for the answers table («Связалась», «В чате»); «оплачено» is
 * built in.
 */
export const signupFormMarks = pgTable(
  "signup_form_marks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    formId: uuid("form_id")
      .notNull()
      .references(() => signupForms.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    position: integer("position").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    check(
      "signup_form_marks_label_check",
      sql`BTRIM(${table.label}) <> '' AND LENGTH(${table.label}) <= 40 AND ${table.position} >= 0`,
    ),
    uniqueIndex("signup_form_marks_form_label_idx").on(table.formId, table.label),
    uniqueIndex("signup_form_marks_id_form_idx").on(table.id, table.formId),
  ],
);

/** A ticked mark on an answer; the row's presence is the tick. */
export const signupAnswerMarks = pgTable(
  "signup_answer_marks",
  {
    answerId: uuid("answer_id").notNull(),
    markId: uuid("mark_id").notNull(),
    formId: uuid("form_id").notNull(),
    markedAt: timestamp("marked_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({
      columns: [table.answerId, table.markId],
      name: "signup_answer_marks_pk",
    }),
    foreignKey({
      columns: [table.answerId, table.formId],
      foreignColumns: [signupAnswers.id, signupAnswers.formId],
      name: "signup_answer_marks_answer_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.markId, table.formId],
      foreignColumns: [signupFormMarks.id, signupFormMarks.formId],
      name: "signup_answer_marks_mark_fk",
    }).onDelete("cascade"),
    index("signup_answer_marks_mark_idx").on(table.markId),
  ],
);

/* ---------- Client base ---------- */

/**
 * The admin's marks for people, one set for the whole base; a mark's colour follows its
 * position.
 */
export const customerMarks = pgTable(
  "customer_marks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    label: text("label").notNull(),
    position: integer("position").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    check(
      "customer_marks_label_check",
      sql`BTRIM(${table.label}) <> '' AND LENGTH(${table.label}) <= 40 AND ${table.position} >= 0`,
    ),
    uniqueIndex("customer_marks_label_idx").on(sql`lower(${table.label})`),
    uniqueIndex("customer_marks_position_idx").on(table.position),
  ],
);

/** A mark on a person's record; the row's presence is the tick. */
export const customerMarkLinks = pgTable(
  "customer_mark_links",
  {
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    markId: uuid("mark_id")
      .notNull()
      .references(() => customerMarks.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({
      columns: [table.customerId, table.markId],
      name: "customer_mark_links_pk",
    }),
    index("customer_mark_links_mark_idx").on(table.markId),
  ],
);

/**
 * What stays of a sign-up answer once it is gone by its retention date or with its
 * form: the form, the round, the day and whether it was paid. No contacts, no answers.
 */
export const customerFormTraces = pgTable(
  "customer_form_traces",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    formId: uuid("form_id").references(() => signupForms.id, { onDelete: "set null" }),
    formTitle: text("form_title").notNull(),
    roundLabel: text("round_label").notNull(),
    submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull(),
    paid: boolean("paid").notNull(),
    removedAt: timestamp("removed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("customer_form_traces_customer_idx").on(table.customerId)],
);

/** Two records the admin marked «Это разные люди»: their hint does not come back. */
export const customerDistinctPairs = pgTable(
  "customer_distinct_pairs",
  {
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    otherCustomerId: uuid("other_customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({
      columns: [table.customerId, table.otherCustomerId],
      name: "customer_distinct_pairs_pk",
    }),
    check(
      "customer_distinct_pairs_order_check",
      sql`${table.customerId} < ${table.otherCustomerId}`,
    ),
    index("customer_distinct_pairs_other_idx").on(table.otherCustomerId),
  ],
);

/**
 * A value from a form, a payment or a chat join that the admin turned down in the card
 * («отклонить»): it is no longer offered for that field. Kept as the card compares it:
 * trimmed, without «@», in lower case.
 */
export const customerDismissedValues = pgTable(
  "customer_dismissed_values",
  {
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    field: text("field")
      .notNull()
      .$type<"country" | "fullName" | "instagram" | "telegram">(),
    value: text("value").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({
      columns: [table.customerId, table.field, table.value],
      name: "customer_dismissed_values_pk",
    }),
    check(
      "customer_dismissed_values_field_check",
      sql`${table.field} IN ('country', 'fullName', 'instagram', 'telegram') AND BTRIM(${table.value}) <> '' AND LENGTH(${table.value}) <= 200`,
    ),
  ],
);

/**
 * The admin's own record of reaching a person: the channel, the day it happened (Warsaw)
 * and a short text. It goes with the person (ON DELETE CASCADE), so erasure and the
 * nightly cleanup take it too. Site events (purchases, forms, letters, chat joins) are
 * never copied here: the card reads them where they live.
 */
export const customerHistoryEntries = pgTable(
  "customer_history_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    channel: text("channel")
      .notNull()
      .$type<"email" | "in_person" | "instagram" | "other" | "telegram">(),
    happenedOn: date("happened_on", { mode: "string" }).notNull(),
    text: text("text").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index("customer_history_entries_customer_idx").on(
      table.customerId,
      table.happenedOn,
      table.createdAt,
    ),
    check(
      "customer_history_entries_check",
      sql`${table.channel} IN ('email', 'in_person', 'instagram', 'other', 'telegram') AND BTRIM(${table.text}) <> '' AND LENGTH(${table.text}) <= 500`,
    ),
  ],
);

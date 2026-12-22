"use client";

import { useSearchParams } from "next/navigation";
import { type FormEvent, useState } from "react";

import { AdminFrame } from "./components/app-frame";
import { BroadcastsTab } from "./components/broadcasts-tab";
import { UnsavedNoteDialog, type UnsavedWhat } from "./components/client-tools";
import { ClientsWorkspace } from "./components/clients-workspace";
import { HubWorkspace } from "./components/hub-workspace";
import {
  InviteLinkGeneratorCard,
  InviteLinkJournalCard,
} from "./components/invite-links-workspace";
import { LoginScreen } from "./components/login-screen";
import { OnlineGroupTab } from "./components/online-group-tab";
import { OperationsWorkspace } from "./components/operations-workspace";
import { OverviewWorkspace } from "./components/overview-workspace";
import { ClientLinksProvider } from "./components/person-link";
import { PurchasesWorkspace } from "./components/purchases-workspace";
import { SalesWorkspace } from "./components/sales-workspace";
import { SignupFormsWorkspace } from "./components/signup-forms-workspace";
import { SystemPulsePanel } from "./components/system-pulse-panel";
import { useAdminAuth } from "./hooks/use-admin-auth";
import { useBroadcastAdmin } from "./hooks/use-broadcast-admin";
import { useCohortsAdmin } from "./hooks/use-cohorts-admin";
import { useHubAdmin } from "./hooks/use-hub-admin";
import { useInviteLinksAdmin } from "./hooks/use-invite-links-admin";
import { useOnlineGroupAdmin } from "./hooks/use-online-group-admin";
import { useOperationsAdmin } from "./hooks/use-operations-admin";
import { useOverviewAdmin } from "./hooks/use-overview-admin";
import { usePurchasesAdmin } from "./hooks/use-purchases-admin";
import { useSalesAdmin } from "./hooks/use-sales-admin";
import { useSectionJumps } from "./hooks/use-section-jumps";
import { ADMIN_FEATURE_COPY, ADMIN_FEATURES } from "./lib/admin.constants";
import type { AdminFeatureId } from "./lib/admin.types";
import {
  type AnswerRef,
  clientCardHref,
  readAdminDeepLink,
  signupAnswerHref,
} from "./lib/admin-deep-link";
import { NO_FILTERS } from "./lib/client-list";
import { forgetList, rememberList } from "./lib/client-list-memory";
import {
  WorkspaceGrid,
  WorkspacePrimary,
  WorkspaceSecondary,
} from "./styles/workspace-shared.styles";
import { ConfirmDialog, ToastProvider } from "./ui/feedback";
import { StatusCallout } from "./ui/forms";
import { PageHeader, Stack } from "./ui/primitives";

export default function AdminPage() {
  return (
    <ToastProvider>
      <AdminApp />
    </ToastProvider>
  );
}

function AdminApp() {
  const deepLink = readAdminDeepLink(useSearchParams());
  const [activeId, setActiveId] = useState<AdminFeatureId>(deepLink.view || "overview");
  // «Формы записи» and «Клиенты» keep their own screens (a form, a card): choosing the
  // section again starts it over at the list, a jump inside it at what was asked for.
  const [visit, setVisit] = useState(0);
  const startOver = () => setVisit((current) => current + 1);
  // A form with unsaved edits, or a client note typed but not saved: leaving it from
  // the menu or the search asks first.
  const [formUnsaved, setFormUnsaved] = useState(false);
  const [noteUnsaved, setNoteUnsaved] = useState<{
    save: () => Promise<boolean>;
    what: UnsavedWhat;
  } | null>(null);
  // A client's card is open: the section's description steps aside for it.
  const [clientCardOpen, setClientCardOpen] = useState(false);
  const [savingNote, setSavingNote] = useState(false);
  const [pendingLeave, setPendingLeave] = useState<{
    go: () => void;
    stay?: () => void;
  } | null>(null);
  const leaveFormThen = (go: () => void, stay?: () => void) => {
    if (
      (activeId === "signup-forms" && formUnsaved) ||
      (activeId === "clients" && noteUnsaved)
    ) {
      setPendingLeave({ go, stay });
    } else go();
  };
  const leaveNow = () => {
    const leaving = pendingLeave;
    setPendingLeave(null);
    setFormUnsaved(false);
    setNoteUnsaved(null);
    leaving?.go();
  };
  const stayHere = () => {
    pendingLeave?.stay?.();
    setPendingLeave(null);
  };
  const jump = useSectionJumps({
    activeId,
    leaveThen: leaveFormThen,
    onShow: setActiveId,
    onShowAgain: startOver,
    unsaved: formUnsaved || noteUnsaved,
  });
  // The address names the section, so a reload stays in it.
  const show = (id: AdminFeatureId) => {
    window.history.replaceState(null, "", `?view=${id}`);
    setActiveId(id);
  };
  const navigate = (id: AdminFeatureId) =>
    leaveFormThen(() => {
      if (id === "signup-forms" || clientCardOpen) startOver();
      show(id);
    });
  const activeFeature =
    ADMIN_FEATURES.find((feature) => feature.id === activeId) ?? ADMIN_FEATURES[0];

  const auth = useAdminAuth();
  const { handleSessionExpired: onUnauthorized, isAuthorized } = auth;

  const overview = useOverviewAdmin({ isAuthorized, onUnauthorized });
  const inviteLinks = useInviteLinksAdmin({ isAuthorized, onUnauthorized });
  const onlineGroup = useOnlineGroupAdmin({
    isActive: activeId === "online-group",
    isAuthorized,
    onUnauthorized,
  });
  const cohorts = useCohortsAdmin({
    isActive: activeId === "online-group",
    isAuthorized,
    onUnauthorized,
  });
  const hub = useHubAdmin({
    isActive: activeId === "inspiration-hub",
    isAuthorized,
    onUnauthorized,
  });
  const broadcast = useBroadcastAdmin({
    isActive: activeId === "broadcasts",
    isAuthorized,
    onUnauthorized,
  });
  const purchases = usePurchasesAdmin({
    initialSearch: deepLink.purchasesSearch,
    isActive: activeId === "purchases",
    isAuthorized,
    onUnauthorized,
  });
  const operations = useOperationsAdmin({
    isActive: activeId === "operations",
    isAuthorized,
    onUnauthorized,
  });
  const sales = useSalesAdmin({
    isActive: activeId === "sales",
    isAuthorized,
    onUnauthorized,
  });

  if (!isAuthorized) {
    return (
      <LoginScreen
        authPassword={auth.authPassword}
        authStatus={auth.authStatus}
        isChecking={auth.isChecking}
        isSessionCheckUnavailable={auth.isSessionCheckUnavailable}
        isUnlocking={auth.isUnlocking}
        onPasswordChange={auth.setAuthPassword}
        onRetrySessionCheck={auth.retrySessionCheck}
        onSubmit={auth.submitUnlock}
      />
    );
  }

  const refreshOverview = () => void overview.load();

  const openPurchase = (query: string) =>
    jump("purchases", "?view=purchases", {
      before: () => void purchases.searchFor(query),
    });
  const openAnswer = (ref: AnswerRef) => jump("signup-forms", signupAnswerHref(ref));
  const clientLinks = {
    openClient: (key: string, backTo?: string) =>
      jump("clients", clientCardHref(key), { backTo, state: { clientCard: key } }),
    openCohortClients: (cohortId: string) =>
      jump("clients", "?view=clients", {
        before: () =>
          rememberList({
            filters: { ...NO_FILTERS, product: `cohort:${cohortId}` },
            lastSeen: "",
            offset: 0,
            tab: "all",
          }),
      }),
  };

  const handleGenerateSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void inviteLinks.generate();
  };

  const sectionDescription = ADMIN_FEATURE_COPY[activeFeature.id].description;

  return (
    <AdminFrame
      activeId={activeFeature.id}
      badges={overview.overview?.badges ?? {}}
      environment={overview.overview?.environment ?? null}
      isLoggingOut={auth.isLoggingOut}
      isRefreshingSession={auth.isRefreshingSession}
      isSessionCheckUnavailable={auth.isSessionCheckUnavailable}
      onLogout={() =>
        leaveFormThen(() =>
          auth.logout({
            onLoggedOut: () => {
              inviteLinks.resetForLogout();
              // The next one to sign in on this tab starts with a clean client list.
              forgetList();
            },
          }),
        )
      }
      onNavigate={navigate}
      onRefreshSession={() => auth.refreshSession({ after: inviteLinks.loadJournal })}
      onSearchPick={(target) => {
        if (target.kind === "person") clientLinks.openClient(target.key);
        else if (target.kind === "purchase") openPurchase(target.paymentIntentId);
        else openAnswer(target.ref);
      }}
      onUnauthorized={onUnauthorized}
    >
      <StatusCallout status={auth.authStatus} />

      <ClientLinksProvider value={clientLinks}>
        {activeFeature.id === "overview" ? (
          <OverviewWorkspace
            failed={overview.failed}
            isLoading={overview.isLoading}
            onNavigate={navigate}
            onRefresh={overview.load}
            onUnauthorized={onUnauthorized}
            overview={overview.overview}
          />
        ) : activeFeature.id === "online-group" ? (
          <OnlineGroupTab
            cohorts={cohorts}
            onProblemsChanged={refreshOverview}
            onUnauthorized={onUnauthorized}
            settings={onlineGroup}
          />
        ) : activeFeature.id === "signup-forms" ? (
          <SignupFormsWorkspace
            key={visit}
            onUnauthorized={onUnauthorized}
            onUnsavedChange={setFormUnsaved}
          />
        ) : activeFeature.id === "inspiration-hub" ? (
          <HubWorkspace
            failed={hub.failed}
            hub={hub.hub}
            isLoading={hub.isLoading}
            onOpenPurchase={openPurchase}
            onPreviewAtChange={hub.changePreviewAt}
            onRefresh={() => {
              void hub.load();
              refreshOverview();
            }}
            onReissue={hub.reissue}
            onUnauthorized={onUnauthorized}
            previewAt={hub.previewAt}
            reissued={hub.reissued}
            reissuing={hub.reissuing}
          />
        ) : (
          <Stack $gap={20}>
            <PageHeader
              title={activeFeature.label}
              description={
                activeFeature.id === "clients" && clientCardOpen
                  ? undefined
                  : sectionDescription
              }
            />

            {activeFeature.id === "sales" ? (
              <SalesWorkspace
                activeCampaignTitle={sales.activeCampaignTitle}
                isLoading={sales.isLoading}
                onRefresh={sales.load}
                onToggle={async (...args: Parameters<typeof sales.toggle>) => {
                  await sales.toggle(...args);
                  refreshOverview();
                }}
                products={sales.products}
                status={sales.status}
                updatingProductId={sales.updatingProductId}
              />
            ) : activeFeature.id === "invite-links" ? (
              <WorkspaceGrid>
                <WorkspacePrimary>
                  <InviteLinkGeneratorCard
                    adminLabel={inviteLinks.adminLabel}
                    choreoSelectOptions={inviteLinks.choreoSelectOptions}
                    generatedLink={inviteLinks.generatedLink}
                    generatorStatus={inviteLinks.status}
                    isGenerateDisabled={inviteLinks.isGenerateDisabled}
                    isGenerating={inviteLinks.isGenerating}
                    kind={inviteLinks.kind}
                    kindSelectOptions={inviteLinks.kindSelectOptions}
                    onAdminLabelChange={inviteLinks.setAdminLabel}
                    onChoreoSelectionChange={inviteLinks.selectChoreo}
                    onKindChange={inviteLinks.changeKind}
                    onSubmit={handleGenerateSubmit}
                    selectedChoreoKey={inviteLinks.selectedChoreoKey}
                  />
                </WorkspacePrimary>
                <WorkspaceSecondary>
                  <InviteLinkJournalCard
                    failed={inviteLinks.journalFailed}
                    isInitialLoading={inviteLinks.isJournalInitialLoading}
                    isLoading={inviteLinks.isJournalLoading}
                    links={inviteLinks.recentLinks}
                    onArchive={inviteLinks.archiveLink}
                    onRefresh={inviteLinks.refreshJournal}
                  />
                </WorkspaceSecondary>
              </WorkspaceGrid>
            ) : activeFeature.id === "broadcasts" ? (
              <BroadcastsTab
                firstTouch={{
                  audience: broadcast.audience,
                  confirmingGlobalLeadId: broadcast.confirmingGlobalLeadId,
                  failed: broadcast.failed,
                  isDisabled: broadcast.isDisabled,
                  isLoadingStats: broadcast.isLoading,
                  isSending: broadcast.isSending,
                  isUpdatingLeadId: broadcast.updatingLeadId,
                  onExclude: broadcast.exclude,
                  onGlobalExcludeCancel: () => broadcast.setConfirmingGlobalLeadId(""),
                  onGlobalExcludeRequest: broadcast.setConfirmingGlobalLeadId,
                  onRefresh: broadcast.load,
                  onSend: broadcast.send,
                  pendingCount: broadcast.pendingCount,
                  stats: broadcast.stats,
                  status: broadcast.status,
                }}
                isAuthorized={isAuthorized}
                onUnauthorized={onUnauthorized}
              />
            ) : activeFeature.id === "purchases" ? (
              <PurchasesWorkspace
                appliedSearch={purchases.appliedSearch}
                failed={purchases.failed}
                isDownloadingReport={purchases.isDownloadingReport}
                isLoading={purchases.isLoading}
                isSendingReport={purchases.isSendingReport}
                monthValue={purchases.monthValue}
                months={purchases.months}
                onClearSearch={purchases.clearSearch}
                onDownloadReport={purchases.downloadReport}
                onMonthChange={purchases.selectMonth}
                onRefresh={purchases.refresh}
                onResendEmail={purchases.resendEmail}
                onSearchInputChange={purchases.setSearchInput}
                onSendReport={purchases.sendReport}
                onSubmitSearch={purchases.submitSearch}
                onTerminalRecordedChange={async (
                  ...args: Parameters<typeof purchases.setTerminalRecorded>
                ) => {
                  await purchases.setTerminalRecorded(...args);
                  refreshOverview();
                }}
                previousSummary={purchases.previousSummary}
                products={purchases.products}
                purchases={purchases.purchases}
                reportStatus={purchases.reportStatus}
                resendingPaymentIntentId={purchases.resendingPaymentIntentId}
                searchInput={purchases.searchInput}
                status={purchases.status}
                summary={purchases.summary}
                updatingTerminalPaymentIntentId={
                  purchases.updatingTerminalPaymentIntentId
                }
              />
            ) : activeFeature.id === "clients" ? (
              <ClientsWorkspace
                key={visit}
                onCardChange={setClientCardOpen}
                onOpenAnswer={openAnswer}
                onOpenPurchase={openPurchase}
                onUnauthorized={onUnauthorized}
                onUnsavedChange={setNoteUnsaved}
              />
            ) : activeFeature.id === "operations" ? (
              <>
                <SystemPulsePanel onUnauthorized={onUnauthorized} />
                <OperationsWorkspace
                  isLoading={operations.isLoading}
                  onRefresh={operations.refresh}
                  onReissueAccess={operations.reissueAccess}
                  onTidy={operations.tidy}
                  onReplay={async (...args: Parameters<typeof operations.replay>) => {
                    await operations.replay(...args);
                    refreshOverview();
                  }}
                  reissuedLinks={operations.reissuedLinks}
                  reissuingPaymentIntentId={operations.reissuingPaymentIntentId}
                  replayingKey={operations.replayingKey}
                  snapshot={operations.snapshot}
                  status={operations.status}
                />
              </>
            ) : null}
          </Stack>
        )}
      </ClientLinksProvider>

      <ConfirmDialog
        confirmLabel="Уйти без сохранения"
        description="Изменения в форме записи не сохранены."
        onCancel={stayHere}
        onConfirm={leaveNow}
        open={pendingLeave !== null && activeId !== "clients"}
        title="Уйти без сохранения?"
        tone="danger"
      />
      <UnsavedNoteDialog
        busy={savingNote}
        onDiscard={leaveNow}
        onSave={() => {
          if (!noteUnsaved) return;
          setSavingNote(true);
          void noteUnsaved.save().then((saved) => {
            setSavingNote(false);
            if (saved) leaveNow();
          });
        }}
        onStay={stayHere}
        open={pendingLeave !== null && activeId === "clients"}
        what={noteUnsaved?.what}
      />
    </AdminFrame>
  );
}

import assert from "node:assert/strict";
import test from "node:test";

import { createInvitationToken } from "./link";
import {
  buildInvitationPayUrl,
  createInvitationPayToken,
  verifyInvitationPayToken,
} from "./pay-link";
import { readSettledInvitationId } from "./pay-metadata";
import { isPaidInvitation } from "./payment";

process.env.ACCESS_LINK_SECRET = "pay-link-unit-secret-0123456789abcdef";

const ID = "6f1c2a7e-9b1d-4c33-8a0e-1d2f3a4b5c6d";

test("a pay token names its invitation and nothing else signs for it", () => {
  const token = createInvitationPayToken(ID);
  assert.ok(token);
  assert.equal(verifyInvitationPayToken(token), ID);

  const [, signature = ""] = token.split(".");
  assert.equal(verifyInvitationPayToken(`${ID}.${signature.slice(1)}x`), null);
  assert.equal(
    verifyInvitationPayToken(`${"0".repeat(8)}${ID.slice(8)}.${signature}`),
    null,
  );
  assert.equal(verifyInvitationPayToken(`${token}.extra`), null);
  assert.equal(verifyInvitationPayToken(""), null);
  // The renewal page's link is signed for another purpose and opens no checkout.
  assert.equal(verifyInvitationPayToken(createInvitationToken(ID)), null);
});

test("a pay link has no date: the same token works whenever it is opened", () => {
  assert.equal(createInvitationPayToken(ID), createInvitationPayToken(ID));
  assert.equal(createInvitationPayToken("not-an-id"), null);
});

test("the pay link opens the checkout in the invitation's language", () => {
  const url = buildInvitationPayUrl(ID, "pl");
  assert.ok(url);
  assert.match(url, /\/pl\/payment\?invitation=/u);
  assert.equal(verifyInvitationPayToken(new URL(url).searchParams.get("invitation")), ID);
  assert.doesNotMatch(buildInvitationPayUrl(ID, null) ?? "", /\/(ru|en|pl)\//u);
});

test("a payment names its invitation only by a well-formed id", () => {
  assert.equal(readSettledInvitationId({ settles_invitation_id: ID.toUpperCase() }), ID);
  assert.equal(readSettledInvitationId({ settles_invitation_id: "x" }), null);
  assert.equal(readSettledInvitationId({}), null);
  assert.equal(readSettledInvitationId(null), null);
});

test("paid means paid on the site or past it, never awaited or given", () => {
  assert.equal(isPaidInvitation("paid_site"), true);
  assert.equal(isPaidInvitation("paid_offsite"), true);
  assert.equal(isPaidInvitation("awaiting"), false);
  assert.equal(isPaidInvitation("gift"), false);
  assert.equal(isPaidInvitation(null), false);
});

import type Stripe from "stripe";

import { isProductionDeployment } from "@/lib/deployment";

const allowTestModeNotifications = process.env.ALLOW_TEST_MODE_NOTIFICATIONS === "1";

export const shouldSendPurchaseSideEffectForEnvironment = (event: Stripe.Event) =>
  isProductionDeployment() || allowTestModeNotifications || event.livemode;

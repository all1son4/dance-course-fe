export type OnlineGroupIdentityReuseLookup =
  | {
      kind: "customer_id";
      value: string;
    }
  | {
      kind: "email_snapshot";
      value: string;
    };

export const getOnlineGroupIdentityReuseLookup = ({
  customerEmailSnapshot,
  customerId,
}: {
  customerEmailSnapshot: string | null;
  customerId: string | null;
}): OnlineGroupIdentityReuseLookup | null => {
  if (customerId) {
    return {
      kind: "customer_id",
      value: customerId,
    };
  }

  if (customerEmailSnapshot) {
    return {
      kind: "email_snapshot",
      value: customerEmailSnapshot,
    };
  }

  return null;
};

"use client";

import { createContext, ReactNode, useContext, useEffect, useRef, useState } from "react";

import { PaymentStore, type PaymentStoreInitialization } from "./payment-store";

const StoreContext = createContext<PaymentStore | null>(null);

/**
 * The checkout on screen. Switching the language re-mounts the whole page (the
 * locale is a route segment), and React builds the new provider before the old
 * one goes: the new store reads the buyer's form from this one.
 */
let mountedStore: PaymentStore | null = null;

export function StoreProvider({
  children,
  paymentInitialization,
}: {
  children: ReactNode;
  paymentInitialization: PaymentStoreInitialization;
}) {
  // One provider mount is one checkout session. This also makes the server HTML
  // and hydration start from the same authoritative catalogue snapshot instead
  // of reusing a browser-global store left by an earlier visit.
  const [store] = useState(() => {
    const nextStore = new PaymentStore(paymentInitialization);
    if (mountedStore) nextStore.continueFrom(mountedStore);
    return nextStore;
  });
  // A server refresh (the campaign end, a repriced offer) brings a new catalogue.
  const products = paymentInitialization.sellableProducts;
  const appliedProducts = useRef(products);

  useEffect(() => {
    mountedStore = store;

    return () => {
      if (mountedStore === store) mountedStore = null;
    };
  }, [store]);

  useEffect(() => {
    if (products === appliedProducts.current) return;

    appliedProducts.current = products;
    if (products) {
      store.setSellableProducts(products);
    } else {
      store.setCatalogUnavailable();
    }
  }, [products, store]);

  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}

export function usePaymentStore() {
  const store = useContext(StoreContext);
  if (!store) {
    throw new Error("StoreProvider is missing in React tree.");
  }

  return store;
}

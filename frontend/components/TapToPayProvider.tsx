import React, { useCallback } from 'react';
import { getStripeTerminalModule, isTapToPayNativeAvailable } from '../utils/tapToPay';
import { tapToPay as tapToPayApi } from '../services/api';
import { getActiveLocale } from '../utils/activeLocale';

type Props = {
  children: React.ReactElement | React.ReactElement[];
};

/**
 * Enveloppe StripeTerminalProvider uniquement si le module natif est présent
 * dans le binaire. Sur Web ou sur une ancienne installation recevant une OTA,
 * rend simplement les enfants sans aucun plantage.
 */
export default function TapToPayProvider({ children }: Props) {
  const fetchToken = useCallback(async (): Promise<string> => {
    const res = await tapToPayApi.createConnectionToken();
    return res.secret;
  }, []);

  if (!isTapToPayNativeAvailable()) {
    return <>{children}</>;
  }

  const sdk = getStripeTerminalModule();
  const StripeTerminalProvider = sdk?.StripeTerminalProvider;
  if (!StripeTerminalProvider) {
    return <>{children}</>;
  }

  return (
    <StripeTerminalProvider
      logLevel="none"
      tokenProvider={fetchToken}
      localeConfig={{ type: 'hardcoded', locale: getActiveLocale() } as any}
    >
      {children}
    </StripeTerminalProvider>
  );
}

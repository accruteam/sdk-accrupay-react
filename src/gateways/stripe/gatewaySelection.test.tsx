import { type ReactElement, useRef, useState } from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  waitForElementToBeRemoved,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AccruPay } from '../../AccruPay';
import { useAccruPay } from '../../context';
import { CardCVC, CardExpiry, CardNumber, CardholderName } from '../../fields';
import type { AccruPayRef } from '../../types';
import { TRANSACTION_PROVIDER } from '../../api/gql/graphql';
import { createStripeGraphQLFetch } from '../../test/mocks/stripeGraphQLFetch.mock';
import {
  STILL_LOADING_ACCOUNT_KEY,
  UNREACHABLE_ACCOUNT_KEY,
} from '../../test/mocks/stripeByPublicKey.mock';

vi.mock('@stripe/stripe-js', async () => {
  const { loadStripeByPublicKey } =
    await import('../../test/mocks/stripeByPublicKey.mock');
  return { loadStripe: loadStripeByPublicKey };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const MERCHANT_PUBLIC_ID = 'merchant_public_1';
const PRELOADED_ACCOUNT_KEY = 'pk_test_preloaded_account';
const SESSION_ACCOUNT_KEY = 'pk_test_session_account';
const SECOND_GATEWAY_ACCOUNT_KEY = 'pk_test_second_gateway_account';

const CheckoutStatus = () => {
  const { error, transactionSession } = useAccruPay();
  return (
    <>
      {transactionSession && <p>Session {transactionSession.id} loaded</p>}
      {error && <p role="alert">{error}</p>}
    </>
  );
};

const Checkout = ({
  transactionSessionId,
  preloadProvider,
  preloadMerchantTransactionProviderId,
}: {
  transactionSessionId?: string | null;
  preloadProvider?: TRANSACTION_PROVIDER;
  preloadMerchantTransactionProviderId?: string | null;
}) => {
  const accruPayRef = useRef<AccruPayRef>(null);
  const [paymentOutcome, setPaymentOutcome] = useState('');

  const pay = async () => {
    try {
      const result = await accruPayRef.current!.submitPayment();
      setPaymentOutcome(`Paid ${result.id}`);
    } catch (error) {
      setPaymentOutcome(`Failed ${(error as Error).message}`);
    }
  };

  return (
    <>
      <AccruPay
        ref={accruPayRef}
        merchantPublicId={MERCHANT_PUBLIC_ID}
        url="https://accrupay.test/graphql"
        preloadProvider={preloadProvider}
        preloadMerchantTransactionProviderId={
          preloadMerchantTransactionProviderId
        }
        transactionSessionId={transactionSessionId}
      >
        <CardholderName aria-label="Cardholder name" />
        <CardNumber />
        <CardExpiry />
        <CardCVC />
        <CheckoutStatus />
      </AccruPay>
      <button type="button" onClick={pay}>
        Pay
      </button>
      <p role="status">{paymentOutcome}</p>
    </>
  );
};

const findCardholderInput = () =>
  screen.findByRole('textbox', { name: 'Cardholder name' });

const waitForSessionForm = async (transactionSessionId: string) => {
  await screen.findByText(`Session ${transactionSessionId} loaded`);
  await act(async () => {});
};

const payWithCardholder = async (cardholderName?: string) => {
  if (cardholderName !== undefined) {
    fireEvent.change(screen.getByRole('textbox', { name: 'Cardholder name' }), {
      target: { value: cardholderName },
    });
  }
  fireEvent.click(screen.getByRole('button', { name: 'Pay' }));
  await waitFor(() =>
    expect(screen.getByRole('status').textContent).not.toBe(''),
  );
  return screen.getByRole('status').textContent;
};

const sessionOnAccount = (
  publicKey: string,
  transactionSessionId = 'session_1',
) => ({
  publicKey,
  transactionSessionId,
  clientSecret: `pi_${transactionSessionId}_secret_value`,
});

const renderStripePreloadWithCardholder = async (sessionPublicKey: string) => {
  vi.stubGlobal(
    'fetch',
    createStripeGraphQLFetch({
      preloadGateway: { publicKey: PRELOADED_ACCOUNT_KEY },
      sessionGateways: [sessionOnAccount(sessionPublicKey)],
    }).fetch,
  );
  const { rerender } = render(
    <Checkout preloadProvider={TRANSACTION_PROVIDER.STRIPE} />,
  );
  const preloadedCardholderInput = await findCardholderInput();
  fireEvent.change(preloadedCardholderInput, {
    target: { value: 'Ada Lovelace' },
  });
  return { rerender, preloadedCardholderInput };
};

const attachSession = async (rerender: (ui: ReactElement) => void) => {
  rerender(
    <Checkout
      preloadProvider={TRANSACTION_PROVIDER.STRIPE}
      transactionSessionId="session_1"
    />,
  );
  await waitForSessionForm('session_1');
};

describe('Stripe account used for the payment', () => {
  it('confirms with the session gateway account when no provider is preloaded', async () => {
    vi.stubGlobal(
      'fetch',
      createStripeGraphQLFetch({
        preloadGateway: { publicKey: PRELOADED_ACCOUNT_KEY },
        sessionGateways: [sessionOnAccount(SESSION_ACCOUNT_KEY)],
      }).fetch,
    );
    render(<Checkout transactionSessionId="session_1" />);
    await findCardholderInput();

    const paymentOutcome = await payWithCardholder('Ada Lovelace');

    expect(paymentOutcome).toBe(
      `Paid pi_confirmed_with_${SESSION_ACCOUNT_KEY}`,
    );
  });

  it('confirms with the session gateway account when the preloaded provider used another Stripe account', async () => {
    const { rerender } =
      await renderStripePreloadWithCardholder(SESSION_ACCOUNT_KEY);
    await attachSession(rerender);

    const paymentOutcome = await payWithCardholder('Ada Lovelace');

    expect(paymentOutcome).toBe(
      `Paid pi_confirmed_with_${SESSION_ACCOUNT_KEY}`,
    );
  });

  it('rebuilds the card form with empty fields when the session gateway uses another Stripe account', async () => {
    const { rerender, preloadedCardholderInput } =
      await renderStripePreloadWithCardholder(SESSION_ACCOUNT_KEY);

    await attachSession(rerender);

    expect(preloadedCardholderInput.isConnected).toBe(false);
    expect(
      (
        screen.getByRole('textbox', {
          name: 'Cardholder name',
        }) as HTMLInputElement
      ).value,
    ).toBe('');
  });

  it('keeps the card form and its values when the session gateway uses the preloaded Stripe account', async () => {
    const { rerender, preloadedCardholderInput } =
      await renderStripePreloadWithCardholder(PRELOADED_ACCOUNT_KEY);

    await attachSession(rerender);

    const sessionCardholderInput = screen.getByRole('textbox', {
      name: 'Cardholder name',
    }) as HTMLInputElement;

    expect(sessionCardholderInput).toBe(preloadedCardholderInput);
    expect(sessionCardholderInput.value).toBe('Ada Lovelace');
  });

  it('confirms with the preloaded Stripe account when the session gateway uses it', async () => {
    const { rerender } = await renderStripePreloadWithCardholder(
      PRELOADED_ACCOUNT_KEY,
    );
    await attachSession(rerender);

    const paymentOutcome = await payWithCardholder();

    expect(paymentOutcome).toBe(
      `Paid pi_confirmed_with_${PRELOADED_ACCOUNT_KEY}`,
    );
  });

  it('confirms with the session gateway account when the preload used a gateway id of another Stripe account', async () => {
    const graphQLFetch = createStripeGraphQLFetch({
      preloadGateway: { publicKey: PRELOADED_ACCOUNT_KEY },
      preloadGatewaysById: {
        merchant_transaction_provider_2: {
          publicKey: SECOND_GATEWAY_ACCOUNT_KEY,
        },
      },
      sessionGateways: [sessionOnAccount(SESSION_ACCOUNT_KEY)],
    });
    vi.stubGlobal('fetch', graphQLFetch.fetch);
    const { rerender } = render(
      <Checkout
        preloadProvider={TRANSACTION_PROVIDER.STRIPE}
        preloadMerchantTransactionProviderId="merchant_transaction_provider_2"
      />,
    );
    await findCardholderInput();
    rerender(
      <Checkout
        preloadProvider={TRANSACTION_PROVIDER.STRIPE}
        preloadMerchantTransactionProviderId="merchant_transaction_provider_2"
        transactionSessionId="session_1"
      />,
    );
    await waitForSessionForm('session_1');

    const paymentOutcome = await payWithCardholder('Ada Lovelace');

    expect(paymentOutcome).toBe(
      `Paid pi_confirmed_with_${SESSION_ACCOUNT_KEY}`,
    );
    expect(graphQLFetch.requests.map(request => request.variables)).toEqual([
      {
        merchantPublicId: MERCHANT_PUBLIC_ID,
        transactionProvider: TRANSACTION_PROVIDER.STRIPE,
        merchantTransactionProviderId: 'merchant_transaction_provider_2',
      },
      {
        merchantPublicId: MERCHANT_PUBLIC_ID,
        transactionSessionId: 'session_1',
      },
    ]);
  });

  it('saves the card with the session gateway account for an add-payment-method session on another Stripe account', async () => {
    vi.stubGlobal(
      'fetch',
      createStripeGraphQLFetch({
        preloadGateway: { publicKey: PRELOADED_ACCOUNT_KEY },
        sessionGateways: [
          {
            ...sessionOnAccount(SESSION_ACCOUNT_KEY),
            action: 'ADD_PAYMENT_METHOD',
          },
        ],
      }).fetch,
    );
    const { rerender } = render(
      <Checkout preloadProvider={TRANSACTION_PROVIDER.STRIPE} />,
    );
    await findCardholderInput();
    rerender(
      <Checkout
        preloadProvider={TRANSACTION_PROVIDER.STRIPE}
        transactionSessionId="session_1"
      />,
    );
    await waitForSessionForm('session_1');

    const paymentOutcome = await payWithCardholder('Ada Lovelace');

    expect(paymentOutcome).toBe(
      `Paid seti_confirmed_with_${SESSION_ACCOUNT_KEY}`,
    );
  });

  it('confirms with the new session gateway account when the session changes to another Stripe account', async () => {
    vi.stubGlobal(
      'fetch',
      createStripeGraphQLFetch({
        preloadGateway: { publicKey: PRELOADED_ACCOUNT_KEY },
        sessionGateways: [
          sessionOnAccount(PRELOADED_ACCOUNT_KEY, 'session_1'),
          sessionOnAccount(SESSION_ACCOUNT_KEY, 'session_2'),
        ],
      }).fetch,
    );
    const { rerender } = render(<Checkout transactionSessionId="session_1" />);
    await findCardholderInput();
    rerender(<Checkout transactionSessionId="session_2" />);
    await waitForSessionForm('session_2');

    const paymentOutcome = await payWithCardholder('Ada Lovelace');

    expect(paymentOutcome).toBe(
      `Paid pi_confirmed_with_${SESSION_ACCOUNT_KEY}`,
    );
  });

  it('confirms with the latest session gateway account when an earlier session gateway account was still loading', async () => {
    vi.stubGlobal(
      'fetch',
      createStripeGraphQLFetch({
        preloadGateway: { publicKey: PRELOADED_ACCOUNT_KEY },
        sessionGateways: [
          sessionOnAccount(STILL_LOADING_ACCOUNT_KEY, 'session_1'),
          sessionOnAccount(SESSION_ACCOUNT_KEY, 'session_2'),
        ],
      }).fetch,
    );
    const { rerender } = render(
      <Checkout preloadProvider={TRANSACTION_PROVIDER.STRIPE} />,
    );
    const preloadedCardholderInput = await findCardholderInput();
    rerender(
      <Checkout
        preloadProvider={TRANSACTION_PROVIDER.STRIPE}
        transactionSessionId="session_1"
      />,
    );
    await waitForElementToBeRemoved(preloadedCardholderInput);
    rerender(
      <Checkout
        preloadProvider={TRANSACTION_PROVIDER.STRIPE}
        transactionSessionId="session_2"
      />,
    );
    await findCardholderInput();

    const paymentOutcome = await payWithCardholder('Ada Lovelace');

    expect(paymentOutcome).toBe(
      `Paid pi_confirmed_with_${SESSION_ACCOUNT_KEY}`,
    );
  });

  it('refuses to pay while the session gateway Stripe account is still loading', async () => {
    vi.stubGlobal(
      'fetch',
      createStripeGraphQLFetch({
        preloadGateway: { publicKey: PRELOADED_ACCOUNT_KEY },
        sessionGateways: [sessionOnAccount(STILL_LOADING_ACCOUNT_KEY)],
      }).fetch,
    );
    const { rerender } = render(
      <Checkout preloadProvider={TRANSACTION_PROVIDER.STRIPE} />,
    );
    const preloadedCardholderInput = await findCardholderInput();
    fireEvent.change(preloadedCardholderInput, {
      target: { value: 'Ada Lovelace' },
    });
    rerender(
      <Checkout
        preloadProvider={TRANSACTION_PROVIDER.STRIPE}
        transactionSessionId="session_1"
      />,
    );
    await waitForElementToBeRemoved(preloadedCardholderInput);

    const paymentOutcome = await payWithCardholder();

    expect(paymentOutcome).toBe('Failed Payment provider not ready');
  });
});

describe('preloadMerchantTransactionProviderId', () => {
  it('sends the preloaded gateway id as merchantTransactionProviderId in the base config request', async () => {
    const graphQLFetch = createStripeGraphQLFetch({
      preloadGateway: { publicKey: PRELOADED_ACCOUNT_KEY },
    });
    vi.stubGlobal('fetch', graphQLFetch.fetch);

    render(
      <Checkout
        preloadProvider={TRANSACTION_PROVIDER.STRIPE}
        preloadMerchantTransactionProviderId="merchant_transaction_provider_2"
      />,
    );
    await findCardholderInput();

    expect(graphQLFetch.requests.map(request => request.variables)).toEqual([
      {
        merchantPublicId: MERCHANT_PUBLIC_ID,
        transactionProvider: TRANSACTION_PROVIDER.STRIPE,
        merchantTransactionProviderId: 'merchant_transaction_provider_2',
      },
    ]);
  });

  it('omits merchantTransactionProviderId when only the provider is preloaded', async () => {
    const graphQLFetch = createStripeGraphQLFetch({
      preloadGateway: { publicKey: PRELOADED_ACCOUNT_KEY },
    });
    vi.stubGlobal('fetch', graphQLFetch.fetch);

    render(<Checkout preloadProvider={TRANSACTION_PROVIDER.STRIPE} />);
    await findCardholderInput();

    expect(graphQLFetch.requests.map(request => request.variables)).toEqual([
      {
        merchantPublicId: MERCHANT_PUBLIC_ID,
        transactionProvider: TRANSACTION_PROVIDER.STRIPE,
      },
    ]);
  });

  it('rebuilds the card form for the new gateway when the preloaded gateway id changes to another Stripe account', async () => {
    const graphQLFetch = createStripeGraphQLFetch({
      preloadGateway: { publicKey: PRELOADED_ACCOUNT_KEY },
      preloadGatewaysById: {
        merchant_transaction_provider_3: { publicKey: SESSION_ACCOUNT_KEY },
      },
    });
    vi.stubGlobal('fetch', graphQLFetch.fetch);
    const { rerender } = render(
      <Checkout preloadProvider={TRANSACTION_PROVIDER.STRIPE} />,
    );
    const preloadedCardholderInput = await findCardholderInput();

    rerender(
      <Checkout
        preloadProvider={TRANSACTION_PROVIDER.STRIPE}
        preloadMerchantTransactionProviderId="merchant_transaction_provider_3"
      />,
    );
    await waitFor(() => expect(graphQLFetch.requests).toHaveLength(2));
    await act(async () => {});
    await findCardholderInput();

    expect(preloadedCardholderInput.isConnected).toBe(false);
    expect(graphQLFetch.requests.map(request => request.variables)).toEqual([
      {
        merchantPublicId: MERCHANT_PUBLIC_ID,
        transactionProvider: TRANSACTION_PROVIDER.STRIPE,
      },
      {
        merchantPublicId: MERCHANT_PUBLIC_ID,
        transactionProvider: TRANSACTION_PROVIDER.STRIPE,
        merchantTransactionProviderId: 'merchant_transaction_provider_3',
      },
    ]);
  });

  it('shows the API error and no card form when the API refuses the preloaded gateway id', async () => {
    vi.stubGlobal(
      'fetch',
      createStripeGraphQLFetch({
        preloadGateway: { publicKey: PRELOADED_ACCOUNT_KEY },
        rejectedPreloadGatewayMessagesById: {
          merchant_transaction_provider_disabled:
            'Transaction provider not enabled.',
        },
      }).fetch,
    );

    render(
      <Checkout
        preloadProvider={TRANSACTION_PROVIDER.STRIPE}
        preloadMerchantTransactionProviderId="merchant_transaction_provider_disabled"
      />,
    );

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Transaction provider not enabled.',
    );
    expect(
      screen.queryByRole('textbox', { name: 'Cardholder name' }),
    ).toBeNull();
  });

  it('preloads the gateway by id alone and confirms with the session gateway account', async () => {
    const graphQLFetch = createStripeGraphQLFetch({
      preloadGateway: { publicKey: PRELOADED_ACCOUNT_KEY },
      preloadGatewaysById: {
        merchant_transaction_provider_2: {
          publicKey: SECOND_GATEWAY_ACCOUNT_KEY,
        },
      },
      sessionGateways: [sessionOnAccount(SESSION_ACCOUNT_KEY)],
    });
    vi.stubGlobal('fetch', graphQLFetch.fetch);
    const { rerender } = render(
      <Checkout preloadMerchantTransactionProviderId="merchant_transaction_provider_2" />,
    );
    await findCardholderInput();
    rerender(
      <Checkout
        preloadMerchantTransactionProviderId="merchant_transaction_provider_2"
        transactionSessionId="session_1"
      />,
    );
    await waitForSessionForm('session_1');

    const paymentOutcome = await payWithCardholder('Ada Lovelace');

    expect(paymentOutcome).toBe(
      `Paid pi_confirmed_with_${SESSION_ACCOUNT_KEY}`,
    );
    expect(graphQLFetch.requests.map(request => request.variables)).toEqual([
      {
        merchantPublicId: MERCHANT_PUBLIC_ID,
        merchantTransactionProviderId: 'merchant_transaction_provider_2',
      },
      {
        merchantPublicId: MERCHANT_PUBLIC_ID,
        transactionSessionId: 'session_1',
      },
    ]);
  });

  it('reports that a session or provider is required and requests nothing when nothing is preloaded', async () => {
    const graphQLFetch = createStripeGraphQLFetch({
      preloadGateway: { publicKey: PRELOADED_ACCOUNT_KEY },
    });
    vi.stubGlobal('fetch', graphQLFetch.fetch);

    render(<Checkout />);

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Transaction session ID or provider must be provided',
    );
    expect(graphQLFetch.requests).toHaveLength(0);
  });
});

describe('Stripe gateway configuration failures', () => {
  it.each([
    ['has no Stripe public key', ''],
    ['cannot load Stripe.js', UNREACHABLE_ACCOUNT_KEY],
  ])(
    'removes the card form and refuses to pay when the newly selected gateway %s',
    async (_failure, failingPublicKey) => {
      vi.stubGlobal(
        'fetch',
        createStripeGraphQLFetch({
          preloadGateway: { publicKey: PRELOADED_ACCOUNT_KEY },
          preloadGatewaysById: {
            merchant_transaction_provider_failing: {
              publicKey: failingPublicKey,
            },
          },
        }).fetch,
      );
      const { rerender } = render(
        <Checkout preloadProvider={TRANSACTION_PROVIDER.STRIPE} />,
      );
      const preloadedCardholderInput = await findCardholderInput();
      rerender(
        <Checkout
          preloadProvider={TRANSACTION_PROVIDER.STRIPE}
          preloadMerchantTransactionProviderId="merchant_transaction_provider_failing"
        />,
      );
      await waitForElementToBeRemoved(preloadedCardholderInput);
      await act(async () => {});

      const paymentOutcome = await payWithCardholder();

      expect(paymentOutcome).toBe('Failed Payment provider not ready');
      expect(
        screen.queryByRole('textbox', { name: 'Cardholder name' }),
      ).toBeNull();
    },
  );
});

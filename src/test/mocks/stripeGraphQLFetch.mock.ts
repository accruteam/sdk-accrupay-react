type GraphQLRequestBody = {
  operationName: string;
  variables: Record<string, unknown>;
};

type StripeGatewayAccount = {
  publicKey: string;
};

type StripeSessionGateway = StripeGatewayAccount & {
  transactionSessionId: string;
  clientSecret: string;
  action?: 'PAYMENT' | 'ADD_PAYMENT_METHOD';
};

const stripeBaseConfig = ({ publicKey }: StripeGatewayAccount) => ({
  __typename: 'MerchantClientTransactionSessionGenericBaseConfig',
  provider: 'STRIPE',
  publicKey,
});

const stripeTransactionSession = ({
  transactionSessionId,
  clientSecret,
  action = 'PAYMENT',
}: StripeSessionGateway) => ({
  __typename: 'MerchantClientTransactionSession',
  id: transactionSessionId,
  kind: 'CLIENT',
  action,
  status: 'PENDING',
  providerCode: null,
  providerStatus: null,
  providerError: null,
  providerLastSyncedAt: null,
  providerLastVerifiedAt: null,
  token: clientSecret,
  tokenExpiresAt: null,
  payload: null,
  amount: '1000',
  currency: 'USD',
  merchantInternalCustomerCode: 'customer_1',
  merchantInternalTransactionCode: 'order_1',
  startedAt: null,
  completedAt: null,
  canceledAt: null,
  storePaymentMethod: false,
  transactionProviderId: 'merchant_transaction_provider_session',
  paymentMethodId: null,
  paymentPlanId: null,
  createdAt: '2026-12-18T00:00:00.000Z',
  updatedAt: '2026-12-18T00:00:00.000Z',
  deviceId: null,
  deviceIp: null,
  deviceBrowser: null,
  deviceOS: null,
  deviceName: null,
  deviceType: null,
  billingFirstName: null,
  billingLastName: null,
  billingEmail: null,
  billingPhone: null,
  billingAddressLine1: null,
  billingAddressLine2: null,
  billingAddressCity: null,
  billingAddressState: null,
  billingAddressCountry: null,
  billingAddressPostalCode: null,
  shippingFirstName: null,
  shippingLastName: null,
  shippingEmail: null,
  shippingPhone: null,
  shippingAddressLine1: null,
  shippingAddressLine2: null,
  shippingAddressCity: null,
  shippingAddressState: null,
  shippingAddressCountry: null,
  shippingAddressPostalCode: null,
  userFirstName: null,
  userLastName: null,
  userEmail: null,
  userPhone: null,
  userBirthDate: null,
  userLocale: null,
  userLegalIdentifier: null,
  userLegalIdentifierType: null,
  userAddressLine1: null,
  userAddressLine2: null,
  userAddressCity: null,
  userAddressState: null,
  userAddressCountry: null,
  userAddressPostalCode: null,
  transactionProvider: {
    __typename: 'MerchantTransactionProvider',
    id: 'merchant_transaction_provider_session',
    provider: 'STRIPE',
    providerCode: null,
    status: 'ENABLED',
    applicationId: null,
    merchantId: 'merchant_1',
    createdAt: '2026-12-18T00:00:00.000Z',
    updatedAt: '2026-12-18T00:00:00.000Z',
  },
});

export const createStripeGraphQLFetch = ({
  preloadGateway,
  preloadGatewaysById = {},
  rejectedPreloadGatewayMessagesById = {},
  sessionGateways = [],
}: {
  preloadGateway: StripeGatewayAccount;
  preloadGatewaysById?: Record<string, StripeGatewayAccount>;
  rejectedPreloadGatewayMessagesById?: Record<string, string>;
  sessionGateways?: StripeSessionGateway[];
}) => {
  const requests: GraphQLRequestBody[] = [];

  const responseDataByOperation: Record<
    string,
    (variables: Record<string, unknown>) => unknown
  > = {
    ClientPublicTransactionSessionBaseConfig: variables => ({
      clientPublicTransactionSessionBaseConfig: {
        __typename: 'MerchantClientTransactionSessionBaseConfig',
        provider: 'STRIPE',
        data: stripeBaseConfig(
          preloadGatewaysById[
            String(variables.merchantTransactionProviderId)
          ] ?? preloadGateway,
        ),
      },
    }),
    ClientPublicTransactionSession: variables => {
      const requestedSessionGateway = sessionGateways.find(
        gateway =>
          gateway.transactionSessionId === variables.transactionSessionId,
      );
      if (!requestedSessionGateway) {
        throw new Error('No session gateway configured');
      }
      return {
        clientPublicTransactionSession: {
          __typename: 'MerchantClientPublicTransactionSessionData',
          provider: 'STRIPE',
          baseConfig: stripeBaseConfig(requestedSessionGateway),
          transactionSession: stripeTransactionSession(requestedSessionGateway),
        },
      };
    },
  };

  const fetch = async (_input: unknown, init?: { body?: unknown }) => {
    const body = JSON.parse(String(init?.body)) as GraphQLRequestBody;
    requests.push(body);
    const rejectionMessage =
      rejectedPreloadGatewayMessagesById[
        String(body.variables.merchantTransactionProviderId)
      ];
    if (rejectionMessage) {
      return new Response(
        JSON.stringify({ data: null, errors: [{ message: rejectionMessage }] }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    const data = responseDataByOperation[body.operationName](body.variables);
    return new Response(JSON.stringify({ data }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };

  return { fetch, requests };
};

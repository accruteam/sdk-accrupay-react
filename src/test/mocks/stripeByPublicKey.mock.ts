export const STILL_LOADING_ACCOUNT_KEY = 'pk_test_still_loading_account';
export const UNREACHABLE_ACCOUNT_KEY = 'pk_test_unreachable_account';

type ElementEventHandler = (element: FakeStripeElement) => void;

type FakeStripeElement = {
  mount: () => void;
  destroy: () => void;
  update: () => void;
  on: (event: string, handler: ElementEventHandler) => void;
  off: () => void;
};

const createStripeByPublicKey = (publicKey: string) => {
  const createdElements = new Map<string, FakeStripeElement>();

  const elements = {
    create: (elementType: string) => {
      const element: FakeStripeElement = {
        mount: () => {},
        destroy: () => {},
        update: () => {},
        on: (event, handler) => {
          if (event === 'ready') handler(element);
        },
        off: () => {},
      };
      createdElements.set(elementType, element);
      return element;
    },
    getElement: (component: { __elementType?: string }) =>
      createdElements.get(component.__elementType ?? '') ?? null,
    update: () => {},
  };

  return {
    elements: () => elements,
    createToken: async () => ({}),
    createPaymentMethod: async () => ({}),
    confirmCardPayment: async (clientSecret: string) => ({
      paymentIntent: {
        id: `pi_confirmed_with_${publicKey}`,
        client_secret: clientSecret,
        status: 'succeeded',
      },
    }),
    confirmCardSetup: async (clientSecret: string) => ({
      setupIntent: {
        id: `seti_confirmed_with_${publicKey}`,
        client_secret: clientSecret,
        status: 'succeeded',
      },
    }),
  };
};

export const loadStripeByPublicKey = (publicKey: string) => {
  if (publicKey === STILL_LOADING_ACCOUNT_KEY) {
    return new Promise<never>(() => {});
  }
  if (publicKey === UNREACHABLE_ACCOUNT_KEY) {
    return Promise.reject(new Error('Stripe.js could not be reached'));
  }
  return Promise.resolve(createStripeByPublicKey(publicKey));
};

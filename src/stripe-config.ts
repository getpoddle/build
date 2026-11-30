export interface StripeProduct {
  id: string;
  monthlyPriceId: string;
  annualPriceId: string;
  name: string;
  description: string;
  mode: 'subscription' | 'payment';
}

/**
 * Legacy subscription price IDs, retained only to label existing customers'
 * active subscriptions (e.g. in the billing portal entry point). Self-serve
 * purchase is disabled: Poddle AI is licensed per organization via the
 * enterprise sales team. No monetary values are stored or displayed.
 */
export const STRIPE_PRODUCTS: StripeProduct[] = [
  {
    id: 'prod_UYgnADbpMs1fyz',
    monthlyPriceId: 'price_1U0R9RFKEEYiEgTrWR6cUt3g',
    annualPriceId: 'price_1UCHrlFKEEYiEgTrzQaengEV',
    name: 'Team',
    description: 'Legacy team licence',
    mode: 'subscription',
  },
  {
    id: 'prod_UYhkfi8tsa4NJu',
    monthlyPriceId: 'price_1U0RAeFKEEYiEgTrMMbnoLA8',
    annualPriceId: 'price_1UCHpKFKEEYiEgTr0tR2rp29',
    name: 'Business',
    description: 'Legacy business licence',
    mode: 'subscription',
  },
];

export function getProductByPriceId(priceId: string): StripeProduct | undefined {
  return STRIPE_PRODUCTS.find(p => p.monthlyPriceId === priceId || p.annualPriceId === priceId);
}

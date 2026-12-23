// Read before Nest loads .env so rollout is explicit in the API process environment.
export const discountEntryEnabled = process.env.CHECKOUT_DISCOUNTS === 'true';

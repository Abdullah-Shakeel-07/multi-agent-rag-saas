export function stripeCheckoutUrl(value: string): string {
  const url = new URL(value);
  if (url.origin !== "https://checkout.stripe.com" || url.username || url.password) {
    throw new Error("The API returned an invalid Stripe checkout URL.");
  }
  return url.href;
}

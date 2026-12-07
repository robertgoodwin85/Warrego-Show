import Stripe from "stripe";

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
const endpointSecret = process.env.STRIPE_WEBHOOK_SECRET;

const SUPABASE_URL = "https://gtrrqsnesloxowlzrloc.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imd0cnJxc25lc2xveG93bHpybG9jIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODI4MTQwMDAsImV4cCI6MjA5ODM5MDAwMH0.ZHmR-e1fY1Ctsb2ZhZxyXDaM70D9ssLACFQykV4YD_U";

export const handler = async (event) => {
  const sig = event.headers["stripe-signature"];
  let stripeEvent;
  try {
    stripeEvent = stripe.webhooks.constructEvent(event.body, sig, endpointSecret);
  } catch (err) {
    console.error("Webhook signature verification failed.", err.message);
    return { statusCode: 400, body: `Webhook Error: ${err.message}` };
  }

  if (stripeEvent.type === "checkout.session.completed") {
    const session = stripeEvent.data.object;

    // Agistment/training deposit: mark the booking paid and stop — don't touch show payments.
    if (session.metadata?.kind === "agistment_deposit") {
      const bookingId = session.metadata.bookingId;
      try {
        const res = await fetch(`${SUPABASE_URL}/rest/v1/property_bookings?id=eq.${encodeURIComponent(bookingId)}`, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            "apikey": SUPABASE_ANON_KEY,
            "Authorization": `Bearer ${SUPABASE_ANON_KEY}`,
            "Prefer": "return=minimal",
          },
          body: JSON.stringify({ deposit_paid: true, deposit_paid_at: new Date().toISOString(), deposit_amount: (session.amount_total || 0) / 100 }),
        });
        if (!res.ok) {
          console.error("Supabase deposit update failed:", res.status, await res.text());
          return { statusCode: 500, body: "Failed to record deposit" };
        }
      } catch (err) {
        console.error("Failed to record deposit:", err);
        return { statusCode: 500, body: "Failed to record deposit" };
      }
      return { statusCode: 200, body: JSON.stringify({ received: true }) };
    }

    const userId = session.client_reference_id;
    const amountPaidThisSession = (session.amount_total || 0) / 100; // Stripe amounts are in cents

    if (userId) {
      try {
        // Fetch the amount already recorded for this client so a repeat
        // Stripe payment (e.g. someone paying the remainder after adding
        // entries) adds to their total instead of overwriting it.
        let existingAmount = 0;
        const existingRes = await fetch(`${SUPABASE_URL}/rest/v1/payments?user_id=eq.${userId}&select=amount_paid`, {
          headers: {
            "apikey": SUPABASE_ANON_KEY,
            "Authorization": `Bearer ${SUPABASE_ANON_KEY}`,
          },
        });
        if (existingRes.ok) {
          const rows = await existingRes.json();
          existingAmount = Number(rows?.[0]?.amount_paid) || 0;
        }

        const res = await fetch(`${SUPABASE_URL}/rest/v1/payments`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "apikey": SUPABASE_ANON_KEY,
            "Authorization": `Bearer ${SUPABASE_ANON_KEY}`,
            "Prefer": "resolution=merge-duplicates,return=representation",
          },
          body: JSON.stringify({
            user_id: userId,
            paid: true,
            status: "confirmed",
            paid_at: new Date().toISOString(),
            amount_paid: existingAmount + amountPaidThisSession,
          }),
        });
        if (!res.ok) {
          const text = await res.text();
          console.error("Supabase update failed:", res.status, text);
          return { statusCode: 500, body: "Failed to record payment" };
        }
      } catch (err) {
        console.error("Failed to update Supabase payment:", err);
        return { statusCode: 500, body: "Failed to record payment" };
      }
    }
  }

  return { statusCode: 200, body: JSON.stringify({ received: true }) };
};

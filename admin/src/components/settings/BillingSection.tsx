"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  useCompanyAppSelector,
  useCompanyAppDispatch,
} from "@/hooks/company/useCompanyAuth";
import { updateCompanyInfo } from "@/store/company/slices/companyAuthSlice";
import type { Company } from "@/types/auth";
import {
  createCheckout,
  cancelSubscription,
  resumeSubscription,
  clearBillingError,
} from "@/store/company/slices/billingSlice";
import { Icons } from "@/components/ui";
import IOSLoader from "@/components/ui/IOSLoader";
import { usePlan } from "@/hooks/usePlan";
import { companyApi } from "@/utils/company/api";
import { isAxiosError } from "axios";

const PRO_FEATURES = [
  "Upload documents (PDF, DOCX)",
  "Choose your AI model",
  "Custom tone & instructions",
  "Embed widget customization",
  "User portal with login & history",
];

function billingError(error: unknown, fallback: string) {
  if (typeof error === "string") return error;
  if (isAxiosError(error) && typeof error.response?.data?.detail === "string") {
    return error.response.data.detail;
  }
  return error instanceof Error ? error.message : fallback;
}

export default function BillingSection() {
  const dispatch = useCompanyAppDispatch();
  const { isPro, isFree, isCancelled, subscriptionEndsAt, subscriptionRenewsAt } = usePlan();
  const { checkoutLoading, loading: billingLoading } = useCompanyAppSelector(
    (state) => state.billing,
  );

  const [billingSuccess, setBillingSuccess] = useState(false);
  const [billingActivating, setBillingActivating] = useState(false);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const upgradeClickedRef = useRef(false);

  const refreshCompany = useCallback(async (signal?: AbortSignal) => {
    const { data } = await companyApi.get<{ company: Company }>("/auth/company/profile", { signal });
    if (!signal?.aborted) dispatch(updateCompanyInfo(data.company));
  }, [dispatch]);

  useEffect(() => {
    const url = new URL(window.location.href);
    const sessionId = url.searchParams.get("session_id");
    if (url.searchParams.get("billing") !== "success" || !sessionId) return;

    const controller = new AbortController();
    setBillingActivating(true);
    setError(null);

    async function confirm() {
      try {
        const { data } = await companyApi.post<{ active: boolean }>(
          "/billing/checkout/confirm",
          { session_id: sessionId },
          { signal: controller.signal },
        );
        if (!data.active) {
          throw new Error("Stripe is still processing this checkout. Reload Settings to check again.");
        }
        await refreshCompany(controller.signal);
        if (controller.signal.aborted) return;

        url.searchParams.delete("billing");
        url.searchParams.delete("session_id");
        window.history.replaceState(window.history.state, "", url);
        setBillingSuccess(true);
      } catch (error: unknown) {
        if (!controller.signal.aborted) setError(billingError(error, "Couldn’t confirm your checkout."));
      } finally {
        if (!controller.signal.aborted) setBillingActivating(false);
      }
    }

    void confirm();
    return () => controller.abort();
  }, [refreshCompany]);

  // ── Handlers ───────────────────────────────────────────────────────

  const handleUpgrade = useCallback(async () => {
    if (upgradeClickedRef.current || checkoutLoading) return;
    upgradeClickedRef.current = true;
    setError(null);

    try {
      dispatch(clearBillingError());
      const result = await dispatch(createCheckout()).unwrap();

      window.location.href = result.checkout_url;
    } catch (error: unknown) {
      setError(billingError(error, "Failed to start checkout. Please try again."));
      upgradeClickedRef.current = false;
    }
  }, [dispatch, checkoutLoading]);

  const handleCancel = useCallback(async () => {
    setError(null);
    try {
      await dispatch(cancelSubscription()).unwrap();
      setShowCancelConfirm(false);
      await refreshCompany();
    } catch (error: unknown) {
      setError(billingError(error, "Failed to cancel subscription. Please try again."));
    }
  }, [dispatch, refreshCompany]);

  const handleResume = useCallback(async () => {
    setError(null);
    try {
      await dispatch(resumeSubscription()).unwrap();
      await refreshCompany();
    } catch (error: unknown) {
      setError(billingError(error, "Failed to resume subscription. Please try again."));
    }
  }, [dispatch, refreshCompany]);

  // ── Render ─────────────────────────────────────────────────────────

  return (
    <div className="mb-4 space-y-3">
      {/* Status banners */}
      {billingActivating && (
        <div className="flex items-center gap-3 bg-primary-50 dark:bg-primary-900/20 border border-primary-200 dark:border-primary-900/40 rounded-xl px-4 py-3">
          <IOSLoader size="sm" color="primary" />
          <p className="text-sm text-primary-700 dark:text-primary-300 font-medium">
            Activating your Pro account...
          </p>
        </div>
      )}

      {billingSuccess && !billingActivating && (
        <div className="flex items-center gap-3 bg-green-50 dark:bg-emerald-500/10 border border-green-200 dark:border-emerald-500/20 rounded-xl px-4 py-3">
          <Icons.CheckCircle className="h-4 w-4 text-green-500 flex-shrink-0" />
          <p className="text-sm text-green-700 dark:text-emerald-300 font-medium flex-1">
            Welcome to Pro! Your subscription is now active.
          </p>
          <button
            onClick={() => setBillingSuccess(false)}
            className="text-green-400 hover:text-green-600 transition-colors"
          >
            <Icons.Close className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-3 bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/20 rounded-xl px-4 py-3">
          <Icons.AlertCircle className="h-4 w-4 text-rose-500 flex-shrink-0" />
          <p className="text-sm text-rose-700 dark:text-rose-300 flex-1">{error}</p>
          <button
            onClick={() => setError(null)}
            className="text-rose-400 hover:text-rose-600 dark:text-rose-400 transition-colors"
          >
            <Icons.Close className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Billing card */}
      <div className="bg-white dark:bg-white/[0.02] rounded-2xl border border-neutral-200 dark:border-white/[0.06] overflow-hidden">
        <div className="px-5 pt-5 pb-4">
          <div className="flex items-center gap-2 mb-4">
            <div className="w-6 h-6 rounded-full bg-neutral-100 dark:bg-white/[0.04] flex items-center justify-center">
              <Icons.CreditCard className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
            </div>
            <span className="text-xs font-bold uppercase tracking-widest text-slate-400 dark:text-slate-400">
              Billing
            </span>
          </div>

          {/* Current plan display */}
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-3">
              <div
                className={`w-11 h-11 rounded-xl flex items-center justify-center flex-shrink-0 ${
                  isPro
                    ? "bg-gradient-to-br from-amber-400 to-orange-500 shadow-lg shadow-orange-500/25"
                    : "bg-neutral-100 dark:bg-white/[0.04]"
                }`}
              >
                <Icons.Crown
                  className={`h-4 w-4 ${isPro ? "text-white" : "text-slate-400 dark:text-slate-400"}`}
                />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-slate-900 dark:text-white">
                    {isPro ? "Pro" : "Free"} Plan
                  </span>
                  {isPro && !isCancelled && (
                    <span className="inline-flex items-center px-1.5 py-0.5 rounded-full bg-green-100 dark:bg-emerald-500/15 text-green-700 dark:text-emerald-300 text-[10px] font-semibold uppercase tracking-wider">
                      Active
                    </span>
                  )}
                  {isCancelled && (
                    <span className="inline-flex items-center px-1.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-semibold uppercase tracking-wider">
                      Cancelling
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {isFree && "Upgrade to unlock all features"}
                  {isPro && !isCancelled && subscriptionRenewsAt && (
                    <>Renews {new Date(subscriptionRenewsAt).toLocaleDateString()}</>
                  )}
                  {isCancelled && subscriptionEndsAt && (
                    <>Access until {new Date(subscriptionEndsAt).toLocaleDateString()}</>
                  )}
                  {isPro && !isCancelled && !subscriptionRenewsAt && "$99/month"}
                </p>
              </div>
            </div>

            {isPro && !isCancelled && (
              <span className="text-xs font-bold text-slate-900 dark:text-white bg-neutral-100 dark:bg-white/[0.04] px-3 py-1.5 rounded-full">
                $99/mo
              </span>
            )}
          </div>

          {/* Free plan — upgrade CTA */}
          {isFree && (
            <div className="bg-gradient-to-br from-neutral-50 to-primary-50/30 dark:from-white/[0.02] dark:to-primary-500/[0.04] border border-neutral-200 dark:border-white/[0.06] rounded-xl p-4">
              <div className="space-y-2.5 mb-4">
                {PRO_FEATURES.map((feature) => (
                  <div key={feature} className="flex items-center gap-2.5">
                    <Icons.CheckCircle className="h-3.5 w-3.5 text-primary-500 flex-shrink-0" />
                    <span className="text-xs text-slate-600 dark:text-slate-400">{feature}</span>
                  </div>
                ))}
              </div>
              <button
                onClick={handleUpgrade}
                disabled={checkoutLoading || billingActivating}
                aria-busy={checkoutLoading || billingActivating}
                className="w-full px-4 py-2.5 text-sm font-semibold text-white bg-primary-600 hover:bg-teal-500 dark:hover:bg-teal-500/25 dark:border dark:border-teal-500/30 rounded-full transition-all disabled:opacity-40 flex items-center justify-center gap-2"
              >
                {checkoutLoading ? (
                  <IOSLoader size="sm" color="white" />
                ) : (
                  <>
                    <Icons.Zap className="h-3.5 w-3.5" />
                    Upgrade to Pro — $99/mo
                  </>
                )}
              </button>
            </div>
          )}

          {/* Pro plan — manage */}
          {isPro && !isCancelled && (
            <button
              onClick={() => setShowCancelConfirm(true)}
              className="text-xs text-slate-400 dark:text-slate-400 hover:text-rose-500 transition-colors"
            >
              Cancel subscription
            </button>
          )}

          {/* Cancelled — resume */}
          {isCancelled && (
            <button
              onClick={handleResume}
              disabled={billingLoading}
              aria-busy={billingLoading}
              className="w-full px-4 py-2.5 text-sm font-semibold text-white bg-primary-600 hover:bg-teal-500 dark:hover:bg-teal-500/25 dark:border dark:border-teal-500/30 rounded-full transition-all disabled:opacity-40 flex items-center justify-center gap-2"
            >
              {billingLoading ? (
                <IOSLoader size="sm" color="white" />
              ) : (
                <>
                  <Icons.Zap className="h-3.5 w-3.5" />
                  Resume subscription
                </>
              )}
            </button>
          )}

          {/* Cancel confirmation dialog */}
          {showCancelConfirm && (
            <div className="mt-3 bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/20 rounded-xl p-4">
              <p className="text-sm text-rose-700 dark:text-rose-300 font-medium mb-1">
                Cancel your subscription?
              </p>
              <p className="text-xs text-rose-600 dark:text-rose-400 mb-3">
                You&#39;ll keep Pro access until the end of your billing period.
                After that, your plan will revert to Free.
              </p>
              <div className="flex items-center gap-2">
                <button
                  onClick={handleCancel}
                  disabled={billingLoading}
                  aria-busy={billingLoading}
                  className="px-3.5 py-1.5 text-xs font-semibold text-white bg-rose-500 hover:bg-rose-600 rounded-full transition-all disabled:opacity-40 flex items-center gap-1.5"
                >
                  {billingLoading ? (
                    <IOSLoader size="sm" color="white" />
                  ) : (
                    "Yes, cancel"
                  )}
                </button>
                <button
                  onClick={() => setShowCancelConfirm(false)}
                  disabled={billingLoading}
                  className="px-3.5 py-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300 rounded-full border border-neutral-200 dark:border-white/[0.06] hover:bg-neutral-50 dark:hover:bg-white/[0.04] transition-all disabled:opacity-40"
                >
                  Keep subscription
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

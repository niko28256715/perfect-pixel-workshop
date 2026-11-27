import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Clock, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { adminApproveSetupPayment, adminListPendingSetupPayments } from "@/lib/platform.functions";

type Payment = Awaited<ReturnType<typeof adminListPendingSetupPayments>>[number];

export function SetupPaymentApprovals() {
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(true);
  const [approvingKey, setApprovingKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadPayments = useCallback(async () => {
    try {
      setPayments(await adminListPendingSetupPayments());
      setError(null);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load setup payments.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPayments();
    const timer = window.setInterval(() => void loadPayments(), 10_000);
    return () => window.clearInterval(timer);
  }, [loadPayments]);

  const approve = async (payment: Payment) => {
    setApprovingKey(payment.key);
    try {
      const result = await adminApproveSetupPayment({ data: { key: payment.key } });
      if (result.activationEmailStatus === "sent") {
        toast.success(
          "Payment approved. Enterprise Node is live and the activation email was sent.",
        );
      } else {
        toast.error(
          `Workspace is live, but activation email failed: ${result.activationEmailStatus}`,
        );
      }
      await loadPayments();
    } catch (approveError) {
      toast.error(
        approveError instanceof Error ? approveError.message : "Could not approve payment.",
      );
    } finally {
      setApprovingKey(null);
    }
  };

  return (
    <section className="bento-tile space-y-3 p-4" aria-live="polite">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-white">Enterprise Payment Approvals</h2>
          <p className="text-[11px] text-[#A1A1AA]">
            Verified $2,500 setup payments remain gated until approved · refreshes every 10 seconds
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={loading}
          onClick={() => void loadPayments()}
          className="border-[#222222] bg-[#050505] text-white"
        >
          <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>
      {error ? (
        <p
          role="alert"
          className="rounded-lg border border-[#7F1D1D] bg-[#1C0B0B] p-3 text-xs text-[#FCA5A5]"
        >
          {error}
        </p>
      ) : payments.length === 0 ? (
        <p className="rounded-lg border border-[#222222] bg-[#050505] p-3 text-xs text-[#A1A1AA]">
          {loading ? "Loading payments…" : "No verified setup payments are waiting for approval."}
        </p>
      ) : (
        <div className="space-y-2">
          {payments.map((payment) => (
            <article
              key={payment.key}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#222222] bg-[#050505] p-3"
            >
              <div>
                <p className="text-xs font-semibold text-white">
                  ${((payment.amount_cents ?? 0) / 100).toLocaleString()} · {payment.provider}
                </p>
                <p className="mt-1 font-mono text-[10px] text-[#A1A1AA]">
                  {payment.agency_id} · {new Date(payment.created_at).toLocaleString()}
                </p>
                <p className="mt-1 text-[10px] text-[#A1A1AA]">
                  Receipt email: {payment.receipt_email_status ?? "not reported"}
                  {payment.activation_email_status
                    ? ` · Activation email: ${payment.activation_email_status}`
                    : ""}
                </p>
              </div>
              {payment.status === "pending_approval" ? (
                <Button
                  type="button"
                  size="sm"
                  disabled={approvingKey !== null}
                  onClick={() => void approve(payment)}
                  className="bg-white text-[#050505] hover:bg-neutral-200"
                >
                  {approvingKey === payment.key ? (
                    <Clock className="mr-1.5 h-3.5 w-3.5 animate-pulse" />
                  ) : (
                    <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
                  )}
                  Approve &amp; Go Live
                </Button>
              ) : (
                <span className="font-mono text-[10px] uppercase text-emerald-400">Approved</span>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

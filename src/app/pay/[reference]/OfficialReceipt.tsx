"use client";

import { useRef, useState } from "react";
import { formatNaira } from "@/lib/money";

function Row({
  label,
  value,
  bold,
}: {
  label: string;
  value: string;
  bold?: boolean;
}) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-slate-500">{label}</dt>
      <dd className={bold ? "font-semibold text-slate-900" : "text-slate-900"}>
        {value}
      </dd>
    </div>
  );
}

interface ReceiptData {
  reference: string;
  title: string;
  sellerName: string;
  buyerName: string;
  totalPaid: string;
  escrowFee: string;
  payout: string;
  completedAt: string | null;
  platformName: string;
  receiptUrl: string;
  paymentMode?: string;
  upfrontAmountFormatted?: string;
  balanceOnDeliveryFormatted?: string;
}

const CANVAS_W = 1000;
const CANVAS_H = 1280;
const DPR = 2; // render at 2x for a crisp, shareable PNG
const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let truncated = text;
  while (truncated.length > 1 && ctx.measureText(`${truncated}…`).width > maxWidth) {
    truncated = truncated.slice(0, -1);
  }
  return `${truncated}…`;
}

function drawReceipt(canvas: HTMLCanvasElement, data: ReceiptData) {
  canvas.width = CANVAS_W * DPR;
  canvas.height = CANVAS_H * DPR;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.scale(DPR, DPR);

  const emerald = "#059669";
  const emeraldDark = "#047857";
  const emeraldBg = "#ECFDF5";
  const slate900 = "#0F172A";
  const slate500 = "#64748B";
  const slate200 = "#E2E8F0";
  const white = "#FFFFFF";

  ctx.fillStyle = white;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  ctx.strokeStyle = slate200;
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, CANVAS_W - 2, CANVAS_H - 2);

  // Header band with a shield-check badge
  ctx.fillStyle = emerald;
  ctx.fillRect(0, 0, CANVAS_W, 170);

  const bx = 100;
  const by = 85;
  ctx.beginPath();
  ctx.arc(bx, by, 42, 0, Math.PI * 2);
  ctx.fillStyle = white;
  ctx.fill();
  ctx.strokeStyle = emerald;
  ctx.lineWidth = 7;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(bx - 18, by + 2);
  ctx.lineTo(bx - 4, by + 16);
  ctx.lineTo(bx + 20, by - 16);
  ctx.stroke();

  ctx.fillStyle = white;
  ctx.textAlign = "left";
  ctx.font = `700 36px ${FONT}`;
  ctx.fillText("Verified Receipt", bx + 62, by - 6);
  ctx.font = `500 26px ${FONT}`;
  ctx.fillText(data.platformName, bx + 62, by + 28);

  // Body rows
  const left = 60;
  const right = CANVAS_W - 60;
  const isDeposit = data.paymentMode === "DEPOSIT";
  const rows: [string, string, boolean?][] = [
    ["Reference", data.reference],
    ["Item", data.title],
    ["Seller", data.sellerName],
    ["Buyer", data.buyerName],
    [isDeposit ? "Paid into Escrow Upfront" : "Gross Amount", formatNaira(data.totalPaid)],
    ...(isDeposit && data.balanceOnDeliveryFormatted
      ? ([["Balance Payable on Delivery", data.balanceOnDeliveryFormatted]] as [string, string][])
      : []),
    ["Escrow Fee", formatNaira(data.escrowFee)],
    ["Net Released", formatNaira(data.payout), true],
    [
      "Completed",
      data.completedAt ? new Date(data.completedAt).toLocaleString("en-NG") : "—",
    ],
  ];

  let y = 250;
  rows.forEach(([label, value, bold], i) => {
    ctx.textAlign = "left";
    ctx.fillStyle = slate500;
    ctx.font = `500 25px ${FONT}`;
    ctx.fillText(label, left, y);

    ctx.textAlign = "right";
    ctx.fillStyle = bold ? emeraldDark : slate900;
    ctx.font = `${bold ? 700 : 600} ${bold ? 30 : 26}px ${FONT}`;
    ctx.fillText(fitText(ctx, value, 560), right, y);

    y += 58;
    if (i < rows.length - 1) {
      ctx.strokeStyle = slate200;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(left, y - 32);
      ctx.lineTo(right, y - 32);
      ctx.stroke();
      y += 8;
    }
  });

  // Footer
  const footerH = 150;
  ctx.fillStyle = emeraldBg;
  ctx.fillRect(0, CANVAS_H - footerH, CANVAS_W, footerH);
  ctx.textAlign = "center";
  ctx.fillStyle = emeraldDark;
  ctx.font = `600 23px ${FONT}`;
  ctx.fillText(
    `This receipt confirms a completed escrow transaction verified by ${data.platformName}.`,
    CANVAS_W / 2,
    CANVAS_H - 95
  );
  ctx.fillStyle = slate500;
  ctx.font = `500 21px ${FONT}`;
  ctx.fillText(
    fitText(ctx, data.receiptUrl, CANVAS_W - 120),
    CANVAS_W / 2,
    CANVAS_H - 58
  );
}

export function OfficialReceipt(props: ReceiptData) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState<string | null>(null);

  const renderBlob = (): Promise<Blob | null> =>
    new Promise((resolve) => {
      const canvas = canvasRef.current;
      if (!canvas) return resolve(null);
      drawReceipt(canvas, props);
      canvas.toBlob((blob) => resolve(blob), "image/png");
    });

  const flashStatus = (text: string) => {
    setStatus(text);
    setTimeout(() => setStatus(null), 2500);
  };

  const handleSave = async () => {
    const blob = await renderBlob();
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `trustpay-receipt-${props.reference}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    flashStatus("Receipt image saved!");
  };

  const handleShare = async () => {
    const blob = await renderBlob();
    const file = blob
      ? new File([blob], `trustpay-receipt-${props.reference}.png`, {
          type: "image/png",
        })
      : null;
    const shareText = `✅ ${props.platformName} Official Receipt\n${props.title} — ${formatNaira(
      props.payout
    )} released\nRef: ${props.reference}`;

    if (file && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({
          files: [file],
          title: `${props.platformName} Official Receipt`,
          text: shareText,
        });
        return;
      } catch {
        // user cancelled or share failed — fall through
      }
    }

    if (navigator.share) {
      try {
        await navigator.share({
          title: `${props.platformName} Official Receipt`,
          text: shareText,
          url: props.receiptUrl,
        });
        return;
      } catch {
        // fall through to clipboard
      }
    }

    await navigator.clipboard.writeText(props.receiptUrl);
    flashStatus("Receipt link copied!");
  };

  return (
    <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
      <p className="text-sm font-semibold text-emerald-800">
        ✓ Verified {props.platformName} Receipt
      </p>

      <dl className="mt-3 space-y-1.5 border-t border-emerald-100 pt-3 text-xs">
        <Row label="Reference" value={props.reference} />
        <Row label="Item" value={props.title} />
        <Row label="Seller" value={props.sellerName} />
        <Row label="Buyer" value={props.buyerName} />
        <Row
          label={props.paymentMode === "DEPOSIT" ? "Paid into Escrow Upfront" : "Gross Amount"}
          value={formatNaira(props.totalPaid)}
        />
        {props.paymentMode === "DEPOSIT" && props.balanceOnDeliveryFormatted && (
          <Row label="Balance Payable on Delivery" value={props.balanceOnDeliveryFormatted} />
        )}
        <Row label="Escrow Fee" value={formatNaira(props.escrowFee)} />
        <Row label="Net Released" value={formatNaira(props.payout)} bold />
        <Row
          label="Completed"
          value={
            props.completedAt
              ? new Date(props.completedAt).toLocaleString("en-NG")
              : "—"
          }
        />
      </dl>

      {/* Off-screen — used only to render the shareable/downloadable PNG. */}
      <canvas ref={canvasRef} className="hidden" aria-hidden />

      <div className="mt-4 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={handleSave}
          className="rounded-lg bg-white px-3 py-2 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-300 hover:bg-emerald-50"
        >
          Save Receipt Image
        </button>
        <button
          type="button"
          onClick={handleShare}
          className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
        >
          Share Receipt
        </button>
      </div>
      {status && (
        <p className="mt-2 text-center text-xs text-emerald-700">{status}</p>
      )}
    </div>
  );
}

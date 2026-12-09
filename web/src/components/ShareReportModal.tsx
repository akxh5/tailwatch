import { Check, Copy, DownloadSimple, Link as LinkIcon, X } from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { buildTokenShareUrl, generateReportCardPngBlob } from "../lib/shareCard";
import type { ScoreResponse } from "../types";

interface ShareReportModalProps {
  open: boolean;
  score: ScoreResponse;
  onClose: () => void;
}

export function ShareReportModal({ open, score, onClose }: ShareReportModalProps) {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [imageBlob, setImageBlob] = useState<Blob | null>(null);
  const [genError, setGenError] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedImage, setCopiedImage] = useState(false);

  const shareUrl = buildTokenShareUrl(score.tokenAddress);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setGenError(null);

    generateReportCardPngBlob(score)
      .then(({ blob, dataUrl }) => {
        if (!cancelled) {
          setImageBlob(blob);
          setImageUrl(dataUrl);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setGenError(err instanceof Error ? err.message : "Could not generate report image.");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, score]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const handleDownloadPng = () => {
    if (!imageUrl) return;
    const a = document.createElement("a");
    const slug = (score.symbol ?? score.tokenAddress.slice(0, 8)).toLowerCase();
    a.href = imageUrl;
    a.download = `tailwatch-${slug}.png`;
    a.click();
  };

  const handleCopyImage = async () => {
    if (!imageBlob) return;
    try {
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": imageBlob })]);
        setCopiedImage(true);
        window.setTimeout(() => setCopiedImage(false), 1800);
        return;
      }
      handleDownloadPng();
    } catch {
      handleDownloadPng();
    }
  };

  return (
    <AnimatePresence>
      {open ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="share-modal-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/75 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 6 }}
            transition={{ type: "spring", stiffness: 380, damping: 30 }}
            className="relative z-10 w-full max-w-2xl rounded-[6px] border border-white/15 bg-[#10151D] p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-3">
              <div>
                <h3 id="share-modal-title" className="text-base font-semibold text-[#ECF1F8]">
                  Share Report Card
                </h3>
                <p className="font-mono text-xs text-slate-400">
                  Client-side 1200x675 PNG card formatted for X and direct scan permalink.
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close share dialog"
                className="rounded-[3px] border border-white/10 bg-[#0C1017] p-1.5 text-slate-300 hover:border-white/25 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#10F4A1]"
              >
                <X size={16} weight="bold" aria-hidden="true" />
              </button>
            </div>

            {genError ? (
              <div className="rounded-[4px] border border-rose-500/40 bg-[#2C0B10] p-3 text-xs text-rose-200">
                {genError}
              </div>
            ) : imageUrl ? (
              <div className="overflow-hidden rounded-[4px] border border-white/15 bg-[#090B0F]">
                <img
                  src={imageUrl}
                  alt={`Tailwatch share card for ${score.symbol ?? score.tokenAddress}`}
                  className="block h-auto w-full"
                />
              </div>
            ) : (
              <div className="flex aspect-[16/9] items-center justify-center rounded-[4px] border border-white/10 bg-[#090B0F] font-mono text-xs text-slate-400">
                Rendering PNG report card...
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => void handleCopyImage()}
                disabled={!imageBlob}
                className="inline-flex items-center gap-2 rounded-[3px] bg-[#10F4A1] px-4 py-2 text-xs font-bold tracking-wide text-[#05140D] hover:bg-[#34F7B2] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#10F4A1] active:scale-[0.98]"
              >
                {copiedImage ? (
                  <>
                    <Check size={15} weight="bold" aria-hidden="true" />
                    <span>Copied PNG</span>
                  </>
                ) : (
                  <>
                    <Copy size={15} weight="bold" aria-hidden="true" />
                    <span>Copy Image</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleDownloadPng}
                disabled={!imageUrl}
                className="inline-flex items-center gap-2 rounded-[3px] border border-white/15 bg-[#0C1017] px-3.5 py-2 text-xs font-semibold text-[#ECF1F8] hover:border-white/30 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#10F4A1] active:scale-[0.98]"
              >
                <DownloadSimple size={15} weight="bold" aria-hidden="true" />
                <span>Download PNG</span>
              </button>

              <button
                type="button"
                onClick={() => void handleCopyLink()}
                className="inline-flex items-center gap-2 rounded-[3px] border border-white/15 bg-[#0C1017] px-3.5 py-2 text-xs font-semibold text-[#ECF1F8] hover:border-white/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#10F4A1] active:scale-[0.98]"
              >
                {copiedLink ? (
                  <>
                    <Check size={15} weight="bold" aria-hidden="true" className="text-[#10F4A1]" />
                    <span>Link Copied</span>
                  </>
                ) : (
                  <>
                    <LinkIcon size={15} weight="bold" aria-hidden="true" />
                    <span>Copy Link</span>
                  </>
                )}
              </button>
            </div>
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>
  );
}

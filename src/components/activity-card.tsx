"use client";

import { useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  Clock,
  ExternalLink,
  Globe,
  Home,
  MapPin,
  Navigation,
  Search,
  Sparkles,
  Zap,
} from "lucide-react";
import type { EnergyLevel } from "@/db/schema";
import { getDictionary } from "@/lib/i18n";
import type {
  Locale,
  RecommendationItem,
  RecommendationLink,
} from "@/lib/types";

export interface ActivityCardProps {
  locale?: Locale;
  item: RecommendationItem;
  childAgeMonths: number;
  onSelectForFeedback: (item: RecommendationItem) => void;
}

const ENERGY_BADGE_CLASSES: Record<EnergyLevel, string> = {
  calm: "border-sage/25 bg-sage/15 text-sage",
  moderate: "border-amber/30 bg-amber/15 text-amber-deep",
  active: "border-terracotta/25 bg-terracotta/15 text-terracotta-deep",
};

const LINK_SORT_PRIORITY: Record<RecommendationLink["kind"], number> = {
  website: 0,
  search: 1,
  maps: 2,
};

function formatTagLabel(tag: string): string {
  return tag.replace(/-/g, " ");
}

export function ActivityCard({
  locale = "en",
  item,
  childAgeMonths,
  onSelectForFeedback,
}: ActivityCardProps) {
  const [expanded, setExpanded] = useState(false);
  const dict = getDictionary(locale);
  const t = dict.card;

  const isPlace = item.sourceType === "place";
  const isAtHome = item.sourceType === "generic" && item.setting === "indoor";
  const isFreshIdea = !isPlace && !isAtHome;
  const sortedLinks = [...(item.links ?? [])].sort(
    (a, b) => LINK_SORT_PRIORITY[a.kind] - LINK_SORT_PRIORITY[b.kind]
  );
  const hasWebsiteLink = sortedLinks.some((link) => link.kind === "website");

  const energyLabel =
    item.energyLevel === "calm"
      ? t.energyCalm
      : item.energyLevel === "active"
        ? t.energyActive
        : t.energyModerate;
  const energyBadgeClass = ENERGY_BADGE_CLASSES[item.energyLevel];
  const isZeroPrep = item.prepMinutes === 0;
  const prepLabel = isZeroPrep ? t.zeroPrep : t.prepMin(item.prepMinutes);

  const hasDetails =
    item.materials.length > 0 ||
    Boolean(item.address) ||
    item.tags.length > 0;

  const headerBandClass = isPlace
    ? "bg-sage/10 border-b border-sage/15"
    : isFreshIdea
      ? "bg-amber/12 border-b border-amber/20"
      : "bg-terracotta/8 border-b border-terracotta/15";

  const openStatusBadge = (() => {
    if (!isPlace) return null;
    if (item.isOpenNow === true) {
      return {
        label: t.openNow,
        className: "border-sage/30 bg-card text-sage",
        dot: "open" as const,
      };
    }
    if (item.isOpenNow === false) {
      return {
        label: t.closed,
        className: "border-rate-1/25 bg-rate-1/12 text-rate-1",
        dot: "closed" as const,
      };
    }
    if (item.openStatusLabel || item.isOpenNow === null) {
      return {
        label: t.hoursUnknown,
        className: "border-warm-border bg-card/85 text-muted",
        dot: null,
      };
    }
    return null;
  })();

  return (
    <article className="overflow-hidden rounded-3xl border border-warm-border bg-card shadow-[0_3px_14px_rgba(42,33,27,0.06)]">
      {/* Tinted Top Header Band */}
      <div
        className={`flex flex-wrap items-center gap-1.5 px-4 py-2.5 ${headerBandClass}`}
      >
        {isPlace ? (
          <>
            <span className="inline-flex items-center gap-1 rounded-full bg-sage px-2.5 py-1 text-[11px] font-semibold text-white shadow-2xs">
              <MapPin className="h-3 w-3 shrink-0" aria-hidden />
              {t.nearbyOuting}
            </span>
            {item.distanceLabel && (
              <span className="inline-flex items-center rounded-full border border-sage/20 bg-card px-2.5 py-1 text-[11px] font-bold text-ink">
                {item.distanceLabel}
              </span>
            )}
            {openStatusBadge && (
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${openStatusBadge.className}`}
              >
                {openStatusBadge.dot === "open" && (
                  <span
                    className="relative flex h-2 w-2 shrink-0"
                    aria-hidden
                  >
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rate-5 opacity-60" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-rate-5" />
                  </span>
                )}
                {openStatusBadge.dot === "closed" && (
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-rate-1"
                    aria-hidden
                  />
                )}
                {openStatusBadge.label}
              </span>
            )}
          </>
        ) : (
          <>
            {isAtHome ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-terracotta/15 px-2.5 py-1 text-[11px] font-semibold text-terracotta">
                <Home className="h-3 w-3 shrink-0" aria-hidden />
                {t.atHome}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber px-2.5 py-1 text-[11px] font-semibold text-ink shadow-2xs">
                <Sparkles className="h-3 w-3 shrink-0" aria-hidden />
                {t.aiIdea}
              </span>
            )}
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold ${
                isZeroPrep
                  ? "border-amber/35 bg-amber/20 text-amber-deep"
                  : "border-warm-border bg-card text-ink/90"
              }`}
            >
              <Clock className="h-3 w-3 shrink-0" aria-hidden />
              {prepLabel}
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${energyBadgeClass}`}
            >
              <Zap className="h-3 w-3 shrink-0" aria-hidden />
              {energyLabel}
            </span>
          </>
        )}
      </div>

      {/* Card Body */}
      <div className="p-4">
        {/* Title & description */}
        <h3 className="font-display text-lg font-semibold leading-snug text-ink">
          {item.title}
        </h3>
        <p className="mt-1.5 text-sm leading-relaxed text-muted">
          {item.description}
        </p>

        {/* Highlighted "Why it fits" callout */}
        <div className="mt-3.5 rounded-2xl border-l-4 border-amber bg-amber/10 px-3.5 py-2.5 text-xs leading-relaxed text-ink">
          <div className="mb-1 flex items-center gap-1.5 font-bold text-amber-deep">
            <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <span>{t.whyItFits(childAgeMonths)}</span>
          </div>
          <p className="text-ink/90">{item.whyItFits}</p>
        </div>

        {/* Prominent Action Links Row (Website / Events first, Directions beside it) */}
        {sortedLinks.length > 0 && (
          <div className="mt-3.5 flex flex-wrap items-center gap-2">
            {sortedLinks.map((link: RecommendationLink) => {
              const linkConfig =
                link.kind === "website"
                  ? {
                      label: t.linkWebsite,
                      Icon: Globe,
                      className:
                        "flex-1 bg-sage text-white font-semibold shadow-xs hover:bg-sage/90",
                    }
                  : link.kind === "search"
                    ? {
                        label: t.linkSearch,
                        Icon: Search,
                        className: `${
                          hasWebsiteLink ? "" : "flex-1 "
                        }border border-terracotta/30 bg-terracotta/12 text-terracotta font-semibold hover:bg-terracotta/18`,
                      }
                    : {
                        label: t.linkMaps,
                        Icon: Navigation,
                        className:
                          "border border-warm-border bg-sand/70 text-ink font-medium hover:bg-sand",
                      };

              const { label, Icon, className } = linkConfig;

              return (
                <a
                  key={`${link.kind}-${link.url}`}
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-2xl px-3.5 py-2 text-xs transition active:scale-[0.98] ${className}`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
                  <span>{label}</span>
                  <ExternalLink
                    className="h-3 w-3 shrink-0 opacity-75"
                    aria-hidden
                  />
                </a>
              );
            })}
          </div>
        )}

        {/* Expandable details section */}
        {hasDetails && (
          <div className="mt-2.5">
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              aria-expanded={expanded}
              className="flex min-h-11 w-full items-center justify-between rounded-2xl px-2 text-xs font-semibold text-muted transition hover:bg-linen hover:text-ink"
            >
              <span>
                {isPlace ? t.detailsOutingToggle : t.detailsToggle}
              </span>
              <ChevronDown
                className={`h-4 w-4 shrink-0 transition-transform duration-200 ${
                  expanded ? "rotate-180" : ""
                }`}
                aria-hidden
              />
            </button>

            {expanded && (
              <div className="mt-1.5 space-y-2.5 rounded-2xl border border-warm-border/70 bg-linen/60 p-3 text-xs">
                {item.address && (
                  <div className="flex items-start gap-2 text-ink/90">
                    <MapPin
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-terracotta"
                      aria-hidden
                    />
                    <span>{item.address}</span>
                  </div>
                )}

                {item.materials.length > 0 && (
                  <div>
                    <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">
                      {t.detailsToggle}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {item.materials.map((material) => (
                        <span
                          key={material}
                          className="rounded-full border border-warm-border bg-card px-2.5 py-1 text-xs font-medium text-ink"
                        >
                          {material}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {item.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {item.tags.map((tag) => (
                      <span
                        key={tag}
                        className="rounded-full border border-warm-border/80 bg-sand/70 px-2.5 py-0.5 text-[11px] font-medium text-muted"
                      >
                        {formatTagLabel(tag)}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Primary thumb-friendly CTA */}
        <div className="mt-3.5">
          <button
            type="button"
            onClick={() => onSelectForFeedback(item)}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl border border-terracotta/25 bg-terracotta/10 px-4 py-2.5 text-sm font-semibold text-terracotta-deep transition hover:border-terracotta hover:bg-terracotta hover:text-white active:scale-[0.99]"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
            <span>{t.rateCta}</span>
          </button>
        </div>
      </div>
    </article>
  );
}


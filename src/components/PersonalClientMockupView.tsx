import React, { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  Eye,
  Maximize2,
  Minimize2,
  Minus,
  Package,
  Plus,
  Share2,
  ShoppingBag,
  Store,
  Truck,
  Type,
  X,
} from 'lucide-react';
import type { StorefrontConfig } from './LiveStorefrontMockup.tsx';

export interface MockupStep {
  stepNumber: string;
  title: string;
  description: string;
}

export interface MockupOrder {
  id: string;
  customerName: string;
  neighborhood: string;
  channel: string;
  fulfillment: 'pickup' | 'delivery';
  windowLabel: string;
  itemsSummary: string;
  packsCount: number;
  totalUsd: number;
  note?: string;
  ready: boolean;
}

export interface MockupDeliverySlot {
  id: string;
  dayLabel: string;
  timeWindow: string;
  type: 'pickup' | 'delivery';
  area: string;
  customerName: string;
  packsCount: number;
  handlerNote: string;
  completed: boolean;
}

export interface MockupSupplyBrief {
  marketName: string;
  travelTimeNote: string;
  companionsNote: string;
  typicalTripNote: string;
  whiteCornSackPriceUsd: number;
  yellowCornSackPriceUsd: number;
  sackWeightLb: number;
  estimatedPacksPerSack: number;
  defaultWhiteSacks: number;
  defaultYellowSacks: number;
}

export interface MockupProduct {
  id: string;
  name: string;
  subtitle: string;
  priceUsd: number;
  badge?: string;
  imageUrl?: string;
}

export interface MockupSocialPreview {
  handle: string;
  headline: string;
  body: string;
  ctaLabel: string;
  hashtags: string;
}

export interface MockupGalleryItem {
  id: string;
  title: string;
  caption: string;
  imageUrl: string;
  fit?: 'cover' | 'contain';
}

export interface PersonalClientMockupData {
  brandName: string;
  tagline: string;
  locationLabel: string;
  contactLine?: string;
  language?: string;
  heroImageUrl?: string;
  productImageUrl?: string;
  weeklyGoalPacks: number;
  pricePerPackUsd: number;
  unitsPerPack?: number;
  uiLabels: Record<string, string>;
  simpleSteps: MockupStep[];
  orders: MockupOrder[];
  deliverySchedule: MockupDeliverySlot[];
  supplyBrief: MockupSupplyBrief;
  products: MockupProduct[];
  socialPostPreview: MockupSocialPreview;
  gallery?: MockupGalleryItem[];
  storefront?: StorefrontConfig;
}

interface PersonalClientMockupViewProps {
  data: PersonalClientMockupData;
  onUpdateData: (next: PersonalClientMockupData) => Promise<void>;
  onOpenLiveSite?: () => void;
  onClose?: () => void;
}

type MockupTab = 'orders' | 'schedule' | 'supplies' | 'storefront';

export const PersonalClientMockupView: React.FC<PersonalClientMockupViewProps> = ({
  data,
  onUpdateData,
  onOpenLiveSite,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<MockupTab>('orders');
  const [extraLargeText, setExtraLargeText] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);

  // Supply & profit calculator interactive state
  const [whiteSacks, setWhiteSacks] = useState(data.supplyBrief.defaultWhiteSacks ?? 2);
  const [yellowSacks, setYellowSacks] = useState(data.supplyBrief.defaultYellowSacks ?? 1);
  const [goalPacks, setGoalPacks] = useState(data.weeklyGoalPacks || 20);

  // Storefront interactive demo cart state
  const [demoCart, setDemoCart] = useState<Record<string, number>>({});
  const [demoSubmitted, setDemoSubmitted] = useState(false);
  const [heroImgBroken, setHeroImgBroken] = useState(false);
  const [brokenProdImgs, setBrokenProdImgs] = useState<Record<string, boolean>>({});

  const L = (key: string, fallback: string) => data.uiLabels?.[key] ?? fallback;

  const totalOrderedPacks = useMemo(
    () => data.orders.reduce((sum, o) => sum + (Number(o.packsCount) || 0), 0),
    [data.orders]
  );
  const totalOrderedUsd = useMemo(
    () => data.orders.reduce((sum, o) => sum + (Number(o.totalUsd) || 0), 0),
    [data.orders]
  );
  const readyOrdersCount = useMemo(
    () => data.orders.filter((o) => o.ready).length,
    [data.orders]
  );
  const goalPct = Math.min(
    100,
    Math.round((totalOrderedPacks / Math.max(1, data.weeklyGoalPacks || 20)) * 100)
  );

  const handleToggleOrderReady = async (orderId: string) => {
    setSavingId(orderId);
    try {
      const next: PersonalClientMockupData = {
        ...data,
        orders: data.orders.map((o) =>
          o.id === orderId ? { ...o, ready: !o.ready } : o
        ),
      };
      await onUpdateData(next);
    } finally {
      setSavingId(null);
    }
  };

  const handleToggleDeliveryDone = async (slotId: string) => {
    setSavingId(slotId);
    try {
      const next: PersonalClientMockupData = {
        ...data,
        deliverySchedule: data.deliverySchedule.map((s) =>
          s.id === slotId ? { ...s, completed: !s.completed } : s
        ),
      };
      await onUpdateData(next);
    } finally {
      setSavingId(null);
    }
  };

  const demoCartEntries = useMemo(
    () =>
      data.products
        .map((p) => ({ product: p, qty: demoCart[p.id] ?? 0 }))
        .filter((e) => e.qty > 0),
    [data.products, demoCart]
  );
  const demoCartCount = demoCartEntries.reduce((sum, e) => sum + e.qty, 0);
  const demoCartTotalUsd = demoCartEntries.reduce(
    (sum, e) => sum + e.qty * e.product.priceUsd,
    0
  );

  // Supply & profit math
  const totalSacks = whiteSacks + yellowSacks;
  const tripCornCostUsd =
    whiteSacks * data.supplyBrief.whiteCornSackPriceUsd +
    yellowSacks * data.supplyBrief.yellowCornSackPriceUsd;
  const totalPossiblePacksFromTrip =
    totalSacks * (data.supplyBrief.estimatedPacksPerSack || 26);
  const blendedCornCostPerPack =
    totalPossiblePacksFromTrip > 0
      ? tripCornCostUsd / totalPossiblePacksFromTrip
      : data.supplyBrief.whiteCornSackPriceUsd /
        Math.max(1, data.supplyBrief.estimatedPacksPerSack || 26);
  const weeklySalesUsd = goalPacks * (data.pricePerPackUsd || 10);
  const weeklyCornCostUsd = Math.round(goalPacks * blendedCornCostPerPack);
  const weeklyGrossProfitUsd = Math.max(0, weeklySalesUsd - weeklyCornCostUsd);

  // Senior-friendly typography scale
  const bodySize = extraLargeText ? 'text-xl leading-relaxed' : 'text-lg leading-relaxed';
  const subSize = extraLargeText ? 'text-lg leading-relaxed' : 'text-base leading-relaxed';
  const headingSize = extraLargeText ? 'text-3xl sm:text-4xl' : 'text-2xl sm:text-3xl';
  const cardTitleSize = extraLargeText ? 'text-2xl' : 'text-xl';

  const containerClasses = isFullscreen
    ? 'fixed inset-0 z-50 overflow-y-auto bg-[#F8F7F4] text-[#111827] p-4 sm:p-8'
    : 'rounded-xl border border-[#D6D3CD] bg-[#F8F7F4] text-[#111827] p-5 sm:p-7 shadow-lg';

  return (
    <div className={containerClasses} lang={data.language || 'es'}>
      <div className="mx-auto max-w-5xl space-y-7">
        {/* Top Control Bar — Clean, High-Contrast, Single-Line Controls */}
        <div className="flex flex-col gap-4 border-b border-[#D6D3CD] pb-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1">
            <p className="text-sm font-semibold text-[#047857]">
              {L('previewBannerTitle', 'Client Preview (Easy-Read Mode)')}
            </p>
            <h2 className={`${headingSize} font-bold tracking-tight text-[#111827] text-balance`}>
              {data.brandName}
            </h2>
            <p className={`${subSize} text-[#374151]`}>
              {data.tagline} · {data.locationLabel}
            </p>
            {data.contactLine && (
              <p className="text-base font-bold text-[#047857]">{data.contactLine}</p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {onOpenLiveSite && data.storefront && (
              <button
                type="button"
                onClick={onOpenLiveSite}
                className="inline-flex min-h-[52px] items-center gap-2 rounded-lg bg-[#047857] px-5 py-2.5 text-base font-bold text-white hover:bg-[#065F46] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#047857]/30"
              >
                <Store className="h-5 w-5 shrink-0" />
                <span>{L('openLiveSiteButton', 'Open Live Website')}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setExtraLargeText((prev) => !prev)}
              className={`inline-flex min-h-[52px] items-center gap-2 rounded-lg border-2 px-5 py-2.5 text-base font-bold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#047857]/30 ${
                extraLargeText
                  ? 'border-[#047857] bg-[#047857] text-white'
                  : 'border-[#111827] bg-white text-[#111827] hover:bg-[#F1EFEA]'
              }`}
            >
              <Type className="h-5 w-5 shrink-0" />
              <span>
                {extraLargeText
                  ? L('fontNormalLabel', 'Large Text')
                  : L('fontExtraLabel', 'Extra Large Text (A+)')}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setIsFullscreen((prev) => !prev)}
              className="inline-flex min-h-[52px] items-center gap-2 rounded-lg border-2 border-[#374151] bg-white px-5 py-2.5 text-base font-bold text-[#111827] hover:bg-[#F1EFEA] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#047857]/30"
            >
              {isFullscreen ? (
                <>
                  <Minimize2 className="h-5 w-5 shrink-0" />
                  <span>{L('fullscreenCloseLabel', 'Exit Fullscreen')}</span>
                </>
              ) : (
                <>
                  <Maximize2 className="h-5 w-5 shrink-0" />
                  <span>{L('fullscreenOpenLabel', 'Fullscreen')}</span>
                </>
              )}
            </button>

            {onClose && !isFullscreen && (
              <button
                type="button"
                onClick={onClose}
                className="inline-flex min-h-[52px] items-center gap-2 rounded-lg border border-[#D6D3CD] bg-[#F1EFEA] px-4 py-2.5 text-base font-semibold text-[#1F2937] hover:bg-[#E5E2DB] transition-colors whitespace-nowrap shrink-0"
              >
                <X className="h-5 w-5 shrink-0" />
                <span>{L('closePreviewLabel', 'Close')}</span>
              </button>
            )}
          </div>
        </div>

        {/* Big Senior-Friendly 4-Tab Bar */}
        <div
          role="tablist"
          className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
        >
          {(
            [
              {
                id: 'orders' as const,
                label: L('tabOrders', 'Daily Orders'),
                icon: ClipboardList,
                meta: `${readyOrdersCount}/${data.orders.length}`,
              },
              {
                id: 'schedule' as const,
                label: L('tabSchedule', 'Delivery Schedule'),
                icon: Truck,
                meta: `${data.deliverySchedule.length}`,
              },
              {
                id: 'supplies' as const,
                label: L('tabSupplies', 'Supply Helper'),
                icon: Package,
                meta: `${goalPacks} ${L('packsUnit', 'packs')}`,
              },
              {
                id: 'storefront' as const,
                label: L('tabStorefront', 'Customer Page'),
                icon: Store,
                meta: L('socialChannels', 'IG & FB'),
              },
            ]
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`flex min-h-[64px] items-center justify-between gap-3 rounded-xl border-2 px-5 py-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#047857]/30 ${
                  active
                    ? 'border-[#047857] bg-[#047857] text-white shadow-sm'
                    : 'border-[#D6D3CD] bg-white text-[#111827] hover:border-[#111827]'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Icon className="h-6 w-6 shrink-0" />
                  <span className={`${extraLargeText ? 'text-xl' : 'text-lg'} font-bold truncate`}>
                    {tab.label}
                  </span>
                </div>
                <span
                  className={`font-mono text-sm font-bold tabular-nums shrink-0 ${
                    active ? 'text-[#D1FAE5]' : 'text-[#4B5563]'
                  }`}
                >
                  {tab.meta}
                </span>
              </button>
            );
          })}
        </div>

        {/* TAB 1: DAILY ORDERS */}
        {activeTab === 'orders' && (
          <div className="space-y-7">
            {/* Weekly Goal Progress Summary */}
            <div className="rounded-xl border border-[#D6D3CD] bg-white p-6 space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <p className="text-base font-semibold text-[#4B5563]">
                    {L('goalHeading', 'Weekly Goal')}
                  </p>
                  <p className={`${headingSize} font-bold text-[#111827] tabular-nums mt-1`}>
                    {totalOrderedPacks} / {data.weeklyGoalPacks} {L('packsUnit', 'packs')}
                  </p>
                </div>
                <div className="sm:text-right">
                  <p className="text-base font-semibold text-[#4B5563]">
                    {L('estimatedSalesLabel', 'Total Confirmed')}
                  </p>
                  <p className={`${headingSize} font-bold text-[#047857] tabular-nums mt-1`}>
                    ${totalOrderedUsd} / ${data.weeklyGoalPacks * data.pricePerPackUsd}
                  </p>
                </div>
              </div>

              <div className="h-5 w-full overflow-hidden rounded-full bg-[#E5E7EB]">
                <div
                  className="h-full rounded-full bg-[#047857] transition-all duration-300"
                  style={{ width: `${goalPct}%` }}
                />
              </div>

              <p className={`${subSize} text-[#374151] tabular-nums`}>
                {goalPct}% · {readyOrdersCount} / {data.orders.length}{' '}
                {L('markedReady', 'Ready')}
              </p>
            </div>

            {/* 3 Simple Steps Strip */}
            {data.simpleSteps.length > 0 && (
              <div className="space-y-3">
                <h3 className={`${cardTitleSize} font-bold text-[#111827]`}>
                  {L('howItWorksTitle', 'How It Works (3 Simple Steps)')}
                </h3>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  {data.simpleSteps.map((step) => (
                    <div
                      key={step.stepNumber}
                      className="rounded-xl border border-[#D6D3CD] bg-white p-5 space-y-2"
                    >
                      <p className="font-mono text-base font-bold text-[#047857]">
                        {step.stepNumber}.
                      </p>
                      <p className={`${cardTitleSize} font-bold text-[#111827]`}>
                        {step.title}
                      </p>
                      <p className={`${subSize} text-[#374151]`}>{step.description}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Interactive Daily Order Cards */}
            <div className="space-y-4">
              {data.orders.map((order) => (
                <div
                  key={order.id}
                  className={`rounded-xl border-2 p-6 transition-colors ${
                    order.ready
                      ? 'border-[#047857] bg-[#ECFDF5]'
                      : 'border-[#D6D3CD] bg-white'
                  }`}
                >
                  <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
                    <div className="space-y-2 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-base font-semibold text-[#4B5563]">
                        <span>{order.windowLabel}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {order.fulfillment === 'pickup'
                            ? L('pickupTag', 'Pickup')
                            : L('deliveryTag', 'Delivery')}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{order.channel}</span>
                      </div>

                      <h4 className={`${cardTitleSize} font-bold text-[#111827]`}>
                        {order.customerName} — {order.neighborhood}
                      </h4>

                      <p className={`${bodySize} font-semibold text-[#1F2937]`}>
                        {order.itemsSummary}
                      </p>

                      {order.note && (
                        <p className={`${subSize} text-[#374151]`}>{order.note}</p>
                      )}
                    </div>

                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center lg:flex-col lg:items-end shrink-0">
                      <p className={`${headingSize} font-bold text-[#111827] tabular-nums`}>
                        ${order.totalUsd}
                      </p>

                      <button
                        type="button"
                        disabled={savingId === order.id}
                        onClick={() => void handleToggleOrderReady(order.id)}
                        className={`inline-flex min-h-[60px] min-w-[230px] items-center justify-center gap-2.5 rounded-xl border-2 px-6 py-3.5 text-lg font-bold transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#047857]/30 ${
                          order.ready
                            ? 'border-[#047857] bg-[#047857] text-white hover:bg-[#065F46]'
                            : 'border-[#111827] bg-white text-[#111827] hover:bg-[#111827] hover:text-white'
                        }`}
                      >
                        <CheckCircle2 className="h-6 w-6 shrink-0" />
                        <span>
                          {order.ready
                            ? L('markedReady', 'Ready for Handoff')
                            : L('markReady', 'Mark Ready')}
                        </span>
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 2: DELIVERY & PICKUP SCHEDULE */}
        {activeTab === 'schedule' && (
          <div className="space-y-4">
            {data.deliverySchedule.map((slot) => (
              <div
                key={slot.id}
                className={`rounded-xl border-2 p-6 transition-colors ${
                  slot.completed
                    ? 'border-[#047857] bg-[#ECFDF5]'
                    : 'border-[#D6D3CD] bg-white'
                }`}
              >
                <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
                  <div className="space-y-2 flex-1">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-base font-semibold text-[#4B5563]">
                      <span className="inline-flex items-center gap-1.5 text-[#047857] font-bold">
                        <Clock className="h-5 w-5 shrink-0" />
                        <span>
                          {slot.dayLabel} · {slot.timeWindow}
                        </span>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {slot.type === 'pickup'
                          ? L('pickupTag', 'Pickup')
                          : L('deliveryTag', 'Delivery')}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums font-bold text-[#111827]">
                        {slot.packsCount} {L('packsUnit', 'packs')}
                      </span>
                    </div>

                    <h4 className={`${cardTitleSize} font-bold text-[#111827]`}>
                      {slot.area}
                    </h4>

                    <p className={`${bodySize} font-semibold text-[#1F2937]`}>
                      {slot.customerName}
                    </p>

                    <p className={`${subSize} text-[#374151]`}>{slot.handlerNote}</p>
                  </div>

                  <button
                    type="button"
                    disabled={savingId === slot.id}
                    onClick={() => void handleToggleDeliveryDone(slot.id)}
                    className={`inline-flex min-h-[60px] min-w-[230px] items-center justify-center gap-2.5 rounded-xl border-2 px-6 py-3.5 text-lg font-bold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#047857]/30 ${
                      slot.completed
                        ? 'border-[#047857] bg-[#047857] text-white hover:bg-[#065F46]'
                        : 'border-[#111827] bg-white text-[#111827] hover:bg-[#111827] hover:text-white'
                    }`}
                  >
                    <Check className="h-6 w-6 shrink-0" />
                    <span>
                      {slot.completed
                        ? L('markedDelivered', 'Delivered')
                        : L('markDelivered', 'Mark Delivered')}
                    </span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* TAB 3: SUPPLY BRIEF & PROFIT CALCULATOR */}
        {activeTab === 'supplies' && (
          <div className="space-y-6">
            {/* Supply Process Summary */}
            <div className="rounded-xl border border-[#D6D3CD] bg-white p-6 space-y-4">
              <h3 className={`${cardTitleSize} font-bold text-[#111827]`}>
                {data.supplyBrief.marketName}
              </h3>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3 border-t border-[#E5E7EB] pt-4">
                <div>
                  <p className="text-sm font-semibold text-[#4B5563]">Viaje / Ruta</p>
                  <p className={`${subSize} font-semibold text-[#111827] mt-1`}>
                    {data.supplyBrief.travelTimeNote}
                  </p>
                </div>
                <div>
                  <p className="text-sm font-semibold text-[#4B5563]">Acompañamiento</p>
                  <p className={`${subSize} font-semibold text-[#111827] mt-1`}>
                    {data.supplyBrief.companionsNote}
                  </p>
                </div>
                <div>
                  <p className="text-sm font-semibold text-[#4B5563]">Compra Habitual</p>
                  <p className={`${subSize} font-semibold text-[#111827] mt-1`}>
                    {data.supplyBrief.typicalTripNote}
                  </p>
                </div>
              </div>
            </div>

            {/* Interactive Big-Button Calculator */}
            <div className="rounded-xl border border-[#D6D3CD] bg-white p-6 space-y-6">
              <div>
                <h3 className={`${cardTitleSize} font-bold text-[#111827]`}>
                  {L('calculatorTitle', 'Quick Supply & Earnings Helper')}
                </h3>
                <p className={`${subSize} text-[#374151] mt-1`}>
                  {L('packsPerSackNote', '')}
                </p>
              </div>

              <div className="space-y-4 divide-y divide-[#E5E7EB]">
                {/* Row 1: White Sacks */}
                <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:items-center sm:justify-between">
                  <p className={`${bodySize} font-bold text-[#111827]`}>
                    {L('sacksWhiteLabel', 'Primary Sacks')}
                  </p>
                  <div className="flex items-center gap-4">
                    <button
                      type="button"
                      onClick={() => setWhiteSacks((v) => Math.max(0, v - 1))}
                      aria-label="Decrease white sacks"
                      className="inline-flex h-14 w-14 items-center justify-center rounded-xl border-2 border-[#111827] bg-white text-[#111827] hover:bg-[#111827] hover:text-white transition-colors"
                    >
                      <Minus className="h-6 w-6" />
                    </button>
                    <span className="w-12 text-center font-mono text-2xl font-bold tabular-nums text-[#111827]">
                      {whiteSacks}
                    </span>
                    <button
                      type="button"
                      onClick={() => setWhiteSacks((v) => Math.min(20, v + 1))}
                      aria-label="Increase white sacks"
                      className="inline-flex h-14 w-14 items-center justify-center rounded-xl border-2 border-[#111827] bg-white text-[#111827] hover:bg-[#111827] hover:text-white transition-colors"
                    >
                      <Plus className="h-6 w-6" />
                    </button>
                  </div>
                </div>

                {/* Row 2: Yellow Sacks */}
                <div className="flex flex-col gap-3 pt-4 sm:flex-row sm:items-center sm:justify-between">
                  <p className={`${bodySize} font-bold text-[#111827]`}>
                    {L('sacksYellowLabel', 'Secondary Sacks')}
                  </p>
                  <div className="flex items-center gap-4">
                    <button
                      type="button"
                      onClick={() => setYellowSacks((v) => Math.max(0, v - 1))}
                      aria-label="Decrease yellow sacks"
                      className="inline-flex h-14 w-14 items-center justify-center rounded-xl border-2 border-[#111827] bg-white text-[#111827] hover:bg-[#111827] hover:text-white transition-colors"
                    >
                      <Minus className="h-6 w-6" />
                    </button>
                    <span className="w-12 text-center font-mono text-2xl font-bold tabular-nums text-[#111827]">
                      {yellowSacks}
                    </span>
                    <button
                      type="button"
                      onClick={() => setYellowSacks((v) => Math.min(20, v + 1))}
                      aria-label="Increase yellow sacks"
                      className="inline-flex h-14 w-14 items-center justify-center rounded-xl border-2 border-[#111827] bg-white text-[#111827] hover:bg-[#111827] hover:text-white transition-colors"
                    >
                      <Plus className="h-6 w-6" />
                    </button>
                  </div>
                </div>

                {/* Row 3: Weekly Packs Goal */}
                <div className="flex flex-col gap-3 pt-4 sm:flex-row sm:items-center sm:justify-between">
                  <p className={`${bodySize} font-bold text-[#111827]`}>
                    {L('packsGoalLabel', 'Weekly Packs Target')}
                  </p>
                  <div className="flex items-center gap-4">
                    <button
                      type="button"
                      onClick={() => setGoalPacks((v) => Math.max(5, v - 5))}
                      aria-label="Decrease weekly packs"
                      className="inline-flex h-14 w-14 items-center justify-center rounded-xl border-2 border-[#111827] bg-white text-[#111827] hover:bg-[#111827] hover:text-white transition-colors"
                    >
                      <Minus className="h-6 w-6" />
                    </button>
                    <span className="w-16 text-center font-mono text-2xl font-bold tabular-nums text-[#047857]">
                      {goalPacks}
                    </span>
                    <button
                      type="button"
                      onClick={() => setGoalPacks((v) => Math.min(200, v + 5))}
                      aria-label="Increase weekly packs"
                      className="inline-flex h-14 w-14 items-center justify-center rounded-xl border-2 border-[#111827] bg-white text-[#111827] hover:bg-[#111827] hover:text-white transition-colors"
                    >
                      <Plus className="h-6 w-6" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Clean 3-Metric Result Strip */}
              <div className="grid grid-cols-1 gap-4 border-t border-[#D6D3CD] pt-6 sm:grid-cols-3">
                <div className="rounded-xl bg-[#F1EFEA] p-5">
                  <p className="text-base font-semibold text-[#374151]">
                    {L('cornCostLabel', 'Ingredient Cost')} ({goalPacks} {L('packsUnit', 'packs')})
                  </p>
                  <p className="mt-1 font-mono text-3xl font-bold tabular-nums text-[#111827]">
                    ~${weeklyCornCostUsd}
                  </p>
                  <p className="mt-1 text-sm text-[#4B5563] tabular-nums">
                    Viaje completo ({totalSacks} bultos): ${tripCornCostUsd} (~{totalPossiblePacksFromTrip}{' '}
                    {L('packsUnit', 'packs')})
                  </p>
                </div>

                <div className="rounded-xl bg-[#F1EFEA] p-5">
                  <p className="text-base font-semibold text-[#374151]">
                    {L('estimatedSalesLabel', 'Weekly Sales')}
                  </p>
                  <p className="mt-1 font-mono text-3xl font-bold tabular-nums text-[#111827]">
                    ${weeklySalesUsd}
                  </p>
                  <p className="mt-1 text-sm text-[#4B5563] tabular-nums">
                    ${weeklySalesUsd * 4} / mes (4 semanas)
                  </p>
                </div>

                <div className="rounded-xl bg-[#ECFDF5] border border-[#047857]/30 p-5">
                  <p className="text-base font-semibold text-[#065F46]">
                    {L('estimatedGrossProfitLabel', 'Estimated Profit')}
                  </p>
                  <p className="mt-1 font-mono text-3xl font-bold tabular-nums text-[#047857]">
                    ~${weeklyGrossProfitUsd} / sem
                  </p>
                  <p className="mt-1 text-sm font-semibold text-[#065F46] tabular-nums">
                    ~${weeklyGrossProfitUsd * 4} / mes
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: CUSTOMER STOREFRONT & INSTAGRAM / FACEBOOK PREVIEW */}
        {activeTab === 'storefront' && (
          <div className="space-y-7">
            {/* Editorial 16:9 Hero Banner */}
            <div className="relative overflow-hidden rounded-2xl border border-[#D6D3CD] bg-[#1F2937]">
              {data.heroImageUrl && !heroImgBroken ? (
                <img
                  src={data.heroImageUrl}
                  alt={data.brandName}
                  referrerPolicy="no-referrer"
                  onError={() => setHeroImgBroken(true)}
                  className="aspect-[16/9] max-h-[420px] w-full object-cover"
                />
              ) : (
                <div className="flex aspect-[16/9] max-h-[360px] w-full items-center justify-center bg-[#292524] text-[#F5F5F4]">
                  <Store className="h-14 w-14 opacity-50" />
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent" />
              <div className="absolute bottom-0 left-0 right-0 p-6 sm:p-8 text-white space-y-2">
                <p className="text-base font-semibold text-[#FDE68A]">
                  {data.locationLabel}
                </p>
                <h3 className="text-3xl sm:text-4xl font-bold tracking-tight text-balance">
                  {data.brandName}
                </h3>
                <p className="max-w-2xl text-lg text-[#F3F4F6]">{data.tagline}</p>
              </div>
            </div>

            {/* 2-Column Product Showcase */}
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
              {data.products.map((product) => {
                const qty = demoCart[product.id] ?? 0;
                const imgBroken = Boolean(brokenProdImgs[product.id]);
                return (
                  <div
                    key={product.id}
                    className="flex flex-col overflow-hidden rounded-2xl border border-[#D6D3CD] bg-white"
                  >
                    {product.imageUrl && !imgBroken ? (
                      <img
                        src={product.imageUrl}
                        alt={product.name}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setBrokenProdImgs((prev) => ({ ...prev, [product.id]: true }))
                        }
                        className="aspect-[4/3] w-full object-cover"
                      />
                    ) : (
                      <div className="flex aspect-[4/3] w-full items-center justify-center bg-[#F1EFEA] text-[#57534E]">
                        <Package className="h-12 w-12 opacity-60" />
                      </div>
                    )}
                    <div className="flex flex-1 flex-col justify-between gap-5 p-6">
                      <div className="space-y-2">
                        {product.badge && (
                          <p className="text-sm font-bold text-[#047857]">{product.badge}</p>
                        )}
                        <h4 className={`${cardTitleSize} font-bold text-[#111827]`}>
                          {product.name}
                        </h4>
                        <p className={`${subSize} text-[#374151]`}>{product.subtitle}</p>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[#E5E7EB] pt-4">
                        <p className="font-mono text-3xl font-bold tabular-nums text-[#111827]">
                          ${product.priceUsd}
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setDemoSubmitted(false);
                            setDemoCart((prev) => ({
                              ...prev,
                              [product.id]: (prev[product.id] ?? 0) + 1,
                            }));
                          }}
                          className="inline-flex min-h-[56px] items-center gap-2 rounded-xl bg-[#047857] px-5 py-3 text-base font-bold text-white hover:bg-[#065F46] transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#047857]/30"
                        >
                          <ShoppingBag className="h-5 w-5 shrink-0" />
                          <span>
                            {L('addToBag', 'Add (+1)')}
                            {qty > 0 ? ` (${qty})` : ''}
                          </span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Interactive Demo Order Bar */}
            {demoCartCount > 0 && (
              <div className="rounded-2xl border-2 border-[#047857] bg-[#ECFDF5] p-6 space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-base font-bold text-[#065F46]">
                      {L('demoCartTitle', 'Sample Customer Order')}
                    </p>
                    <p className={`${bodySize} font-bold text-[#111827] tabular-nums mt-1`}>
                      {demoCartCount} {L('packsUnit', 'packs')} · Total ${demoCartTotalUsd}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setDemoCart({});
                        setDemoSubmitted(false);
                      }}
                      className="min-h-[52px] rounded-xl border-2 border-[#374151] bg-white px-5 py-2.5 text-base font-bold text-[#111827] hover:bg-[#F1EFEA]"
                    >
                      {L('clearDemoCart', 'Clear')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDemoSubmitted(true)}
                      className="min-h-[52px] rounded-xl bg-[#047857] px-6 py-2.5 text-base font-bold text-white hover:bg-[#065F46]"
                    >
                      {L('sendDemoOrder', 'Preview Order Confirmation')}
                    </button>
                  </div>
                </div>

                {demoSubmitted && (
                  <p className={`${subSize} font-bold text-[#047857]`}>
                    {L('demoOrderSent', 'Order preview confirmed.')}
                  </p>
                )}
              </div>
            )}

            {/* Instagram & Facebook Preview Card */}
            <div className="rounded-2xl border border-[#D6D3CD] bg-white p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E7EB] pb-4">
                <div className="flex items-center gap-2.5">
                  <Share2 className="h-5 w-5 text-[#047857]" />
                  <h4 className={`${cardTitleSize} font-bold text-[#111827]`}>
                    {L('socialPreviewTitle', 'Instagram & Facebook Preview')}
                  </h4>
                </div>
                <span className="font-mono text-base font-bold text-[#4B5563]">
                  {data.socialPostPreview.handle}
                </span>
              </div>

              <p className={`${cardTitleSize} font-bold text-[#111827]`}>
                {data.socialPostPreview.headline}
              </p>
              <p className={`${bodySize} text-[#1F2937]`}>{data.socialPostPreview.body}</p>
              <p className="text-base font-semibold text-[#047857]">
                {data.socialPostPreview.hashtags}
              </p>
            </div>

            {/* Real Photo Deck Gallery */}
            {Array.isArray(data.gallery) && data.gallery.length > 0 && (
              <div className="space-y-4">
                <div>
                  <h4 className={`${cardTitleSize} font-bold text-[#111827]`}>
                    {L('galleryTitle', 'Photo Deck')}
                  </h4>
                  {data.uiLabels?.gallerySubtitle && (
                    <p className={`${subSize} text-[#374151] mt-1`}>
                      {data.uiLabels.gallerySubtitle}
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
                  {data.gallery.map((photo) => {
                    const imgBroken = Boolean(brokenProdImgs[photo.id]);
                    return (
                      <div
                        key={photo.id}
                        className="flex flex-col overflow-hidden rounded-2xl border border-[#D6D3CD] bg-white"
                      >
                        <div className="aspect-[4/3] w-full overflow-hidden bg-[#F1EFEA]">
                          {!imgBroken ? (
                            <img
                              src={photo.imageUrl}
                              alt={photo.title}
                              referrerPolicy="no-referrer"
                              onError={() =>
                                setBrokenProdImgs((prev) => ({ ...prev, [photo.id]: true }))
                              }
                              className={`h-full w-full ${
                                photo.fit === 'contain' ? 'object-contain p-2' : 'object-cover'
                              }`}
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-[#57534E]">
                              <Package className="h-10 w-10 opacity-50" />
                            </div>
                          )}
                        </div>
                        <div className="p-5 space-y-1.5">
                          <h5 className="text-lg font-bold text-[#111827]">{photo.title}</h5>
                          <p className="text-base text-[#374151] leading-relaxed">
                            {photo.caption}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

interface PersonalMockupTriggerProps {
  onOpen: () => void;
  isOpen: boolean;
  label: string;
}

export const PersonalMockupTriggerButton: React.FC<PersonalMockupTriggerProps> = ({
  onOpen,
  isOpen,
  label,
}) => (
  <button
    type="button"
    onClick={onOpen}
    className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
      isOpen
        ? 'border border-amber-400/50 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
        : 'bg-emerald-600 text-white hover:bg-emerald-500'
    }`}
  >
    <Eye className="h-3.5 w-3.5 shrink-0" />
    <span>{label}</span>
  </button>
);

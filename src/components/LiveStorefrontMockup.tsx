import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Download,
  MapPin,
  Minus,
  Package,
  Phone,
  Plus,
  Share2,
  ShoppingBag,
  Store,
  Truck,
  X,
} from 'lucide-react';
import type {
  MockupOrder,
  PersonalClientMockupData,
} from './PersonalClientMockupView.tsx';

export interface StorefrontProductItem {
  id: string;
  category: string;
  name: string;
  description: string;
  priceUsd: number;
  packsCount: number;
  unitDetail: string;
  tag?: string;
  imageUrl?: string;
}

export interface StorefrontStoryPhoto {
  id: string;
  title: string;
  caption: string;
  imageUrl: string;
  fit?: 'cover' | 'contain';
}

export interface StorefrontConfig {
  announcementBar: string;
  navLinks: Array<{ id: string; label: string }>;
  heroKicker: string;
  heroHeadline: string;
  heroSubheadline: string;
  heroPrimaryCta: string;
  heroSecondaryMeta: string;
  menuHeading: string;
  menuSubheading: string;
  availabilityPrefix: string;
  availabilitySuffix: string;
  products: StorefrontProductItem[];
  storyKicker: string;
  storyHeadline: string;
  storyParagraph1: string;
  storyParagraph2: string;
  storyPhotos: StorefrontStoryPhoto[];
  howItWorksHeading: string;
  howItWorksSteps: Array<{ num: string; title: string; text: string }>;
  contactHeading: string;
  contactSubtitle: string;
  phoneDisplay: string;
  instagramHandle: string;
  facebookName: string;
  serviceAreas: string;
  orderNumberPrefix: string;
  deliveryWindows: string[];
  paymentMethods: string[];
  mockupPdfUrl?: string;
  mockupPdfFilename?: string;
  labels: Record<string, string>;
}

interface LiveStorefrontMockupProps {
  data: PersonalClientMockupData;
  onOrderPlaced: (order: MockupOrder) => Promise<void>;
  onSwitchToManager: () => void;
  onClose: () => void;
}

interface ConfirmedReceipt {
  orderNumber: string;
  customerName: string;
  phone: string;
  fulfillment: 'delivery' | 'pickup';
  address: string;
  windowLabel: string;
  paymentMethod: string;
  itemsSummary: string;
  totalUsd: number;
}

export const LiveStorefrontMockup: React.FC<LiveStorefrontMockupProps> = ({
  data,
  onOrderPlaced,
  onSwitchToManager,
  onClose,
}) => {
  const sf = data.storefront;
  const [cart, setCart] = useState<Record<string, number>>({});
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Checkout form state
  const [fulfillment, setFulfillment] = useState<'delivery' | 'pickup'>('delivery');
  const [windowLabel, setWindowLabel] = useState(sf?.deliveryWindows?.[0] ?? '');
  const [paymentMethod, setPaymentMethod] = useState(sf?.paymentMethods?.[0] ?? '');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [customerNote, setCustomerNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [receipt, setReceipt] = useState<ConfirmedReceipt | null>(null);

  const [heroBroken, setHeroBroken] = useState(false);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  const L = (key: string, fallback: string) => sf?.labels?.[key] ?? fallback;

  const products = useMemo(() => sf?.products ?? [], [sf?.products]);

  const cartEntries = useMemo(
    () =>
      products
        .map((p) => ({ product: p, qty: cart[p.id] ?? 0 }))
        .filter((entry) => entry.qty > 0),
    [products, cart]
  );

  const cartItemCount = useMemo(
    () => cartEntries.reduce((sum, e) => sum + e.qty, 0),
    [cartEntries]
  );

  const cartPacksTotal = useMemo(
    () => cartEntries.reduce((sum, e) => sum + e.qty * (e.product.packsCount || 1), 0),
    [cartEntries]
  );

  const cartSubtotalUsd = useMemo(
    () => cartEntries.reduce((sum, e) => sum + e.qty * e.product.priceUsd, 0),
    [cartEntries]
  );

  const alreadyOrderedPacks = useMemo(
    () => data.orders.reduce((sum, o) => sum + (Number(o.packsCount) || 0), 0),
    [data.orders]
  );

  const remainingPacks = Math.max(0, (data.weeklyGoalPacks || 20) - alreadyOrderedPacks);

  if (!sf) return null;

  const adjustCart = (productId: string, delta: number) => {
    setReceipt(null);
    setCart((prev) => {
      const nextQty = Math.max(0, (prev[productId] ?? 0) + delta);
      if (nextQty === 0) {
        const copy = { ...prev };
        delete copy[productId];
        return copy;
      }
      return { ...prev, [productId]: nextQty };
    });
  };

  const scrollToSection = (sectionId: string) => {
    const el = document.getElementById(`live-sf-${sectionId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleConfirmOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (cartEntries.length === 0) return;

    const cleanName = customerName.trim();
    const cleanPhone = customerPhone.trim();
    const cleanAddress = customerAddress.trim();
    if (!cleanName || !cleanPhone) {
      setFormError('Por favor escribe tu nombre y teléfono para confirmar.');
      return;
    }
    if (fulfillment === 'delivery' && !cleanAddress) {
      setFormError('Por favor escribe tu dirección o barrio para la entrega.');
      return;
    }

    setSubmitting(true);
    try {
      const nextNum = 101 + data.orders.length;
      const orderNumber = `${sf.orderNumberPrefix || 'ORD'}-${nextNum}`;
      const itemsSummary = cartEntries
        .map((e) => `${e.qty}× ${e.product.name}`)
        .join(' + ');

      const newOrder: MockupOrder = {
        id: `ord-${Date.now()}`,
        customerName: cleanName,
        neighborhood:
          fulfillment === 'delivery' ? cleanAddress : L('pickupOption', 'Pickup'),
        channel: 'Web Online',
        fulfillment,
        windowLabel: windowLabel || sf.deliveryWindows[0] || '',
        itemsSummary,
        packsCount: cartPacksTotal,
        totalUsd: cartSubtotalUsd,
        note: [
          `#${orderNumber}`,
          `Tel: ${cleanPhone}`,
          paymentMethod,
          customerNote.trim(),
        ]
          .filter(Boolean)
          .join(' · '),
        ready: false,
      };

      await onOrderPlaced(newOrder);

      setReceipt({
        orderNumber,
        customerName: cleanName,
        phone: cleanPhone,
        fulfillment,
        address: cleanAddress,
        windowLabel: newOrder.windowLabel,
        paymentMethod,
        itemsSummary,
        totalUsd: cartSubtotalUsd,
      });
      setCart({});
      setCustomerNote('');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-[#FAF9F6] text-[#111827]"
      lang={data.language || 'es'}
    >
      {/* Slim Preview Switcher Strip (Non-intrusive, lets user jump to Mom's Order Board or exit) */}
      <div className="bg-[#111827] text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-xs font-semibold text-[#6EE7B7] whitespace-nowrap">
              {L('previewBarLabel', 'Live Storefront Preview')}
            </span>
            <span className="hidden md:inline text-xs text-slate-300 truncate">
              {L('previewBarHint', '')}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {sf.mockupPdfUrl && (
              <a
                href={sf.mockupPdfUrl}
                download={sf.mockupPdfFilename || 'storefront-mockup.pdf'}
                className="inline-flex items-center gap-1.5 rounded-md border border-emerald-400/50 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5 shrink-0" />
                <span>{L('downloadPdfButton', 'Download PDF')}</span>
              </a>
            )}
            <button
              type="button"
              onClick={onSwitchToManager}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#047857] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#059669] transition-colors whitespace-nowrap shrink-0"
            >
              <ClipboardList className="h-3.5 w-3.5 shrink-0" />
              <span>{data.uiLabels?.backToManagerButton ?? 'Manager View'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-600 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
              <span>{data.uiLabels?.exitPreviewButton ?? 'Close'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Slim Brand Announcement Bar */}
      <div className="bg-[#047857] text-white">
        <div className="mx-auto max-w-7xl px-4 py-2 text-center text-xs sm:text-sm font-medium tracking-wide">
          {sf.announcementBar}
        </div>
      </div>

      {/* Sticky 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 border-b border-[#E5E2DC] bg-[#FAF9F6]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-4 py-4 sm:px-6">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={() => scrollToSection('hero')}
            className="font-['Playfair_Display',Georgia,serif] text-xl sm:text-2xl font-bold tracking-tight text-[#111827] whitespace-nowrap shrink-0"
          >
            {data.brandName}
          </button>

          {/* Zone 2: 4 Clean Single-Line Nav Links */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#4B5563]">
            {sf.navLinks.map((link) => (
              <button
                key={link.id}
                type="button"
                onClick={() => scrollToSection(link.id)}
                className="hover:text-[#111827] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
              >
                {link.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: 1 Primary Action Button (Cart) */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#111827] px-4 py-2 text-sm font-semibold text-white hover:bg-[#047857] transition-colors whitespace-nowrap shrink-0"
            >
              <ShoppingBag className="h-4 w-4 shrink-0" />
              <span>{L('cartButton', 'Cart')}</span>
              {cartItemCount > 0 && (
                <span className="font-mono tabular-nums text-[#A7F3D0]">
                  ({cartItemCount} · ${cartSubtotalUsd})
                </span>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* SECTION 1: EDITORIAL STOREFRONT HERO */}
      <section id="live-sf-hero" className="mx-auto max-w-7xl px-4 pt-8 pb-14 sm:px-6 lg:pt-12">
        <div className="grid grid-cols-1 items-stretch gap-8 lg:grid-cols-12">
          <div className="flex flex-col justify-center space-y-6 lg:col-span-6 lg:pr-4">
            <p className="text-sm font-semibold text-[#047857]">{sf.heroKicker}</p>
            <h1 className="font-['Playfair_Display',Georgia,serif] text-4xl sm:text-5xl font-bold leading-[1.12] tracking-tight text-[#111827] text-balance">
              {sf.heroHeadline}
            </h1>
            <p className="max-w-xl text-base sm:text-lg leading-relaxed text-[#374151]">
              {sf.heroSubheadline}
            </p>
            <div className="flex flex-wrap items-center gap-4 pt-2">
              <button
                type="button"
                onClick={() => scrollToSection('menu')}
                className="inline-flex min-h-[54px] items-center gap-2.5 rounded-xl bg-[#047857] px-7 py-3.5 text-base font-bold text-white hover:bg-[#065F46] transition-colors whitespace-nowrap shrink-0"
              >
                <span>{sf.heroPrimaryCta}</span>
                <ArrowRight className="h-5 w-5 shrink-0" />
              </button>
              <a
                href={`tel:${sf.phoneDisplay.replace(/[^0-9+]/g, '')}`}
                className="inline-flex min-h-[54px] items-center gap-2 rounded-xl border border-[#D6D3CD] bg-white px-5 py-3.5 text-base font-semibold text-[#111827] hover:border-[#111827] transition-colors whitespace-nowrap shrink-0"
              >
                <Phone className="h-4 w-4 shrink-0 text-[#047857]" />
                <span className="font-mono tabular-nums">{sf.phoneDisplay}</span>
              </a>
            </div>
            <p className="text-sm text-[#4B5563] pt-1">{sf.heroSecondaryMeta}</p>
          </div>

          <div className="lg:col-span-6">
            <div className="relative h-full min-h-[300px] overflow-hidden rounded-2xl border border-[#E5E2DC] bg-[#292524]">
              {data.heroImageUrl && !heroBroken ? (
                <img
                  src={data.heroImageUrl}
                  alt={data.brandName}
                  referrerPolicy="no-referrer"
                  onError={() => setHeroBroken(true)}
                  className="h-full w-full object-cover aspect-[16/10] lg:aspect-auto"
                />
              ) : (
                <div className="flex h-full min-h-[320px] items-center justify-center text-[#E7E5E4]">
                  <Store className="h-14 w-14 opacity-50" />
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
              <div className="absolute bottom-5 left-5 right-5 flex flex-wrap items-center justify-between gap-2 text-sm font-medium text-white">
                <span>{sf.serviceAreas}</span>
                <span className="font-mono tabular-nums font-semibold text-[#FDE68A]">
                  {sf.instagramHandle}
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 2: FEATURED MENU & ONLINE ORDERING */}
      <section
        id="live-sf-menu"
        className="border-t border-[#E5E2DC] bg-white py-16 sm:py-20"
      >
        <div className="mx-auto max-w-7xl px-4 sm:px-6 space-y-10">
          <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div className="max-w-2xl space-y-2">
              <h2 className="font-['Playfair_Display',Georgia,serif] text-3xl sm:text-4xl font-bold tracking-tight text-[#111827] text-balance">
                {sf.menuHeading}
              </h2>
              <p className="text-base sm:text-lg text-[#4B5563] leading-relaxed">
                {sf.menuSubheading}
              </p>
            </div>

            <div className="text-sm font-semibold text-[#047857] tabular-nums">
              {sf.availabilityPrefix} {remainingPacks} {sf.availabilitySuffix}{' '}
              {data.weeklyGoalPacks}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-8 md:grid-cols-3">
            {products.map((product) => {
              const qty = cart[product.id] ?? 0;
              const imgBroken = Boolean(brokenImages[product.id]);
              return (
                <article
                  key={product.id}
                  className="flex flex-col overflow-hidden rounded-2xl border border-[#E5E2DC] bg-[#FAF9F6] transition-transform duration-200 hover:-translate-y-0.5"
                >
                  <div className="aspect-[4/3] w-full overflow-hidden bg-[#F1EFEA]">
                    {product.imageUrl && !imgBroken ? (
                      <img
                        src={product.imageUrl}
                        alt={product.name}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setBrokenImages((prev) => ({ ...prev, [product.id]: true }))
                        }
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-[#78716C]">
                        <Package className="h-12 w-12 opacity-50" />
                      </div>
                    )}
                  </div>

                  <div className="flex flex-1 flex-col justify-between gap-6 p-6">
                    <div className="space-y-2">
                      <div className="flex items-center gap-2 text-xs font-semibold text-[#047857]">
                        <span>{product.category}</span>
                        {product.tag && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-[#4B5563]">{product.tag}</span>
                          </>
                        )}
                      </div>
                      <h3 className="text-xl font-bold text-[#111827] leading-snug">
                        {product.name}
                      </h3>
                      <p className="text-sm sm:text-base text-[#4B5563] leading-relaxed">
                        {product.description}
                      </p>
                    </div>

                    <div className="space-y-4 border-t border-[#E5E2DC] pt-4">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-mono text-2xl font-bold tabular-nums text-[#111827]">
                          ${product.priceUsd}
                        </span>
                        <span className="text-sm text-[#4B5563]">{product.unitDetail}</span>
                      </div>

                      {qty === 0 ? (
                        <button
                          type="button"
                          onClick={() => adjustCart(product.id, 1)}
                          className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#111827] px-5 py-3 text-base font-bold text-white hover:bg-[#047857] transition-colors whitespace-nowrap"
                        >
                          <Plus className="h-4 w-4 shrink-0" />
                          <span>{L('addButton', 'Add to Order')}</span>
                        </button>
                      ) : (
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => adjustCart(product.id, -1)}
                              aria-label="Remove one"
                              className="inline-flex h-12 w-12 items-center justify-center rounded-xl border border-[#111827] bg-white text-[#111827] hover:bg-[#111827] hover:text-white transition-colors"
                            >
                              <Minus className="h-4 w-4" />
                            </button>
                            <span className="w-8 text-center font-mono text-lg font-bold tabular-nums text-[#111827]">
                              {qty}
                            </span>
                            <button
                              type="button"
                              onClick={() => adjustCart(product.id, 1)}
                              aria-label="Add one more"
                              className="inline-flex h-12 w-12 items-center justify-center rounded-xl border border-[#111827] bg-white text-[#111827] hover:bg-[#111827] hover:text-white transition-colors"
                            >
                              <Plus className="h-4 w-4" />
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => setDrawerOpen(true)}
                            className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#047857] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#065F46] transition-colors whitespace-nowrap"
                          >
                            <span>{L('cartButton', 'Cart')}</span>
                            <ArrowRight className="h-4 w-4 shrink-0" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* SECTION 3: AUTHENTIC KITCHEN STORY & REAL PHOTOS */}
      <section
        id="live-sf-historia"
        className="border-t border-[#E5E2DC] bg-[#FAF9F6] py-16 sm:py-20"
      >
        <div className="mx-auto max-w-7xl px-4 sm:px-6 space-y-10">
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-end">
            <div className="space-y-3 lg:col-span-7">
              <p className="text-sm font-semibold text-[#047857]">{sf.storyKicker}</p>
              <h2 className="font-['Playfair_Display',Georgia,serif] text-3xl sm:text-4xl font-bold leading-tight tracking-tight text-[#111827] text-balance">
                {sf.storyHeadline}
              </h2>
            </div>
            <div className="space-y-3 text-base sm:text-lg leading-relaxed text-[#374151] lg:col-span-5">
              <p>{sf.storyParagraph1}</p>
              <p>{sf.storyParagraph2}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-8 md:grid-cols-2">
            {sf.storyPhotos.map((photo) => {
              const broken = Boolean(brokenImages[photo.id]);
              return (
                <figure
                  key={photo.id}
                  className="overflow-hidden rounded-2xl border border-[#E5E2DC] bg-white"
                >
                  <div className="aspect-[4/3] w-full overflow-hidden bg-[#F1EFEA]">
                    {!broken ? (
                      <img
                        src={photo.imageUrl}
                        alt={photo.title}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setBrokenImages((prev) => ({ ...prev, [photo.id]: true }))
                        }
                        className={`h-full w-full ${
                          photo.fit === 'contain' ? 'object-contain p-3' : 'object-cover'
                        }`}
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-[#78716C]">
                        <Package className="h-12 w-12 opacity-50" />
                      </div>
                    )}
                  </div>
                  <figcaption className="p-6 space-y-1">
                    <p className="text-lg font-bold text-[#111827]">{photo.title}</p>
                    <p className="text-base text-[#4B5563]">{photo.caption}</p>
                  </figcaption>
                </figure>
              );
            })}
          </div>
        </div>
      </section>

      {/* SECTION 4: SIMPLE 3-STEP ORDERING + CLEAN FOOTER */}
      <section
        id="live-sf-como-pedir"
        className="border-t border-[#E5E2DC] bg-white py-16 sm:py-20"
      >
        <div className="mx-auto max-w-7xl px-4 sm:px-6 space-y-10">
          <h2 className="font-['Playfair_Display',Georgia,serif] text-3xl sm:text-4xl font-bold tracking-tight text-[#111827] text-balance">
            {sf.howItWorksHeading}
          </h2>

          <div className="grid grid-cols-1 gap-8 md:grid-cols-3">
            {sf.howItWorksSteps.map((step) => (
              <div
                key={step.num}
                className="space-y-3 border-t border-[#E5E2DC] pt-6"
              >
                <p className="font-mono text-sm font-bold text-[#047857]">{step.num}.</p>
                <h3 className="text-xl font-bold text-[#111827]">{step.title}</h3>
                <p className="text-base leading-relaxed text-[#4B5563]">{step.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* FOOTER & CONTACT */}
      <footer id="live-sf-contacto" className="bg-[#111827] text-white py-14">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 space-y-10">
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-center">
            <div className="space-y-2 lg:col-span-7">
              <h2 className="font-['Playfair_Display',Georgia,serif] text-2xl sm:text-3xl font-bold text-white">
                {sf.contactHeading}
              </h2>
              <p className="text-base text-slate-300">{sf.contactSubtitle}</p>
            </div>
            <div className="flex flex-wrap items-center gap-4 lg:col-span-5 lg:justify-end">
              <a
                href={`tel:${sf.phoneDisplay.replace(/[^0-9+]/g, '')}`}
                className="inline-flex min-h-[50px] items-center gap-2 rounded-xl bg-[#047857] px-6 py-3 text-base font-bold text-white hover:bg-[#059669] transition-colors whitespace-nowrap"
              >
                <Phone className="h-4 w-4 shrink-0" />
                <span className="font-mono tabular-nums">{sf.phoneDisplay}</span>
              </a>
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                className="inline-flex min-h-[50px] items-center gap-2 rounded-xl border border-slate-600 bg-slate-800 px-6 py-3 text-base font-semibold text-white hover:bg-slate-700 transition-colors whitespace-nowrap"
              >
                <ShoppingBag className="h-4 w-4 shrink-0" />
                <span>{sf.heroPrimaryCta}</span>
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-3 border-t border-slate-800 pt-6 text-sm text-slate-400 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="inline-flex items-center gap-1.5 text-slate-200 font-medium">
                <MapPin className="h-4 w-4 text-[#34D399]" />
                <span>{sf.serviceAreas}</span>
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1.5">
                <Share2 className="h-3.5 w-3.5 text-[#34D399]" />
                <span>
                  Instagram {sf.instagramHandle} · Facebook {sf.facebookName}
                </span>
              </span>
            </div>
            <span>{L('footerNote', data.brandName)}</span>
          </div>
        </div>
      </footer>

      {/* SLIDE-OVER CART & REAL CHECKOUT DRAWER */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/60"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex h-full w-full max-w-lg flex-col bg-white text-[#111827] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#E5E2DC] px-6 py-5">
              <div className="flex items-center gap-2.5">
                <ShoppingBag className="h-5 w-5 text-[#047857]" />
                <h3 className="text-xl font-bold text-[#111827]">
                  {receipt ? L('receiptBadge', 'Order Confirmed') : L('drawerTitle', 'Your Order')}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close drawer"
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#E5E2DC] text-[#374151] hover:bg-[#F3F4F6]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-6">
              {receipt ? (
                <div className="space-y-6">
                  <div className="rounded-2xl border border-[#047857]/30 bg-[#ECFDF5] p-6 space-y-3">
                    <div className="flex items-center gap-2 text-[#047857] font-bold">
                      <CheckCircle2 className="h-6 w-6 shrink-0" />
                      <span>{L('receiptBadge', 'Confirmed')}</span>
                    </div>
                    <h4 className="font-['Playfair_Display',Georgia,serif] text-2xl font-bold text-[#111827]">
                      {L('receiptHeadline', 'Thank you for your order!')}
                    </h4>
                    <p className="text-base text-[#374151]">{L('receiptSubline', '')}</p>
                  </div>

                  <div className="divide-y divide-[#E5E2DC] rounded-xl border border-[#E5E2DC] bg-[#FAF9F6] px-5 text-sm sm:text-base">
                    <div className="flex justify-between py-3.5">
                      <span className="text-[#4B5563]">{L('receiptOrderNumber', 'Order #')}</span>
                      <span className="font-mono font-bold text-[#111827]">
                        #{receipt.orderNumber}
                      </span>
                    </div>
                    <div className="flex justify-between py-3.5 gap-4">
                      <span className="text-[#4B5563]">Cliente</span>
                      <span className="font-semibold text-[#111827] text-right">
                        {receipt.customerName} ({receipt.phone})
                      </span>
                    </div>
                    <div className="flex justify-between py-3.5 gap-4">
                      <span className="text-[#4B5563]">Pedido</span>
                      <span className="font-semibold text-[#111827] text-right">
                        {receipt.itemsSummary}
                      </span>
                    </div>
                    <div className="flex justify-between py-3.5 gap-4">
                      <span className="text-[#4B5563]">Horario</span>
                      <span className="font-semibold text-[#111827] text-right">
                        {receipt.windowLabel}
                      </span>
                    </div>
                    <div className="flex justify-between py-3.5 gap-4">
                      <span className="text-[#4B5563]">Pago</span>
                      <span className="font-semibold text-[#111827] text-right">
                        {receipt.paymentMethod}
                      </span>
                    </div>
                    <div className="flex justify-between py-4 text-lg font-bold">
                      <span className="text-[#111827]">{L('totalLabel', 'Total')}</span>
                      <span className="font-mono tabular-nums text-[#047857]">
                        ${receipt.totalUsd}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-3 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setDrawerOpen(false);
                        onSwitchToManager();
                      }}
                      className="inline-flex min-h-[54px] w-full items-center justify-center gap-2 rounded-xl bg-[#047857] px-6 py-3.5 text-base font-bold text-white hover:bg-[#065F46] transition-colors"
                    >
                      <ClipboardList className="h-5 w-5 shrink-0" />
                      <span>{L('receiptSeeInMomBoard', 'View Order in Manager Board')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setReceipt(null)}
                      className="inline-flex min-h-[48px] w-full items-center justify-center rounded-xl border border-[#D6D3CD] bg-white px-5 py-3 text-base font-semibold text-[#111827] hover:bg-[#F3F4F6] transition-colors"
                    >
                      {L('receiptNewOrder', 'Place Another Test Order')}
                    </button>
                  </div>
                </div>
              ) : cartEntries.length === 0 ? (
                <div className="flex h-64 flex-col items-center justify-center text-center space-y-3">
                  <ShoppingBag className="h-10 w-10 text-[#9CA3AF]" />
                  <p className="text-lg font-bold text-[#111827]">
                    {L('emptyCartTitle', 'Your bag is empty')}
                  </p>
                  <p className="max-w-xs text-base text-[#4B5563]">
                    {L('emptyCartSubtitle', 'Add items from the menu to begin.')}
                  </p>
                </div>
              ) : (
                <form onSubmit={(e) => void handleConfirmOrder(e)} className="space-y-6">
                  {/* Cart Items */}
                  <div className="divide-y divide-[#E5E2DC] rounded-xl border border-[#E5E2DC] bg-[#FAF9F6] px-4">
                    {cartEntries.map(({ product, qty }) => (
                      <div
                        key={product.id}
                        className="flex items-center justify-between gap-3 py-4"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-base font-bold text-[#111827]">{product.name}</p>
                          <p className="text-sm text-[#4B5563] font-mono tabular-nums">
                            ${product.priceUsd} × {qty} = ${product.priceUsd * qty}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => adjustCart(product.id, -1)}
                            className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#D6D3CD] bg-white text-[#111827] hover:border-[#111827]"
                          >
                            <Minus className="h-4 w-4" />
                          </button>
                          <span className="w-6 text-center font-mono text-base font-bold tabular-nums">
                            {qty}
                          </span>
                          <button
                            type="button"
                            onClick={() => adjustCart(product.id, 1)}
                            className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#D6D3CD] bg-white text-[#111827] hover:border-[#111827]"
                          >
                            <Plus className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Subtotal / Free Delivery */}
                  <div className="space-y-2 border-b border-[#E5E2DC] pb-4 text-base">
                    <div className="flex justify-between text-[#4B5563]">
                      <span>{L('subtotalLabel', 'Subtotal')}</span>
                      <span className="font-mono tabular-nums">${cartSubtotalUsd}</span>
                    </div>
                    <div className="flex justify-between text-[#4B5563]">
                      <span>{L('deliveryFeeLabel', 'Delivery')}</span>
                      <span className="font-bold text-[#047857]">
                        {L('deliveryFreeText', 'FREE')}
                      </span>
                    </div>
                    <div className="flex justify-between pt-2 text-lg font-bold text-[#111827]">
                      <span>{L('totalLabel', 'Total')}</span>
                      <span className="font-mono tabular-nums">${cartSubtotalUsd}</span>
                    </div>
                  </div>

                  {/* Fulfillment Toggle */}
                  <div className="space-y-2.5">
                    <label className="block text-sm font-bold text-[#111827]">
                      {L('fulfillmentLabel', 'Delivery or Pickup')}
                    </label>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <button
                        type="button"
                        onClick={() => setFulfillment('delivery')}
                        className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl border-2 px-3 py-2.5 text-sm font-bold transition-colors ${
                          fulfillment === 'delivery'
                            ? 'border-[#047857] bg-[#ECFDF5] text-[#065F46]'
                            : 'border-[#D6D3CD] bg-white text-[#374151]'
                        }`}
                      >
                        <Truck className="h-4 w-4 shrink-0" />
                        <span>{L('deliveryOption', 'Free Delivery')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setFulfillment('pickup')}
                        className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl border-2 px-3 py-2.5 text-sm font-bold transition-colors ${
                          fulfillment === 'pickup'
                            ? 'border-[#047857] bg-[#ECFDF5] text-[#065F46]'
                            : 'border-[#D6D3CD] bg-white text-[#374151]'
                        }`}
                      >
                        <Store className="h-4 w-4 shrink-0" />
                        <span>{L('pickupOption', 'Pickup')}</span>
                      </button>
                    </div>
                  </div>

                  {/* Time Window */}
                  <div className="space-y-1.5">
                    <label className="block text-sm font-bold text-[#111827]">
                      {L('windowLabel', 'Schedule')}
                    </label>
                    <select
                      value={windowLabel}
                      onChange={(e) => setWindowLabel(e.target.value)}
                      className="min-h-[48px] w-full rounded-xl border border-[#D6D3CD] bg-white px-4 py-2.5 text-base text-[#111827] focus:border-[#047857] focus:outline-none"
                    >
                      {sf.deliveryWindows.map((win) => (
                        <option key={win} value={win}>
                          {win}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Customer Info */}
                  <div className="space-y-3">
                    <div>
                      <label className="block text-sm font-bold text-[#111827] mb-1">
                        {L('nameLabel', 'Full Name')}
                      </label>
                      <input
                        type="text"
                        required
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder={L('namePlaceholder', '')}
                        className="min-h-[48px] w-full rounded-xl border border-[#D6D3CD] bg-white px-4 py-2.5 text-base text-[#111827] focus:border-[#047857] focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-sm font-bold text-[#111827] mb-1">
                        {L('phoneLabel', 'Phone / WhatsApp')}
                      </label>
                      <input
                        type="tel"
                        required
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        placeholder={L('phonePlaceholder', '')}
                        className="min-h-[48px] w-full rounded-xl border border-[#D6D3CD] bg-white px-4 py-2.5 text-base text-[#111827] focus:border-[#047857] focus:outline-none"
                      />
                    </div>

                    {fulfillment === 'delivery' && (
                      <div>
                        <label className="block text-sm font-bold text-[#111827] mb-1">
                          {L('addressLabel', 'Delivery Address')}
                        </label>
                        <input
                          type="text"
                          required
                          value={customerAddress}
                          onChange={(e) => setCustomerAddress(e.target.value)}
                          placeholder={L('addressPlaceholder', '')}
                          className="min-h-[48px] w-full rounded-xl border border-[#D6D3CD] bg-white px-4 py-2.5 text-base text-[#111827] focus:border-[#047857] focus:outline-none"
                        />
                      </div>
                    )}

                    <div>
                      <label className="block text-sm font-bold text-[#111827] mb-1">
                        {L('paymentLabel', 'Payment Method')}
                      </label>
                      <select
                        value={paymentMethod}
                        onChange={(e) => setPaymentMethod(e.target.value)}
                        className="min-h-[48px] w-full rounded-xl border border-[#D6D3CD] bg-white px-4 py-2.5 text-base text-[#111827] focus:border-[#047857] focus:outline-none"
                      >
                        {sf.paymentMethods.map((pm) => (
                          <option key={pm} value={pm}>
                            {pm}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-sm font-bold text-[#111827] mb-1">
                        {L('noteLabel', 'Note (Optional)')}
                      </label>
                      <input
                        type="text"
                        value={customerNote}
                        onChange={(e) => setCustomerNote(e.target.value)}
                        placeholder={L('notePlaceholder', '')}
                        className="min-h-[48px] w-full rounded-xl border border-[#D6D3CD] bg-white px-4 py-2.5 text-base text-[#111827] focus:border-[#047857] focus:outline-none"
                      />
                    </div>
                  </div>

                  {formError && (
                    <p className="text-sm font-semibold text-red-700">{formError}</p>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex min-h-[56px] w-full items-center justify-center gap-2 rounded-xl bg-[#047857] px-6 py-3.5 text-lg font-bold text-white hover:bg-[#065F46] disabled:opacity-60 transition-colors"
                  >
                    <span>
                      {submitting
                        ? L('submittingButton', 'Sending...')
                        : `${L('submitButton', 'Confirm Order')} · $${cartSubtotalUsd}`}
                    </span>
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

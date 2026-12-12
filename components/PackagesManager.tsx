"use client";
import { GlassCard, GlassRadioGroup } from "@/components/dashboard/GlassCard";

import Image from "next/image";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import {
  IconCopy,
  IconEye,
  IconEyeOff,
  IconGift,
  IconPackage,
  IconPencil,
  IconPlus,
  IconSparkles,
  IconTrash,
  type Icon,
} from "@tabler/icons-react";

import { AddOnEventsField } from "@/components/catalog/AddOnEventsField";
import { EventEditorPage } from "@/components/catalog/EventEditorPage";
import { EventTemplatesSheet } from "@/components/catalog/EventTemplatesSheet";
import { ProcessingFeeHint } from "@/components/catalog/ProcessingFeeHint";
import { StyleEditorPage } from "@/components/catalog/StyleEditorPage";
import { StyleImageLibrary } from "@/components/catalog/StyleImageLibrary";
import { EmptyCard } from "@/components/dashboard/DashboardHome";
import { IconBadge, RowText, SettingsSection, settingsRowClassName } from "@/components/dashboard/settings/SettingsUi";
import { SortableList } from "@/components/SortableList";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroupItem } from "@/components/ui/radio-group";
import {
  Sheet,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import type {
  DepositType,
  PackageDayMode,
  PackageSession,
  PackageWalkInMode,
} from "@/schemas/packageSchema";
import { USER_ROLE_LABELS, type UserRole } from "@/schemas/roleSchema";
import type { RegionId, RegionPrices } from "@/schemas/settingSchema";
import type { StyleImageItem } from "@/schemas/styleImageSchema";
import {
  describeAddOnEvents,
  isAddOnForAllEvents,
} from "@/utils/booking/addOnEvents";
import { getEventDayMode, getEventSessions } from "@/utils/booking/events";
import { formatDeposit, formatRm } from "@/utils/booking/pricing";
import { getRegionPriceRange, omitRegions } from "@/utils/booking/regions";
import { getStyleExtraRm } from "@/utils/booking/styleExtras";
import {
  accountUsesLooks,
  accountUsesStyles,
  catalogSettingsLabel,
  getStyleTerms,
  type StyleTerms,
} from "@/utils/styleTerms";
import {
  buildCatalogEditorHref,
  EVENTS_SETTINGS_HREF,
  getCatalogEditorTarget,
} from "@/utils/dashboardShell";

export type PackageItem = {
  _id: string;
  name: string;
  description?: string;
  price?: number;
  deposit?: number;
  deposit_type?: DepositType;
  region_prices?: RegionPrices;
  sessions?: PackageSession[];
  day_mode?: PackageDayMode;
  walk_in_mode?: PackageWalkInMode;
  /** Which role this event is for. Missing = the account's first role. */
  role?: UserRole;
  order: number;
};

export type StyleItem = {
  _id: string;
  name: string;
  order: number;
  /** Which role this style or look is for. Missing = the account's first role. */
  role?: UserRole;
  kind?: "style" | "look";
  variants: {
    name: string;
    order: number;
    /** Styles have at most one; looks up to five. */
    image_urls: string[];
    price: number;
    deposit: number;
    deposit_type?: DepositType;
    event_extra_price?: number;
  }[];
};

type RawStyleVariant = Omit<StyleItem["variants"][number], "image_urls"> & {
  image_url?: string;
  image_urls?: string[];
};

/** Normalizes a `/api/styles` or `/api/looks` document. */
export function toStyleItem(
  raw: Omit<StyleItem, "variants"> & { variants: RawStyleVariant[] }
): StyleItem {
  return {
    _id: raw._id,
    name: raw.name,
    order: raw.order,
    ...(raw.role ? { role: raw.role } : {}),
    ...(raw.kind ? { kind: raw.kind } : {}),
    variants: raw.variants.map(({ image_url, image_urls, ...variant }) => ({
      ...variant,
      image_urls: image_urls ?? (image_url ? [image_url] : []),
    })),
  };
}

export type AddOnItem = {
  _id: string;
  name: string;
  description?: string;
  price: number;
  order: number;
  /** Events it's offered for. Missing = every event. */
  package_ids?: string[];
};

type Tab = "packages" | "styles" | "looks" | "addons";

function parseTab(value: string | null): Tab {
  if (value === "styles" || value === "addons" || value === "looks") return value;
  return "packages";
}

function buildEventsSettingsHref(tab: Tab): string {
  return tab === "packages" ? EVENTS_SETTINGS_HREF : `${EVENTS_SETTINGS_HREF}?tab=${tab}`;
}

type DeleteTarget = {
  type: "package" | "style" | "addon";
  id: string;
  name: string;
};

type AddOnFormState = {
  name: string;
  description: string;
  price: string;
  /** Events it's offered for. Empty = all events. */
  packageIds: string[];
};

function getDeleteLabel(type: DeleteTarget["type"], styleTerms: StyleTerms) {
  if (type === "package") return "event";
  if (type === "style") return styleTerms.one;
  return "add-on";
}

const inputClassName = cn(
  "h-10 w-full rounded-md border border-border bg-background px-3 text-sm text-foreground",
  "placeholder:text-muted-foreground",
  "outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
);

function parseOptionalNumber(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function describeRegionPriceRange(
  prices: RegionPrices | undefined,
  hiddenRegions: RegionId[]
) {
  const range = getRegionPriceRange(omitRegions(prices, hiddenRegions));
  if (!range) return "No state prices set";
  return range.min === range.max
    ? formatRm(range.min)
    : `${formatRm(range.min)} – ${formatRm(range.max)}`;
}

/** Next unused "Name copy" / "Name copy 2" so a duplicate stays distinct. */
function duplicateName(name: string, existing: string[]) {
  const stripped = name.trim().replace(/ copy(?: \d+)?$/, "");
  const taken = new Set(existing);
  const first = `${stripped} copy`;
  if (!taken.has(first)) return first;
  let n = 2;
  while (taken.has(`${stripped} copy ${n}`)) n += 1;
  return `${stripped} copy ${n}`;
}

function describeEventSessions(pkg: PackageItem) {
  const sessions = getEventSessions(pkg);
  if (sessions.length === 1) return sessions[0].name;
  const days =
    getEventDayMode(pkg) === "same_day" ? "Same day" : "Different days";
  return `${sessions.map((session) => session.name).join(", ")} · ${days}`;
}

function describeEventPrice(
  pkg: PackageItem,
  chargeBy: "package" | "style",
  regionPricesPerEvent: boolean,
  hiddenRegions: RegionId[],
  styleTerms: StyleTerms,
  hybridTravel = false,
  baseRegion: RegionId | null = null
) {
  if (chargeBy === "style") return `Priced by ${styleTerms.one}`;
  const home =
    pkg.price != null ? formatRm(pkg.price) : "No price set";
  const stateHidden = baseRegion
    ? [...hiddenRegions, baseRegion]
    : hiddenRegions;
  const stateRange = hybridTravel
    ? getRegionPriceRange(omitRegions(pkg.region_prices, stateHidden))
    : null;
  const stateLabel = stateRange
    ? stateRange.min === stateRange.max
      ? formatRm(stateRange.min)
      : `${formatRm(stateRange.min)} – ${formatRm(stateRange.max)}`
    : null;
  const price = regionPricesPerEvent
    ? describeRegionPriceRange(pkg.region_prices, hiddenRegions)
    : stateLabel
      ? `${home} · ${stateLabel}`
      : home;
  const deposit = formatDeposit(pkg.deposit, pkg.deposit_type);
  return deposit ? `${price} · ${deposit} deposit` : price;
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label>{label}</Label>
      {children}
    </div>
  );
}

export function CatalogItemCard({
  icon,
  title,
  description,
  footer,
  onEdit,
  onDuplicate,
  onDelete,
  children,
}: {
  icon: Icon;
  title: string;
  description: string;
  footer?: string;
  onEdit: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  children?: React.ReactNode;
}) {
  return (
    <GlassCard className={cn("overflow-hidden")}>
      <div className="flex items-center gap-3 py-3 pr-2 pl-4">
        <IconBadge icon={icon} />
        <div className="flex min-w-0 flex-1 flex-col">
          <RowText title={title} description={description} />
          {footer ? (
            <p className="min-w-0 truncate text-xs text-muted-foreground">{footer}</p>
          ) : null}
        </div>
        <div className="flex shrink-0 gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onEdit}
            aria-label={`Edit ${title}`}
          >
            <IconPencil />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onDuplicate}
            aria-label={`Duplicate ${title}`}
          >
            <IconCopy />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onDelete}
            aria-label={`Delete ${title}`}
          >
            <IconTrash />
          </Button>
        </div>
      </div>
      {children}
    </GlassCard>
  );
}

/**
 * Events & styles list. Events and styles are added/edited on their own pages
 * (`/dashboard/settings/events/(event|style)/(new|[id])`), rendered here so the
 * list state is shared; add-ons use a sheet.
 */
export function PackagesManager({
  initialPackages,
  initialStyles,
  initialStyleImages = [],
  initialAddOns,
  initialShowAddOnPrices,
  chargeBy,
  regionPricesPerEvent = false,
  hybridTravel = false,
  baseRegion = null,
  unservedRegions = [],
  styleTerms,
  roles = [],
}: {
  initialPackages: PackageItem[];
  initialStyles: StyleItem[];
  initialStyleImages?: StyleImageItem[];
  initialAddOns: AddOnItem[];
  initialShowAddOnPrices: boolean;
  chargeBy: "package" | "style";
  /** Travel is charged by state per event: events are priced per state instead of one price. */
  regionPricesPerEvent?: boolean;
  /** Hybrid: home price plus a full price for each state outside the base state. */
  hybridTravel?: boolean;
  baseRegion?: RegionId | null;
  /** States the stylist doesn't serve; hidden from per-event state prices. */
  unservedRegions?: RegionId[];
  styleTerms: StyleTerms;
  roles?: readonly UserRole[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const editor = getCatalogEditorTarget(pathname);
  // The dashboard shell remounts on every server render, so the tab lives in the URL to survive saves.
  const [tab, setTabState] = useState<Tab>(() => parseTab(searchParams.get("tab")));
  const [packages, setPackages] = useState(initialPackages);
  const [styles, setStyles] = useState(initialStyles);
  const [styleImages, setStyleImages] = useState(initialStyleImages);
  const [addOns, setAddOns] = useState(initialAddOns);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [reordering, setReordering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editingAddOnId, setEditingAddOnId] = useState<string | null>(null);
  const [addOnForm, setAddOnForm] = useState<AddOnFormState>({
    name: "",
    description: "",
    price: "",
    packageIds: [],
  });
  const [showAddOnPrices, setShowAddOnPrices] = useState(initialShowAddOnPrices);
  const [savingShowAddOnPrices, setSavingShowAddOnPrices] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const openedEditorFromList = useRef(false);
  const mixedCatalog = accountUsesLooks(roles) && accountUsesStyles(roles);
  const styleItems = mixedCatalog
    ? styles.filter((item) => item.kind !== "look")
    : styles;
  const lookItems = styles.filter((item) => item.kind === "look");
  const activeTab = !mixedCatalog && tab === "looks" ? "styles" : tab;

  function catalogApi(kind: StyleItem["kind"] | undefined) {
    if (kind === "look" || (!kind && styleTerms.kind === "look")) return "/api/looks";
    return "/api/styles";
  }

  function roleCaption(role: UserRole | undefined) {
    if (roles.length < 2) return null;
    const resolved = role ?? roles[0];
    return resolved ? USER_ROLE_LABELS[resolved] : null;
  }

  function setTab(next: Tab) {
    setTabState(next);
    if (pathname === EVENTS_SETTINGS_HREF) {
      window.history.replaceState(null, "", buildEventsSettingsHref(next));
    }
  }

  function openEditor(
    type: "event" | "style",
    id: string | null,
    duplicateId?: string
  ) {
    setTab(
      type === "event" ? "packages" : tab === "looks" ? "looks" : "styles"
    );
    setError(null);
    openedEditorFromList.current = true;
    router.push(buildCatalogEditorHref(type, id, duplicateId), { scroll: false });
  }

  function duplicateAddOn(addOn: AddOnItem) {
    setEditingAddOnId(null);
    setAddOnForm({
      name: duplicateName(
        addOn.name,
        addOns.map((item) => item.name)
      ),
      description: addOn.description ?? "",
      price: addOn.price.toString(),
      packageIds: addOn.package_ids ?? [],
    });
    setError(null);
    setSheetOpen(true);
  }

  /**
   * Returns to the list and refreshes server data. An editor opened from the list goes back in history, so the list
   * isn't stacked twice (which made the list's Back button land on the list again).
   */
  function closeEditorAndRefresh(listTab: Tab) {
    setTabState(listTab);
    if (openedEditorFromList.current) {
      openedEditorFromList.current = false;
      window.addEventListener("popstate", () => router.refresh(), { once: true });
      router.back();
      return;
    }
    router.replace(buildEventsSettingsHref(listTab), { scroll: false });
    router.refresh();
  }

  function openAddOnSheet(addOn: AddOnItem | null) {
    setEditingAddOnId(addOn?._id ?? null);
    setAddOnForm({
      name: addOn?.name ?? "",
      description: addOn?.description ?? "",
      price: addOn ? addOn.price.toString() : "",
      packageIds: addOn?.package_ids ?? [],
    });
    setError(null);
    setSheetOpen(true);
  }

  async function handleShowAddOnPricesChange(next: boolean) {
    const previous = showAddOnPrices;
    setShowAddOnPrices(next);
    setSavingShowAddOnPrices(true);
    setError(null);

    try {
      const response = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ show_add_on_prices: next }),
      });
      if (!response.ok) {
        setShowAddOnPrices(previous);
        setError("Could not update add-on price visibility.");
      }
    } catch {
      setShowAddOnPrices(previous);
      setError("Could not update add-on price visibility.");
    } finally {
      setSavingShowAddOnPrices(false);
    }
  }

  function openCreateForTab() {
    if (activeTab === "packages") setTemplatesOpen(true);
    else if (activeTab === "styles" || activeTab === "looks") openEditor("style", null);
    else openAddOnSheet(null);
  }

  async function handleReorderPackages(nextPackages: PackageItem[]) {
    const previous = packages;
    const reordered = nextPackages.map((pkg, index) => ({
      ...pkg,
      order: index,
    }));

    setPackages(reordered);
    setReordering(true);
    setError(null);

    try {
      const response = await fetch("/api/packages/reorder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: reordered.map((pkg) => pkg._id) }),
      });

      if (!response.ok) {
        setPackages(previous);
        setError("Failed to reorder events.");
        return;
      }

      const data = await response.json();
      setPackages(data.packages as PackageItem[]);
    } finally {
      setReordering(false);
    }
  }

  async function handleReorderStyles(nextStyles: StyleItem[]) {
    const previous = styles;
    const reordered = nextStyles.map((style, index) => ({
      ...style,
      order: index,
    }));

    const kind = reordered[0]?.kind ?? styleTerms.kind;
    setStyles((current) => {
      const ids = new Set(reordered.map((style) => style._id));
      return [...current.filter((style) => !ids.has(style._id)), ...reordered];
    });
    setReordering(true);
    setError(null);

    try {
      const response = await fetch(`${catalogApi(kind)}/reorder`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: reordered.map((style) => style._id) }),
      });

      if (!response.ok) {
        setStyles(previous);
        setError(`Failed to reorder ${kind === "look" ? "looks" : styleTerms.many}.`);
        return;
      }

      const data = await response.json();
      const responseKey = kind === "look" ? "looks" : "styles";
      const saved = (
        data[responseKey] as Parameters<typeof toStyleItem>[0][]
      ).map((item) => ({ ...toStyleItem(item), kind }));
      setStyles((current) => {
        const ids = new Set(reordered.map((style) => style._id));
        return [...current.filter((style) => !ids.has(style._id)), ...saved];
      });
    } finally {
      setReordering(false);
    }
  }

  async function handleReorderAddOns(nextAddOns: AddOnItem[]) {
    const previous = addOns;
    const reordered = nextAddOns.map((addOn, index) => ({
      ...addOn,
      order: index,
    }));

    setAddOns(reordered);
    setReordering(true);
    setError(null);

    try {
      const response = await fetch("/api/add-ons/reorder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: reordered.map((addOn) => addOn._id) }),
      });

      if (!response.ok) {
        setAddOns(previous);
        setError("Failed to reorder add-ons.");
        return;
      }

      const data = await response.json();
      setAddOns(data.addOns as AddOnItem[]);
    } finally {
      setReordering(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;

    const endpoint = {
      package: `/api/packages/${deleteTarget.id}`,
      style: `${catalogApi(styles.find((style) => style._id === deleteTarget.id)?.kind)}/${deleteTarget.id}`,
      addon: `/api/add-ons/${deleteTarget.id}`,
    }[deleteTarget.type];

    const response = await fetch(endpoint, { method: "DELETE" });
    if (!response.ok) {
      setError(`Failed to delete ${getDeleteLabel(deleteTarget.type, styleTerms)}.`);
      setDeleteTarget(null);
      return;
    }

    if (deleteTarget.type === "package") {
      setPackages((current) =>
        current.filter((pkg) => pkg._id !== deleteTarget.id)
      );
      router.refresh();
    } else if (deleteTarget.type === "style") {
      setStyles((current) =>
        current.filter((style) => style._id !== deleteTarget.id)
      );
    } else {
      setAddOns((current) =>
        current.filter((addOn) => addOn._id !== deleteTarget.id)
      );
    }

    setDeleteTarget(null);
  }

  function handlePackageSaved(saved: PackageItem) {
    setPackages((current) => {
      const exists = current.some((pkg) => pkg._id === saved._id);
      const next = exists
        ? current.map((pkg) => (pkg._id === saved._id ? saved : pkg))
        : [...current, saved];
      return next.sort((a, b) => a.order - b.order);
    });
    closeEditorAndRefresh("packages");
  }

  function handleStyleSaved(saved: StyleItem) {
    setStyles((current) => {
      const exists = current.some((style) => style._id === saved._id);
      const next = exists
        ? current.map((style) => (style._id === saved._id ? saved : style))
        : [...current, saved];
      return next.sort((a, b) => a.order - b.order);
    });
    closeEditorAndRefresh(saved.kind === "look" ? "looks" : "styles");
  }

  async function handleSaveAddOn() {
    if (!addOnForm.name.trim()) {
      setError("Add-on name is required.");
      return;
    }

    const price = parseOptionalNumber(addOnForm.price);
    if (price === undefined || price < 0) {
      setError("Enter a valid price.");
      return;
    }

    const payload = {
      name: addOnForm.name.trim(),
      description: addOnForm.description.trim(),
      price,
      package_ids: addOnForm.packageIds,
      order: editingAddOnId
        ? addOns.find((addOn) => addOn._id === editingAddOnId)?.order ?? addOns.length
        : addOns.length,
    };

    setSaving(true);
    setError(null);

    try {
      const response = await fetch(
        editingAddOnId ? `/api/add-ons/${editingAddOnId}` : "/api/add-ons",
        {
          method: editingAddOnId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );

      const data = await response.json();
      if (!response.ok) {
        setError("Could not save add-on.");
        return;
      }

      const saved = data.addOn as AddOnItem;
      setAddOns((current) => {
        if (editingAddOnId) {
          return current
            .map((addOn) => (addOn._id === saved._id ? saved : addOn))
            .sort((a, b) => a.order - b.order);
        }
        return [...current, saved].sort((a, b) => a.order - b.order);
      });
      setTab("addons");
      setSheetOpen(false);
    } finally {
      setSaving(false);
    }
  }

  if (editor?.type === "event") {
    const pkg = editor.id
      ? (packages.find((item) => item._id === editor.id) ?? null)
      : null;
    const duplicateId = editor.id ? null : searchParams.get("duplicate");
    const source = duplicateId
      ? packages.find((item) => item._id === duplicateId)
      : undefined;
    const draft = source
      ? {
          ...source,
          name: duplicateName(
            source.name,
            packages.map((item) => item.name)
          ),
        }
      : null;
    return (
      <EventEditorPage
        key={editor.id ?? (duplicateId ? `copy-${duplicateId}` : "new")}
        pkg={pkg}
        draft={draft}
        notFound={editor.id !== null && !pkg}
        nextOrder={packages.length}
        chargeBy={chargeBy}
        regionPricesPerEvent={regionPricesPerEvent}
        hybridTravel={hybridTravel}
        baseRegion={baseRegion}
        unservedRegions={unservedRegions}
        styleTerms={styleTerms}
        roles={roles}
        onSaved={handlePackageSaved}
      />
    );
  }

  if (editor?.type === "style") {
    const style = editor.id
      ? (styles.find((item) => item._id === editor.id) ?? null)
      : null;
    const duplicateId = editor.id ? null : searchParams.get("duplicate");
    const source = duplicateId
      ? styles.find((item) => item._id === duplicateId)
      : undefined;
    const draft = source
      ? {
          ...source,
          name: duplicateName(
            source.name,
            styles.map((item) => item.name)
          ),
          // Each photo can only be used once, so a duplicated style starts without copied photos.
          variants: source.variants.map((variant) => ({
            ...variant,
            image_urls: [],
          })),
        }
      : null;
    const usedImageUrls = new Set(
      styles
        .filter((item) => item._id !== style?._id)
        .flatMap((item) => item.variants.flatMap((v) => v.image_urls))
    );
    return (
      <StyleEditorPage
        key={editor.id ?? (duplicateId ? `copy-${duplicateId}` : "new")}
        style={style}
        draft={draft}
        notFound={editor.id !== null && !style}
        nextOrder={styles.length}
        chargeBy={chargeBy}
        styleTerms={
          (style ?? draft)?.kind === "look" || (!(style ?? draft) && tab === "looks")
            ? getStyleTerms("makeupartist")
            : mixedCatalog
              ? getStyleTerms(roles.find((role) => role !== "makeupartist") ?? null)
              : styleTerms
        }
        roles={roles}
        styleImages={styleImages}
        usedImageUrls={usedImageUrls}
        onSaved={handleStyleSaved}
      />
    );
  }

  return (
    <div className="flex flex-col gap-4 px-4 md:px-8">
      <div className="flex items-start justify-between gap-3">
        <section>
          <h2 className="text-xl font-semibold tracking-tight md:text-2xl">
            {roles.length > 0 ? catalogSettingsLabel(roles) : `Events & ${styleTerms.many}`}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Drag to reorder. Manage what clients can book from your profile.
          </p>
        </section>
        <Button
          size="icon"
          className="size-10 shrink-0 rounded-full"
          onClick={openCreateForTab}
          aria-label={
            activeTab === "packages"
              ? "Add event"
              : activeTab === "looks"
                ? "Add look"
                : activeTab === "styles"
                  ? `Add ${mixedCatalog ? "style" : styleTerms.one}`
                  : "Add add-on"
          }
        >
          <IconPlus />
        </Button>
      </div>

      <Tabs
        value={activeTab}
        onValueChange={(value) => setTab(value as Tab)}
        className="gap-3"
      >
        <TabsList
          className={cn(
            "grid h-10! w-full bg-white/30 shadow-sm ring-1 ring-white/60 backdrop-blur-sm dark:bg-white/10 dark:ring-white/15",
            mixedCatalog ? "grid-cols-4" : "grid-cols-3"
          )}
        >
          <TabsTrigger value="packages" className="text-sm">
            Events
          </TabsTrigger>
          <TabsTrigger value="styles" className="text-sm">
            {mixedCatalog ? "Styles" : styleTerms.Many}
          </TabsTrigger>
          {mixedCatalog ? (
            <TabsTrigger value="looks" className="text-sm">
              Looks
            </TabsTrigger>
          ) : null}
          <TabsTrigger value="addons" className="text-sm">
            Add-ons
          </TabsTrigger>
        </TabsList>

        {error && !sheetOpen ? (
          <p className="text-sm text-destructive">{error}</p>
        ) : null}

        <TabsContent value="packages" className="@container/catalog mt-0">
          {packages.length === 0 ? (
            <button
              type="button"
              onClick={() => setTemplatesOpen(true)}
              className="w-full text-left"
            >
              <EmptyCard>
                No events yet. Tap to add from templates.
              </EmptyCard>
            </button>
          ) : (
            <SortableList
              items={packages}
              getItemId={(pkg) => pkg._id}
              onReorder={handleReorderPackages}
              disabled={reordering}
              handleClassName="mt-4"
              grid
              className="@2xl/catalog:columns-2"
              renderItem={(pkg) => (
                <CatalogItemCard
                  icon={IconPackage}
                  title={pkg.name}
                  description={[
                    roleCaption(pkg.role),
                    describeEventPrice(
                      pkg,
                      chargeBy,
                      regionPricesPerEvent,
                      unservedRegions,
                      styleTerms,
                      hybridTravel,
                      baseRegion
                    ),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  footer={describeEventSessions(pkg)}
                  onEdit={() => openEditor("event", pkg._id)}
                  onDuplicate={() => openEditor("event", null, pkg._id)}
                  onDelete={() =>
                    setDeleteTarget({
                      type: "package",
                      id: pkg._id,
                      name: pkg.name,
                    })
                  }
                />
              )}
            />
          )}
        </TabsContent>

        <TabsContent value="styles" className="@container/catalog mt-0 flex flex-col gap-5">
          <StyleImageLibrary
            images={styleImages}
            usedUrls={
              new Set(
                styles.flatMap((item) =>
                  item.variants.flatMap((variant) => variant.image_urls)
                )
              )
            }
            hasStyles={styleItems.length > 0}
            termOne={mixedCatalog ? "style" : styleTerms.one}
            onUploaded={(added) =>
              setStyleImages((current) => [...added, ...current])
            }
            onDeleted={(id) =>
              setStyleImages((current) => current.filter((img) => img._id !== id))
            }
            onUpdated={(previousUrl, image) => {
              setStyleImages((current) =>
                current.map((img) => (img._id === image._id ? image : img))
              );
              setStyles((current) =>
                current.map((style) => ({
                  ...style,
                  variants: style.variants.map((variant) => ({
                    ...variant,
                    image_urls: variant.image_urls.map((url) =>
                      url === previousUrl ? image.url : url
                    ),
                  })),
                }))
              );
            }}
          />

          {styleItems.length === 0 && styleImages.length === 0 ? null : styleItems.length === 0 ? (
            <SettingsSection title={mixedCatalog ? "Styles" : styleTerms.Many}>
              <EmptyCard>
                No {mixedCatalog ? "styles" : styleTerms.many} yet. Tap + to add
                your first {mixedCatalog ? "style" : styleTerms.one} category
                using your uploaded photos.
              </EmptyCard>
            </SettingsSection>
          ) : (
            <SettingsSection title={mixedCatalog ? "Styles" : styleTerms.Many}>
              <SortableList
                items={styleItems}
                getItemId={(style) => style._id}
                onReorder={handleReorderStyles}
                disabled={reordering}
                handleClassName="mt-4"
                grid
                className="@2xl/catalog:columns-2"
                renderItem={(style) => (
                  <CatalogItemCard
                    icon={IconSparkles}
                    title={style.name}
                    description={[
                      roleCaption(style.role),
                      `${style.variants.length} variant${
                        style.variants.length === 1 ? "" : "s"
                      }`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                    onEdit={() => openEditor("style", style._id)}
                    onDuplicate={() => openEditor("style", null, style._id)}
                    onDelete={() =>
                      setDeleteTarget({
                        type: "style",
                        id: style._id,
                        name: style.name,
                      })
                    }
                  >
                    {style.variants.length > 0 ? (
                      <ul className="divide-y divide-white/50 border-t border-white/50 dark:divide-white/10 dark:border-white/10">
                        {style.variants.map((variant) => (
                          <li
                            key={`${style._id}-${variant.order}`}
                            className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm"
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              {variant.image_urls[0] ? (
                                <span className="relative size-8 shrink-0 overflow-hidden rounded-md bg-white/50 dark:bg-white/10">
                                  <Image
                                    src={variant.image_urls[0]}
                                    alt={variant.name}
                                    fill
                                    className="object-cover"
                                    sizes="32px"
                                  />
                                </span>
                              ) : null}
                              <span className="truncate">{variant.name}</span>
                            </span>
                            {chargeBy === "style" ? (
                              <span className="flex shrink-0 flex-col items-end">
                                <span className="font-medium tabular-nums">
                                  {formatRm(variant.price)}
                                </span>
                                {variant.deposit > 0 ? (
                                  <span className="text-xs text-muted-foreground">
                                    {formatDeposit(
                                      variant.deposit,
                                      variant.deposit_type
                                    )}{" "}
                                    deposit
                                  </span>
                                ) : null}
                              </span>
                            ) : getStyleExtraRm(variant) > 0 ? (
                              <span className="shrink-0 font-medium tabular-nums">
                                +{formatRm(getStyleExtraRm(variant))}
                              </span>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </CatalogItemCard>
                )}
              />
            </SettingsSection>
          )}
        </TabsContent>

        {mixedCatalog ? (
          <TabsContent value="looks" className="@container/catalog mt-0">
            {lookItems.length === 0 ? (
              <EmptyCard>No looks yet. Tap + to add your first look.</EmptyCard>
            ) : (
              <SortableList
                items={lookItems}
                getItemId={(style) => style._id}
                onReorder={handleReorderStyles}
                disabled={reordering}
                handleClassName="mt-4"
                grid
                className="@2xl/catalog:columns-2"
                renderItem={(style) => (
                  <CatalogItemCard
                    icon={IconSparkles}
                    title={style.name}
                    description={[
                      roleCaption(style.role ?? "makeupartist"),
                      `${style.variants.length} variant${
                        style.variants.length === 1 ? "" : "s"
                      }`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                    onEdit={() => openEditor("style", style._id)}
                    onDuplicate={() => openEditor("style", null, style._id)}
                    onDelete={() =>
                      setDeleteTarget({
                        type: "style",
                        id: style._id,
                        name: style.name,
                      })
                    }
                  />
                )}
              />
            )}
          </TabsContent>
        ) : null}

        <TabsContent value="addons" className="@container/catalog mt-0 flex flex-col gap-3">
          <SettingsSection title="Add-on prices">
            <GlassRadioGroup
              value={showAddOnPrices ? "show" : "hide"}
              onValueChange={(value) =>
                handleShowAddOnPricesChange(value === "show")
              }
              disabled={savingShowAddOnPrices}
            >
              <label className={cn(settingsRowClassName, "cursor-pointer")}>
                <IconBadge icon={IconEye} />
                <RowText
                  title="Show prices"
                  description="Clients see each add-on's price when picking"
                />
                <RadioGroupItem value="show" aria-label="Show prices" />
              </label>
              <label className={cn(settingsRowClassName, "cursor-pointer")}>
                <IconBadge icon={IconEyeOff} />
                <RowText
                  title="Hide prices"
                  description="Clients only see the add-on name and description"
                />
                <RadioGroupItem value="hide" aria-label="Hide prices" />
              </label>
            </GlassRadioGroup>
          </SettingsSection>

          {addOns.length === 0 ? (
            <EmptyCard>
              No add-ons yet. Tap + to offer extras like accessories or
              touch-ups. Clients skip this step when there are none.
            </EmptyCard>
          ) : (
            <SortableList
              items={addOns}
              getItemId={(addOn) => addOn._id}
              onReorder={handleReorderAddOns}
              disabled={reordering || sheetOpen}
              handleClassName="mt-4"
              grid
              className="@2xl/catalog:columns-2"
              renderItem={(addOn) => (
                <CatalogItemCard
                  icon={IconGift}
                  title={addOn.name}
                  description={`+${formatRm(addOn.price)}${
                    isAddOnForAllEvents(addOn)
                      ? ""
                      : ` · ${describeAddOnEvents(addOn, packages)}`
                  }`}
                  footer={addOn.description}
                  onEdit={() => openAddOnSheet(addOn)}
                  onDuplicate={() => duplicateAddOn(addOn)}
                  onDelete={() =>
                    setDeleteTarget({
                      type: "addon",
                      id: addOn._id,
                      name: addOn.name,
                    })
                  }
                />
              )}
            />
          )}
        </TabsContent>
      </Tabs>

      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent side="bottom" contained className="max-h-[85dvh] overflow-y-auto rounded-t-2xl">
          <SheetHeader>
            <SheetTitle>{editingAddOnId ? "Edit add-on" : "New add-on"}</SheetTitle>
          </SheetHeader>

          <div className="flex flex-col gap-4 px-6">
            <Field label="Name">
              <Input
                className={inputClassName}
                value={addOnForm.name}
                onChange={(event) =>
                  setAddOnForm((current) => ({
                    ...current,
                    name: event.target.value,
                  }))
                }
                placeholder="Jahit Accessories Baju"
              />
            </Field>
            <Field label="Description (optional)">
              <Textarea
                className="min-h-20 text-sm"
                maxLength={500}
                value={addOnForm.description}
                onChange={(event) =>
                  setAddOnForm((current) => ({
                    ...current,
                    description: event.target.value,
                  }))
                }
                placeholder="What's included, how long it takes, etc."
              />
            </Field>
            <Field label="Price">
              <Input
                className={inputClassName}
                type="number"
                min="0"
                step="1"
                value={addOnForm.price}
                onChange={(event) =>
                  setAddOnForm((current) => ({
                    ...current,
                    price: event.target.value,
                  }))
                }
                placeholder="30"
              />
              <ProcessingFeeHint amountRm={addOnForm.price} includeFixed={false} />
            </Field>
            <Field label="Available for">
              <AddOnEventsField
                events={packages}
                value={addOnForm.packageIds}
                onChange={(packageIds) =>
                  setAddOnForm((current) => ({ ...current, packageIds }))
                }
              />
            </Field>
          </div>

          {error && sheetOpen ? (
            <p className="px-6 text-sm text-destructive">{error}</p>
          ) : null}

          <SheetFooter className="flex-row gap-2">
            <Button
              type="button"
              variant="outline"
              className="flex-1"
              onClick={() => setSheetOpen(false)}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button
              type="button"
              className="flex-1"
              onClick={handleSaveAddOn}
              disabled={saving}
            >
              {saving ? <Spinner /> : null}
              {saving ? "Saving..." : "Save"}
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>

      <EventTemplatesSheet
        open={templatesOpen}
        onOpenChange={setTemplatesOpen}
        nextOrder={packages.length}
        roles={roles}
        onAdded={(added) => {
          setPackages((current) =>
            [...current, ...added].sort((a, b) => a.order - b.order)
          );
          router.refresh();
        }}
        onCreateCustom={() => openEditor("event", null)}
      />

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Delete{" "}
              {deleteTarget ? getDeleteLabel(deleteTarget.type, styleTerms) : ""}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete &quot;{deleteTarget?.name}&quot;. This
              action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={confirmDelete}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { IconPlus, IconSparkles } from "@tabler/icons-react";

import { StyleEditorPage } from "@/components/catalog/StyleEditorPage";
import { StyleImageLibrary } from "@/components/catalog/StyleImageLibrary";
import { CatalogItemCard, toStyleItem, type StyleItem } from "@/components/PackagesManager";
import { EmptyCard } from "@/components/dashboard/DashboardHome";
import { SettingsSection } from "@/components/dashboard/settings/SettingsUi";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { USER_ROLE_LABELS, type UserRole } from "@/schemas/roleSchema";
import type { StyleImageItem } from "@/schemas/styleImageSchema";
import { formatDeposit, formatRm } from "@/utils/booking/pricing";
import { getStyleExtraRm } from "@/utils/booking/styleExtras";
import {
  accountUsesLooks,
  accountUsesStyles,
  getStyleTerms,
  type StyleTerms,
} from "@/utils/styleTerms";

type Kind = "style" | "look";

type EditorState = {
  kind: Kind;
  style: StyleItem | null;
  draft: StyleItem | null;
};

function duplicateName(name: string, existing: string[]) {
  const stripped = name.trim().replace(/ copy(?: \d+)?$/, "");
  const taken = new Set(existing);
  const first = `${stripped} copy`;
  if (!taken.has(first)) return first;
  let n = 2;
  while (taken.has(`${stripped} copy ${n}`)) n += 1;
  return `${stripped} copy ${n}`;
}

async function loadCatalog(path: string, key: string, kind: Kind): Promise<StyleItem[]> {
  const response = await fetch(path);
  if (!response.ok) return [];
  const data = await response.json().catch(() => ({}));
  const rows = data[key];
  if (!Array.isArray(rows)) return [];
  return rows.map((row: Parameters<typeof toStyleItem>[0]) => ({
    ...toStyleItem(row),
    kind,
  }));
}

/** Styles and looks editor for onboarding, matching Settings → Events & styles. */
export function OnboardingStylesStep({
  roles,
  chargeBy,
  onEditingChange,
}: {
  roles: UserRole[];
  chargeBy: "package" | "style";
  onEditingChange: (editing: boolean) => void;
}) {
  const mixed = accountUsesLooks(roles) && accountUsesStyles(roles);
  const looksOnly = accountUsesLooks(roles) && !accountUsesStyles(roles);
  const defaultTerms = getStyleTerms(
    looksOnly
      ? "makeupartist"
      : (roles.find((role) => role !== "makeupartist") ?? roles[0] ?? null)
  );
  const [tab, setTab] = useState<Kind>(looksOnly ? "look" : "style");
  const [items, setItems] = useState<StyleItem[]>([]);
  const [images, setImages] = useState<StyleImageItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [reordering, setReordering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<StyleItem | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      accountUsesStyles(roles)
        ? loadCatalog("/api/styles", "styles", "style")
        : Promise.resolve([]),
      accountUsesLooks(roles)
        ? loadCatalog("/api/looks", "looks", "look")
        : Promise.resolve([]),
      fetch("/api/style-images").then(async (response) => {
        if (!response.ok) return [] as StyleImageItem[];
        const data = await response.json().catch(() => ({}));
        return Array.isArray(data.images) ? (data.images as StyleImageItem[]) : [];
      }),
    ])
      .then(([styles, looks, library]) => {
        if (cancelled) return;
        setItems([...styles, ...looks].sort((a, b) => a.order - b.order));
        setImages(library);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [roles]);

  function handleImageUpdated(previousUrl: string, image: StyleImageItem) {
    setImages((current) =>
      current.map((img) => (img._id === image._id ? image : img))
    );
    setItems((current) =>
      current.map((item) => ({
        ...item,
        variants: item.variants.map((variant) => ({
          ...variant,
          image_urls: variant.image_urls.map((url) =>
            url === previousUrl ? image.url : url
          ),
        })),
      }))
    );
  }

  function openEditor(next: EditorState) {
    setError(null);
    setEditor(next);
    onEditingChange(true);
  }

  function closeEditor() {
    setEditor(null);
    onEditingChange(false);
  }

  function termsFor(kind: Kind): StyleTerms {
    if (kind === "look") return getStyleTerms("makeupartist");
    if (mixed) {
      return getStyleTerms(roles.find((role) => role !== "makeupartist") ?? null);
    }
    return defaultTerms;
  }

  function visibleItems(kind: Kind) {
    if (!mixed) return items;
    return items.filter((item) => item.kind === kind);
  }

  function roleCaption(role: UserRole | undefined) {
    if (roles.length < 2) return null;
    const resolved = role ?? roles[0];
    return resolved ? USER_ROLE_LABELS[resolved] : null;
  }

  async function handleReorder(kind: Kind, nextItems: StyleItem[]) {
    const previous = items;
    const reordered = nextItems.map((item, index) => ({ ...item, order: index }));
    const ids = new Set(reordered.map((item) => item._id));
    setItems((current) => [
      ...current.filter((item) => !ids.has(item._id)),
      ...reordered,
    ]);
    setReordering(true);
    setError(null);
    try {
      const response = await fetch(`${termsFor(kind).apiPath}/reorder`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: reordered.map((item) => item._id) }),
      });
      if (!response.ok) {
        setItems(previous);
        setError(`Failed to reorder ${termsFor(kind).many}.`);
      }
    } finally {
      setReordering(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    const terms = termsFor(deleteTarget.kind === "look" ? "look" : "style");
    const response = await fetch(`${terms.apiPath}/${deleteTarget._id}`, {
      method: "DELETE",
    });
    if (!response.ok) {
      setError(`Failed to delete ${terms.one}.`);
      setDeleteTarget(null);
      return;
    }
    setItems((current) => current.filter((item) => item._id !== deleteTarget._id));
    setDeleteTarget(null);
  }

  function handleSaved(saved: StyleItem) {
    if (!editor) return;
    const item = { ...saved, kind: editor.kind };
    setItems((current) => {
      const exists = current.some((style) => style._id === item._id);
      const next = exists
        ? current.map((style) => (style._id === item._id ? item : style))
        : [...current, item];
      return next.sort((a, b) => a.order - b.order);
    });
    closeEditor();
  }

  function renderList(kind: Kind, showVariants: boolean) {
    const terms = termsFor(kind);
    const list = visibleItems(kind);
    if (list.length === 0) {
      return (
        <EmptyCard>
          No {terms.many} yet. Tap + to add your first {terms.one}
          {kind === "style" ? " category using your uploaded photos" : ""}.
        </EmptyCard>
      );
    }

    return (
      <SettingsSection title={terms.Many}>
        <SortableList
          items={list}
          getItemId={(style) => style._id}
          onReorder={(next) => void handleReorder(kind, next)}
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
                `${style.variants.length} variant${style.variants.length === 1 ? "" : "s"}`,
              ]
                .filter(Boolean)
                .join(" · ")}
              onEdit={() => openEditor({ kind, style, draft: null })}
              onDuplicate={() =>
                openEditor({
                  kind,
                  style: null,
                  draft: {
                    ...style,
                    name: duplicateName(
                      style.name,
                      items.map((item) => item.name)
                    ),
                    variants: style.variants.map((variant) => ({
                      ...variant,
                      image_urls: [],
                    })),
                  },
                })
              }
              onDelete={() => setDeleteTarget(style)}
            >
              {showVariants && style.variants.length > 0 ? (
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
                              {formatDeposit(variant.deposit, variant.deposit_type)}{" "}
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
    );
  }

  if (editor) {
    const terms = termsFor(editor.kind);
    const usedImageUrls = new Set(
      items
        .filter((item) => item._id !== editor.style?._id)
        .flatMap((item) => item.variants.flatMap((variant) => variant.image_urls))
    );
    return (
      <StyleEditorPage
        key={editor.style?._id ?? editor.draft?.name ?? "new"}
        style={editor.style}
        draft={editor.draft}
        notFound={false}
        nextOrder={visibleItems(editor.kind).length}
        chargeBy={chargeBy}
        styleTerms={terms}
        roles={roles}
        styleImages={images}
        usedImageUrls={usedImageUrls}
        onSaved={handleSaved}
        onBack={closeEditor}
        flush
      />
    );
  }

  const activeKind: Kind = mixed ? tab : looksOnly ? "look" : "style";
  const activeTerms = termsFor(activeKind);

  return (
    <div className="@container/catalog flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Add {activeTerms.many}, variants, and photos the same way as in Settings.
          You can change them later.
        </p>
        <Button
          size="icon"
          className="size-10 shrink-0 rounded-full"
          onClick={() => openEditor({ kind: activeKind, style: null, draft: null })}
          aria-label={`Add ${activeTerms.one}`}
        >
          <IconPlus />
        </Button>
      </div>

      {loading ? <p className="text-sm text-muted-foreground">Loading…</p> : null}

      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}

      {!loading && mixed ? (
        <Tabs value={tab} onValueChange={(value) => setTab(value as Kind)} className="gap-3">
          <TabsList className="grid h-10! w-full grid-cols-2 bg-white/30 shadow-sm ring-1 ring-white/60 backdrop-blur-sm dark:bg-white/10 dark:ring-white/15">
            <TabsTrigger value="style" className="text-sm">
              Styles
            </TabsTrigger>
            <TabsTrigger value="look" className="text-sm">
              Looks
            </TabsTrigger>
          </TabsList>
          <TabsContent value="style" className="mt-0 flex flex-col gap-5">
            <StyleImageLibrary
              images={images}
              usedUrls={
                new Set(
                  items.flatMap((item) =>
                    item.variants.flatMap((variant) => variant.image_urls)
                  )
                )
              }
              hasStyles={visibleItems("style").length > 0}
              termOne="style"
              onUploaded={(added) => setImages((current) => [...added, ...current])}
              onDeleted={(id) =>
                setImages((current) => current.filter((img) => img._id !== id))
              }
              onUpdated={handleImageUpdated}
            />
            {renderList("style", true)}
          </TabsContent>
          <TabsContent value="look" className="mt-0">
            {renderList("look", false)}
          </TabsContent>
        </Tabs>
      ) : null}

      {!loading && !mixed ? (
        <div className="flex flex-col gap-5">
          <StyleImageLibrary
            images={images}
            usedUrls={
              new Set(
                items.flatMap((item) =>
                  item.variants.flatMap((variant) => variant.image_urls)
                )
              )
            }
            hasStyles={items.length > 0}
            termOne={defaultTerms.one}
            onUploaded={(added) => setImages((current) => [...added, ...current])}
            onDeleted={(id) =>
              setImages((current) => current.filter((img) => img._id !== id))
            }
            onUpdated={handleImageUpdated}
          />
          {renderList(looksOnly ? "look" : "style", true)}
        </div>
      ) : null}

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
              {deleteTarget
                ? termsFor(deleteTarget.kind === "look" ? "look" : "style").one
                : ""}
              ?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete &quot;{deleteTarget?.name}&quot;. This action
              cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => void confirmDelete()}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

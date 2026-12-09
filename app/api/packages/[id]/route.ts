import { NextRequest } from "next/server";
import { WithId } from "mongodb";

import { PackageModel } from "@/models/Package";
import { packageUpdateSchema, type Package } from "@/schemas/packageSchema";
import { toIdString } from "@/schemas/objectId";
import { createResponse, handleError } from "@/utils/apiHelper";
import { requireCatalogUser } from "@/utils/booking/catalogAccess.server";
import { eventRoleForSave } from "@/utils/booking/catalogRoles";

function serializePackage(pkg: WithId<Package>) {
  return {
    ...pkg,
    _id: toIdString(pkg._id),
  };
}

async function getAuthorizedUser() {
  return requireCatalogUser("any");
}

async function getOwnedPackage(id: string, userId: string) {
  const pkg = await new PackageModel().findById(id);
  if (!pkg || pkg.user_id !== userId) {
    return null;
  }
  return pkg;
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await getAuthorizedUser();
    if (!auth) {
      return createResponse({ error: "Unauthorized" }, 401);
    }

    const { id } = await params;
    const existing = await getOwnedPackage(id, auth.userId);
    if (!existing) {
      return createResponse({ error: "Package not found" }, 404);
    }

    const body = await req.json();
    const parsed = packageUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return createResponse({ error: parsed.error.format() }, 400);
    }

    const assigned = eventRoleForSave(
      auth.roles,
      parsed.data.role,
      existing.role
    );
    if (!assigned.ok) {
      return createResponse({ error: assigned.error }, 400);
    }

    await new PackageModel().update(
      id,
      {
        ...parsed.data,
        ...(assigned.role ? { role: assigned.role } : {}),
      } as Partial<Package>,
      packageUpdateSchema
    );

    const updated = await new PackageModel().findById(id);
    if (!updated) {
      return createResponse({ error: "Package not found" }, 404);
    }

    return createResponse({ package: serializePackage(updated) });
  } catch (error) {
    return handleError(error);
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await getAuthorizedUser();
    if (!auth) {
      return createResponse({ error: "Unauthorized" }, 401);
    }

    const { id } = await params;
    const existing = await getOwnedPackage(id, auth.userId);
    if (!existing) {
      return createResponse({ error: "Package not found" }, 404);
    }

    await new PackageModel().delete(id);
    return createResponse({ ok: true });
  } catch (error) {
    return handleError(error);
  }
}

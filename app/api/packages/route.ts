import { NextRequest } from "next/server";
import { WithId } from "mongodb";

import { PackageModel } from "@/models/Package";
import {
  packageInputSchema,
  packageSchema,
  type Package,
} from "@/schemas/packageSchema";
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

export async function GET() {
  try {
    const auth = await getAuthorizedUser();
    if (!auth) {
      return createResponse({ error: "Unauthorized" }, 401);
    }

    const packages = await new PackageModel().find(
      { user_id: auth.userId },
      { sort: { order: 1 } }
    );

    return createResponse({
      packages: packages.map(serializePackage),
    });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await getAuthorizedUser();
    if (!auth) {
      return createResponse({ error: "Unauthorized" }, 401);
    }

    const body = await req.json();
    const parsed = packageInputSchema.safeParse(body);
    if (!parsed.success) {
      return createResponse({ error: parsed.error.format() }, 400);
    }

    const assigned = eventRoleForSave(auth.roles, parsed.data.role);
    if (!assigned.ok) {
      return createResponse({ error: assigned.error }, 400);
    }

    const created = await new PackageModel().create(
      packageSchema.parse({
        ...parsed.data,
        ...(assigned.role ? { role: assigned.role } : {}),
        user_id: auth.userId,
      })
    );

    return createResponse({ package: serializePackage(created) }, 201);
  } catch (error) {
    return handleError(error);
  }
}

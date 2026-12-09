import { NextRequest } from "next/server";
import { ZodSchema } from "zod";
import Stripe from "stripe";

import { PackageModel } from "@/models/Package";
import { SettingModel } from "@/models/Setting";
import { UserModel } from "@/models/User";
import {
  getOnboardingResumeStep,
  isOnboardingComplete,
  onboardingStepRequestSchema,
  updateUserSchema,
  type OnboardingStepRequest,
  type UpdateUser,
  type User,
  getUserRoles,
} from "@/schemas/userSchema";
import { createResponse, handleError } from "@/utils/apiHelper";
import { getSessionUser } from "@/utils/auth/session";
import { toIdString } from "@/schemas/objectId";
import { settingSchema, getDefaultTimeSlots, type TravelSetting } from "@/schemas/settingSchema";
import { getAppUrl } from "@/utils/appUrl";
import { syncRoleCatalog } from "@/utils/booking/defaultCatalog.server";
import {
  refreshSession,
  updateOnboardingProgress,
} from "@/utils/onboarding/progress";
import {
  buildStripeOwner,
  createOnboardingAccountLink,
  ensureStripeAccountId,
} from "@/utils/stripe/connect";

function buildStripeConnectStatus(user: {
  stripe_account_id?: string;
  is_stripe_connected?: boolean;
  deferred_onboarding?: {
    has_minimal_account?: boolean;
    pending_earnings?: number;
    earnings_count?: number;
    onboarding_notifications?: boolean;
  };
}) {
  return {
    accountId: user.stripe_account_id ?? null,
    isStripeConnected: user.is_stripe_connected ?? false,
    deferredOnboarding: {
      hasMinimalAccount: user.deferred_onboarding?.has_minimal_account ?? false,
      pendingEarnings: user.deferred_onboarding?.pending_earnings ?? 0,
      earningsCount: user.deferred_onboarding?.earnings_count ?? 0,
      onboardingNotifications:
        user.deferred_onboarding?.onboarding_notifications ?? false,
    },
  };
}

function buildTravelSetting(
  travel: Extract<OnboardingStepRequest, { step: "role_travel" }>["travel"]
): TravelSetting {
  const { long_distance_rate_per_km: longDistanceRate, ...rest } = travel;
  return longDistanceRate == null
    ? rest
    : { ...rest, long_distance_rate_per_km: longDistanceRate };
}

export async function GET() {
  try {
    const user = await getSessionUser();
    if (!user || isOnboardingComplete(user.onboarding)) {
      return createResponse({ error: "Unauthorized" }, 401);
    }

    const userId = toIdString(user._id);
    if (
      userId &&
      user.onboarding?.congfigureTravelSettings &&
      !user.onboarding.createdFirstPackage
    ) {
      await syncRoleCatalog(userId, [], getUserRoles(user));
      await updateOnboardingProgress(userId, { createdFirstPackage: true });
      const refreshedUser = await refreshSession(userId);
      if (refreshedUser) {
        return createResponse(
          {
            roles: UserModel.userRoles,
            user: refreshedUser,
            resumeStep: getOnboardingResumeStep(refreshedUser.onboarding),
            appUrl: getAppUrl(),
            chargeBy: "package" as const,
            paymentMethod: "payment_gateway" as const,
            stripeConnect: buildStripeConnectStatus(refreshedUser),
          },
          200
        );
      }
    }

    const settings = userId
      ? await new SettingModel().findSettingsByUserId(userId)
      : null;

    return createResponse(
      {
        roles: UserModel.userRoles,
        user,
        resumeStep: getOnboardingResumeStep(user.onboarding),
        appUrl: getAppUrl(),
        chargeBy: settings?.charge_by ?? "package",
        paymentMethod: settings?.payment?.method ?? "payment_gateway",
        stripeConnect: buildStripeConnectStatus(user),
      },
      200
    );
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user || isOnboardingComplete(user.onboarding)) {
      return createResponse({ error: "Unauthorized" }, 401);
    }

    const userId = toIdString(user._id);
    if (!userId) {
      return createResponse({ error: "Unauthorized" }, 401);
    }

    const body = await req.json();
    const parsed = onboardingStepRequestSchema.safeParse(body);
    if (!parsed.success) {
      return createResponse({ error: parsed.error.format() }, 400);
    }

    const stepData = parsed.data;

    switch (stepData.step) {
      case "role_travel": {
        const travel = stepData.travel;
        const roles = stepData.roles?.length ? stepData.roles : [stepData.role];
        const chargeByState =
          travel.enabled &&
          (travel.mode === "region" || travel.mode === "hybrid");
        const charge_by = chargeByState ? "package" : stepData.charge_by;

        await new UserModel().setRoles(userId, roles);

        await updateOnboardingProgress(userId, {
          initial_onboarding: true,
          congfigureTravelSettings: true,
        });

        const settingsModel = new SettingModel();
        await settingsModel.insertSettings(
          userId,
          settingSchema.parse({
            user_id: userId,
            charge_by,
            travel: buildTravelSetting(
              chargeByState ? { ...travel, region_mode: "per_event" } : travel
            ),
            time_slots: getDefaultTimeSlots(charge_by),
          })
        );

        await syncRoleCatalog(userId, [], roles);
        await updateOnboardingProgress(userId, { createdFirstPackage: true });
        await refreshSession(userId);
        return createResponse({ ok: true }, 200);
      }

      case "invoice": {
        const {
          company_name,
          terms_and_conditions,
          company_registration_number,
          company_logo,
        } = stepData;

        const settingsModel = new SettingModel();
        await settingsModel.updateSettingsByUserId(userId, {
          invoice: {
            company_name,
            terms_and_conditions,
            company_registration_number,
            ...(company_logo ? { company_logo } : {}),
          },
        });

        if (!user.email) {
          return createResponse({ error: "Unauthorized" }, 401);
        }

        await updateOnboardingProgress(userId, {
          configuredInvoice: true,
        });
        await refreshSession(userId);
        return createResponse({ ok: true }, 200);
      }

      case "payment": {
        const settingsModel = new SettingModel();
        const existing = await settingsModel.findSettingsByUserId(userId);
        if (!existing) {
          return createResponse(
            { error: "Complete travel settings before choosing payment." },
            400
          );
        }

        if (stepData.method === "manual_transfer") {
          const qrImageUrl = stepData.qr_image_url?.trim();
          const payeeName = stepData.payee_name?.trim();
          const bankName = stepData.bank_name?.trim();
          const accountNumber = stepData.account_number?.trim();

          if (!qrImageUrl || !payeeName || !bankName || !accountNumber) {
            return createResponse(
              {
                error:
                  "Upload your payment QR and fill in payee name, bank, and account number.",
              },
              400
            );
          }

          await settingsModel.updateSettingsByUserId(userId, {
            payment: {
              ...existing.payment,
              method: "manual_transfer",
              balance_due_before: stepData.balance_due_before,
              qr_image_url: qrImageUrl,
              payee_name: payeeName,
              bank_name: bankName,
              account_number: accountNumber,
            },
          });

          await updateOnboardingProgress(userId, {
            configureBankAccount: true,
          });
          await refreshSession(userId);
          return createResponse({ ok: true }, 200);
        }

        await settingsModel.updateSettingsByUserId(userId, {
          payment: {
            ...existing.payment,
            method: "payment_gateway",
            balance_due_before: stepData.balance_due_before,
          },
        });

        try {
          const accountId = await ensureStripeAccountId(
            userId,
            buildStripeOwner(user),
            user.stripe_account_id
          );
          const accountLink = await createOnboardingAccountLink(
            accountId,
            "onboarding"
          );

          if (!accountLink.url) {
            return createResponse(
              { error: "Could not start Stripe setup. Please try again." },
              500
            );
          }

          await refreshSession(userId);
          return createResponse({ ok: true, stripeUrl: accountLink.url }, 200);
        } catch (error) {
          if (error instanceof Stripe.errors.StripeError) {
            return createResponse(
              {
                error:
                  error.message ||
                  "Could not start Stripe setup. Please try again.",
              },
              error.statusCode ?? 400
            );
          }
          throw error;
        }
      }

      case "events": {
        const packages = await new PackageModel().find({ user_id: userId });
        if (packages.length === 0) {
          return createResponse(
            { error: "Choose at least one event to continue." },
            400
          );
        }

        await updateOnboardingProgress(userId, { configuredEvents: true });
        await refreshSession(userId);
        return createResponse({ ok: true }, 200);
      }

      case "styles": {
        if (!user.onboarding?.configuredEvents) {
          return createResponse(
            { error: "Choose your events before styles." },
            400
          );
        }

        await updateOnboardingProgress(userId, { configuredStyles: true });
        await refreshSession(userId);
        return createResponse({ ok: true }, 200);
      }

      case "username": {
        if (!user.onboarding?.configuredStyles) {
          return createResponse(
            { error: "Finish styles before choosing a username." },
            400
          );
        }

        const { username, name, mobile, country_code, profile_photo_url } = stepData;
        const normalizedUsername = username.toLowerCase();
        const existingUser = await new UserModel().findByUsername(normalizedUsername);
        if (existingUser?._id && toIdString(existingUser._id) !== userId) {
          return createResponse(
            { error: "That username is already taken." },
            409
          );
        }

        const photo = profile_photo_url?.trim();
        await new UserModel().update(
          userId,
          {
            username: normalizedUsername,
            name: name.trim(),
            mobile: mobile.trim(),
            country_code,
            ...(photo ? { profile_photo_url: photo } : {}),
          } as Partial<User>,
          updateUserSchema as ZodSchema<Partial<User>>
        );

        await updateOnboardingProgress(userId, {
          configuredUsername: true,
        });

        await refreshSession(userId);
        return createResponse({ ok: true }, 200);
      }
    }
  } catch (error) {
    return handleError(error);
  }
}

import type { MutationCtx } from "./_generated/server";

export const DEVICE_IMPORT_ID_MAX = 128;

export async function findDeviceImportReceipt(
  ctx: MutationCtx,
  clerkId: string,
  deviceId: string,
  expectedOwner: string | undefined,
  options?: { maxLength?: number }
): Promise<string | null> {
  if (clerkId !== expectedOwner) {
    throw new Error("The signed-in account changed before import");
  }
  const maxLength = options?.maxLength ?? DEVICE_IMPORT_ID_MAX;
  if (deviceId.length > maxLength) {
    throw new Error("Invalid import id");
  }
  const receipt = await ctx.db
    .query("deviceStudyImports")
    .withIndex("by_owner_device", (q) => q.eq("clerkId", clerkId).eq("deviceId", deviceId))
    .unique();
  return receipt ? receipt.recordId : null;
}

export async function recordDeviceImportReceipt(
  ctx: MutationCtx,
  clerkId: string,
  deviceId: string,
  recordId: string
): Promise<void> {
  await ctx.db.insert("deviceStudyImports", { clerkId, deviceId, recordId });
}

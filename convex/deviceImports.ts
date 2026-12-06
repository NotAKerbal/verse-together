import type { MutationCtx } from "./_generated/server";

export const DEVICE_IMPORT_ID_MAX = 128;

export type DeviceImportKind = "folder" | "filing" | "nesting";

async function receiptRows(ctx: MutationCtx, clerkId: string, deviceId: string) {
  return await ctx.db
    .query("deviceStudyImports")
    .withIndex("by_owner_device", (q) => q.eq("clerkId", clerkId).eq("deviceId", deviceId))
    .collect();
}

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
  const receipt = (await receiptRows(ctx, clerkId, deviceId)).find((row) => row.kind === undefined);
  return receipt ? receipt.recordId : null;
}

export async function findKindedImportReceipt(
  ctx: MutationCtx,
  clerkId: string,
  kind: DeviceImportKind,
  deviceId: string
): Promise<string | null> {
  if (deviceId.length > DEVICE_IMPORT_ID_MAX) return null;
  return (await receiptRows(ctx, clerkId, deviceId)).find((row) => row.kind === kind)?.recordId ?? null;
}

export async function recordDeviceImportReceipt(
  ctx: MutationCtx,
  clerkId: string,
  deviceId: string,
  recordId: string,
  kind?: DeviceImportKind
): Promise<void> {
  await ctx.db.insert("deviceStudyImports", kind ? { clerkId, deviceId, recordId, kind } : { clerkId, deviceId, recordId });
}

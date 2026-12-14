"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getCurrentSeller } from "@/lib/session";
import { saveKycDocument } from "@/lib/upload";
import { encryptSecret } from "@/lib/secretCodec";

export interface KycSubmitState {
  error?: string;
  success?: boolean;
}

const kycSubmitSchema = z.object({
  idType: z.enum(["NIN", "BVN", "CAC"]),
  idNumber: z.string().min(5, "Enter a valid ID number"),
});

/** Seller submits Tier 2 (NIN/BVN) or Tier 3 (CAC) KYC for admin review. */
export async function submitKycAction(
  _prevState: KycSubmitState,
  formData: FormData
): Promise<KycSubmitState> {
  const seller = await getCurrentSeller();
  if (!seller) return { error: "Please sign in as a seller" };

  const parsed = kycSubmitSchema.safeParse({
    idType: formData.get("idType"),
    idNumber: formData.get("idNumber"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const file = formData.get("document");
  if (!(file instanceof File) || file.size === 0) {
    return { error: "Please upload a clear photo of your ID or document" };
  }

  let documentUrl: string;
  try {
    documentUrl = await saveKycDocument(file, seller.id);
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Upload failed" };
  }

  await prisma.user.update({
    where: { id: seller.id },
    data: {
      kycStatus: "PENDING",
      kycIdType: parsed.data.idType,
      // NIN/BVN/CAC numbers are sensitive Nigerian PII — encrypted at rest;
      // kycIdNumber (plaintext) is no longer written.
      kycIdNumber: null,
      kycIdNumberEncrypted: encryptSecret(parsed.data.idNumber),
      kycDocumentUrl: documentUrl,
      kycRejectionReason: null,
      kycSubmittedAt: new Date(),
    },
  });

  revalidatePath("/dashboard/seller/account");
  return { success: true };
}

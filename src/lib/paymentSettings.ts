import { z } from 'zod';
import { supabase } from '@/lib/supabase';

export const PAYMENT_PROOF_BUCKET = 'booking-payment-proofs';
export const MAX_PAYMENT_PROOF_BYTES = 5 * 1024 * 1024;

const paymentSettingsSchema = z.object({
  bank_name: z.string().nullable(),
  bank_account_name: z.string().nullable(),
  bank_account_number: z.string().nullable(),
  bank_branch: z.string().nullable(),
  bank_swift_code: z.string().nullable(),
  mobile_money_provider: z.string().nullable(),
  mobile_money_account_name: z.string().nullable(),
  mobile_money_number: z.string().nullable(),
  mobile_money_merchant_code: z.string().nullable(),
  other_payment_name: z.string().nullable(),
  other_payment_recipient: z.string().nullable(),
  other_payment_details: z.string().nullable(),
  other_payment_instructions: z.string().nullable(),
});

export interface PublicPaymentSettings {
  bankName: string;
  bankAccountName: string;
  bankAccountNumber: string;
  bankBranch: string;
  bankSwiftCode: string;
  mobileMoneyProvider: string;
  mobileMoneyAccountName: string;
  mobileMoneyNumber: string;
  mobileMoneyMerchantCode: string;
  otherPaymentName: string;
  otherPaymentRecipient: string;
  otherPaymentDetails: string;
  otherPaymentInstructions: string;
}

export const emptyPublicPaymentSettings: PublicPaymentSettings = {
  bankName: '',
  bankAccountName: '',
  bankAccountNumber: '',
  bankBranch: '',
  bankSwiftCode: '',
  mobileMoneyProvider: '',
  mobileMoneyAccountName: '',
  mobileMoneyNumber: '',
  mobileMoneyMerchantCode: '',
  otherPaymentName: '',
  otherPaymentRecipient: '',
  otherPaymentDetails: '',
  otherPaymentInstructions: '',
};

export async function fetchPublicPaymentSettings(): Promise<PublicPaymentSettings> {
  if (!supabase) throw new Error('Payment settings are unavailable because Supabase is not configured.');

  const { data, error } = await supabase
    .from('property_settings')
    .select('bank_name, bank_account_name, bank_account_number, bank_branch, bank_swift_code, mobile_money_provider, mobile_money_account_name, mobile_money_number, mobile_money_merchant_code, other_payment_name, other_payment_recipient, other_payment_details, other_payment_instructions')
    .eq('id', 1)
    .maybeSingle();

  if (error) throw new Error(`Could not load payment instructions: ${error.message}`);
  if (!data) return emptyPublicPaymentSettings;

  const parsed = paymentSettingsSchema.safeParse(data);
  if (!parsed.success) throw new Error('Payment instructions returned an unexpected format.');

  return {
    bankName: parsed.data.bank_name ?? '',
    bankAccountName: parsed.data.bank_account_name ?? '',
    bankAccountNumber: parsed.data.bank_account_number ?? '',
    bankBranch: parsed.data.bank_branch ?? '',
    bankSwiftCode: parsed.data.bank_swift_code ?? '',
    mobileMoneyProvider: parsed.data.mobile_money_provider ?? '',
    mobileMoneyAccountName: parsed.data.mobile_money_account_name ?? '',
    mobileMoneyNumber: parsed.data.mobile_money_number ?? '',
    mobileMoneyMerchantCode: parsed.data.mobile_money_merchant_code ?? '',
    otherPaymentName: parsed.data.other_payment_name ?? '',
    otherPaymentRecipient: parsed.data.other_payment_recipient ?? '',
    otherPaymentDetails: parsed.data.other_payment_details ?? '',
    otherPaymentInstructions: parsed.data.other_payment_instructions ?? '',
  };
}

const proofExtensions: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif',
  pdf: 'application/pdf',
};

export function validateBookingPaymentProof(file: File): string | null {
  if (file.size < 1 || file.size > MAX_PAYMENT_PROOF_BYTES) return 'Choose a proof file smaller than 5 MB.';
  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  return proofExtensions[extension] ? null : 'Upload a JPG, PNG, WebP, HEIC, HEIF, or PDF proof file.';
}

export async function uploadBookingPaymentProof(reference: string, uploadToken: string, file: File): Promise<string> {
  if (!supabase) throw new Error('The secure payment-proof service is not configured.');
  if (!/^DEMI-\d{4}-[A-F0-9]{6}$/.test(reference)) throw new Error('The booking request reference is invalid.');
  if (!z.uuid().safeParse(uploadToken).success) throw new Error('The secure payment-proof upload token is invalid.');

  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  const validationError = validateBookingPaymentProof(file);
  if (validationError) throw new Error(validationError);
  const contentType = proofExtensions[extension];
  if (!contentType) throw new Error('Upload a JPG, PNG, WebP, HEIC, HEIF, or PDF proof file.');

  const path = `${reference}/${uploadToken}_${crypto.randomUUID()}.${extension}`;
  const { error } = await supabase.storage
    .from(PAYMENT_PROOF_BUCKET)
    .upload(path, file, { contentType, upsert: false });
  if (error) throw new Error(`Could not upload payment proof: ${error.message}`);
  return path;
}

export async function attachBookingPaymentProof(reference: string, email: string, uploadToken: string, path: string): Promise<void> {
  if (!supabase) throw new Error('The secure payment-proof service is not configured.');

  const { data, error } = await supabase.rpc('attach_reservation_payment_proof', {
    p_booking_reference: reference,
    p_guest_email: email,
    p_upload_token: uploadToken,
    p_storage_path: path,
  });
  if (error) throw new Error(`The request was saved, but payment proof could not be attached: ${error.message}`);
  if (data !== true) throw new Error('The request was saved, but payment proof could not be attached.');
}

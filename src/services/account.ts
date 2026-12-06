import { supabase } from "@/integrations/supabase/client";
import { ServiceError, unwrap } from "./errors";
import type { Row, Update } from "./db";
import { z } from "zod";
export const profilePatchSchema = z.object({ display_name: z.string().trim().min(1).max(60).nullable().optional(), avatar_url: z.string().max(512).nullable().optional() }).strict();
const settingsPatchSchema = z.object({ theme: z.enum(["light", "dark"]).optional(), preferred_language: z.string().min(2).max(20).optional(), daily_cycles: z.number().int().min(1).max(4).optional(), listening_duration: z.number().int().min(1).max(32767).optional(), reading_duration: z.number().int().min(1).max(32767).optional(), words_duration: z.number().int().min(1).max(32767).optional(), speaking_duration: z.number().int().min(1).max(32767).optional(), writing_duration: z.number().int().min(1).max(32767).optional(), notifications_enabled: z.boolean().optional() }).strict();

export type Profile = Row<"profiles">;
export type UserSettings = Row<"user_settings">;

export async function getProfile(userId: string): Promise<Profile> {
  return unwrap(await supabase.from("profiles").select("*").eq("id", userId).single(), "load your profile");
}

export async function updateProfile(userId: string, patch: Pick<Update<"profiles">, "display_name" | "avatar_url">): Promise<Profile> {
  const parsed = profilePatchSchema.parse(patch);
  const validated: Update<"profiles"> = {};
  if (parsed.display_name !== undefined) validated.display_name = parsed.display_name;
  if (parsed.avatar_url !== undefined) validated.avatar_url = parsed.avatar_url;
  return unwrap(await supabase.from("profiles").update(validated).eq("id", userId).select().single(), "update your profile");
}

export async function getSettings(userId: string): Promise<UserSettings> {
  const existing = await supabase.from("user_settings").select("*").eq("user_id", userId).maybeSingle();
  if (existing.error) throw new ServiceError(`Could not load your settings: ${existing.error.message}`);
  if (existing.data) return existing.data;
  // Safety net for accounts created before the signup trigger existed.
  return unwrap(await supabase.from("user_settings").insert({ user_id: userId }).select().single(), "create your settings");
}

export async function updateSettings(userId: string, patch: Omit<Update<"user_settings">, "id" | "user_id">): Promise<UserSettings> {
  const parsed = settingsPatchSchema.parse(patch);
  const validated: Update<"user_settings"> = {};
  if (parsed.theme !== undefined) validated.theme = parsed.theme;
  if (parsed.preferred_language !== undefined) validated.preferred_language = parsed.preferred_language;
  if (parsed.daily_cycles !== undefined) validated.daily_cycles = parsed.daily_cycles;
  if (parsed.listening_duration !== undefined) validated.listening_duration = parsed.listening_duration;
  if (parsed.reading_duration !== undefined) validated.reading_duration = parsed.reading_duration;
  if (parsed.words_duration !== undefined) validated.words_duration = parsed.words_duration;
  if (parsed.speaking_duration !== undefined) validated.speaking_duration = parsed.speaking_duration;
  if (parsed.writing_duration !== undefined) validated.writing_duration = parsed.writing_duration;
  if (parsed.notifications_enabled !== undefined) validated.notifications_enabled = parsed.notifications_enabled;
  return unwrap(await supabase.from("user_settings").update(validated).eq("user_id", userId).select().single(), "save your settings");
}

const MAX_AVATAR_BYTES = 2 * 1024 * 1024;

/** Uploads to avatars/<userId>/… (storage policies only allow the owner's folder) and saves the path. */
export async function uploadAvatar(userId: string, file: File): Promise<Profile> {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw new ServiceError("Please choose a JPEG, PNG or WebP image.");
  if (file.size > MAX_AVATAR_BYTES) throw new ServiceError("Please choose an image under 2 MB.");
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) throw new ServiceError("This image could not be opened.");
  bitmap.close();
  const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  const path = `${userId}/avatar-${Date.now()}.${ext}`;
  const up = await supabase.storage.from("avatars").upload(path, file, { upsert: true, contentType: file.type });
  if (up.error) throw new ServiceError(`Could not upload the photo: ${up.error.message}`);
  return updateProfile(userId, { avatar_url: path });
}

/** Avatars are private; turn the stored path into a short-lived viewable URL. */
export async function getAvatarUrl(path: string | null): Promise<string | null> {
  if (!path) return null;
  const { data } = await supabase.storage.from("avatars").createSignedUrl(path, 60 * 60);
  return data?.signedUrl ?? null;
}
